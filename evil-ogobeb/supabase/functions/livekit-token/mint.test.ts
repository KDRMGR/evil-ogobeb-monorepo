import test from "node:test";
import assert from "node:assert/strict";
import { MintError, mintToken, readClaims } from "./mint.ts";
import type { ServerCreds } from "./servers.ts";

const sign: ServerCreds = { mode: "sign", name: "livecore", url: "wss://livecore.example", apiKey: "k", apiSecret: "s" };
const gw: ServerCreds = { mode: "gateway", name: "insanger", url: "wss://webrtc.insanger-cloud.com", appId: "APPID123", gatewayUrl: "https://gw.example/api/token/generate" };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (payload: unknown) => `${b64({ alg: "HS256" })}.${b64(payload)}.sig`;
const answer = (payload: unknown, extra: Record<string, unknown> = {}) => ({ success: true, token: jwt(payload), url: "wss://webrtc.insanger-cloud.com", ...extra });
const claimsFor = (room: string, sub: string, canPublish: boolean) => ({ sub, video: { room, roomJoin: true, canPublish, canSubscribe: true } });
const fakeFetch = (reply: unknown, status = 200, seen?: { url?: string; body?: any }) =>
  (async (url: string, init: { body: string }) => {
    if (seen) { seen.url = url; seen.body = JSON.parse(init.body); }
    return { ok: status >= 200 && status < 300, status, json: async () => reply };
  }) as unknown as typeof fetch;
const input = { room: "room-1", identity: "user-1", canPublish: false, ttlSeconds: 3600 };

test("sign mode signs the token itself and answers the server's url (LiveCore, and Insanger with a key)", async () => {
  const m = await mintToken(sign, { ...input, canPublish: true, audioOnly: true });
  assert.equal(m.url, "wss://livecore.example");
  const c = readClaims(m.token)!;
  assert.equal(c.sub, "user-1");
  assert.equal(c.video?.room, "room-1");
  assert.equal(c.video?.canPublish, true);
});

test("gateway mode asks the vendor with the App ID, role host for a publisher and audience for a listener, and the live type", async () => {
  const seen: { url?: string; body?: any } = {};
  await mintToken(gw, { ...input, canPublish: true }, fakeFetch(answer(claimsFor("room-1", "user-1", true)), 200, seen));
  assert.equal(seen.url, "https://gw.example/api/token/generate");
  assert.deepEqual(seen.body, { mainData: { roomName: "room-1", participantName: "user-1", role: "host" }, appData: { appId: "APPID123" }, metadata: { userId: "user-1", liveType: "video" } });
  const seen2: { url?: string; body?: any } = {};
  await mintToken(gw, { ...input, audioOnly: true }, fakeFetch(answer(claimsFor("room-1", "user-1", false)), 200, seen2));
  assert.equal(seen2.body.mainData.role, "audience");
  assert.equal(seen2.body.metadata.liveType, "audio");
});

test("gateway mode returns the token and the url the vendor named", async () => {
  const m = await mintToken(gw, input, fakeFetch(answer(claimsFor("room-1", "user-1", false), { url: "wss://other.insanger-cloud.com" })));
  assert.equal(m.url, "wss://other.insanger-cloud.com");
  assert.equal(readClaims(m.token)?.video?.canPublish, false);
  // a url that is not wss is ignored in favour of ours
  const m2 = await mintToken(gw, input, fakeFetch(answer(claimsFor("room-1", "user-1", false), { url: "http://evil.example" })));
  assert.equal(m2.url, "wss://webrtc.insanger-cloud.com");
});

test("a ghost / invisible watch is refused on a gateway server (it would not be invisible), and the vendor is never called", async () => {
  let called = false;
  const f = (async () => { called = true; return { ok: true, json: async () => ({}) }; }) as unknown as typeof fetch;
  await assert.rejects(mintToken(gw, { ...input, hidden: true }, f), (e: unknown) => e instanceof MintError && e.status === 403 && /Invisible/.test(e.message));
  assert.equal(called, false);
  // sign mode still makes the hidden grant
  const m = await mintToken(sign, { ...input, hidden: true });
  assert.equal(readClaims(m.token)?.video?.canPublish, false);
});

test("the panel's Monitor goes in as a listen-only participant where hiding is impossible; a ghost account still does not", async () => {
  const seen: { url?: string; body?: any } = {};
  const m = await mintToken(gw, { ...input, hidden: true, listenerIfNoHiding: true }, fakeFetch(answer(claimsFor("room-1", "user-1", false)), 200, seen));
  assert.equal(seen.body.mainData.role, "audience");
  assert.equal(readClaims(m.token)?.video?.canPublish, false);
  // it can never be turned into a speaker: refused before the vendor is called, and a publisher token that comes back is refused too
  let called = false;
  const f = (async () => { called = true; return { ok: true, json: async () => ({}) }; }) as unknown as typeof fetch;
  await assert.rejects(mintToken(gw, { ...input, canPublish: true, hidden: true, listenerIfNoHiding: true }, f), (e: unknown) => e instanceof MintError && e.status === 403);
  await assert.rejects(mintToken(gw, { ...input, hidden: true, listenerIfNoHiding: false }, f), (e: unknown) => e instanceof MintError && e.status === 403);
  assert.equal(called, false);
  await assert.rejects(mintToken(gw, { ...input, hidden: true, listenerIfNoHiding: true }, fakeFetch(answer(claimsFor("room-1", "user-1", true)))), (e: unknown) => e instanceof MintError && e.status === 502);
});

test("the token is checked: a wrong room, a wrong identity, or publish rights nobody asked for are refused", async () => {
  const bad = [
    answer(claimsFor("another-room", "user-1", false)),
    answer(claimsFor("room-1", "someone-else", false)),
    answer(claimsFor("room-1", "user-1", true)),   // a publisher token for a listener
    answer({ sub: "user-1", video: { room: "room-1", roomJoin: false, canPublish: false } }),
  ];
  for (const reply of bad) {
    await assert.rejects(mintToken(gw, input, fakeFetch(reply)), (e: unknown) => e instanceof MintError && e.status === 502 && /does not match/.test(e.message));
  }
  // a publisher token that comes back view-only is refused as well
  await assert.rejects(mintToken(gw, { ...input, canPublish: true }, fakeFetch(answer(claimsFor("room-1", "user-1", false)))), (e: unknown) => e instanceof MintError);
});

test("a gateway that fails, times out, says no, or sends garbage gives one plain sentence, never the App ID", async () => {
  const replies: Array<typeof fetch> = [
    fakeFetch({ success: false, message: "Invalid appId" }, 404),
    fakeFetch({ success: true }, 200),
    fakeFetch({ success: true, token: 7 }, 200),
    (async () => { throw new Error("network down"); }) as unknown as typeof fetch,
  ];
  for (const f of replies) {
    await assert.rejects(mintToken(gw, input, f), (e: unknown) => e instanceof MintError && e.status === 502 && !/APPID123/.test(e.message) && /did not give a token/.test(e.message));
  }
});

test("readClaims reads a LiveKit JWT and gives null for something that is not one", () => {
  assert.equal(readClaims(jwt({ sub: "x" }))?.sub, "x");
  assert.equal(readClaims("nope"), null);
  assert.equal(readClaims(""), null);
});
