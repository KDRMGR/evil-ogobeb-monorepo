import { useState } from 'react'
import { PageHeader, Card, Button, ConfirmDialog, useToast } from '../../components/ui.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useSettings, BRAND_PRESETS, DEFAULT_SETTINGS } from '../../config/settings.jsx'
import { AsyncView } from '../_templates.jsx'
import { useAsyncData } from '../../lib/useAsync.js'
import { getAppConfig, updateAppConfig } from '../../lib/appConfig.js'
import Icon from '../../components/Icon.jsx'
import { appPalette, TONES, TONE_LABELS, DEFAULT_TONE, parseTone } from '../../lib/appPalette.js'
import { getLiveWarnings, saveLiveWarnings } from '../../lib/liveWarningApi.js'
import { DEFAULT_WARNINGS, LIVE_WARNING_MAX, shownText } from '../../lib/liveWarning.js'

/* What the app will look like with the colours typed above: the same derivation the app uses. */
function BrandingPreview({ brand, accent, tone }) {
  const p = appPalette(brand || '#7c3aed', accent || '#F5279B', tone)
  if (!p) return <span className="hint">Enter colours like #7c3aed to see a preview.</span>
  const chip = (label, bg, fg = '#f6f3ff') => (
    <div key={label} style={{ flex: '1 1 0', minWidth: 64, padding: '10px 6px', borderRadius: 8, background: bg, color: fg, fontSize: 11, textAlign: 'center' }}>{label}</div>
  )
  return (
    <div style={{ marginTop: 8, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--border, #0002)', background: p.bg }}>
      <div style={{ display: 'flex', gap: 6, padding: 8 }}>
        {chip('Background', p.bg)}
        {chip('Panels', p.surface)}
        {chip('Cards', p.card)}
        {chip('Lines', p.stroke)}
      </div>
      <div style={{ display: 'flex', gap: 6, padding: '0 8px 8px' }}>
        <div style={{ flex: 2, padding: '10px 6px', borderRadius: 8, textAlign: 'center', fontSize: 12, fontWeight: 600, color: '#fff',
          background: `linear-gradient(90deg, ${p.primaryBright}, ${p.primaryDeep})` }}>Buttons</div>
        <div style={{ flex: 1, padding: '10px 6px', borderRadius: 8, textAlign: 'center', fontSize: 12, fontWeight: 600, color: '#fff', background: p.accent }}>Accent</div>
      </div>
    </div>
  )
}

/* ---- Platform section: real, persisted to public.app_config ---- */
const PLATFORM_FIELDS = [
  { key: 'coin_to_inr_rate', label: 'Coin conversion (₹ per coin)', step: '0.01' },
  { key: 'diamond_to_inr_rate', label: 'Diamond → ₹ rate', step: '0.01' },
  { key: 'min_recharge_inr', label: 'Min recharge (₹)', step: '1' },
  { key: 'min_withdrawal_inr', label: 'Min withdrawal (₹)', step: '1' },
  { key: 'min_withdrawal_diamonds', label: 'Min withdrawal (diamonds)', step: '1' },
  { key: 'platform_fee_percent', label: 'Platform fee on recharge (%)', step: '0.1' },
  { key: 'gst_percent', label: 'GST / tax (%)', step: '0.1' },
]

function PlatformSection() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsyncData(getAppConfig)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const v = form || data || {}
  const set = (k, val) => setForm({ ...(form || data), [k]: val })

  const save = async () => {
    setBusy(true)
    try {
      const patch = {}
      for (const f of PLATFORM_FIELDS) patch[f.key] = v[f.key]
      patch.maintenance_mode = !!v.maintenance_mode
      patch.allow_registrations = !!v.allow_registrations
      patch.brand_color = v.brand_color || '#7c3aed'
      patch.accent_color = v.accent_color || '#F5279B'
      patch.font_family = v.font_family || 'Poppins'
      // the tone is only sent when this database has the column (sabalive migration 20261031110000), so saving works before it is applied
      if ('brand_tone' in (data || {})) patch.brand_tone = parseTone(v.brand_tone)
      await updateAppConfig(patch)
      toast('Platform settings saved')
      setForm(null)
      reload()
    } catch (e) {
      toast(e.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AsyncView loading={loading} error={error} reload={reload}>
      <div className="form-grid">
        {PLATFORM_FIELDS.map((f) => (
          <div className="field" key={f.key}>
            <label>{f.label}</label>
            <input className="input" type="number" step={f.step}
              value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
          </div>
        ))}
        <div className="field full">
          <h4 style={{ margin: '10px 0 0', fontSize: 13.5 }}>Site / Branding: the look of the app</h4>
          <span className="hint">
            Colours and font here recolour the consumer app on every phone (and the website): the brand colour, the accent and the
            backgrounds, which are the brand colour's hue at the brightness of the Background tone below (no longer black unless you pick Deep).
            Running apps pick a change up within a minute, or when they are next opened. The default violet + pink keeps the app's original
            violet and pink.
          </span>
          <BrandingPreview brand={v.brand_color} accent={v.accent_color} tone={v.brand_tone} />
        </div>
        <div className="field">
          <label>Brand colour (shared / consumer app)</label>
          <div className="hstack" style={{ gap: 10 }}>
            <input type="color" className="color-input" value={v.brand_color || '#7c3aed'} onChange={(e) => set('brand_color', e.target.value)} />
            <input className="input" style={{ width: 130 }} value={v.brand_color || ''} onChange={(e) => set('brand_color', e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label>Accent colour (shared / consumer app)</label>
          <div className="hstack" style={{ gap: 10 }}>
            <input type="color" className="color-input" value={v.accent_color || '#F5279B'} onChange={(e) => set('accent_color', e.target.value)} />
            <input className="input" style={{ width: 130 }} value={v.accent_color || ''} onChange={(e) => set('accent_color', e.target.value)} />
          </div>
        </div>
        {'brand_tone' in (data || {}) && (
          <div className="field">
            <label>Background tone (consumer app)</label>
            <select className="select" value={parseTone(v.brand_tone)} onChange={(e) => set('brand_tone', e.target.value)}>
              {TONES.map((t) => <option key={t} value={t}>{TONE_LABELS[t]}</option>)}
            </select>
            <span className="hint">
              How much colour the backgrounds carry. Deep is the old almost-black look, Rich (default) is clearly coloured, Soft is the lightest
              the app's light text can sit on. The preview above shows it. A new app version is needed to show a tone; apps already on phones keep the old look.
            </span>
          </div>
        )}
        <div className="field">
          <label>Font family (shared / consumer app)</label>
          <input className="input" value={v.font_family || ''} onChange={(e) => set('font_family', e.target.value)} placeholder="Poppins" />
          <span className="hint">
            Must be a valid <a href="https://fonts.google.com" target="_blank" rel="noopener noreferrer">Google Fonts</a> family name (e.g. "Poppins", "Inter", "Manrope") — the app fetches it live. A name that doesn't exist on fonts.google.com is ignored and the app keeps Poppins; it never breaks the app.
          </span>
        </div>
        <div className="full" style={{ marginTop: 4 }}>
          <div className="toggle-row">
            <div><div className="t-title">Maintenance mode</div><div className="t-desc">Consumer app shows a maintenance screen (admins exempt)</div></div>
            <label className="toggle">
              <input type="checkbox" checked={!!v.maintenance_mode} onChange={(e) => set('maintenance_mode', e.target.checked)} />
              <span className="track" /><span className="thumb" />
            </label>
          </div>
          <div className="toggle-row">
            <div><div className="t-title">Allow new registrations</div><div className="t-desc">Users can create accounts from the app</div></div>
            <label className="toggle">
              <input type="checkbox" checked={!!v.allow_registrations} onChange={(e) => set('allow_registrations', e.target.checked)} />
              <span className="track" /><span className="thumb" />
            </label>
          </div>
        </div>
        <div className="full hstack" style={{ justifyContent: 'flex-end', gap: 10 }}>
          {form && <Button onClick={() => setForm(null)}>Discard</Button>}
          <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy || !form} onClick={save}>
            {busy ? 'Saving…' : 'Save platform settings'}
          </Button>
        </div>
        {v.updated_at && <div className="full muted" style={{ fontSize: 11 }}>Last updated {new Date(v.updated_at).toLocaleString()}</div>}
      </div>
    </AsyncView>
  )
}

/* ---- Live welcome: the warnings every new arrival sees in their own chat (one for video lives and video PK, one for audio lives and audio PK) ---- */
const WELCOME_KINDS = [
  { kind: 'video', title: 'Video lives and video PK', placeholder: DEFAULT_WARNINGS.video, backdrop: 'linear-gradient(180deg, #33104f, #0b1636)' },
  { kind: 'audio', title: 'Audio lives and audio PK', placeholder: DEFAULT_WARNINGS.audio, backdrop: 'linear-gradient(180deg, #2a1650, #0f0b24)' },
]

function LiveWelcomeSection() {
  const toast = useToast()
  const { data, loading, error, reload } = useAsyncData(getLiveWarnings)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const v = form || data?.value || { video: { enabled: true, text: '' }, audio: { enabled: true, text: '' } }
  const set = (kind, k, val) => setForm({ ...v, [kind]: { ...v[kind], [k]: val } })
  const chars = (kind) => (v[kind].text || '').trim().length
  const tooLong = chars('video') > LIVE_WARNING_MAX || chars('audio') > LIVE_WARNING_MAX

  const save = async () => {
    setBusy(true)
    try {
      await saveLiveWarnings(v)
      toast('Live welcome saved. Running apps pick it up within a minute.')
      setForm(null)
      reload()
    } catch (e) {
      toast(e.message || 'Could not save')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AsyncView loading={loading} error={error} reload={reload}>
      {data?.available === false ? (
        <div className="muted">The live welcome is not installed on this project yet: it needs the small database update 20261020110000. Until then phones show the built-in warnings.</div>
      ) : (
        <>
          <span className="hint">
            When someone arrives in a live, their own chat opens with their "joined" line and, under it, a warning. Only that person sees it (nobody else's chat gets it at
            each join), and ghost accounts see nothing. Video lives and video PK battles have one message, audio lives and audio PK battles another, each with its own switch
            and text. Running apps pick a change up within a minute.
          </span>
          {WELCOME_KINDS.map(({ kind, title, placeholder, backdrop }) => (
            <div key={kind} style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border, #0002)' }}>
              <div className="t-title" style={{ marginBottom: 6 }}>{title}</div>
              <div className="toggle-row">
                <div><div className="t-title">Show this warning</div><div className="t-desc">Off: a new arrival's chat here starts empty, as before.</div></div>
                <label className="toggle">
                  <input type="checkbox" checked={!!v[kind].enabled} onChange={(e) => set(kind, 'enabled', e.target.checked)} />
                  <span className="track" /><span className="thumb" />
                </label>
              </div>
              <div className="field full" style={{ marginTop: 10 }}>
                <label>Text</label>
                <textarea className="input" rows={4} maxLength={LIVE_WARNING_MAX + 200} value={v[kind].text} onChange={(e) => set(kind, 'text', e.target.value)} placeholder={placeholder} />
                <span className="hint" style={chars(kind) > LIVE_WARNING_MAX ? { color: 'var(--danger, #e5484d)' } : undefined}>
                  {chars(kind)} / {LIVE_WARNING_MAX} characters. Leave it empty to use the built-in text, which the app shows in the player's own language (Hindi, Arabic, Bangla, Nepali, Urdu, Filipino,
                  Portuguese and English). A text you write here is shown exactly as you wrote it, to everyone: it is not translated.
                </span>
              </div>
              <div className="field full">
                <label>Preview: what a new arrival's chat looks like</label>
                <div style={{ maxWidth: 360, padding: 12, borderRadius: 12, background: backdrop, opacity: v[kind].enabled ? 1 : 0.45 }}>
                  <div style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 14, marginBottom: 6, background: 'rgba(0,0,0,.42)', border: '1px solid #c78bff99', color: '#fff', fontSize: 12, fontWeight: 800 }}>Xyz ⭐ joined</div>
                  <div style={{ padding: '8px 12px', borderRadius: 14, background: 'rgba(0,0,0,.38)', border: '1px solid #ffc93c59', color: '#ffc93c', fontSize: 11.5, lineHeight: 1.35, fontWeight: 600 }}>{shownText(v[kind], kind)}</div>
                </div>
              </div>
            </div>
          ))}
          <div className="hstack" style={{ marginTop: 18 }}>
            <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy || !form || tooLong} onClick={save}>{busy ? 'Saving…' : 'Save both'}</Button>
            {form && <Button onClick={() => setForm(null)}>Discard</Button>}
            <Button onClick={() => setForm({ video: { enabled: true, text: '' }, audio: { enabled: true, text: '' } })}>Use the built-in texts</Button>
          </div>
        </>
      )}
    </AsyncView>
  )
}

/* ---- Release controls: the minimum app version and server-side switches (Super Admin only) ---- */
const RELEASE_FLAGS = [
  { key: 'animated_frames', title: 'Animated avatar frames', desc: 'Off: every avatar frame shows as a still picture (saves battery and data)' },
  { key: 'speaking_waves', title: 'Speaking waves', desc: 'Off: no wave ring around whoever is talking in a live' },
  {
    key: 'pk_battles', def: false, title: 'PK Battles',
    desc: 'On: PK Battles are available (Go Live\'s PK tab and the host tools). Off by default: until it is on, PK says "coming soon" in the app. Takes effect when the app opens or returns to the foreground; a PK that is already running is not stopped. Needs an app build that has PK.',
  },
  {
    key: 'pk_layer', def: true, title: 'PK battle layer (new PK)',
    desc: 'On (default): PK runs inside a normal audio live: Go Live → PK opens an audio live with the PK invite, and Invite PK / Random PK in the host tools work. Off: Go Live → PK opens the old standalone PK screen instead (an emergency fallback, no release needed). Counts only while PK Battles is on.',
  },
  {
    key: 'pk_video', def: false, title: 'Video PK',
    desc: 'On: Video PK can be started, as well as audio PK. Counts only while PK Battles is on. Off by default until its Agora cost and reliability have been measured.',
  },
  {
    key: 'games_enabled', def: false, title: 'Games',
    desc: 'On: the Games tab shows the platform\'s games (Android) and the server accepts the game platform\'s calls. Off by default; turning it off stops all game bets and lookups at once. Limits and reports are on the Games page.',
  },
  {
    key: 'coin_seller_ios', def: false, title: 'Coin sellers on iOS',
    desc: 'Off (default): iPhones do not show the "Buy from Offline Seller" button, because Apple does not allow coins to be bought outside In-App Purchase (App Store review). On: iPhones show it too. Android always shows it. Takes effect on open phones within a moment.',
  },
  {
    key: 'sud_games_enabled', def: false, title: 'SUD games (party games)',
    desc: 'On: the SUD games chosen on the Games page (Ludo, Domino, UNO-style cards, ...) show in the app next to the Tulasi games and the server opens them. Needs Games to be on as well. Off by default; off hides them at once on open phones.',
  },
  {
    key: 'sud_coin_games_enabled', def: false, title: 'SUD coin games',
    desc: 'On: SUD games marked "stakes coins" (cards, betting) can be played and may move wallet coins, within the limits on the Games page. Needs SUD games to be on. Off by default: turn it on only after the same store and legal review the Tulasi games need.',
  },
  {
    key: 'leader_games_enabled', def: false, title: 'Leader games (third game company)',
    desc: 'On: the Leader games chosen on the Games page (Fruit Party, Teen Patti, Dragon Tiger, ...) show in the app next to the other games and the server opens them. Needs Games to be on as well. Off by default; off hides them at once on open phones and the server refuses a new launch. A build from the Google Play store shows "coming soon" instead of these games whatever this says (the phone APK builds open them), so you can leave this on for testers while Play users wait.',
  },
  {
    key: 'limit_staff_to_own_chain', def: false, title: 'Limit each admin to their own chain',
    desc: 'On: a Global, Country, Sub Admin or Agency account sees only the people assigned under it (its Country Admins, Sub Admins, agencies, hosts and applicants), the staff above it and the people its chain has sent coins to, in every list, count and report. Master and Super Admin still see everyone, and the app is not affected. Off (default): they see everyone, as before. Before turning it on, make sure every Country Admin is assigned to a Global Admin (Transfer Global): one that is not is seen by Master and Super Admin only. Takes effect on the next page load; turn it off to undo it at once.',
  },
  {
    key: 'rtc_livekit_new_lives', def: false, title: 'MS cloud for new lives',
    desc: 'On: the audio rooms and video lives people START from now on run on MS cloud (Insanger Cloud, the hosted LiveKit server) instead of Agora. LiveCore is no longer used. A live that is already running keeps the server it started on, and a PK battle host always gets Agora. Off: every new live uses Agora (also the emergency fallback if MS cloud ever has a problem). Turn it on ONLY after the livekit-token secrets are set on the project AND the minimum Android version code has been raised past every build that cannot join an MS cloud room (Play at 100% first), because an older app lists an MS cloud room and then cannot join it. Takes effect when the app opens or returns to the foreground.',
  },
  {
    key: 'play_update_check', def: true, title: 'Force Google Play updates',
    desc: 'On (default): when Google Play has a newer version of the app for a phone, the app (Android, installed from Play, a build that has this check) opens Google\'s update screen at once and stays locked until the phone has it. A staged rollout only reaches the phones Play is already offering the update to. Off: the app stops asking Play at its next open or return to the foreground. Use Off if an update ever traps people. The minimum version above is separate and still works either way.',
  },
  {
    key: 'screen_protection', def: false, title: 'Block screenshots and screen recording',
    desc: 'On: Android phones show a black picture instead of the app to screenshots, screen recorders, casting and the recent-apps list. iPhones cannot block screenshots, so this does nothing there. Off by default.',
  },
]

function ReleaseSection() {
  const toast = useToast()
  const { staffRole } = useAuth()
  const isSuper = staffRole?.role === 'super_admin'
  const { data, loading, error, reload } = useAsyncData(getAppConfig)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [problem, setProblem] = useState('')
  const v = form || data || {}
  const set = (k, val) => { setProblem(''); setForm({ ...(form || data), [k]: val }) }
  const flags = v.feature_flags && typeof v.feature_flags === 'object' ? v.feature_flags : {}
  // a switch nobody has touched yet is on, except the ones that say otherwise (`def: false`), which match the app's own default
  const flagOn = (k) => (typeof flags[k] === 'boolean' ? flags[k] : (RELEASE_FLAGS.find((f) => f.key === k)?.def ?? true))
  const columnsExist = !!data && 'min_android_version_code' in data
  const editable = isSuper && columnsExist
  const num = (x) => Math.max(0, Math.round(Number(x) || 0))
  const minA = num(v.min_android_version_code), latestA = num(v.latest_android_version_code)
  const minI = num(v.min_ios_build), latestI = num(v.latest_ios_build)
  const blocking = minA > 0 || minI > 0

  const check = () => {
    if (minA > 0 && latestA === 0) return 'Enter the latest released Android version code first: a minimum can never be above it.'
    if (minI > 0 && latestI === 0) return 'Enter the latest released iOS build first: a minimum can never be above it.'
    if (latestA > 0 && minA > latestA) return 'The Android minimum cannot be higher than the latest released version.'
    if (latestI > 0 && minI > latestI) return 'The iOS minimum cannot be higher than the latest released build.'
    return ''
  }

  const save = async () => {
    setBusy(true)
    try {
      await updateAppConfig({
        min_android_version_code: minA, latest_android_version_code: latestA,
        min_ios_build: minI, latest_ios_build: latestI,
        update_message: (v.update_message || '').trim(),
        android_store_url: (v.android_store_url || '').trim(),
        ios_store_url: (v.ios_store_url || '').trim(),
        feature_flags: flags,
      })
      toast('Release controls saved')
      setForm(null)
      setConfirming(false)
      reload()
    } catch (e) {
      setConfirming(false)
      setProblem(/min_version_check/.test(e.message || '')
        ? 'The minimum cannot be higher than the latest released version.'
        : (e.message || 'Could not save'))
    } finally {
      setBusy(false)
    }
  }

  const onSave = () => {
    const msg = check()
    if (msg) { setProblem(msg); return }
    // a minimum above 0 puts an "Update required" screen over every older build: ask first
    if (blocking && (minA !== num(data?.min_android_version_code) || minI !== num(data?.min_ios_build))) setConfirming(true)
    else save()
  }

  return (
    <AsyncView loading={loading} error={error} reload={reload}>
      <div className="form-grid">
        {!columnsExist && (
          <div className="full muted" style={{ fontSize: 12 }}>
            The release controls need the database update <code>20261006090000_app_release_controls</code>, which has not been applied yet.
          </div>
        )}
        {columnsExist && !isSuper && (
          <div className="full muted" style={{ fontSize: 12 }}>Only the Super Admin can change these. You can see the current values.</div>
        )}
        <div className="field">
          <label>Android: minimum version code</label>
          <input className="input" type="number" min="0" step="1" disabled={!editable}
            value={v.min_android_version_code ?? ''} onChange={(e) => set('min_android_version_code', e.target.value)} />
          <span className="hint">0 = no minimum. Builds below this show "Update required".</span>
        </div>
        <div className="field">
          <label>Android: latest released version code</label>
          <input className="input" type="number" min="0" step="1" disabled={!editable}
            value={v.latest_android_version_code ?? ''} onChange={(e) => set('latest_android_version_code', e.target.value)} />
          <span className="hint">The +N of the newest build on Google Play. A minimum above it is refused.</span>
        </div>
        <div className="field">
          <label>iOS: minimum build</label>
          <input className="input" type="number" min="0" step="1" disabled={!editable}
            value={v.min_ios_build ?? ''} onChange={(e) => set('min_ios_build', e.target.value)} />
        </div>
        <div className="field">
          <label>iOS: latest released build</label>
          <input className="input" type="number" min="0" step="1" disabled={!editable}
            value={v.latest_ios_build ?? ''} onChange={(e) => set('latest_ios_build', e.target.value)} />
        </div>
        <div className="field full">
          <label>Message on the update screen</label>
          <input className="input" disabled={!editable} value={v.update_message ?? ''} maxLength={200}
            onChange={(e) => set('update_message', e.target.value)}
            placeholder="A newer version of BEBOGO LIVE is available. Please update to keep using the app." />
          <span className="hint">Leave empty for the standard message (translated into the user's language).</span>
        </div>
        <div className="field">
          <label>Android store link</label>
          <input className="input" disabled={!editable} value={v.android_store_url ?? ''} onChange={(e) => set('android_store_url', e.target.value)} />
        </div>
        <div className="field">
          <label>iOS store link</label>
          <input className="input" disabled={!editable} value={v.ios_store_url ?? ''} onChange={(e) => set('ios_store_url', e.target.value)} />
        </div>
        <div className="full" style={{ marginTop: 4 }}>
          <div className="t-title" style={{ marginBottom: 6 }}>Switches (take effect the next time the app opens or returns to the foreground)</div>
          {RELEASE_FLAGS.map((f) => (
            <div className="toggle-row" key={f.key}>
              <div><div className="t-title">{f.title}</div><div className="t-desc">{f.desc}</div></div>
              <label className="toggle">
                <input type="checkbox" disabled={!editable} checked={flagOn(f.key)}
                  onChange={(e) => set('feature_flags', { ...flags, [f.key]: e.target.checked })} />
                <span className="track" /><span className="thumb" />
              </label>
            </div>
          ))}
        </div>
        {problem && <div className="full" style={{ color: 'var(--danger)', fontSize: 12 }}>{problem}</div>}
        <div className="full hstack" style={{ justifyContent: 'flex-end', gap: 10 }}>
          {form && <Button onClick={() => { setForm(null); setProblem('') }}>Discard</Button>}
          <Button variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy || !form || !editable} onClick={onSave}>
            {busy ? 'Saving…' : 'Save release controls'}
          </Button>
        </div>
        {data?.updated_at && <div className="full muted" style={{ fontSize: 11 }}>Last updated {new Date(data.updated_at).toLocaleString()}</div>}
      </div>
      {confirming && (
        <ConfirmDialog
          title="Block older app versions?"
          danger
          confirmLabel="Yes, require the update"
          busy={busy}
          message={`Every Android build below ${minA || '(none)'} and every iOS build below ${minI || '(none)'} will be covered by an "Update required" screen until the person updates. Make sure that version is live in the store first. You can lower it again at any time.`}
          onConfirm={save}
          onClose={() => setConfirming(false)}
        />
      )}
    </AsyncView>
  )
}

/* ---- field primitives ---- */
function Text({ label, hint, value, ...rest }) {
  return (
    <div className="field">
      <label>{label}</label>
      <input className="input" defaultValue={value} {...rest} />
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

/* live-bound dashboard name — edits update the sidebar / title everywhere at once */
function BrandNameField() {
  const { settings, update } = useSettings()
  return (
    <div className="field">
      <label>Dashboard name</label>
      <input className="input" value={settings.appName} onChange={(e) => update({ appName: e.target.value })} />
      <span className="hint">Shown in the sidebar, the browser tab and the sign-in screen — updates live.</span>
    </div>
  )
}

function BrandingSection() {
  const { settings, update, reset } = useSettings()
  return (
    <div className="form-grid">
      <BrandNameField />
      <div className="field">
        <label>Tagline</label>
        <input className="input" value={settings.tagline} onChange={(e) => update({ tagline: e.target.value })} />
        <span className="hint">Small text under the name on the sign-in screen.</span>
      </div>

      <div className="field full">
        <label>Brand colour</label>
        <div className="hstack wrap" style={{ gap: 10 }}>
          <input
            type="color" className="color-input"
            value={settings.brandColor}
            onChange={(e) => update({ brandColor: e.target.value })}
          />
          <input
            className="input" style={{ width: 130 }}
            value={settings.brandColor}
            onChange={(e) => update({ brandColor: e.target.value })}
          />
          <div className="hstack wrap" style={{ gap: 6 }}>
            {BRAND_PRESETS.map((p) => (
              <button
                key={p.value} title={p.name}
                onClick={() => update({ brandColor: p.value })}
                className="swatch"
                style={{ background: p.value, outline: settings.brandColor.toLowerCase() === p.value ? '2px solid var(--text)' : 'none' }}
              />
            ))}
          </div>
        </div>
        <span className="hint">Recolours buttons, links, charts and highlights across every panel — instantly.</span>
      </div>

      <div className="field full">
        <label>Sidebar style</label>
        <div className="pill-tabs">
          {['light', 'dark'].map((s) => (
            <button key={s} className={settings.sidebarStyle === s ? 'active' : ''} onClick={() => update({ sidebarStyle: s })}>
              {s[0].toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
        <span className="hint">The Super Admin panel always uses a dark sidebar so it’s never mistaken for the others.</span>
      </div>

      <div className="full">
        <div className="toggle-row">
          <div><div className="t-title">Compact tables</div><div className="t-desc">Tighter row spacing in every data table</div></div>
          <label className="toggle">
            <input type="checkbox" checked={settings.denseTables} onChange={(e) => update({ denseTables: e.target.checked })} />
            <span className="track" /><span className="thumb" />
          </label>
        </div>
      </div>

      <div className="full">
        <div className="card" style={{ padding: 16, background: 'var(--surface-2)' }}>
          <div className="hstack spread">
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Live preview</div>
              <div className="muted" style={{ fontSize: 12 }}>Reflects the current values</div>
            </div>
            <div className="hstack" style={{ gap: 8 }}>
              <span className="badge badge--violet">{settings.appName}</span>
              <button className="btn btn--primary btn--sm">Primary button</button>
              <span className="tag tag--role">Tag</span>
            </div>
          </div>
        </div>
      </div>

      <div className="full">
        <Button icon="refresh" onClick={reset}>Reset branding to defaults ({DEFAULT_SETTINGS.appName})</Button>
      </div>
    </div>
  )
}
function Select({ label, options, value }) {
  return (
    <div className="field">
      <label>{label}</label>
      <select className="select" defaultValue={value}>{options.map((o) => <option key={o}>{o}</option>)}</select>
    </div>
  )
}
function Toggle({ title, desc, on }) {
  return (
    <div className="toggle-row">
      <div><div className="t-title">{title}</div><div className="t-desc">{desc}</div></div>
      <label className="toggle"><input type="checkbox" defaultChecked={on} /><span className="track" /><span className="thumb" /></label>
    </div>
  )
}

/* ---- section renderers ---- */
const SECTIONS = {
  Branding: BrandingSection,
  Platform: PlatformSection,
  Welcome: LiveWelcomeSection,
  Release: ReleaseSection,
  General: () => (
    <div className="form-grid">
      <BrandNameField />
      <Text label="App version" value="3.1.0" />
      <Text label="Support email" value="bebogolive@gmail.com" />
      <Text label="Contact number" value="+91 98765 43210" />
      <Select label="Default timezone" value="(UTC +05:30) Asia/Kolkata" options={['(UTC +05:30) Asia/Kolkata', '(UTC +00:00) UTC', '(UTC -05:00) America/New_York', '(UTC +04:00) Asia/Dubai']} />
      <Select label="Default currency" value="INR (₹)" options={['INR (₹)', 'USD ($)', 'EUR (€)', 'AED (د.إ)']} />
      <Select label="Default language" value="English" options={['English', 'Hindi', 'Arabic', 'Spanish']} />
      <Text label="Min supported build (Android / iOS)" value="310 / 310" />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Maintenance mode" desc="Show a maintenance screen to all users except admins" />
        <Toggle title="Allow new registrations" desc="Users can create accounts from the app" on />
        <Toggle title="Force update" desc="Block app usage below the min supported build" />
      </div>
    </div>
  ),
  Live: () => (
    <div className="form-grid">
      <Text label="Max live duration (minutes)" value="240" />
      <Text label="Max viewers per room" value="20000" />
      <Text label="PK battle duration (seconds)" value="300" />
      <Text label="Min level to go live" value="3" />
      <Select label="Video provider" value="Agora" options={['Agora', 'ZEGOCLOUD', 'Custom RTMP']} />
      <Select label="Default stream quality" value="720p" options={['480p', '720p', '1080p']} />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Auto-record live sessions" desc="Store recordings for 30 days for moderation" on />
        <Toggle title="Allow multi-guest rooms" desc="Up to 9 hosts in a single room" on />
        <Toggle title="Profanity auto-mute" desc="Mute hosts on repeated flagged phrases" on />
        <Toggle title="Beauty filters" desc="Enable on-device beautification" on />
      </div>
    </div>
  ),
  Payment: () => (
    <div className="form-grid">
      <Select label="Primary gateway" value="Razorpay" options={['Razorpay', 'Stripe', 'PayU', 'Cashfree']} />
      <Select label="Fallback gateway" value="Cashfree" options={['None', 'Cashfree', 'Stripe', 'PayU']} />
      <Text label="Platform fee on recharge (%)" value="0" />
      <Text label="GST / tax (%)" value="18" />
      <Text label="Coin conversion (₹ per coin)" value="1.00" />
      <Text label="Min recharge (₹)" value="10" />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Enable UPI" desc="Accept UPI collect & intent payments" on />
        <Toggle title="Enable cards" desc="Domestic & international cards" on />
        <Toggle title="Enable in-app purchases" desc="Google Play & App Store billing" on />
        <Toggle title="Sandbox mode" desc="Route all payments to test environment" />
      </div>
    </div>
  ),
  Notification: () => (
    <div className="form-grid">
      <Select label="Push provider" value="Firebase (FCM)" options={['Firebase (FCM)', 'OneSignal', 'APNs direct']} />
      <Text label="Daily push cap per user" value="6" />
      <Text label="Quiet hours" value="23:00 – 07:00" />
      <Select label="Email provider" value="Amazon SES" options={['Amazon SES', 'SendGrid', 'Postmark']} />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Followed host goes live" desc="Notify followers when a host starts a stream" on />
        <Toggle title="Gift received" desc="Notify hosts on incoming gifts" on />
        <Toggle title="Wallet & payout updates" desc="Recharge success, payout processed" on />
        <Toggle title="Marketing & offers" desc="Promotional campaigns (respects opt-out)" />
      </div>
    </div>
  ),
  KYC: () => (
    <div className="form-grid">
      <Select label="KYC provider" value="Sumsub" options={['Sumsub', 'HyperVerge', 'IDfy', 'Manual only']} />
      <Select label="Required for" value="Hosts & withdrawals" options={['Hosts only', 'Hosts & withdrawals', 'All users']} />
      <Text label="Min age" value="18" />
      <Text label="Re-verification interval (months)" value="24" />
      <Select label="Accepted documents" value="Aadhaar, PAN, Passport" options={['Aadhaar, PAN, Passport', 'PAN only', 'Government ID + Selfie']} />
      <Text label="Auto-approve threshold (score)" value="0.85" />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Liveness / selfie check" desc="Require a live selfie during verification" on />
        <Toggle title="Manual review for premium payouts" desc="Payouts above ₹50,000 need human approval" on />
        <Toggle title="Block withdrawals until verified" desc="No payout requests before KYC is approved" on />
      </div>
    </div>
  ),
  Withdrawal: () => (
    <div className="form-grid">
      <Text label="Min withdrawal (₹)" value="500" />
      <Text label="Max withdrawal per day (₹)" value="100000" />
      <Text label="Diamond → ₹ rate" value="0.60" />
      <Text label="Processing fee (%)" value="2" />
      <Select label="Payout cycle" value="Weekly (Mon)" options={['Daily', 'Weekly (Mon)', 'Bi-weekly', 'Monthly (1st)']} />
      <Select label="Payout rail" value="RazorpayX" options={['RazorpayX', 'Cashfree Payouts', 'Manual bank transfer']} />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Auto-approve under threshold" desc="Requests below ₹10,000 process automatically" on />
        <Toggle title="Hold period" desc="72-hour hold on first withdrawal per account" on />
        <Toggle title="Allow agency-managed payouts" desc="Agencies disburse to their own hosts" on />
      </div>
    </div>
  ),
  Security: () => (
    <div className="form-grid">
      <Select label="Admin session timeout" value="30 minutes" options={['15 minutes', '30 minutes', '1 hour', '4 hours']} />
      <Text label="Max login attempts" value="5" />
      <Text label="Password min length" value="10" />
      <Select label="2FA enforcement" value="All admins" options={['Optional', 'All admins', 'Super Admin only']} />
      <Text label="Allowed admin IP ranges" value="Any" hint="CIDR list, comma separated" />
      <Text label="API rate limit (req/min)" value="600" />
      <div className="full" style={{ marginTop: 4 }}>
        <Toggle title="Force password rotation" desc="Admins must reset password every 90 days" on />
        <Toggle title="Audit logging" desc="Record every admin write action" on />
        <Toggle title="Device binding" desc="Bind admin sessions to a trusted device" />
        <Toggle title="Block rooted / jailbroken devices" desc="Deny app access on compromised OS" on />
      </div>
    </div>
  ),
}

const KEYS = Object.keys(SECTIONS)

export default function ApplicationConfig({ crumbRoot = 'Application Configuration' }) {
  const [sec, setSec] = useState('Branding')
  const toast = useToast()
  const Body = SECTIONS[sec]
  const isBranding = sec === 'Branding'
  const isPlatform = sec === 'Platform'
  const isRelease = sec === 'Release'
  const isWelcome = sec === 'Welcome'
  const selfManaged = isBranding || isPlatform || isRelease || isWelcome
  return (
    <>
      <PageHeader
        title="Application Configuration"
        crumbs={['Home', crumbRoot, sec + ' Settings']}
        actions={selfManaged ? null : <>
          <Button icon="refresh" onClick={() => toast('Reverted to saved values')}>Reset</Button>
          <Button variant="primary" icon="check" onClick={() => toast(`${sec} settings saved`)}>Save Changes</Button>
        </>}
      />
      <div className="settings-layout">
        <Card flush>
          <div className="settings-nav" style={{ padding: 10 }}>
            {KEYS.map((k) => (
              <button key={k} className={sec === k ? 'active' : ''} onClick={() => setSec(k)}>
                {k === 'Branding' ? 'Site / Branding' : k === 'Welcome' ? 'Live welcome' : `${k} Settings`}
              </button>
            ))}
          </div>
        </Card>
        <Card
          title={isBranding ? 'Site / Branding' : isWelcome ? 'Live welcome' : `${sec} Settings`}
          sub={isBranding
            ? 'Rename the dashboard and set the live brand colour — applies to all panels'
            : isPlatform
              ? 'Persisted to the shared app_config record — the consumer app reads these too'
              : isWelcome
                ? 'The house-rules warnings a new arrival sees in a video or an audio live (and in PK). Master or Super Admin'
                : isRelease
                ? 'Minimum app version and server-side switches. Super Admin only; the app checks them when it opens'
                : 'Not wired to the backend yet — reference values only'}
        >
          <Body />
        </Card>
      </div>
    </>
  )
}
