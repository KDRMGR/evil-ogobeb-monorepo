import { supabase } from '../supabase.js'

/* Tokens for the Stream Test's throw-away room "probe-<id>". Both are minted by the SAME Edge Functions the app uses (agora-token, livekit-token), so the test goes through
   the same door a live does. Staff only: livekit-token refuses a probe room to anyone else; agora-token has always handed a token for a channel that is not a live. */

async function invoke(fn, body) {
  const { data, error } = await supabase.functions.invoke(fn, { body })
  if (error) {
    let msg = error.message
    try { msg = (await error.context?.json())?.error || msg } catch { /* keep msg */ }
    throw new Error(`${fn}: ${msg}`)
  }
  return data
}

/* A fresh, unguessable room name that passes livekit-token's rule (probe- then 4 to 40 of a-z 0-9 dash). */
export function newProbeRoom() {
  const rnd = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/[^a-z0-9]/gi, '').toLowerCase()
  return `probe-${rnd.slice(0, 24)}`
}

export async function fetchAgoraTokens(room) {
  // uid 0 in the token: the SDK gives each client its own uid, so one token is as good as two; the receiver still asks for a view-only one
  const [tx, rx] = await Promise.all([
    invoke('agora-token', { channelName: room, role: 'publisher' }),
    invoke('agora-token', { channelName: room, role: 'subscriber' }),
  ])
  return { sender: { appId: tx.appId, token: tx.token }, receiver: { appId: rx.appId, token: rx.token } }
}

/* `server` ('livecore' | 'insanger') says which MS cloud server to test: livekit-token honours it only in a staff probe room (2026-12-05). Left out = LiveCore, as before. */
export async function fetchLivekitTokens(room, server) {
  // two identities in one room: the function adds "~tx" / "~rx" to the account id in a probe room (livekit-token, probe.ts)
  const extra = server ? { server } : {}
  const [tx, rx] = await Promise.all([
    invoke('livekit-token', { channelName: room, role: 'publisher', identitySuffix: 'tx', ...extra }),
    invoke('livekit-token', { channelName: room, role: 'subscriber', identitySuffix: 'rx', ...extra }),
  ])
  if (!String(tx.identity || '').endsWith('~tx') || !String(rx.identity || '').endsWith('~rx')) {
    throw new Error('livekit-token on this project does not know probe rooms yet (it needs the updated function)')
  }
  // asked for a server and got another one: the function on this project does not know that server yet, so the numbers would describe the wrong one
  if (server && (tx.server !== server || rx.server !== server)) {
    throw new Error(`livekit-token answered from ${tx.server || 'an unknown server'} when ${server} was asked for (the function needs the update, or ${server} is not configured)`)
  }
  return { sender: { url: tx.url, token: tx.token }, receiver: { url: rx.url, token: rx.token } }
}
