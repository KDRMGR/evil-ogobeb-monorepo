/* Which LiveKit SERVER the lives on MS cloud run on (owner, 2026-12-05: Agora / LiveCore / Insanger, a three-way switch; Insanger hidden and off for now).
   The database decides (sabalive migration 20261205100000: live_streams.rtc_server, set when a live is made and never changed, and livekit_server_for_new()). Two true / false switches in
   app_config.feature_flags drive it, and the app only reads true / false flags, so both are booleans:
     insanger_allowed        the UNLOCK. Absent or false = Insanger is hidden: the panel shows nothing about it and the database can never choose it. Turned on by hand, on purpose, after the
                             vendor has given us proper credentials (sabalive docs/INSANGER_SERVER.md).
     insanger_for_new_lives  the choice. Shown in Release Settings only while the unlock is on. On = new MS cloud lives start on Insanger, off (default) = LiveCore. It only matters while
                             "MS cloud for new lives" (rtc_livekit_new_lives) is on: off sends new lives to Agora, as before.
   A live keeps the server it started on whatever these say. Pure rules here; the Release Settings page and the live list use them. */
export const INSANGER_UNLOCK = 'insanger_allowed'
export const INSANGER_CHOICE = 'insanger_for_new_lives'
export const SERVER_LABEL = { livecore: 'LiveCore', insanger: 'Insanger' }

const isObject = (flags) => !!flags && typeof flags === 'object'

/* is Insanger unlocked at all (shown in the panel, selectable)? */
export const insangerUnlocked = (flags) => isObject(flags) && flags[INSANGER_UNLOCK] === true

/* do new MS cloud lives go to Insanger? Only when unlocked AND chosen, exactly as the database decides. */
export const insangerChosen = (flags) => insangerUnlocked(flags) && flags[INSANGER_CHOICE] === true

/* 2026-12-06 (owner: "take LiveCore out of the picture", sabalive migration 20261206120000): a new MS cloud live is ALWAYS on Insanger; the two flags above are no longer read by the database */
export const serverForNewLives = () => 'insanger'

/* the words for the page: where do the lives people start from now on go? */
export function newLivesWords(flags) {
  const msCloudOn = isObject(flags) && flags.rtc_livekit_new_lives === true
  if (!msCloudOn) return 'New lives start on Agora.'
  return `New lives start on MS cloud (${SERVER_LABEL[serverForNewLives()]}).`
}

/* a live's server for display: only a live that is really on Insanger says so; everything else (NULL, LiveCore, Agora) is the plain default and shows nothing */
export const serverBadge = (server) => (server === 'insanger' ? SERVER_LABEL.insanger : '')

/* the Stream Test's name for the MS cloud side: says which server it measured */
export const mscLabel = (server) => `MS cloud (${SERVER_LABEL[server === 'insanger' ? 'insanger' : 'livecore']})`

/* The Live Monitor watches without being seen. On LiveCore and Agora the watcher is hidden on the media server as well. Insanger has no hidden-viewer option, so (owner, 2026-12-08: "the monitor option
   is not working") the panel's Monitor goes in there as a listen-only participant: nothing in the app shows it (viewer list, count, chat and seats come from the database, which the panel never writes),
   but the media server sees a participant, and bills it as one monthly active user per staff account. The app's token function does this for Master / Super Admin only. */
export const hiddenOnServer = (room) => room?.server !== 'insanger'
export const watchBadge = (room) => (hiddenOnServer(room) ? 'Ghost view · invisible' : 'View only · not shown in the app')
