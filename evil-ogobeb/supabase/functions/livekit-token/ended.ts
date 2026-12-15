// No new token for an Insanger room that is already over. We tell the vendor when a room ends (their tokens stay valid until then, see insanger-room-end); asking their gateway for a
// fresh token afterwards would undo that. Insanger only: Agora and LiveCore rooms behave exactly as before. A status that could not be read never refuses anybody.
import type { RoomKind, ServerName } from "./servers.ts";

export const ROOM_OVER_MESSAGE = "This live has ended";

export function roomIsOver(input: { server: ServerName; kind: RoomKind; streamStatus?: unknown; battleStatus?: unknown }): boolean {
  if (input.server !== "insanger") return false;
  if (input.kind === "stream") return input.streamStatus === "ended";
  if (input.kind === "pk") return input.battleStatus === "finished" || input.battleStatus === "cancelled";
  return false;
}
