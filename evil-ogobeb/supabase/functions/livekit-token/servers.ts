// Which LiveKit SERVER a room is on, and the credentials for it (owner, 2026-12-05: Agora / LiveCore / Insanger, three-way switch; Insanger hidden and off for now).
// "MS cloud" used to mean one server (LiveCore, the LIVEKIT_* secrets). A second one ("insanger", also a LiveKit server) can sit next to it. The choice is made PER LIVE when the live is
// created (live_streams.rtc_server, migration 20261205100000, set only by a trigger) and never changes, because a viewer who joins later must land where the host is. This file turns
// "a room name + what the database says" into "which server", and "which server" into its url / key / secret. Pure rules, kept apart from index.ts (which imports Deno modules) so Node's
// test runner can check them. See docs/INSANGER_SERVER.md.
import { isProbeRoom } from "./probe.ts";

export const SERVER_NAMES = ["livecore", "insanger"] as const;
export type ServerName = (typeof SERVER_NAMES)[number];
export const DEFAULT_SERVER: ServerName = "livecore";

/** A stored value -> a server. NULL, empty or anything unknown (every live made before the column existed, an Agora live) is LiveCore. */
export function normalizeServer(value: unknown): ServerName {
  return value === "insanger" ? "insanger" : DEFAULT_SERVER;
}

/** Only the two known names count; anything else is "not a choice". */
export function asServerName(value: unknown): ServerName | null {
  return value === "livecore" || value === "insanger" ? value : null;
}

/**
 * How we get a token for a server.
 *   - "sign": we hold the server's own LiveKit API key and secret and sign the token ourselves (LiveCore; the safe way, and Insanger too the day the vendor gives us a key and secret).
 *   - "gateway": the server hands out its tokens through the vendor's token gateway, asked with our App ID (Insanger today). We ask it ONLY after our own checks (who may publish, bans, seats),
 *     from the Edge Function, never from a phone. KNOWN WEAKNESS, accepted by the owner on 2026-12-05 ("ignore this security issue for now"): the gateway needs nothing but the App ID, and
 *     every token it issues carries the App ID in its metadata, so any user who joins a room on that server can read it and ask the gateway for a host token for any other room on it.
 *     See docs/INSANGER_SERVER.md. The mode switches by itself to "sign" when INSANGER_API_KEY and INSANGER_API_SECRET are set.
 */
export type ServerCreds =
  | { mode: "sign"; name: ServerName; url: string; apiKey: string; apiSecret: string }
  | { mode: "gateway"; name: "insanger"; url: string; appId: string; gatewayUrl: string };

export const INSANGER_GATEWAY_URL = "https://generate-webrtc-token.insanger-cloud.com/api/token/generate";
export const INSANGER_MEDIA_URL = "wss://webrtc.insanger-cloud.com";

/** The names of the Edge Function secrets of each server. LiveCore keeps the names it has always had, so nothing has to be renamed or re-set.
 *  Insanger's extra secrets: INSANGER_APP_ID (gateway mode) and INSANGER_GATEWAY_URL (optional, the vendor's address is the default). */
export const SECRET_NAMES: Record<ServerName, { url: string; key: string; secret: string }> = {
  livecore: { url: "LIVEKIT_URL", key: "LIVEKIT_API_KEY", secret: "LIVEKIT_API_SECRET" },
  insanger: { url: "INSANGER_URL", key: "INSANGER_API_KEY", secret: "INSANGER_API_SECRET" },
};

/**
 * The credentials of a server, or null when it is not configured.
 *   - LiveCore: all three LIVEKIT_* secrets, or nothing (a half-set server is not a server).
 *   - Insanger: INSANGER_URL + INSANGER_API_KEY + INSANGER_API_SECRET (sign mode) when all three are there; otherwise INSANGER_APP_ID alone (gateway mode: the media url and the gateway url
 *     have the vendor's defaults and can be overridden); otherwise nothing.
 */
export function serverCreds(name: ServerName, env: (key: string) => string | undefined): ServerCreds | null {
  const n = SECRET_NAMES[name];
  const url = (env(n.url) ?? "").trim();
  const apiKey = (env(n.key) ?? "").trim();
  const apiSecret = (env(n.secret) ?? "").trim();
  if (url && apiKey && apiSecret) return { mode: "sign", name, url, apiKey, apiSecret };
  if (name === "insanger") {
    const appId = (env("INSANGER_APP_ID") ?? "").trim();
    if (appId) {
      const gatewayUrl = (env("INSANGER_GATEWAY_URL") ?? "").trim() || INSANGER_GATEWAY_URL;
      return { mode: "gateway", name, url: url || INSANGER_MEDIA_URL, appId, gatewayUrl };
    }
  }
  return null;
}

/** The sentence for "that server has no credentials here". LiveCore's is the one the function has always used. */
export function missingMessage(name: ServerName): string {
  return name === "livecore"
    ? "LiveKit credentials are not configured on the server"
    : "The Insanger server is not configured on the server";
}

export type RoomKind = "stream" | "pk" | "call" | "probe" | "other";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A live is a uuid (its live_streams id), a PK arena is "pk-<battle id>", a 1:1 call "call-<uuid>", the panel's Stream Test "probe-...". */
export function roomKind(channelName: string): RoomKind {
  if (isProbeRoom(channelName)) return "probe";
  if (channelName.startsWith("call-")) return "call";
  if (channelName.startsWith("pk-")) return "pk";
  if (UUID_RE.test(channelName)) return "stream";
  return "other";
}

/**
 * The server a room is on.
 *   - a live: the one written on its row when it was made (streamServer); older lives and a missing column = LiveCore;
 *   - a PK arena: the server of the battle's FIRST live (streamServer is that live's value). Both hosts and everybody who moves into the arena are given the arena's url by their
 *     token, and the app connects to whatever url it is given, so two lives on different servers can still meet in one arena;
 *   - a staff probe room: LiveCore, unless the staff caller names a server (the Stream Test comparing servers, even while Insanger is hidden from everybody else);
 *   - a call or anything else: LiveCore (calls are not part of the Insanger plan).
 */
export function serverForRoom(input: { kind: RoomKind; streamServer?: unknown; probeServer?: unknown; staffMayChoose: boolean }): ServerName {
  switch (input.kind) {
    case "stream":
    case "pk":
      return normalizeServer(input.streamServer);
    case "probe":
      return (input.staffMayChoose ? asServerName(input.probeServer) : null) ?? DEFAULT_SERVER;
    default:
      return DEFAULT_SERVER;
  }
}
