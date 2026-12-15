/* "Forgot password?" and "Set a new password" for panel accounts, on Supabase's own recovery email (rules in lib/passwordReset.js):
   /forgot-password asks for the email and has Supabase send the link; the link opens /reset-password, where the person types a new password; they are then signed out and
   sent to the sign-in page to log in again with it. Public pages (no sign-in needed). Delivery needs the mail server set in the Supabase dashboard (Authentication -> Emails -> SMTP). */
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase.js'
import { useAuth } from '../lib/auth.jsx'
import { useSettings } from '../config/settings.jsx'
import { DEFAULT_LOGIN_PATH } from '../config/nav.js'
import { Button } from '../components/ui.jsx'
import { EnvironmentNotice } from '../components/EnvironmentSwitch.jsx'
import {
  FORGOT_PATH, RESET_PATH, checkEmail, checkNewPassword, readRecoveryFromUrl, resetErrorText, resetRedirect,
} from '../lib/passwordReset.js'

/* What the address said when this page was loaded. It is read right here, while the module loads, because the Supabase client takes the session out of the address
   (and clears it) a moment later. Only meaningful on the reset page itself. */
const LINK_AT_LOAD = typeof window !== 'undefined' && window.location.pathname === RESET_PATH
  ? readRecoveryFromUrl(window.location.hash, window.location.search)
  : { kind: 'none' }

const FIELD = { background: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.18)', color: '#fff' }

function Shell({ title, sub, children, onSubmit }) {
  const { settings } = useSettings()
  return (
    <div
      style={{
        minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24,
        background: 'radial-gradient(circle at 50% -10%, #04785733 0%, transparent 60%), linear-gradient(160deg, #06130d 0%, #030806 100%)',
      }}
    >
      <form
        onSubmit={onSubmit}
        style={{
          width: 'min(400px, 100%)', padding: '36px 32px', borderRadius: 20,
          background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)',
          backdropFilter: 'blur(18px)', boxShadow: '0 20px 60px rgba(0,0,0,0.4)', color: '#fff',
        }}
      >
        <div className="center">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} width={48} height={48} alt="" style={{ borderRadius: 12 }} />
          <h1 style={{ fontSize: 22, margin: '14px 0 2px', color: '#fff' }}>{title}</h1>
          <p style={{ fontSize: 13, opacity: 0.7, margin: 0, color: '#fff' }}>{sub}</p>
        </div>
        <div style={{ marginTop: 22 }}><EnvironmentNotice dark /></div>
        <div className="vstack" style={{ gap: 14, marginTop: 6 }}>{children}</div>
        <div className="center" style={{ fontSize: 11.5, marginTop: 20, opacity: 0.6, color: '#fff' }}>{settings.appName} · Authorized personnel only</div>
      </form>
    </div>
  )
}

const Message = ({ tone = 'danger', children }) => (
  <div className={`badge badge--${tone}`} style={{ width: '100%', justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left' }}>{children}</div>
)
const BackToSignIn = () => (
  <div className="center" style={{ fontSize: 13 }}>
    <Link to={DEFAULT_LOGIN_PATH} style={{ color: '#c4b5fd' }}>Back to sign in</Link>
  </div>
)

/* ---------------------------------------------------------------- /forgot-password */
export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const problem = checkEmail(email)
    if (problem) return setError(problem)
    setBusy(true)
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: resetRedirect(window.location.origin) })
    setBusy(false)
    if (err) setError(resetErrorText(err))
    else setSent(true)
  }

  return (
    <Shell title="Forgot your password?" sub="We will email you a link to set a new one" onSubmit={submit}>
      {sent ? (
        <>
          <Message tone="success">
            If that email belongs to an account, a reset link is on its way. It works once and expires in about an hour. Check the spam folder too.
          </Message>
          <BackToSignIn />
        </>
      ) : (
        <>
          <input
            className="input" type="email" placeholder="Email of your account" required autoComplete="username" autoFocus
            value={email} onChange={(e) => setEmail(e.target.value)} style={FIELD}
          />
          {error && <Message>{error}</Message>}
          <Button type="submit" variant="primary" icon={busy ? 'refresh' : 'mail'} disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
          <BackToSignIn />
        </>
      )}
    </Shell>
  )
}

/* ---------------------------------------------------------------- /reset-password */
export function ResetPassword() {
  const nav = useNavigate()
  const { signOut } = useAuth()
  const [ready, setReady] = useState(false) // the link's short-lived session is in
  const [gaveUp, setGaveUp] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (LINK_AT_LOAD.kind !== 'recovery') return undefined
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) setReady(true)
    })
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true) })
    const t = setTimeout(() => setGaveUp(true), 6000) // a link the browser could not turn into a session
    return () => { sub.subscription.unsubscribe(); clearTimeout(t) }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const problem = checkNewPassword(password, confirm)
    if (problem) return setError(problem)
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser({ password })
    if (err) {
      setBusy(false)
      return setError(resetErrorText(err))
    }
    await signOut() // the link signed them in; make them sign in again with the new password
    nav(`${DEFAULT_LOGIN_PATH}?reset=done`, { replace: true })
    return undefined
  }

  const dead = LINK_AT_LOAD.kind === 'error' || LINK_AT_LOAD.kind === 'none' || (!ready && gaveUp)
  const deadText = LINK_AT_LOAD.kind === 'error'
    ? LINK_AT_LOAD.message
    : LINK_AT_LOAD.kind === 'none' ? 'Open this page from the link in your reset email, or ask for a new link.' : 'This link could not be used. Ask for a new one.'

  return (
    <Shell title="Set a new password" sub="Choose a password you will remember" onSubmit={submit}>
      {dead ? (
        <>
          <Message>{deadText}</Message>
          <Link to={FORGOT_PATH} className="btn btn--primary" style={{ width: '100%', justifyContent: 'center', textAlign: 'center' }}>Ask for a new link</Link>
          <BackToSignIn />
        </>
      ) : !ready ? (
        <div className="center" style={{ fontSize: 13, opacity: 0.8 }}>Checking your link…</div>
      ) : (
        <>
          <input
            className="input" type="password" placeholder="New password (8 or more characters)" required autoComplete="new-password" autoFocus
            value={password} onChange={(e) => setPassword(e.target.value)} style={FIELD}
          />
          <input
            className="input" type="password" placeholder="Type it again" required autoComplete="new-password"
            value={confirm} onChange={(e) => setConfirm(e.target.value)} style={FIELD}
          />
          {error && <Message>{error}</Message>}
          <Button type="submit" variant="primary" icon={busy ? 'refresh' : 'check'} disabled={busy} style={{ width: '100%', justifyContent: 'center' }}>
            {busy ? 'Saving…' : 'Save new password'}
          </Button>
        </>
      )}
    </Shell>
  )
}
