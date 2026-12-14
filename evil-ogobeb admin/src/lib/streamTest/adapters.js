/* One adapter per provider, both with the same two doors:
     connectSender({ room, tokens, preset, videoTrack, audioTrack })  -> { stats(), close() }   the "host": joins and sends the synthetic picture and beeps
     connectReceiver({ room, tokens, onVideoTrack, onAudioTrack })    -> { stats(), close() }   the "viewer": joins and hands over what arrives
   stats() answers the normalised numbers the runner samples once a second:
     sender   { rttMs, jitterMs, sendKbps }
     receiver { recvKbps, recvFps, lossPct, jitterMs, freezeCount, rttMs, sdkDelayMs }
   The web SDKs are loaded only when a test starts (they are big). Provider-specific numbers (Agora's own end-to-end delay) go in sdkDelayMs; everything else comes from the
   browser's WebRTC statistics through the same reader for both (statsReport.js), so the two are measured with one yardstick. */
import { readSenderReport, readReceiverReport, kbps, lossPct } from './statsReport.js'

const ms = () => performance.now()

/* ---------------------------------------------------------------- Agora */
export const agoraAdapter = {
  id: 'agora',
  label: 'Agora',
  async connectSender({ room, tokens, preset, videoTrack, audioTrack }) {
    const AgoraRTC = (await import('agora-rtc-sdk-ng')).default
    AgoraRTC.setLogLevel(3)
    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' })   // the same mode and codec the app and the panel's Live Monitor use
    await client.setClientRole('host')
    await client.join(tokens.appId, room, tokens.token, null)
    const v = AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: videoTrack, frameRate: preset.fps, bitrateMax: preset.kbps, bitrateMin: Math.round(preset.kbps / 3) })
    const a = audioTrack ? AgoraRTC.createCustomAudioTrack({ mediaStreamTrack: audioTrack }) : null
    await client.publish(a ? [a, v] : [v])
    return {
      async stats() {
        const lv = client.getLocalVideoStats?.() || {}
        const rtc = client.getRTCStats?.() || {}
        const rtt = Number.isFinite(lv.sendRttMs) && lv.sendRttMs > 0 ? lv.sendRttMs : (rtc.RTT > 0 ? rtc.RTT : null)
        return { rttMs: rtt, jitterMs: Number.isFinite(lv.sendJitterMs) ? lv.sendJitterMs : null, sendKbps: Number.isFinite(lv.sendBitrate) ? lv.sendBitrate / 1000 : null }
      },
      async close() {
        try { v.close(); a?.close() } catch { /* closed */ }
        try { await client.leave() } catch { /* left */ }
      },
    }
  },

  async connectReceiver({ room, tokens, onVideoTrack, onAudioTrack }) {
    const AgoraRTC = (await import('agora-rtc-sdk-ng')).default
    AgoraRTC.setLogLevel(3)
    const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' })
    await client.setClientRole('audience')
    let remoteUid = null
    client.on('user-published', async (user, mediaType) => {
      try {
        await client.subscribe(user, mediaType)
        remoteUid = user.uid
        // the incoming track is taken as it is and NOT played: the page only looks at it
        if (mediaType === 'video' && user.videoTrack) onVideoTrack(user.videoTrack.getMediaStreamTrack())
        if (mediaType === 'audio' && user.audioTrack) onAudioTrack(user.audioTrack.getMediaStreamTrack())
      } catch { /* a track that could not be taken: that part of the test stays blank */ }
    })
    await client.join(tokens.appId, room, tokens.token, null)
    return {
      async stats() {
        const all = client.getRemoteVideoStats?.() || {}
        const r = all[remoteUid] || Object.values(all)[0] || {}
        const rtc = client.getRTCStats?.() || {}
        const got = r.receivePackets, lost = r.receivePacketsLost
        return {
          recvKbps: Number.isFinite(r.receiveBitrate) ? r.receiveBitrate / 1000 : null,
          recvFps: Number.isFinite(r.receiveFrameRate) ? r.receiveFrameRate : (Number.isFinite(r.renderFrameRate) ? r.renderFrameRate : null),
          lossPct: lossPct(got, lost),
          jitterMs: null,
          freezeCount: null,
          rttMs: rtc.RTT > 0 ? rtc.RTT : null,
          sdkDelayMs: Number.isFinite(r.end2EndDelay) && r.end2EndDelay > 0 ? r.end2EndDelay : null,
        }
      },
      async close() { try { await client.leave() } catch { /* left */ } },
    }
  },
}

/* ---------------------------------------------------------------- MS cloud (LiveKit, hosted by LiveCore)
   singlePeerConnection: false = the older "/rtc" signalling path, the one the phone app's SDK (livekit_client 2.13) uses and the only one LiveCore's server answers (the newest web
   SDK tries "/rtc/v1", gets a 404, and its fallback is then blocked by the browser's cross-origin rules: "could not establish signal connection: Failed to fetch"). */
export const livekitAdapter = {
  id: 'livekit',
  label: 'MS cloud',
  async connectSender({ room: roomName, tokens, preset, videoTrack, audioTrack }) {
    const lk = await import('livekit-client')
    const room = new lk.Room({ adaptiveStream: false, dynacast: false, singlePeerConnection: false })
    await room.connect(tokens.url, tokens.token)
    const pubV = await room.localParticipant.publishTrack(videoTrack, {
      source: lk.Track.Source.Camera, name: 'probe-video', simulcast: false, videoCodec: 'vp8',
      videoEncoding: { maxBitrate: preset.kbps * 1000, maxFramerate: preset.fps },
    })
    if (audioTrack) await room.localParticipant.publishTrack(audioTrack, { source: lk.Track.Source.Microphone, name: 'probe-audio' })
    let prev = null
    return {
      async stats() {
        const rep = await pubV.track?.getRTCStatsReport?.()
        const cur = readSenderReport(rep)
        const t = ms()
        const sendKbps = prev ? kbps(prev.bytes, cur.bytesSent, t - prev.t) : null
        prev = { bytes: cur.bytesSent, t }
        return { rttMs: cur.rttMs, jitterMs: cur.jitterMs, sendKbps }
      },
      async close() { try { await room.disconnect() } catch { /* gone */ } },
    }
  },

  async connectReceiver({ room: roomName, tokens, onVideoTrack, onAudioTrack }) {
    const lk = await import('livekit-client')
    const room = new lk.Room({ adaptiveStream: false, dynacast: false, singlePeerConnection: false })
    let videoTrack = null
    room.on(lk.RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === lk.Track.Kind.Video) { videoTrack = track; onVideoTrack(track.mediaStreamTrack) }
      else if (track.kind === lk.Track.Kind.Audio) onAudioTrack(track.mediaStreamTrack)
    })
    await room.connect(tokens.url, tokens.token)
    let prev = null
    return {
      async stats() {
        if (!videoTrack) return { recvKbps: null, recvFps: null, lossPct: null, jitterMs: null, freezeCount: null, rttMs: null, sdkDelayMs: null }
        const cur = readReceiverReport(await videoTrack.getRTCStatsReport())
        const t = ms()
        const recvKbps = prev ? kbps(prev.bytes, cur.bytesReceived, t - prev.t) : null
        prev = { bytes: cur.bytesReceived, t }
        return { recvKbps, recvFps: cur.fps, lossPct: lossPct(cur.packetsReceived, cur.packetsLost), jitterMs: cur.jitterMs, freezeCount: cur.freezeCount, rttMs: cur.rttMs, sdkDelayMs: null }
      },
      async close() { try { await room.disconnect() } catch { /* gone */ } },
    }
  },
}

export const ADAPTERS = { agora: agoraAdapter, livekit: livekitAdapter }
