// Mints a LiveKit publisher token so the admin panel can broadcast a live that a Master / Super Admin started for a host account (panel -> Go live; migration 20261129100000).
// A NEW function next to `livekit-token`, which is untouched. The phones still watch through `livekit-token` (as subscribers) like any other live.
//
//   - the caller must be a signed-in Supabase user;
//   - public.staff_live_publish_host(<live id>) decides everything else: the caller must be a Master / Super Admin, and the live must be RUNNING and have been started from the
//     panel (a row of staff_live_sessions). A phone-started live, an ended live, a stranger's request: refused by the database, so this function holds no rules of its own;
//   - the token is signed for the HOST's account id (what the host's own phone would use) and may only publish into that one room.
// The API secret is read from the secrets and never sent to the client. Same secrets as `livekit-token`: LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET (LiveCore) and, once it is
// switched on, INSANGER_URL / INSANGER_API_KEY / INSANGER_API_SECRET. The live is published to the server its row says (live_streams.rtc_server, 2026-12-05); the answer's `url` says which.
//
// Request body: { "streamId": "<live id>" }
// Response body: { "token": string, "url": string, "room": string, "identity": string, "expiresIn": number, "server": "livecore" | "insanger" }

import { createClient } from "npm:@supabase/supabase-js@2";
import { MintError, mintToken } from "../livekit-token/mint.ts";
import { missingMessage, serverCreds, serverForRoom } from "../livekit-token/servers.ts";
import { hostIdentity, isLiveRoomId, STAFF_LIVE_TTL_SECONDS } from "./rules.ts";

const env = (key: string) => Deno.env.get(key);
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-device-id",
};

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
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "You must be signed in to request a streaming token" }, 401);

  let body: { streamId?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!isLiveRoomId(body.streamId)) return json({ error: "streamId is required" }, 400);
  const room = body.streamId.toLowerCase();

  const { data: host, error: hostError } = await userClient.rpc("staff_live_publish_host", { p_stream: room });
  if (hostError) return json({ error: hostError.message }, 403);
  const identity = hostIdentity(host);
  if (!identity) return json({ error: "Could not work out who this live belongs to" }, 500);

  // The server this live was made on. Until Insanger has secrets here there is only LiveCore, so nothing is read (the function behaves as it always did).
  let streamServer: unknown = null;
  if (serverCreds("insanger", env)) {
    const { data: row } = await userClient.from("live_streams").select("rtc_server").eq("id", room).maybeSingle();
    streamServer = row?.rtc_server;
  }
  const serverName = serverForRoom({ kind: "stream", streamServer, staffMayChoose: false });
  const creds = serverCreds(serverName, env);
  if (!creds) return json({ error: missingMessage(serverName) }, 500);

  let minted;
  try {
    minted = await mintToken(creds, { room, identity, canPublish: true, ttlSeconds: STAFF_LIVE_TTL_SECONDS });
  } catch (e) {
    if (e instanceof MintError) return json({ error: e.message }, e.status);
    throw e;
  }
  return json({ token: minted.token, url: minted.url, room, identity, expiresIn: STAFF_LIVE_TTL_SECONDS, server: creds.name });
});
