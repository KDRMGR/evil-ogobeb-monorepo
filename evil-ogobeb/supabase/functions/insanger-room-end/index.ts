// Tells Insanger that a room is over (their tokens stay valid until we do). Called ONLY by the database (send_room_closure, migration 20261207100000) through pg_net, never by a phone
// or the panel, so it is deployed with --no-verify-jwt and checks the same X-Internal-Secret as send-push.
//
// Request body: { "id": number }  (a row of rtc_room_closures)   Response: { "outcome": "sent" | "already_sent" | "unknown" | "not_configured" | "failed" }
//
// Secrets: PUSH_INTERNAL_SECRET (already set for send-push), INSANGER_APP_ID (already set for the tokens), INSANGER_END_URL (new: set it when the vendor gives us the call).
//
//   supabase functions deploy insanger-room-end --no-verify-jwt

import { createClient } from "npm:@supabase/supabase-js@2";
import { type ClosureStore, deliverClosure } from "./deliver.ts";
import { buildEndRequest } from "./vendor.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const PUSH_INTERNAL_SECRET = Deno.env.get("PUSH_INTERNAL_SECRET") ?? "";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!PUSH_INTERNAL_SECRET || req.headers.get("X-Internal-Secret") !== PUSH_INTERNAL_SECRET) return json({ error: "Not allowed" }, 401);

  let id: unknown;
  try {
    id = (await req.json())?.id;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (typeof id !== "number" || !Number.isInteger(id)) return json({ error: "id is required" }, 400);

  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const store: ClosureStore = {
    async read(rowId) {
      const { data, error } = await db.from("rtc_room_closures").select("room, sent_at").eq("id", rowId).maybeSingle();
      if (error) throw new Error("could not read the queue");
      return data;
    },
    async markSent(rowId) {
      await db.from("rtc_room_closures").update({ sent_at: new Date().toISOString(), last_error: null }).eq("id", rowId);
    },
    async markFailed(rowId, message) {
      await db.from("rtc_room_closures").update({ last_error: message }).eq("id", rowId);
    },
  };

  const outcome = await deliverClosure(id, store, (key) => Deno.env.get(key), buildEndRequest);
  return json({ outcome });
});
