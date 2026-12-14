/* Password reset with Supabase's own recovery email (no extra email service of our own): the person asks for a link on /forgot-password, Supabase emails it, the link opens
   /reset-password with a short-lived recovery session in the address, the person types a new password and signs in again. The sending and the link are Supabase's; this file
   is only the rules around it, as plain functions (tested in passwordReset.test.js). Delivery needs a mail server set in the Supabase dashboard (Authentication -> Emails -> SMTP). */
export const FORGOT_PATH = '/forgot-password'
export const RESET_PATH = '/reset-password'
export const MIN_PASSWORD = 8
export const MAX_PASSWORD = 72 // the same limits as the panel's own "set a staff password" function

/* null when fine, else the words to show */
export function checkNewPassword(password, confirm) {
  const p = String(password ?? '')
  if (!p) return 'Type a new password'
  if (p.length < MIN_PASSWORD) return `The password must be at least ${MIN_PASSWORD} characters`
  if (p.length > MAX_PASSWORD) return `The password can be at most ${MAX_PASSWORD} characters`
  if (p !== String(confirm ?? '')) return 'The two passwords do not match'
  return null
}

/* null when it looks like an email address, else the words to show */
export const checkEmail = (email) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim()) ? null : 'Enter the email address of your account')

/* The address the emailed link opens, on the page the person is using now (the panel's own host, or the staging panel). */
export const resetRedirect = (origin) => `${String(origin || '').replace(/\/+$/, '')}${RESET_PATH}`

/* What the address says when the emailed link is opened: a good recovery link carries type=recovery (and the session) after the #, a used or expired one carries an error.
   Read it ONCE, before the Supabase client clears it. Returns { kind: 'recovery' | 'error' | 'none', message? }. */
export function readRecoveryFromUrl(hash, search = '') {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''))
  const query = new URLSearchParams(String(search || '').replace(/^\?/, ''))
  const error = params.get('error_code') || params.get('error') || query.get('error_code') || query.get('error')
  if (error) {
    const expired = /otp_expired|expired|access_denied/i.test(error + (params.get('error_description') || ''))
    return { kind: 'error', message: expired ? 'This link has expired or was already used. Ask for a new one.' : 'This link did not work. Ask for a new one.' }
  }
  if (params.get('type') === 'recovery' && (params.get('access_token') || params.get('code'))) return { kind: 'recovery' }
  if (query.get('code')) return { kind: 'recovery' } // PKCE style link
  return { kind: 'none' }
}

/* Supabase's error words, said plainly. */
export function resetErrorText(error) {
  const m = String(error?.message || error || '')
  if (/after \d+ seconds|over_email_send_rate_limit|rate limit|too many/i.test(m)) return 'A reset link was just sent, or too many were asked for. Wait a minute (an hour if it keeps saying this) and try again.'
  if (/different from the old|same_password/i.test(m)) return 'Choose a password you have not used before.'
  if (/session missing|not authenticated|jwt|expired/i.test(m)) return 'This link has expired or was already used. Ask for a new one.'
  if (/weak|at least \d+ char/i.test(m)) return 'That password is too weak. Use a longer one with letters and numbers.'
  if (/error sending|smtp|email.*(fail|not)/i.test(m)) return 'The reset email could not be sent. Please tell the owner (the email service is not set up yet).'
  return m || 'Something went wrong. Please try again.'
}
