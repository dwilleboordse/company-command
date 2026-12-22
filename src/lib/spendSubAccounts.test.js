import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSpendPayload, summarizeSpend } from './spendAnalytics.js'
import { weeklyShareTrend } from './spendTrends.js'
import { buildSpendLeaderboard } from './spendLeaderboard.js'
import { missingSubAccounts, parseSubAccountInput, rollUpSpendEntries, snapshotSpendEntries, spendPartFor, spendSubAccounts, subAccountChoices, subAccountSummaries } from './spendSubAccounts.js'

const plain = { id: 'c-plain', name: 'Plain' }
const fresh = { id: 'c-fresh', name: 'Freshguard', spend_sub_accounts: ['NL', 'DE'] }
const row = (id, client_id, week_start, sub_account, ddu_spend, total_spend, extra = {}) => ({ id, client_id, week_start, sub_account, ddu_spend, total_spend, notes: '', ...extra })

test('sub-account list is trimmed, de-duplicated without case and never throws on bad data', () => {
  assert.deepEqual(spendSubAccounts({ spend_sub_accounts: [' NL ', 'de', 'DE', '', null, 7] }), ['NL', 'de'])
  assert.deepEqual(spendSubAccounts({ spend_sub_accounts: 'NL,DE' }), [])
  assert.deepEqual(spendSubAccounts({}), [])
  assert.deepEqual(spendSubAccounts(null), [])
})

test('sub-account input: commas or new lines, at least two, unique, bounded', () => {
  assert.deepEqual(parseSubAccountInput(' NL, DE \n BE '), ['NL', 'DE', 'BE'])
  assert.deepEqual(parseSubAccountInput(''), [])
  assert.deepEqual(parseSubAccountInput(' , '), [])
  assert.throws(() => parseSubAccountInput('NL'), /at least two/)
  assert.throws(() => parseSubAccountInput('NL, nl'), /different name/)
  assert.throws(() => parseSubAccountInput('a,b,c,d,e,f,g,h,i'), /at most 8/)
  assert.throws(() => parseSubAccountInput(`NL, ${'x'.repeat(41)}`), /40 characters or fewer/)
})

test('a client without sub-accounts keeps its row as is (same object)', () => {
  const only = row('e1', 'c-plain', '2026-12-14', '', 50, 100)
  const [result] = rollUpSpendEntries([only], [plain])
  assert.equal(result, only)
  // Rows loaded before the column existed have no sub_account at all.
  const legacy = { id: 'e0', client_id: 'c-plain', week_start: '2026-12-07', ddu_spend: 5, total_spend: 10 }
  assert.equal(rollUpSpendEntries([legacy], [plain])[0], legacy)
})

test('NL + DE add up to one client entry that keeps its parts', () => {
  const nl = row('n1', 'c-fresh', '2026-12-14', 'NL', 30, 100, { meta_spend: 30, meta_total_spend: 100, notes: 'NL note', updated_at: '2026-12-15T09:00:00Z' })
  const de = row('d1', 'c-fresh', '2026-12-14', 'DE', 20, 50, { meta_spend: null, meta_total_spend: null, updated_at: '2026-12-15T10:00:00Z' })
  const [entry] = rollUpSpendEntries([de, nl], [fresh])
  assert.equal(entry.client_id, 'c-fresh')
  assert.equal(entry.ddu_spend, 50)
  assert.equal(entry.total_spend, 150)
  assert.equal(entry.meta_spend, null, 'DE has no platform split, so no summed platform figure')
  assert.equal(entry.meta_total_spend, null)
  assert.equal(entry.tiktok_spend, undefined, 'fields nobody loaded stay absent')
  assert.deepEqual(entry.parts.map(part => part.sub_account), ['NL', 'DE'], 'configured order')
  assert.equal(entry.notes, 'NL: NL note')
  assert.equal(entry.updated_at, '2026-12-15T10:00:00Z')
  const summary = summarizeSpend([entry])
  assert.equal(summary.entries, 1, 'one client-week, not two rows')
  assert.equal(summary.total, 150)
})

test('roll-up keeps weeks and clients apart and returns newest week first', () => {
  const rows = [
    row('a', 'c-fresh', '2026-12-07', 'NL', 1, 10), row('b', 'c-fresh', '2026-12-14', 'NL', 2, 20),
    row('c', 'c-fresh', '2026-12-14', 'DE', 3, 30), row('d', 'c-plain', '2026-12-14', '', 4, 40),
  ]
  const result = rollUpSpendEntries(rows, [fresh, plain])
  assert.deepEqual(result.map(entry => [entry.client_id, entry.week_start, entry.total_spend]),
    [['c-plain', '2026-12-14', 40], ['c-fresh', '2026-12-14', 50], ['c-fresh', '2026-12-07', 10]])
})

test('two rows for a client with no sub-accounts configured are still summed, never dropped', () => {
  const rows = [row('x', 'c-plain', '2026-12-14', '', 1, 10), row('y', 'c-plain', '2026-12-14', 'EU', 2, 20)]
  const [entry] = rollUpSpendEntries(rows, [plain])
  assert.equal(entry.total_spend, 30)
  assert.deepEqual(entry.missingSubAccounts, [])
})

test('log form finds the right part and offers the configured sub-accounts', () => {
  const nl = row('n1', 'c-fresh', '2026-12-14', 'NL', 30, 100)
  const [entry] = rollUpSpendEntries([nl], [fresh])
  assert.equal(spendPartFor(entry, 'NL'), nl)
  assert.equal(spendPartFor(entry, 'nl'), nl)
  assert.equal(spendPartFor(entry, 'DE'), null)
  assert.equal(spendPartFor(undefined, 'NL'), null)
  const plainRow = row('p', 'c-plain', '2026-12-14', '', 1, 2)
  assert.equal(spendPartFor(plainRow, ''), plainRow)
  assert.deepEqual(subAccountChoices(fresh, entry), ['NL', 'DE'])
  assert.deepEqual(subAccountChoices(plain, plainRow), [''])
  assert.deepEqual(subAccountChoices(plain, undefined), [])
  // A row saved under a label that was later removed stays reachable.
  const [old] = rollUpSpendEntries([row('o', 'c-fresh', '2026-12-14', 'BE', 1, 2)], [fresh])
  assert.deepEqual(subAccountChoices(fresh, old), ['NL', 'DE', 'BE'])
})

test('sub-account lines sum each sub-account across a month of entries', () => {
  const rows = [
    row('a', 'c-fresh', '2026-12-07', 'NL', 10, 100), row('b', 'c-fresh', '2026-12-07', 'DE', 5, 10),
    row('c', 'c-fresh', '2026-12-14', 'NL', 20, 100),
  ]
  const lines = subAccountSummaries(fresh, rollUpSpendEntries(rows, [fresh]))
  assert.deepEqual(lines.map(line => [line.subAccount, line.ddu, line.total, line.entries]), [['NL', 30, 200, 2], ['DE', 5, 10, 1]])
  assert.equal(lines[0].share, 15)
  assert.equal(lines[1].part.id, 'b', 'single row in the period is editable')
  assert.equal(lines[0].part, null, 'several weeks: no single row to edit')
  const empty = subAccountSummaries(fresh, [])
  assert.deepEqual(empty.map(line => [line.subAccount, line.entries, line.complete]), [['NL', 0, false], ['DE', 0, false]])
})

test('save payload carries the sub-account; plain clients save with an empty one', () => {
  const form = { mode: 'totals', total_spend: '100', ddu_spend: '40', notes: '' }
  const context = { clientId: 'c-fresh', weekStart: '2026-12-14', enteredBy: 'u1' }
  assert.equal(buildSpendPayload(form, { ...context, subAccount: ' NL ' }).sub_account, 'NL')
  assert.equal(buildSpendPayload(form, context).sub_account, '')
})

test('trend and leaderboard see the summed client-week, not one part', () => {
  const rows = [
    row('a', 'c-fresh', '2026-12-07', 'NL', 10, 100), row('b', 'c-fresh', '2026-12-07', 'DE', 10, 100),
    row('c', 'c-fresh', '2026-12-14', 'NL', 30, 100), row('d', 'c-fresh', '2026-12-14', 'DE', 10, 100),
  ]
  const entries = rollUpSpendEntries(rows, [fresh])
  const trend = weeklyShareTrend(entries, '2026-12-14')
  assert.equal(trend.current, 20)
  assert.equal(trend.previous, 10)
  const board = buildSpendLeaderboard({
    clients: [{ ...fresh, cs_ids: ['cs1'] }], members: [{ id: 'cs1', full_name: 'CS', position: 'Creative Strategist', is_active: true }],
    entries, period: { start: '2026-12-07', end: '2026-12-14' },
  })
  assert.equal(board.summary.duplicateEntries, 0)
  assert.equal(board.summary.total, 400)
})

test('platform figures are summed when every part has them', () => {
  const rows = [row('n', 'c-fresh', '2026-12-14', 'NL', 10, 40, { meta_spend: 10, meta_total_spend: 40 }), row('d', 'c-fresh', '2026-12-14', 'DE', 5, 20, { meta_spend: 5, meta_total_spend: 20 })]
  const [entry] = rollUpSpendEntries(rows, [fresh])
  assert.equal(entry.meta_spend, 15)
  assert.equal(entry.meta_total_spend, 60)
})

test('frozen review snapshot: plain lines untouched, split lines get their parts back', () => {
  const plainLine = { client_id: 'c-plain', week_start: '2026-12-14', ddu_spend: 4, total_spend: 40 }
  const splitLine = { client_id: 'c-fresh', week_start: '2026-12-14', ddu_spend: 30, total_spend: 100, parts: [{ sub_account: 'NL', ddu_spend: 30, total_spend: 100 }] }
  const [first, second] = snapshotSpendEntries([plainLine, splitLine], [plain, fresh])
  assert.equal(first, plainLine)
  assert.deepEqual(second.parts, [{ sub_account: 'NL', ddu_spend: 30, total_spend: 100, client_id: 'c-fresh', week_start: '2026-12-14' }])
  assert.ok('missingSubAccounts' in second)
  assert.deepEqual(snapshotSpendEntries(null), [])
})

test('missing sub-accounts: each needs a complete row, compared without case', () => {
  const nl = row('n', 'c-fresh', '2026-12-14', 'nl', 10, 100)
  assert.deepEqual(missingSubAccounts([nl], ['NL', 'DE']), ['DE'])
  assert.deepEqual(missingSubAccounts([], ['NL', 'DE']), ['NL', 'DE'])
  assert.deepEqual(missingSubAccounts([nl, row('d', 'c-fresh', '2026-12-14', 'DE', 0, 0)], ['NL', 'DE']), [], 'zero spend counts as logged')
  const broken = row('d', 'c-fresh', '2026-12-14', 'DE', 5, null)
  assert.deepEqual(missingSubAccounts([nl, broken], ['NL', 'DE']), ['DE'], 'an incomplete row does not count')
  assert.deepEqual(missingSubAccounts([nl], []), [])
})

test('a complete whole-client row covers a split week; an incomplete one does not', () => {
  const whole = row('w', 'c-fresh', '2026-11-30', '', 40, 100)
  assert.deepEqual(missingSubAccounts([whole], ['NL', 'DE']), [])
  assert.deepEqual(missingSubAccounts([{ ...whole, total_spend: null }], ['NL', 'DE']), ['NL', 'DE'])
  // Through the roll-up: an old week stays logged after Freshguard is split.
  const [entry] = rollUpSpendEntries([whole], [fresh])
  assert.deepEqual(entry.missingSubAccounts, [])
  assert.equal(summarizeSpend([entry]).loggedClients, 1)
})

test('a half-logged split week is incomplete everywhere: status, share and logged count', () => {
  const [entry] = rollUpSpendEntries([row('n', 'c-fresh', '2026-12-14', 'NL', 30, 100)], [fresh])
  assert.deepEqual(entry.missingSubAccounts, ['DE'])
  const summary = summarizeSpend([entry])
  assert.equal(summary.loggedClients, 0)
  assert.equal(summary.incomplete, 1)
  assert.equal(summary.share, null)
  assert.equal(summary.total, 100, 'what is saved still shows')
  const [frozen] = snapshotSpendEntries([{ client_id: 'c-fresh', week_start: '2026-12-14', ddu_spend: 30, total_spend: 100, parts: [{ sub_account: 'NL', ddu_spend: 30, total_spend: 100 }] }], [fresh])
  assert.deepEqual(frozen.missingSubAccounts, ['DE'])
})

test('Incubator timeline: a half-logged split week is not logged, a full one counts its sum', async () => {
  const { weeklyTimeline } = await import('./incubator.js')
  const half = rollUpSpendEntries([row('n', 'c-fresh', '2026-12-14', 'NL', 30, 100)], [fresh])
  const full = rollUpSpendEntries([row('n2', 'c-fresh', '2026-12-07', 'NL', 30, 100), row('d2', 'c-fresh', '2026-12-07', 'DE', 20, 50)], [fresh])
  const timeline = weeklyTimeline({ spend: [...half, ...full], lastWeek: '2026-12-14', weeks: 2 })
  const byWeek = Object.fromEntries(timeline.map(item => [item.week, item]))
  assert.equal(byWeek['2026-12-14'].spendLogged, false)
  assert.equal(byWeek['2026-12-14'].ddu, null)
  assert.equal(byWeek['2026-12-07'].spendLogged, true)
  assert.equal(byWeek['2026-12-07'].ddu, 50)
  assert.equal(byWeek['2026-12-07'].total, 150)
})
