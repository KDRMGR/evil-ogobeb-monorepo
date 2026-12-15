import test from 'node:test'
import assert from 'node:assert/strict'
import { checkNewPassword, checkEmail, resetRedirect, readRecoveryFromUrl, resetErrorText, MIN_PASSWORD, MAX_PASSWORD, RESET_PATH } from './passwordReset.js'

test('a new password needs 8 to 72 characters and a matching confirmation', () => {
  assert.equal(checkNewPassword('', ''), 'Type a new password')
  assert.match(checkNewPassword('short', 'short'), /at least 8/)
  assert.match(checkNewPassword('x'.repeat(MAX_PASSWORD + 1), 'x'.repeat(MAX_PASSWORD + 1)), /at most 72/)
  assert.equal(checkNewPassword('long enough 1', 'long enough 2'), 'The two passwords do not match')
  assert.equal(checkNewPassword('a'.repeat(MIN_PASSWORD), 'a'.repeat(MIN_PASSWORD)), null)
  assert.equal(checkNewPassword('x'.repeat(MAX_PASSWORD), 'x'.repeat(MAX_PASSWORD)), null)
  assert.equal(checkNewPassword(undefined, undefined), 'Type a new password')
})

test('an email address is checked loosely and trimmed', () => {
  assert.equal(checkEmail('sabap67091@gmail.com'), null)
  assert.equal(checkEmail('  a@b.co  '), null)
  assert.ok(checkEmail('nope'))
  assert.ok(checkEmail('a@b'))
  assert.ok(checkEmail(''))
})

test('the emailed link opens the reset page on the host the person is using', () => {
  assert.equal(RESET_PATH, '/reset-password')
  assert.equal(resetRedirect('https://admin.bebogolive.com'), 'https://admin.bebogolive.com/reset-password')
  assert.equal(resetRedirect('https://admin.bebogolive.com/'), 'https://admin.bebogolive.com/reset-password')
  assert.equal(resetRedirect('http://localhost:5173'), 'http://localhost:5173/reset-password')
})

test('the address of an opened link says recovery, an error, or nothing', () => {
  assert.deepEqual(readRecoveryFromUrl('#access_token=abc&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery'), { kind: 'recovery' })
  assert.deepEqual(readRecoveryFromUrl('', '?code=pkce-code'), { kind: 'recovery' })
  const expired = readRecoveryFromUrl('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired')
  assert.equal(expired.kind, 'error')
  assert.match(expired.message, /expired or was already used/)
  assert.equal(readRecoveryFromUrl('#error=server_error').kind, 'error')
  // a normal visit, or a magic-link style sign-in that is not a recovery, is nothing
  assert.deepEqual(readRecoveryFromUrl(''), { kind: 'none' })
  assert.deepEqual(readRecoveryFromUrl('#access_token=abc&type=signup'), { kind: 'none' })
  assert.deepEqual(readRecoveryFromUrl('#type=recovery'), { kind: 'none' }) // a recovery word with no session in it is not enough
})

test('Supabase errors are said in plain words', () => {
  assert.match(resetErrorText({ message: 'For security purposes, you can only request this after 52 seconds.' }), /Wait a minute/)
  assert.match(resetErrorText({ message: 'email rate limit exceeded' }), /Wait a minute/)
  assert.match(resetErrorText({ message: 'New password should be different from the old password.' }), /not used before/)
  assert.match(resetErrorText({ message: 'Auth session missing!' }), /expired or was already used/)
  assert.match(resetErrorText({ message: 'Error sending recovery email' }), /not set up yet/)
  assert.equal(resetErrorText({ message: 'Something odd' }), 'Something odd')
  assert.match(resetErrorText(null), /Something went wrong/)
})
