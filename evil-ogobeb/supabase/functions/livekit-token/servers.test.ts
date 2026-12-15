import test from "node:test";
import assert from "node:assert/strict";
import { asServerName, DEFAULT_SERVER, INSANGER_GATEWAY_URL, INSANGER_MEDIA_URL, missingMessage, normalizeServer, roomKind, SECRET_NAMES, serverCreds, serverForRoom } from "./servers.ts";

const env = (m: Record<string, string>) => (k: string) => m[k];
const LIVE = "11111111-2222-3333-4444-555555555555";

test("a stored server value is LiveCore unless it says insanger: every older live, an Agora live (NULL), a blank or an unknown name", () => {
  assert.equal(normalizeServer("insanger"), "insanger");
  for (const v of ["livecore", null, undefined, "", "Insanger", "agora", 7, {}]) assert.equal(normalizeServer(v), "livecore", String(v));
  assert.equal(DEFAULT_SERVER, "livecore");
  assert.equal(asServerName("insanger"), "insanger");
  assert.equal(asServerName("livecore"), "livecore");
  assert.equal(asServerName("INSANGER"), null);
  assert.equal(asServerName(undefined), null);
});

test("LiveCore keeps the secret names it has always had, so nothing has to be renamed", () => {
  assert.deepEqual(SECRET_NAMES.livecore, { url: "LIVEKIT_URL", key: "LIVEKIT_API_KEY", secret: "LIVEKIT_API_SECRET" });
  assert.deepEqual(SECRET_NAMES.insanger, { url: "INSANGER_URL", key: "INSANGER_API_KEY", secret: "INSANGER_API_SECRET" });
});

test("credentials are all three secrets or nothing: a half-set or blank server is not configured", () => {
  const full = { LIVEKIT_URL: "wss://a", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" };
  assert.deepEqual(serverCreds("livecore", env(full)), { mode: "sign", name: "livecore", url: "wss://a", apiKey: "k", apiSecret: "s" });
  assert.equal(serverCreds("insanger", env(full)), null, "Insanger is not configured just because LiveCore is");
  assert.equal(serverCreds("livecore", env({ ...full, LIVEKIT_API_SECRET: "  " })), null);
  assert.equal(serverCreds("livecore", env({ LIVEKIT_URL: "wss://a", LIVEKIT_API_KEY: "k" })), null);
  assert.deepEqual(
    serverCreds("insanger", env({ INSANGER_URL: " wss://b ", INSANGER_API_KEY: "k2", INSANGER_API_SECRET: "s2" })),
    { mode: "sign", name: "insanger", url: "wss://b", apiKey: "k2", apiSecret: "s2" },
  );
});

test("Insanger with only an App ID is in gateway mode, with the vendor's addresses as defaults; a key and secret win over it (sign mode)", () => {
  assert.deepEqual(serverCreds("insanger", env({ INSANGER_APP_ID: " abc123 " })), { mode: "gateway", name: "insanger", url: INSANGER_MEDIA_URL, appId: "abc123", gatewayUrl: INSANGER_GATEWAY_URL });
  assert.deepEqual(
    serverCreds("insanger", env({ INSANGER_APP_ID: "abc123", INSANGER_URL: "wss://x", INSANGER_GATEWAY_URL: "https://g/api" })),
    { mode: "gateway", name: "insanger", url: "wss://x", appId: "abc123", gatewayUrl: "https://g/api" },
  );
  const both = { INSANGER_APP_ID: "abc123", INSANGER_URL: "wss://b", INSANGER_API_KEY: "k2", INSANGER_API_SECRET: "s2" };
  assert.equal(serverCreds("insanger", env(both))?.mode, "sign", "the day the vendor gives a key and secret the safe mode takes over by itself");
  assert.equal(serverCreds("insanger", env({ INSANGER_API_KEY: "k2" })), null, "a lone key is not a server");
  assert.equal(serverCreds("livecore", env({ INSANGER_APP_ID: "abc123" })), null, "an App ID never makes LiveCore configured");
});

test("the 'not configured' sentence for LiveCore is the one the function has always used", () => {
  assert.equal(missingMessage("livecore"), "LiveKit credentials are not configured on the server");
  assert.match(missingMessage("insanger"), /Insanger/);
});

test("room kinds: a live is a uuid, a PK arena pk-, a call call-, a staff probe probe-", () => {
  assert.equal(roomKind(LIVE), "stream");
  assert.equal(roomKind(LIVE.toUpperCase()), "stream");
  assert.equal(roomKind(`pk-${LIVE}`), "pk");
  assert.equal(roomKind(`call-${LIVE}`), "call");
  assert.equal(roomKind("probe-abc123"), "probe");
  assert.equal(roomKind("probe-x"), "other", "a probe name that is too short is not a probe room");
  assert.equal(roomKind("lobby"), "other");
});

test("a live and a PK arena follow the server written on the live; a missing value is LiveCore", () => {
  assert.equal(serverForRoom({ kind: "stream", streamServer: "insanger", staffMayChoose: false }), "insanger");
  assert.equal(serverForRoom({ kind: "stream", streamServer: null, staffMayChoose: false }), "livecore");
  assert.equal(serverForRoom({ kind: "pk", streamServer: "insanger", staffMayChoose: false }), "insanger");
  assert.equal(serverForRoom({ kind: "pk", streamServer: undefined, staffMayChoose: false }), "livecore");
});

test("only staff can pick the server of a probe room; everybody else, and every other room, is LiveCore whatever they ask", () => {
  assert.equal(serverForRoom({ kind: "probe", probeServer: "insanger", staffMayChoose: true }), "insanger");
  assert.equal(serverForRoom({ kind: "probe", probeServer: "insanger", staffMayChoose: false }), "livecore");
  assert.equal(serverForRoom({ kind: "probe", probeServer: "nonsense", staffMayChoose: true }), "livecore");
  assert.equal(serverForRoom({ kind: "probe", staffMayChoose: true }), "livecore");
  assert.equal(serverForRoom({ kind: "call", streamServer: "insanger", probeServer: "insanger", staffMayChoose: true }), "livecore");
  assert.equal(serverForRoom({ kind: "other", streamServer: "insanger", staffMayChoose: true }), "livecore");
});
