import test from 'node:test'
import assert from 'node:assert/strict'
import { insangerUnlocked, insangerChosen, serverForNewLives, newLivesWords, serverBadge, mscLabel, hiddenOnServer, watchBadge, INSANGER_UNLOCK, INSANGER_CHOICE } from './livekitServer.js'

test('a new MS cloud live is ALWAYS on Insanger, whatever the flags say (LiveCore can no longer be chosen, owner 2026-12-06)', () => {
  for (const flags of [undefined, null, {}, { rtc_livekit_new_lives: true }, { [INSANGER_UNLOCK]: true }, { [INSANGER_CHOICE]: false }, { [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: false }, 'x', 7]) {
    assert.equal(serverForNewLives(flags), 'insanger', JSON.stringify(flags))
  }
})

test('the old flag helpers still read only a real true (the flags stay in the config, harmless)', () => {
  assert.equal(insangerUnlocked({ [INSANGER_UNLOCK]: true }), true)
  assert.equal(insangerUnlocked({ [INSANGER_UNLOCK]: 1 }), false)
  assert.equal(insangerChosen({ [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: true }), true)
  assert.equal(insangerChosen({ [INSANGER_CHOICE]: true }), false)
})

test('the sentence says where new lives go: Agora when MS cloud is off, otherwise Insanger', () => {
  assert.equal(newLivesWords({}), 'New lives start on Agora.')
  assert.equal(newLivesWords(undefined), 'New lives start on Agora.')
  assert.equal(newLivesWords({ [INSANGER_UNLOCK]: true, [INSANGER_CHOICE]: true }), 'New lives start on Agora.', 'MS cloud off means Agora, whatever the Insanger flags say')
  assert.equal(newLivesWords({ rtc_livekit_new_lives: true }), 'New lives start on MS cloud (Insanger).')
  assert.equal(newLivesWords({ rtc_livekit_new_lives: true, [INSANGER_UNLOCK]: false, [INSANGER_CHOICE]: false }), 'New lives start on MS cloud (Insanger).')
})

test('a live shows a badge only when it is really on Insanger', () => {
  assert.equal(serverBadge('insanger'), 'Insanger')
  for (const s of ['livecore', null, undefined, '', 'agora']) assert.equal(serverBadge(s), '')
})

test('the Stream Test names the MS cloud server it measured; anything but insanger is LiveCore', () => {
  assert.equal(mscLabel('insanger'), 'MS cloud (Insanger)')
  assert.equal(mscLabel('livecore'), 'MS cloud (LiveCore)')
  assert.equal(mscLabel(undefined), 'MS cloud (LiveCore)')
})

test('the Live Monitor opens every live and says how it is watching: hidden where the server can, otherwise listen-only', () => {
  assert.equal(hiddenOnServer({ server: 'insanger' }), false)
  assert.equal(watchBadge({ server: 'insanger' }), 'View only · not shown in the app')
  for (const room of [{ provider: 'livekit', server: 'livecore' }, { provider: 'livekit', server: null }, { provider: 'agora' }, undefined]) {
    assert.equal(hiddenOnServer(room), true, JSON.stringify(room))
    assert.equal(watchBadge(room), 'Ghost view · invisible', JSON.stringify(room))
  }
})
