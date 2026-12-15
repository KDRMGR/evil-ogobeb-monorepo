// THE ONE PLACE that depends on Insanger's "this room is over" specification, which we do not have yet: their public docs and the dashboard describe only the token call (looked on
// 2026-12-07). We asked for: address, method, authentication, body, answer, whether it is per room name, safe to repeat, and whether it disconnects people / stops billing.
// Until it is written this returns null, so nothing is sent and the queued row says why. Do not guess it: this runs against their live service.
//
// When it arrives: return { url: config.endUrl, init: { method, headers, body } } for `room` (the same string we pass as roomName when asking for a token: a live's id, or
// "pk-<battle id>"), add a test in deliver.test.ts, set the INSANGER_END_URL secret, deploy, then turn app_config.feature_flags.insanger_room_closures on with a migration.
import type { BuildRequest } from "./deliver.ts";

export const buildEndRequest: BuildRequest = (_room, _config) => null;
