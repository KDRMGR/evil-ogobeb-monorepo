// Mints a short-lived LiveKit access token for a room, for a hosted LiveKit server (LiveCore). STAGING EXPERIMENT (2026-11-05): a new function next to
// `agora-token`, which is untouched; nothing in the app calls this one yet. See docs/STREAMING_SERVER_SWAP.md.
//
// It answers the same questions `agora-token` does, with the same helpers, so the two providers can never disagree about who may speak:
//   - the caller must be a signed-in Supabase user (the anon key alone is not enough);
//   - bans, a banned device, a host who removed / blocked the caller: live_access_denied_reason (SQL), exactly as for Agora;
//   - publishing into a live: only its host or someone on a seat that really gives the mic (seat_access.ts); a guest's token is short (600 s);
//   - publishing into a PK arena "pk-<battleId>": only who battle_access.ts allows;
//   - ghost / Super Admin watching: view-only AND hidden, so nobody sees them in the room (the grant's `hidden` flag).
// The identity in the token is the Supabase user id, so "who is talking" maps straight to a seat's occupant (no agora_uid table needed).
// The API secret is read from the LIVEKIT_API_SECRET secret and never sent to the client.
//
// WHICH SERVER (2026-12-05, servers.ts, migration 20261205100000): "MS cloud" can now be one of two LiveKit servers, LiveCore (the LIVEKIT_* secrets, the only one so far) or Insanger
// (INSANGER_URL / INSANGER_API_KEY / INSANGER_API_SECRET, hidden and off). A live carries its server on its row (live_streams.rtc_server, set when it was made, never changed); a PK
// arena follows the battle's first live; a staff probe room may name a server; a call is LiveCore. The answer's `url` is the server to connect to, and the app connects to whatever url it
// is given. Until the INSANGER_* secrets exist this function does exactly what it did before (no extra database read).
//
// Request body: { "channelName": string, "role"?: "publisher" | "subscriber", "ghost"?: boolean, "identitySuffix"?: string, "server"?: "livecore" | "insanger" }   (same shape as agora-token, plus the suffix; `server` only counts in a staff probe room)
//   identitySuffix is honoured ONLY in a staff "probe-..." room (probe.ts): the panel's Stream Test joins it twice from one browser (a sender and a receiver) and needs two identities.
// Response body: { "token": string, "url": string, "room": string, "identity": string, "expiresIn": number, "server": "livecore" | "insanger" }

import { createClient } from "npm:@supabase/supabase-js@2";
import { mayPublishToBattle } from "../agora-token/battle_access.ts";
import { cpSeatGivesMic, isCpSeatNumber, publisherTtlSeconds, seatGivesMic } from "../agora-token/seat_access.ts";
import { ROOM_OVER_MESSAGE, roomIsOver } from "./ended.ts";
import { MintError, mintToken } from "./mint.ts";
import { isProbeRoom, mayUseProbeRoom, tokenIdentity } from "./probe.ts";
import { missingMessage, roomKind, serverCreds, serverForRoom } from "./servers.ts";

const env = (key: string) => Deno.env.get(key);
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const TOKEN_TTL_SECONDS = 3600;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-id",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authHeader = req.headers.get("Authorization") ?? "";
  const deviceId = req.headers.get("x-device-id") ?? "";
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: authHeader,
        ...(deviceId ? { "x-device-id": deviceId } : {}),
      },
    },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) {
    return json({ error: "You must be signed in to request a streaming token" }, 401);
  }

  let body: { channelName?: string; role?: string; ghost?: boolean; identitySuffix?: string; server?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const channelName = body.channelName?.trim();
  if (!channelName) return json({ error: "channelName is required" }, 400);

  // Ghost viewing (see ghost_watch_mode): an active ghost account in the app, or a Super Admin / Master asking for ghost:true. Always view-only.
  const { data: ghostMode } = await userClient.rpc("ghost_watch_mode");
  if (body.ghost === true && !ghostMode) {
    return json({ error: "You are not allowed to watch lives invisibly" }, 403);
  }
  const isGhostViewer = !!ghostMode && (ghostMode === "ghost" || body.ghost === true);
  if (isGhostViewer && body.role !== "subscriber") {
    return json({ error: "Ghost viewers can only watch" }, 403);
  }
  // A "probe-..." room is the panel's Stream Test: staff only (nobody else needs a throw-away room, and it would cost participant minutes).
  if (isProbeRoom(channelName) && !mayUseProbeRoom(ghostMode)) {
    return json({ error: "Probe rooms are for staff" }, 403);
  }

  // Which server this room is on. Until Insanger has secrets here there is only LiveCore, so nothing is read from the database (the function behaves as it always did).
  const kind = roomKind(channelName);
  let streamServer: unknown = null;
  let streamStatus: unknown = null;
  let battleStatus: unknown = null;
  if (serverCreds("insanger", env)) {
    if (kind === "stream") {
      const { data: row } = await userClient.from("live_streams").select("rtc_server, status").eq("id", channelName).maybeSingle();
      streamServer = row?.rtc_server; // an error (the column does not exist yet) leaves it empty = LiveCore
      streamStatus = row?.status;
    } else if (kind === "pk") {
      const { data: battle } = await userClient.from("pk_battles").select("stream_a_id, status").eq("id", channelName.slice(3)).maybeSingle();
      battleStatus = battle?.status;
      if (battle?.stream_a_id) {
        const { data: row } = await userClient.from("live_streams").select("rtc_server").eq("id", battle.stream_a_id).maybeSingle();
        streamServer = row?.rtc_server;
      }
    }
  }
  const serverName = serverForRoom({ kind, streamServer, probeServer: body.server, staffMayChoose: kind === "probe" && mayUseProbeRoom(ghostMode) });
  const creds = serverCreds(serverName, env);
  if (!creds) return json({ error: missingMessage(serverName) }, 500);
  // an Insanger room that is over gets no new token (ended.ts): the vendor was told it ended
  if (roomIsOver({ server: serverName, kind, streamStatus, battleStatus })) return json({ error: ROOM_OVER_MESSAGE }, 403);

  const wantsPublish = body.role !== "subscriber";
  let ttl = TOKEN_TTL_SECONDS;
  let audioOnly = false;

  // 1:1 call rooms ("call-<uuid>") are not lives; everything else is, and a room that is a live_streams id also gets the per-room checks.
  if (!channelName.startsWith("call-") && !isGhostViewer) {
    const { data: denied, error: deniedError } = await userClient.rpc(
      "live_access_denied_reason",
      { p_user: user.id, p_stream: UUID_RE.test(channelName) ? channelName : null },
    );
    if (deniedError) return json({ error: "Could not check live access" }, 500);
    if (Array.isArray(denied) && denied.length > 0) {
      return json({ error: denied[0].message, code: denied[0].code }, 403);
    }
  }

  if (wantsPublish && channelName.startsWith("pk-")) {
    const battleId = channelName.slice(3);
    const { data: battle } = await userClient
      .from("pk_battles")
      .select("host_a_id, host_b_id, status, stream_a_id, stream_b_id, source")
      .eq("id", battleId)
      .maybeSingle();
    let seatedStreamIds: string[] = [];
    if (battle && battle.status === "live" && battle.source != null &&
        battle.host_a_id !== user.id && battle.host_b_id !== user.id) {
      const { data: seats } = await userClient
        .from("live_stream_seats")
        .select("live_stream_id")
        .in("live_stream_id", [battle.stream_a_id, battle.stream_b_id])
        .eq("occupant_id", user.id);
      seatedStreamIds = (seats ?? []).map((r: { live_stream_id: string }) => r.live_stream_id);
    }
    if (!mayPublishToBattle(battle, user.id, seatedStreamIds)) {
      return json({ error: "Not authorized to publish to this PK battle" }, 403);
    }
  } else if (wantsPublish) {
    const { data: stream } = await userClient
      .from("live_streams")
      .select("host_id, mode, status, seat_count")
      .eq("id", channelName)
      .maybeSingle();
    if (stream) {
      const isHost = stream.host_id === user.id;
      let isSeated = false;
      if (!isHost) {
        const { data: seat } = await userClient
          .from("live_stream_seats")
          .select("seat_number")
          .eq("live_stream_id", channelName)
          .eq("occupant_id", user.id)
          .maybeSingle();
        isSeated = seatGivesMic(seat?.seat_number, stream);
        // a couple (CP) seat sits above the room's seat count, so the rule above never opens it: a room that has CP seats switched on does. A separate read, so
        // everything above is exactly what it was and a server without the column just answers "no" here
        if (!isSeated && isCpSeatNumber(seat?.seat_number)) {
          const { data: cp } = await userClient.from("live_streams").select("cp_seats").eq("id", channelName).maybeSingle();
          isSeated = cpSeatGivesMic(seat?.seat_number, { ...stream, cp_seats: cp?.cp_seats === true });
        }
      }
      if (!isHost && !isSeated) {
        return json({ error: "Not authorized to publish to this stream" }, 403);
      }
      ttl = publisherTtlSeconds(isHost);
      audioOnly = stream.mode === "audio";
    }
  }

  // the account id, except in a probe room where a valid suffix makes it a second, separate participant (probe.ts)
  const identity = tokenIdentity(user.id, channelName, body.identitySuffix);
  let minted;
  try {
    minted = await mintToken(creds, {
      room: channelName, identity, canPublish: wantsPublish && !isGhostViewer, hidden: isGhostViewer, audioOnly, ttlSeconds: ttl,
      listenerIfNoHiding: isGhostViewer && ghostMode === "staff", // the panel's Monitor, not a ghost account in the app (mint.ts)
    });
  } catch (e) {
    if (e instanceof MintError) return json({ error: e.message }, e.status);
    throw e;
  }
  return json({ token: minted.token, url: minted.url, room: channelName, identity, expiresIn: ttl, server: creds.name });
});
