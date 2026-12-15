// Takes one row of rtc_room_closures and tells the vendor that its room is over. Pure rules with the database and fetch handed in, so Node's test runner can check them
// without Deno. What the vendor's call looks like is NOT decided here: that is vendor.ts. See docs/INSANGER_SERVER.md.

export type VendorConfig = { endUrl: string; appId: string };
export type VendorRequest = { url: string; init: { method: string; headers: Record<string, string>; body?: string } };
/** The vendor's call for one room, or null while we do not know what it looks like. */
export type BuildRequest = (room: string, config: VendorConfig) => VendorRequest | null;

export type ClosureRow = { room: string; sent_at: string | null };
export type ClosureStore = {
  read(id: number): Promise<ClosureRow | null>;
  markSent(id: number): Promise<void>;
  markFailed(id: number, error: string): Promise<void>;
};

export type Outcome = "sent" | "already_sent" | "unknown" | "not_configured" | "failed";

export const VENDOR_TIMEOUT_MS = 8000;

/** The errors written on the row are plain sentences: never the App ID, the address or anything the vendor answered. */
export async function deliverClosure(
  id: number,
  store: ClosureStore,
  env: (key: string) => string | undefined,
  build: BuildRequest,
  fetchFn: typeof fetch = fetch,
): Promise<Outcome> {
  const row = await store.read(id);
  if (!row) return "unknown";
  if (row.sent_at) return "already_sent";

  const endUrl = (env("INSANGER_END_URL") ?? "").trim();
  const appId = (env("INSANGER_APP_ID") ?? "").trim();
  if (!endUrl || !appId) {
    await store.markFailed(id, "not configured: INSANGER_END_URL and INSANGER_APP_ID are needed");
    return "not_configured";
  }
  const request = build(row.room, { endUrl, appId });
  if (!request) {
    await store.markFailed(id, "not configured: the vendor's call is not written yet");
    return "not_configured";
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), VENDOR_TIMEOUT_MS);
  try {
    const res = await fetchFn(request.url, { ...request.init, signal: ctrl.signal });
    if (!res.ok) {
      await store.markFailed(id, `the vendor answered ${res.status}`);
      return "failed";
    }
    // a 200 that says success: false (the shape of their token answers) is a refusal; an empty or non-JSON 200 is a yes
    const answer = await res.json().catch(() => null);
    if (answer && answer.success === false) {
      await store.markFailed(id, "the vendor answered success: false");
      return "failed";
    }
  } catch {
    await store.markFailed(id, "the vendor could not be reached");
    return "failed";
  } finally {
    clearTimeout(timer);
  }
  await store.markSent(id);
  return "sent";
}
