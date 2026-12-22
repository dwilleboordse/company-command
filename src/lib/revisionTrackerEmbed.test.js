import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_REVISION_TRACKER_URL, READY, RESULT, TOKEN, createSsoResponder, resultNotice, tokenMessage,
  trackerBaseUrl, trackerOrigin, trackerSsoUrl,
} from './revisionTrackerEmbed.js'

// Made-up token only: this repository is public.
const FAKE_TOKEN = 'header.payload.signature'
const ORIGIN = 'https://ddu-revision-tracker.vercel.app'

function fakeWindow() {
  const sent = []
  return { sent, postMessage: (message, targetOrigin) => sent.push({ message, targetOrigin }) }
}

function setup(options = {}) {
  const token = 'token' in options ? options.token : FAKE_TOKEN
  const frame = fakeWindow()
  const results = []
  const handle = createSsoResponder({
    trackerOrigin: ORIGIN,
    isTrustedSource: source => source === frame,
    getAccessToken: async () => token,
    onResult: r => results.push(r),
  })
  return { frame, results, handle }
}

test('the tracker address defaults to production and keeps only https (or localhost)', () => {
  assert.equal(trackerBaseUrl(undefined), DEFAULT_REVISION_TRACKER_URL)
  assert.equal(trackerBaseUrl(''), DEFAULT_REVISION_TRACKER_URL)
  assert.equal(trackerBaseUrl('https://tracker.example.com/'), 'https://tracker.example.com')
  assert.equal(trackerBaseUrl('http://localhost:3000'), 'http://localhost:3000')
  assert.equal(trackerBaseUrl('http://tracker.example.com'), DEFAULT_REVISION_TRACKER_URL)
  assert.equal(trackerBaseUrl('javascript:alert(1)'), DEFAULT_REVISION_TRACKER_URL)
  assert.equal(trackerBaseUrl('https://user:pw@tracker.example.com'), DEFAULT_REVISION_TRACKER_URL)
  assert.equal(trackerOrigin(undefined), ORIGIN)
  assert.equal(trackerSsoUrl(undefined), `${ORIGIN}/sso`)
  assert.equal(trackerSsoUrl(undefined, '/minutes'), `${ORIGIN}/sso?next=%2Fminutes`)
})

test('answers ready from the framed tracker with the token, to the tracker origin only', async () => {
  const { frame, handle } = setup()
  assert.equal(await handle({ origin: ORIGIN, source: frame, data: { type: READY } }), 'sent')
  assert.deepEqual(frame.sent, [{ message: { type: TOKEN, accessToken: FAKE_TOKEN }, targetOrigin: ORIGIN }])
  assert.deepEqual(tokenMessage('x'), { type: TOKEN, accessToken: 'x' })
})

test('ignores ready from any other origin, even a look-alike', async () => {
  const { frame, handle } = setup()
  for (const origin of [
    'https://ddu-revision-tracker.vercel.app.evil.com', 'http://ddu-revision-tracker.vercel.app',
    'https://evil.example', 'null', '', undefined, `${ORIGIN}/`,
  ]) {
    assert.equal(await handle({ origin, source: frame, data: { type: READY } }), 'ignored')
  }
  assert.equal(frame.sent.length, 0)
})

test('ignores ready from a window this page did not frame or open', async () => {
  const { frame, handle } = setup()
  const stranger = fakeWindow()
  assert.equal(await handle({ origin: ORIGIN, source: stranger, data: { type: READY } }), 'ignored')
  assert.equal(await handle({ origin: ORIGIN, source: null, data: { type: READY } }), 'ignored')
  assert.equal(stranger.sent.length + frame.sent.length, 0)
})

test('the new-tab window is answered the same way when it is the trusted source', async () => {
  const popup = fakeWindow()
  const handle = createSsoResponder({ trackerOrigin: ORIGIN, isTrustedSource: s => s === popup, getAccessToken: () => FAKE_TOKEN })
  assert.equal(await handle({ origin: ORIGIN, source: popup, data: { type: READY } }), 'sent')
  assert.equal(popup.sent[0].targetOrigin, ORIGIN)
})

test('ignores other message shapes and never echoes a token sent to it', async () => {
  const { frame, handle } = setup()
  for (const data of [null, 'rt-sso-ready', 42, {}, { type: 'other' }, { type: TOKEN, accessToken: 'stolen?' }]) {
    assert.equal(await handle({ origin: ORIGIN, source: frame, data }), 'ignored')
  }
  assert.equal(frame.sent.length, 0)
})

test('sends nothing when there is no signed-in session', async () => {
  for (const token of [null, '', undefined]) {
    const { frame, results, handle } = setup({ token })
    assert.equal(await handle({ origin: ORIGIN, source: frame, data: { type: READY } }), 'no-session')
    assert.equal(frame.sent.length, 0)
    assert.deepEqual(results, [{ ok: false, reason: 'no-session' }])
  }
  const failing = createSsoResponder({ trackerOrigin: ORIGIN, isTrustedSource: () => true, getAccessToken: async () => { throw new Error('x') } })
  assert.equal(await failing({ origin: ORIGIN, source: fakeWindow(), data: { type: READY } }), 'no-session')
})

test('passes the tracker result on, keeping only known reasons', async () => {
  const { frame, results, handle } = setup()
  await handle({ origin: ORIGIN, source: frame, data: { type: RESULT, ok: false, reason: 'cookie-blocked' } })
  await handle({ origin: ORIGIN, source: frame, data: { type: RESULT, ok: false, reason: '<img src=x>' } })
  await handle({ origin: ORIGIN, source: frame, data: { type: RESULT, ok: true } })
  assert.deepEqual(results, [{ ok: false, reason: 'cookie-blocked' }, { ok: false, reason: undefined }, { ok: true, reason: undefined }])
})

test('notices tell the person what to do', () => {
  assert.equal(resultNotice(null), '')
  assert.equal(resultNotice({ ok: true }), '')
  assert.match(resultNotice({ ok: false, reason: 'cookie-blocked' }), /Open in new tab/)
  assert.match(resultNotice({ ok: false, reason: 'role' }), /CEO and management/)
  assert.match(resultNotice({ ok: false, reason: 'not-configured' }), /access key/)
  assert.match(resultNotice({ ok: false }), /could not sign you in/)
})
