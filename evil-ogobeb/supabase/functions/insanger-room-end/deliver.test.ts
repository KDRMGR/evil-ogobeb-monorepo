import test from "node:test";
import assert from "node:assert/strict";
import { type BuildRequest, type ClosureRow, type ClosureStore, deliverClosure } from "./deliver.ts";
import { buildEndRequest } from "./vendor.ts";

const env = (values: Record<string, string>) => (key: string) => values[key];
const configured = env({ INSANGER_END_URL: "https://vendor.example/end", INSANGER_APP_ID: "APPID123" });

// a stand-in for the vendor's call, only so the rules around it can be tested; the real one is vendor.ts
const fake: BuildRequest = (room, config) => ({ url: config.endUrl, init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ room }) } });

function memory(row: ClosureRow | null) {
  const log = { sent: [] as number[], failed: [] as string[] };
  const store: ClosureStore = {
    read: async () => row,
    markSent: async (id) => void log.sent.push(id),
    markFailed: async (_id, error) => void log.failed.push(error),
  };
  return { store, log };
}
const reply = (status: number, body?: unknown, seen?: { url?: string; body?: string }) =>
  (async (url: string, init: { body: string }) => {
    if (seen) { seen.url = url; seen.body = init.body; }
    return { ok: status >= 200 && status < 300, status, json: async () => { if (body === undefined) throw new Error("no json"); return body; } };
  }) as unknown as typeof fetch;
const never = (async () => { throw new Error("must not be called"); }) as unknown as typeof fetch;
const waiting: ClosureRow = { room: "room-1", sent_at: null };

test("a waiting room is sent to the vendor and marked sent", async () => {
  const { store, log } = memory(waiting);
  const seen: { url?: string; body?: string } = {};
  assert.equal(await deliverClosure(7, store, configured, fake, reply(200, { success: true }, seen)), "sent");
  assert.equal(seen.url, "https://vendor.example/end");
  assert.equal(seen.body, JSON.stringify({ room: "room-1" }));
  assert.deepEqual(log, { sent: [7], failed: [] });
});

test("a 200 with no JSON body counts as sent", async () => {
  const { store, log } = memory(waiting);
  assert.equal(await deliverClosure(7, store, configured, fake, reply(204)), "sent");
  assert.deepEqual(log.sent, [7]);
});

test("an error status, success: false and a network failure are kept for the retry, in plain words", async () => {
  const down = (async () => { throw new Error("ECONNRESET https://vendor.example APPID123"); }) as unknown as typeof fetch;
  for (const [fetchFn, message] of [
    [reply(503), "the vendor answered 503"],
    [reply(200, { success: false, error: "APPID123 unknown" }), "the vendor answered success: false"],
    [down, "the vendor could not be reached"],
  ] as const) {
    const { store, log } = memory(waiting);
    assert.equal(await deliverClosure(7, store, configured, fake, fetchFn), "failed");
    assert.deepEqual(log, { sent: [], failed: [message] });
    assert.ok(!log.failed[0].includes("APPID123"));
  }
});

test("an unknown row or one already sent calls nobody", async () => {
  const gone = memory(null);
  assert.equal(await deliverClosure(7, gone.store, configured, fake, never), "unknown");
  const done = memory({ room: "room-1", sent_at: "2026-12-07T00:00:00Z" });
  assert.equal(await deliverClosure(7, done.store, configured, fake, never), "already_sent");
  assert.deepEqual([gone.log, done.log], [{ sent: [], failed: [] }, { sent: [], failed: [] }]);
});

test("without the address or the App ID nothing is called and the row says why", async () => {
  for (const values of [{}, { INSANGER_APP_ID: "APPID123" }, { INSANGER_END_URL: "https://vendor.example/end" }]) {
    const { store, log } = memory(waiting);
    assert.equal(await deliverClosure(7, store, env(values), fake, never), "not_configured");
    assert.equal(log.sent.length, 0);
    assert.match(log.failed[0], /^not configured/);
  }
});

test("until the vendor's call is written, even a configured server sends nothing", async () => {
  const { store, log } = memory(waiting);
  assert.equal(await deliverClosure(7, store, configured, buildEndRequest, never), "not_configured");
  assert.deepEqual(log, { sent: [], failed: ["not configured: the vendor's call is not written yet"] });
});
