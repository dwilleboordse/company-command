/* global process */
// The backend that adds team members (api/create-user.js), with a fake Supabase.
import assert from 'node:assert/strict'
import test from 'node:test'
import handler from '../../api/create-user.js'

const TOKENS = { 'h.ceo.s': 'ceo', 'h.engineer.s': 'ai_engineer', 'h.athlete.s': null, 'h.expired.s': 401 }
const person = { email: 'new@example.com', password: 'made-up', full_name: 'New Person' }

async function post({ token, body = person, method = 'POST', authorization, broken = {} } = {}) {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key'
  process.env.VITE_SUPABASE_URL = 'https://db.test'
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const path = String(url).replace('https://db.test', '')
    calls.push({ path, auth: init.headers.Authorization, body: JSON.parse(init.body) })
    const answer = (data, status = 200) => new Response(JSON.stringify(data), { status })
    if (broken[path] === 'down') throw new TypeError('fetch failed')
    if (broken[path]) return answer({ message: 'broken' }, broken[path])
    if (path === '/rest/v1/rpc/account_admin_level') {
      const level = TOKENS[init.headers.Authorization.replace('Bearer ', '')]
      return level === 401 || level === undefined ? answer({ message: 'JWT expired' }, 401) : answer(level)
    }
    if (path === '/auth/v1/admin/users') return answer({ id: 'new-id' })
    return answer(null, 201)
  }
  let out
  const res = { status(code) { return { json(data) { out = { code, ...data } } } } }
  try {
    await handler({ method, headers: { authorization: authorization ?? (token && `Bearer ${token}`) }, body }, res)
  } finally { globalThis.fetch = realFetch }
  return { ...out, calls, made: calls.filter(call => call.auth === 'Bearer service-key') }
}

test('nobody without an admin login can create an account, and nothing is even tried', async () => {
  const attempts = [{}, { token: 'h.athlete.s' }, { token: 'h.expired.s' }, { token: 'h.madeup.s' }, { authorization: 'Bearer service-key' },
    { authorization: 'Bearer ' }, { authorization: 'h.ceo.s' }, { authorization: 'Basic h.ceo.s' }, { authorization: 'Bearer h.ceo.s, Bearer h.ceo.s' }]
  for (const attempt of attempts) for (const body of [person, { ...person, role: 'ceo' }, {}, undefined]) {
    const r = await post({ ...attempt, body: body ?? null })
    assert.equal(r.code, 403, JSON.stringify(attempt))
    assert.deepEqual(r.made, [], JSON.stringify(attempt))
  }
})

test('the caller is checked with their own login, never with the service key', async () => {
  const r = await post({ token: 'h.ceo.s' })
  assert.deepEqual(r.calls.map(call => [call.path, call.auth]), [
    ['/rest/v1/rpc/account_admin_level', 'Bearer h.ceo.s'],
    ['/auth/v1/admin/users', 'Bearer service-key'],
    ['/rest/v1/profiles', 'Bearer service-key'],
  ])
})

test('the CEO can give any real role', async () => {
  for (const role of ['athlete', 'management', 'ceo', 'ai_engineer']) {
    const r = await post({ token: 'h.ceo.s', body: { ...person, role, position: 'editor', department: 'delivery' } })
    assert.equal(r.code, 200)
    assert.deepEqual(r.made[1].body, { id: 'new-id', email: person.email, full_name: person.full_name, role, position: 'editor', department: 'delivery', is_active: true })
  }
  for (const role of ['owner', '', null, 'CEO', ['ceo'], { role: 'ceo' }]) {
    const r = await post({ token: 'h.ceo.s', body: { ...person, role } })
    assert.equal(r.code, 400, String(role))
    assert.deepEqual(r.made, [])
  }
})

test('the AI engineer adds regular team members only', async () => {
  const plain = await post({ token: 'h.engineer.s' })
  assert.equal(plain.code, 200)
  assert.equal(plain.made[1].body.role, 'athlete')
  for (const role of ['ceo', 'management', 'ai_engineer']) {
    const r = await post({ token: 'h.engineer.s', body: { ...person, role } })
    assert.equal(r.code, 403)
    assert.match(r.error, /Only the CEO/)
    assert.deepEqual(r.made, [])
  }
})

test('missing details and a failing database never create anything', async () => {
  for (const body of [{}, null, { ...person, email: '' }, { ...person, password: '' }, { ...person, full_name: '' }]) {
    const r = await post({ token: 'h.ceo.s', body })
    assert.equal(r.code, 400)
    assert.deepEqual(r.made, [])
  }
  const check = '/rest/v1/rpc/account_admin_level'
  assert.equal((await post({ token: 'h.ceo.s', broken: { [check]: 'down' } })).code, 503)
  assert.equal((await post({ token: 'h.ceo.s', broken: { [check]: 404 } })).code, 403, 'the database part is not there yet')
  assert.deepEqual((await post({ token: 'h.ceo.s', broken: { [check]: 500 } })).made, [])
  assert.equal((await post({ token: 'h.ceo.s', method: 'GET' })).code, 405)
})
