import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyChanges, callRenewals, cannotMake, changedSince, daysBetween, daysText, formatDay, groupClients, missedLast, momentText, onlyPart, openEntry, packageText, peopleOptions, savedText, teamText, typedCounts, wentThrough, whenText } from './renewals.js'

const TYPES = [['static', 'Statics'], ['remix', 'Video remixes'], ['applovin', 'AppLovin videos'], ['ugc', 'UGC videos'], ['trybe', 'Trybe creators'], ['seeding', 'Seeding']].map(([key, label]) => ({ key, label }))

test('sections: what needs a person first, soonest first; every client is in exactly one', () => {
  const c = (name, state, day, next = day) => ({ name, state, day, next })
  const clients = [c('B', 'needs', '2027-01-02'), c('A', 'needs', '2027-01-01'), c('L', 'late', '2026-12-04'), c('S', 'stopped', '2027-01-03'), c('M', 'making', '2027-01-03'), c('C', 'confirmed', '2027-01-02'), c('X', 'later', '2027-01-20'), c('D2', 'done', '2026-12-21', '2027-01-21'), c('D1', 'done', '2026-12-02', '2027-01-02'), c('MB', 'none', '2026-12-20', '2027-01-20')]
  const groups = groupClients(clients)
  assert.deepEqual(groups.map(g => [g.key, g.clients.map(x => x.name).join(' ')]), [['now', 'S M L A B'], ['confirmed', 'C'], ['later', 'X'], ['done', 'D1 MB D2']])
  assert.equal(groups.flatMap(g => g.clients).length, clients.length)
})

test('days are calendar days, whatever the clock of the computer', () => {
  assert.equal(daysBetween('2026-12-24', '2027-01-02'), 9)
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-23', '2027-01-02', '2026-12-04'].map(d => whenText(d, '2026-12-24')), ['today', 'tomorrow', 'yesterday', 'in 9 days', '20 days ago'])
  assert.equal(formatDay('2027-01-02'), 'Sat 2 Jan')
  assert.equal(formatDay('2027-01-02', true), 'Sat 2 Jan 2027')
})

test('the package in one line', () => {
  assert.equal(packageText({ static: 10, remix: 1, applovin: 10, ugc: 0, trybe: 80, seeding: 10 }, TYPES), '10 statics, 1 video remix, 10 AppLovin videos, 80 Trybe creators, 10 seeding')
  assert.equal(packageText({ static: null, trybe: 'no number' }, TYPES), 'Trybe creators: no number')
  assert.equal(packageText({}, TYPES), 'Nothing filled in on Client Info')
  assert.equal(packageText({ static: 0, trybe: null }, TYPES), 'No creatives')
})

test('typed amounts: whole numbers from 0 to 500, anything else is named', () => {
  assert.deepEqual(typedCounts({ static: '10', remix: ' 8 ', trybe: '0' }), { counts: { static: 10, remix: 8, trybe: 0 }, bad: [] })
  assert.deepEqual(typedCounts({ static: '', remix: '2.5', trybe: '-1', ugc: '501', seeding: '1e2' }), { counts: {}, bad: ['static', 'remix', 'trybe', 'ugc', 'seeding'] })
})

test('who works on a client, in one line', () => {
  assert.equal(teamText({ strategist: ['Ann Lee'], mediaBuyer: ['Ben Roe', 'Cy'], designer: ['X'] }), 'CS Ann Lee, Media buyer Ben Roe and Cy')
  assert.equal(teamText({ strategist: ['A', 'B', 'C'] }), 'CS A, B and C')
  assert.equal(teamText({}), '')
})

test('people: the ones who do this role come first, the picked one is never missing', () => {
  const people = [{ id: 1, name: 'A' }, { id: 2, name: 'B' }]
  assert.deepEqual(peopleOptions(people, [2], null), { first: [people[1]], rest: [people[0]] })
  assert.deepEqual(peopleOptions(people, [2], { id: 7, name: 'Gone' }).first.map(p => p.id), [7, 2])
})

test('when the tasks can be made', () => {
  assert.match(cannotMake({ makes: false }, '2026-12-26'), /not switched on/)
  assert.match(cannotMake({ makes: true, makesFrom: '2026-12-25' }, '2026-12-24'), /from Fri 25 Dec/)
  assert.equal(cannotMake({ makes: true, makesFrom: '2026-12-25' }, '2026-12-25'), null)
  assert.match(savedText({ by: 'Vanessa', at: '2026-12-24T10:05:00Z', asIs: false }), /^Confirmed by Vanessa, 24 Dec \d\d:\d\d, package changed$/)
})

test('a refused call carries the reason and the newer plan', async () => {
  const seen = []
  const answer = (status, data) => async (url, init) => { seen.push([url, init.method, init.headers.Authorization]); return new Response(typeof data === 'string' ? data : JSON.stringify(data), { status }) }
  assert.deepEqual(await callRenewals({ url: 'https://x/api', token: 't', query: '?fresh=1', fetchFn: answer(200, { ok: 1 }) }), { ok: 1 })
  assert.deepEqual(seen, [['https://x/api?fresh=1', 'GET', 'Bearer t']])
  await assert.rejects(callRenewals({ token: 't', body: {}, fetchFn: answer(409, { error: 'changed', message: 'ClickUp changed', plan: { batch: 2 } }) }), e => e.code === 'changed' && e.message === 'ClickUp changed' && e.plan.batch === 2)
  const theirs = answer(409, { error: 'newer', message: 'Vanessa confirmed', saved: { batch: 3 }, state: 'confirmed' })
  await assert.rejects(callRenewals({ token: 't', body: {}, fetchFn: theirs }), e => e.code === 'newer' && e.saved.batch === 3 && e.state === 'confirmed')
  await assert.rejects(callRenewals({ token: 't', fetchFn: answer(504, '<html>') }), e => e.code === 'down' && /Try again/.test(e.message))
  await assert.rejects(callRenewals({ token: 't', fetchFn: async () => { throw new TypeError('x') } }), e => e.code === 'offline')
})

test('what ClickUp changed since the confirmation is named', () => {
  const saved = { batch: 14, counts: { static: 3, remix: 2 }, team: { designer: { id: 1, name: 'A' } } }
  assert.deepEqual(changedSince(saved, { batch: 14, counts: { static: 3, remix: 2, ugc: 0 }, team: { designer: { id: 1, name: 'A' } } }, TYPES), [])
  assert.deepEqual(changedSince(saved, { batch: 15, counts: { static: 12, remix: 2 }, team: { designer: { id: 2, name: 'B' }, mediaBuyer: { id: 3, name: 'C' } } }, TYPES), ['Statics: 3, now 12', 'Media buyer: nobody, now C', 'Designer: A, now B', 'Batch: 14B, now 15B'])
  assert.deepEqual(changedSince(null, {}, TYPES), [])
})

test('what happened on the page while the list was being read stays', () => {
  const data = { today: 'x', clients: [{ id: 'a', day: '1', state: 'needs' }, { id: 'b', day: '1', state: 'needs' }] }
  assert.equal(applyChanges(data, []), data)
  const out = applyChanges(data, [{ client: 'a', day: '1', change: { state: 'confirmed' } }, { client: 'a', day: '1', change: { state: 'making' } }, { client: 'b', day: '2', change: { state: 'done' } }])
  assert.deepEqual([out.today, ...out.clients.map(c => c.state)], ['x', 'making', 'needs'])
})

test('the open client stays open when its date moves, and a stopped batch of another day doesn\'t take its place', () => {
  const clients = [{ id: 'a', day: '2027-01-10', state: 'needs' }, { id: 'a', day: '2026-12-02', state: 'stopped' }, { id: 'b', day: '2027-01-02', state: 'stopped' }]
  assert.deepEqual([openEntry(clients, 'a', '2026-12-02').state, openEntry(clients, 'a', '2027-01-02').day, openEntry(clients, 'a', null).day], ['stopped', '2027-01-10', '2027-01-10'])
  assert.deepEqual([openEntry(clients, 'b', 'x').day, openEntry(clients, 'c', 'x')], ['2027-01-02', null])
})

test('a batch that is only begun is told from a whole one', () => {
  const batch = { batch: 14, tasks: 9, more: false, whole: 20 }
  assert.equal(onlyPart({ batch }), true)
  assert.equal(onlyPart({ batch: { ...batch, tasks: 10 } }), false) // half or more: a smaller package is normal
  assert.equal(onlyPart({ batch: { ...batch, more: true } }), false) // not all of it was read
  assert.equal(onlyPart({ batch: { ...batch, whole: 0 } }), false)
  assert.equal(onlyPart({ batch: null }), false)
})

test('a renewal that passed without a batch is named on the entry of the next one', () => {
  const c = { day: '2027-01-01', last: '2026-12-01', lastMade: false, amounts: { static: 10 } }
  assert.equal(missedLast(c), '2026-12-01')
  assert.equal(missedLast({ ...c, lastMade: true }), null)
  assert.equal(missedLast({ ...c, day: '2026-12-01' }), null) // that one is the entry itself: late
  assert.equal(missedLast({ ...c, open: { day: '2026-12-01' } }), null) // already said
  assert.equal(missedLast({ ...c, amounts: { static: 0, remix: null } }), null) // media buying only
  assert.deepEqual([missedLast({ ...c, last: null }), missedLast({ ...c, test: true }), missedLast({ ...c, last: undefined, amounts: undefined })], [null, null, null])
})

test('a confirmation whose answer got lost is recognised as one\'s own', () => {
  const now = { state: 'confirmed', saved: { at: 't2', byId: 'me' } }, lost = { action: 'confirm', code: 'offline', before: { at: 't1' }, now, me: 'me' }
  assert.equal(wentThrough(lost), true)
  assert.equal(wentThrough({ ...lost, before: null }), true)
  assert.equal(wentThrough({ ...lost, now: { ...now, saved: { at: 't1', byId: 'me' } } }), false) // still the old one: it did not arrive
  assert.equal(wentThrough({ ...lost, now: { ...now, saved: { at: 't2', byId: 'other' } } }), false)
  assert.equal(wentThrough({ ...lost, now: { ...now, saved: { at: 't2' } }, me: undefined }), false)
  assert.equal(wentThrough({ ...lost, now: null }), false)
  assert.equal(wentThrough({ ...lost, code: 'changed' }), false) // a real no
  assert.deepEqual([wentThrough({ ...lost, action: 'undo', now: { state: 'needs', saved: null } }), wentThrough({ ...lost, action: 'undo' })], [true, false])
})

test('a moment is on the clock of the computer, with its day', () => {
  assert.equal(momentText(new Date(2026, 11, 24, 5, 7).toISOString()), '24 Dec 05:07')
})

test('a skipped renewal: with the done ones, by its next renewal, and in words', () => {
  const c = (name, state, next) => ({ name, state, day: '2027-02-01', next })
  const groups = groupClients([c('S', 'skipped', '2027-02-01'), c('D', 'done', '2027-01-30'), c('N', 'needs', '2027-02-01')])
  assert.deepEqual(groups.map(g => [g.key, g.clients.map(x => x.name).join(' ')]), [['now', 'N'], ['confirmed', ''], ['later', ''], ['done', 'D S']])
  assert.equal(daysText(['2027-02-01']), 'Mon 1 Feb')
  assert.equal(daysText(['2027-02-01', '2027-03-01', '2027-04-01']), 'Mon 1 Feb, Mon 1 Mar and Thu 1 Apr')
  assert.match(savedText({ by: 'Vanessa', at: '2027-01-25T06:12:00Z', asIs: true, skip: ['2027-02-01'] }), /^Skipped by Vanessa, 25 Jan \d\d:\d\d$/)
  assert.match(savedText({ by: 'Vanessa', at: '2027-01-25T06:12:00Z', asIs: true, skip: null }), /^Confirmed by Vanessa/)
  const now = { state: 'skipped', saved: { byId: 'v', at: 'x', skip: ['2027-02-01'] } }
  assert.equal(wentThrough({ action: 'skip', code: 'offline', before: null, now, me: 'v' }), true)
  assert.equal(wentThrough({ action: 'skip', code: 'offline', before: null, now, me: 'jhon' }), false)
})
