import test from "node:test";
import assert from "node:assert/strict";
import { roomIsOver } from "./ended.ts";

test("an ended Insanger live and a finished or cancelled arena get no new token", () => {
  assert.equal(roomIsOver({ server: "insanger", kind: "stream", streamStatus: "ended" }), true);
  assert.equal(roomIsOver({ server: "insanger", kind: "pk", battleStatus: "finished" }), true);
  assert.equal(roomIsOver({ server: "insanger", kind: "pk", battleStatus: "cancelled" }), true);
});

test("a running room, or one whose status could not be read, is not refused", () => {
  assert.equal(roomIsOver({ server: "insanger", kind: "stream", streamStatus: "live" }), false);
  assert.equal(roomIsOver({ server: "insanger", kind: "stream" }), false);
  for (const battleStatus of ["invited", "accepted", "countdown", "live", undefined]) {
    assert.equal(roomIsOver({ server: "insanger", kind: "pk", battleStatus }), false);
  }
});

test("a battle is judged by the battle, not by its first live: only the arena's own end closes it", () => {
  assert.equal(roomIsOver({ server: "insanger", kind: "pk", battleStatus: "live", streamStatus: "ended" }), false);
});

test("LiveCore rooms, calls and probe rooms are untouched", () => {
  assert.equal(roomIsOver({ server: "livecore", kind: "stream", streamStatus: "ended" }), false);
  assert.equal(roomIsOver({ server: "livecore", kind: "pk", battleStatus: "finished" }), false);
  assert.equal(roomIsOver({ server: "insanger", kind: "probe", streamStatus: "ended" }), false);
  assert.equal(roomIsOver({ server: "insanger", kind: "call", streamStatus: "ended" }), false);
});
