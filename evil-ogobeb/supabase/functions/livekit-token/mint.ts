// Turns "who may do what in which room" into a token the media server accepts, for either kind of server (see servers.ts):
//   - sign mode: we sign the token with the server's own API key and secret (LiveCore, and Insanger once the vendor gives us a key);
//   - gateway mode (Insanger today): we ask the vendor's token gateway with our App ID. The call is made HERE, after the function's own checks, never by a phone.
// Pure rules plus one injectable fetch, kept apart from index.ts (which imports Deno modules) so Node's test runner can check them.
//
// Gateway mode, what it cannot do (all accepted by the owner on 2026-12-05, see docs/INSANGER_SERVER.md):
//   - no invisible (ghost) viewer: the gateway has no such option, so a ghost watch is REFUSED on that server instead of silently becoming visible. ONE exception (owner, 2026-12-08,
//     "the monitor option in the panel is not working"): the PANEL's Monitor (Master / Super Admin) gets an ordinary listen-only token. Nothing in the app shows it (the viewer list, count,
//     chat and seats come from the database, which the panel never writes), but the media server does see a participant and it counts as one monthly active user;
//   - no short token life: the gateway signs for 24 hours whatever we ask;
//   - no say in the grant: it gives role "host" (publish) or "audience" (listen). We CHECK what it returned (same room, same identity, publish only when we asked for it) and refuse otherwise.
import { buildGrant } from "./grants.ts";
import { signLiveKitToken } from "./livekit_jwt.ts";
import type { ServerCreds } from "./servers.ts";

export class MintError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type MintInput = {
  room: string;
  /** The identity the token is for (the account id, or "<id>~tx" in a staff probe room). */
  identity: string;
  canPublish: boolean;
  /** A ghost / Super Admin watch. */
  hidden?: boolean;
  /** A watch that may go in as an ordinary listener where hiding is impossible (the panel's Monitor only). */
  listenerIfNoHiding?: boolean;
  audioOnly?: boolean;
  ttlSeconds: number;
};

export type Minted = { token: string; url: string };

/** The claims of a LiveKit JWT (no signature check: we only read what the server told us it grants). */
export function readClaims(jwt: string): { sub?: string; video?: { room?: string; canPublish?: boolean; roomJoin?: boolean } } | null {
  try {
    const part = jwt.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

const GATEWAY_TIMEOUT_MS = 8000;

export async function mintToken(creds: ServerCreds, input: MintInput, fetchFn: typeof fetch = fetch): Promise<Minted> {
  if (creds.mode === "sign") {
    const token = await signLiveKitToken({
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      identity: input.identity,
      ttlSeconds: input.ttlSeconds,
      grant: buildGrant({ room: input.room, canPublish: input.canPublish, hidden: input.hidden, audioOnly: input.audioOnly }),
    });
    return { token, url: creds.url };
  }

  // gateway mode
  if (input.hidden && !input.listenerIfNoHiding) throw new MintError("Invisible watching is not available on this server yet", 403);
  // a watch can never speak, whatever the caller asked for
  if (input.hidden && input.canPublish) throw new MintError("A watcher can only listen", 403);
  const body = {
    mainData: { roomName: input.room, participantName: input.identity, role: input.canPublish ? "host" : "audience" },
    appData: { appId: creds.appId },
    metadata: { userId: input.identity, liveType: input.audioOnly ? "audio" : "video" },
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GATEWAY_TIMEOUT_MS);
  let answer: { success?: boolean; token?: unknown; url?: unknown } | null = null;
  try {
    const res = await fetchFn(creds.gatewayUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
    answer = res.ok ? await res.json() : null;
  } catch {
    answer = null;
  } finally {
    clearTimeout(timer);
  }
  // the App ID is never put in a message: errors are plain sentences
  if (!answer || answer.success !== true || typeof answer.token !== "string") throw new MintError("The Insanger server did not give a token. Try again in a moment.", 502);

  const claims = readClaims(answer.token);
  const ok = !!claims && claims.sub === input.identity && claims.video?.room === input.room && claims.video?.roomJoin === true &&
    (claims.video?.canPublish === true) === input.canPublish;
  if (!ok) throw new MintError("The Insanger server gave a token that does not match this room. Try again in a moment.", 502);

  const url = typeof answer.url === "string" && answer.url.startsWith("wss://") ? answer.url : creds.url;
  return { token: answer.token, url };
}
