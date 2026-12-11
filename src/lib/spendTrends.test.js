import test from 'node:test'
import assert from 'node:assert/strict'
import { currentSpendMonth, latestDueSpendMonth, formatShareChange, monthlyShareTrend, shareChange, shiftSpendMonth, spendInMonth, spendMonthCoverage, spendMonthLabel, spendMonthWeeks, spendWeekKey, spendWeekMonth, spendCalendarTrend, weeklyShareTrend } from './spendTrends.js'
import { summarizeSpend } from './spendAnalytics.js'

const row = (week_start, ddu_spend, total_spend, client_id = 'c') => ({ client_id, week_start, ddu_spend, total_spend })

test('a week belongs to the month holding most of its days (its Thursday)', () => {
  assert.equal(spendWeekMonth('2026-11-30'), '2026-12') // Nov 30 – Dec 6: 6 of 7 days in December
  assert.equal(spendWeekMonth('2026-11-23'), '2026-11')
  assert.equal(spendWeekMonth('2026-10-26'), '2026-10') // Oct 26 – Nov 1: Thursday Oct 29
  assert.equal(spendWeekMonth('2026-12-28'), '2026-12') // Dec 28 – Jan 3: Thursday Dec 31, 4 days in December
  assert.equal(spendWeekMonth('2025-12-29'), '2026-01') // Dec 29 – Jan 4: Thursday Jan 1, 4 days in January
  assert.equal(spendWeekMonth('2029-12-31'), '2030-01')
  assert.equal(spendWeekMonth('2027-12-27'), '2027-12') // Thursday Dec 30, 2027
  assert.equal(spendWeekMonth('2028-12-25'), '2028-12') // Thursday Dec 28, 2028
  assert.equal(spendWeekMonth('2026-04-05'), '2026-04') // legacy Sunday row
  assert.equal(spendWeekMonth('not a date'), null)
})

test('month weeks list every Monday week whose Thursday is in the month, across the year boundary', () => {
  assert.deepEqual(spendMonthWeeks('2026-11'), ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'])
  assert.deepEqual(spendMonthWeeks('2026-12'), ['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
  assert.deepEqual(spendMonthWeeks('2027-01'), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25'])
  assert.deepEqual(spendMonthWeeks('2026-01'), ['2025-12-29', '2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'])
  assert.deepEqual(spendMonthWeeks('2025-12'), ['2025-12-01', '2025-12-08', '2025-12-15', '2025-12-22'])
  assert.deepEqual(spendMonthWeeks('2026-10'), ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'])
  assert.deepEqual(spendMonthWeeks('2026-13'), [])
  // Every Monday of 2026-2028 lands in exactly one month list.
  const seen = new Map()
  for (let month = '2026-01'; month <= '2028-12'; month = shiftSpendMonth(month, 1)) {
    for (const week of spendMonthWeeks(month)) {
      assert.equal(new Date(`${week}T12:00:00`).getDay(), 1)
      assert.equal(seen.has(week), false)
      seen.set(week, month)
    }
  }
  assert.equal(seen.size, 157)
})

test('month grouping moves the Nov 30 week into December so December is not empty', () => {
  const entries = [row('2026-10-26', 2190, 131918), row('2026-11-02', 6492, 287610), row('2026-11-30', 10263, 246865)]
  assert.deepEqual(spendInMonth(entries, '2026-12').map(e => e.week_start), ['2026-11-30'])
  assert.deepEqual(spendInMonth(entries, '2026-11').map(e => e.week_start), ['2026-11-02'])
  assert.deepEqual(spendInMonth(entries, '2026-10').map(e => e.week_start), ['2026-10-26'])
})

test('month navigation and labels', () => {
  assert.equal(shiftSpendMonth('2026-12', 1), '2027-01')
  assert.equal(shiftSpendMonth('2027-01', -1), '2026-12')
  assert.equal(shiftSpendMonth('2026-03', -14), '2025-01')
  assert.equal(shiftSpendMonth('bad', 1), null)
  assert.equal(spendMonthLabel('2026-12'), 'December 2026')
  assert.match(currentSpendMonth(new Date('2026-12-12T12:00:00Z')), /^2026-12$/)
})

test('share change is in percentage points and never NaN or Infinity', () => {
  assert.deepEqual(shareChange(15.3, 13.3), { direction: 'up', points: 2, current: 15.3, previous: 13.3 })
  assert.equal(shareChange(1.2, 1.2).direction, 'flat')
  assert.equal(shareChange(4.04, 4.0).direction, 'flat') // rounds to 0.0 pts
  assert.equal(shareChange(15.36, 13.34).points, 2.1) // 15.4% shown minus 13.3% shown
  assert.equal(shareChange(3.5, 3.6).direction, 'down')
  for (const [a, b] of [[null, 10], [10, null], [NaN, 1], [1, Infinity], [undefined, undefined]]) {
    const change = shareChange(a, b)
    assert.equal(change.direction, 'none')
    assert.equal(change.points, null)
  }
  assert.equal(formatShareChange(shareChange(15.3, 13.3)), '▲ +2.0 pts')
  assert.equal(formatShareChange(shareChange(3.5, 3.6)), '▼ −0.1 pts')
  assert.equal(formatShareChange(shareChange(0, 0)), '■ 0.0 pts')
  assert.equal(formatShareChange(shareChange(null, 2)), null)
  assert.equal(Object.is(shareChange(5, 5).points, -0), false)
  assert.equal(Object.is(shareChange(4.04, 4.06).points, -0), false)
})

test('share change matches the shares as the page shows them (toFixed)', () => {
  // 4.35 and 0.15 are stored just below the half, so toFixed(1) shows 4.3% and 0.1%.
  assert.equal((4.35).toFixed(1), '4.3')
  assert.equal(formatShareChange(shareChange(4.35, 4.25)), '■ 0.0 pts') // 4.3% shown vs 4.3% shown
  assert.equal(formatShareChange(shareChange(87 / 2000 * 100, 4.3)), '■ 0.0 pts') // 4.35% share
  assert.equal(formatShareChange(shareChange(3 / 2000 * 100, 0)), '▲ +0.1 pts') // 0.15% shown as 0.1%
  // Every share a client could have, against every displayed pair, stays in step.
  for (let ddu = 0; ddu <= 400; ddu += 1) {
    for (const total of [400, 800, 2000, 8000]) {
      if (ddu > total) continue
      const now = ddu / total * 100
      const shownChange = Number(now.toFixed(1)) - Number((12.3).toFixed(1))
      assert.equal(shareChange(now, 12.3).points, Number(shownChange.toFixed(1)) || 0)
    }
  }
})

test('weekly trend compares with the previous logged week that has a share', () => {
  const entries = [row('2026-11-30', 153, 1000), row('2026-11-23', 0, 0), row('2026-11-16', 133, 1000), row('2026-11-09', 50, 1000)]
  const trend = weeklyShareTrend(entries, '2026-11-30')
  assert.equal(trend.direction, 'up')
  assert.equal(trend.points, 2)
  assert.equal(trend.previousWeek, '2026-11-16') // zero-spend week skipped
  assert.equal(weeklyShareTrend(entries, '2026-11-09').isNew, true)
  assert.equal(weeklyShareTrend(entries, '2026-11-09').direction, 'none')
  // Not logged this week: no change, but the previous share is still known.
  const notLogged = weeklyShareTrend(entries, '2026-12-07')
  assert.equal(notLogged.direction, 'none')
  assert.equal(notLogged.previous.toFixed(1), '15.3')
  // Earlier rows exist but none has spend: not "new", just no comparison.
  const zeros = weeklyShareTrend([row('2026-11-23', 0, 0), row('2026-11-30', 10, 100)], '2026-11-30')
  assert.equal(zeros.direction, 'none')
  assert.equal(zeros.isNew, false)
  // Incomplete earlier entry (DDU above total) has no share and is skipped.
  assert.equal(weeklyShareTrend([row('2026-11-23', 200, 100), row('2026-11-30', 10, 100)], '2026-11-30').previousWeek, null)
})

test('weekly trend on saved Tiba Toes weeks: Nov 30 week vs Nov 23 week', () => {
  const tiba = [row('2026-11-16', 37864.7, 246952.92), row('2026-11-23', 37863.57, 284923.54), row('2026-11-30', 38918.61, 257604.28)]
  const trend = weeklyShareTrend(tiba, '2026-11-30')
  assert.equal(trend.previous.toFixed(1), '13.3')
  assert.equal(trend.current.toFixed(1), '15.1')
  assert.equal(trend.points, 1.8)
  assert.equal(formatShareChange(trend), '▲ +1.8 pts')
  assert.equal(weeklyShareTrend(tiba, '2026-11-23').points, -2)
})

test('monthly trend compares month share (sum of DDU / sum of total) with the previous month', () => {
  // Kimbo figures, as saved.
  const kimbo = [
    row('2026-10-12', 9076.42, 380288.64), row('2026-10-19', 2201.08, 98671.56), row('2026-10-26', 2189.99, 131917.68),
    row('2026-11-02', 6492.32, 287609.68), row('2026-11-09', 9640.6, 254365.09), row('2026-11-16', 6469, 160453),
    row('2026-11-23', 11515, 275579), row('2026-11-30', 10262.78, 246864.65),
  ]
  const november = summarizeSpend(spendInMonth(kimbo, '2026-11'))
  assert.equal(november.completeEntries, 4)
  assert.equal(november.share.toFixed(1), '3.5')
  const trend = monthlyShareTrend(kimbo, '2026-11')
  assert.equal(trend.previousMonth, '2026-10')
  assert.equal(trend.previous.toFixed(1), '2.2')
  assert.equal(trend.direction, 'up')
  assert.equal(trend.points, 1.3)
  const december = monthlyShareTrend(kimbo, '2026-12')
  assert.equal(december.current.toFixed(1), '4.2')
  assert.equal(december.points, 0.7)
  // Weighted, not an average of weekly shares: one big week dominates.
  const weighted = monthlyShareTrend([row('2026-11-02', 1, 1), row('2026-11-09', 0, 99)], '2026-11')
  assert.equal(weighted.current, 1)
  // First month with data is "new"; a gap month after earlier data is not.
  assert.equal(monthlyShareTrend(kimbo, '2026-10').isNew, true)
  assert.equal(monthlyShareTrend([row('2026-09-14', 0, 94020), row('2026-11-02', 1, 10)], '2026-11').isNew, false)
  assert.equal(monthlyShareTrend([], '2026-11').direction, 'none')
  // A client with nothing logged is never shown as "new".
  assert.equal(monthlyShareTrend([], '2026-11').isNew, false)
  assert.equal(weeklyShareTrend([], '2026-11-30').isNew, false)
})

test('month coverage counts due weeks and lists the missing ones', () => {
  // Hairillusion in November 2026: only Nov 2 was logged.
  const hair = [row('2026-10-19', 9793, 9793), row('2026-11-02', 0, 5780)]
  assert.deepEqual(spendMonthCoverage(hair, '2026-11', '2026-11-30'), {
    weeks: ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'], due: ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'],
    logged: ['2026-11-02'], missing: ['2026-11-09', '2026-11-16', '2026-11-23'],
  })
  // Mid-December: only the Nov 30 week is due yet.
  const december = spendMonthCoverage([row('2026-11-30', 1, 10)], '2026-12', '2026-11-30')
  assert.deepEqual(december.due, ['2026-11-30'])
  assert.deepEqual(december.missing, [])
  // Incomplete entries do not count as logged; legacy Sunday rows map to their Monday week.
  assert.deepEqual(spendMonthCoverage([row('2026-11-09', null, 10)], '2026-11', '2026-11-30').logged, [])
  assert.equal(spendWeekKey('2026-04-05'), '2026-04-06')
  assert.deepEqual(spendMonthCoverage([row('2026-04-05', 1, 10)], '2026-04', '2026-04-27').logged, ['2026-04-06'])
})

test('the Monthly tab opens on the month of the latest due week, never on an empty new month', () => {
  // Dubai noon on each day; weeks start on Monday and count in the month holding their Thursday
  const at = (day) => latestDueSpendMonth(new Date(`${day}T08:00:00Z`))
  assert.equal(at('2026-12-12'), '2026-12') // due week Nov 30 - Dec 6 counts in December
  assert.equal(at('2026-12-03'), '2026-11') // due week Nov 23 - 29, December has nothing due yet
  assert.equal(at('2027-01-02'), '2026-12') // due week Dec 21 - 27
  assert.equal(at('2027-01-05'), '2026-12') // due week Dec 28 - Jan 3 has 4 days in December
  assert.equal(at('2027-01-12'), '2027-01') // due week Jan 4 - 10
})

test('a legacy row lands in the month of the Monday week it is saved under', () => {
  // Sunday Sep 27, 2026: its Wednesday is Sep 30, but it is saved under the
  // Monday week of Sep 28, whose Thursday is Oct 1, an October week.
  assert.equal(spendWeekKey('2026-09-27'), '2026-09-28')
  assert.equal(spendWeekMonth('2026-09-27'), '2026-10')
  assert.ok(spendMonthWeeks('2026-10').includes(spendWeekKey('2026-09-27')))
  assert.deepEqual(spendInMonth([row('2026-09-27', 1, 10)], '2026-09'), [])
  // Every weekday of 2026 agrees with its Monday week.
  for (let day = new Date('2026-01-01T12:00:00'); day.getFullYear() === 2026; day.setDate(day.getDate() + 1)) {
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    assert.ok(spendMonthWeeks(spendWeekMonth(key)).includes(spendWeekKey(key)), key)
  }
})

test('the Analytics monthly chart uses the Monthly tab month rule', () => {
  const entries = [
    row('2026-10-26', 1, 10), row('2026-11-02', 2, 10), row('2026-11-09', 2, 10),
    row('2026-11-16', 2, 10), row('2026-11-23', 2, 10), row('2026-11-30', 5, 10),
    row('2026-12-07', 1, 10, 'other'),
  ]
  const period = { start: '2026-10-01', end: '2026-12-06' }
  const points = spendCalendarTrend(entries, period, 'month')
  assert.deepEqual(points.map(point => point.key), ['2026-10', '2026-11', '2026-12'])
  const [oct, nov, dec] = points
  assert.equal(oct.entries, 1)
  assert.equal(nov.entries, 4) // Nov 30 is a December week
  assert.equal(nov.share, summarizeSpend(spendInMonth(entries, '2026-11')).share)
  assert.equal(dec.entries, 1) // Dec 7 is after the period end
  assert.equal(dec.ddu, 5)
  assert.equal(nov.fullLabel, 'November 2026')
  // Yearly: Dec 29, 2025 – Jan 4, 2026 is a 2026 week.
  const yearly = spendCalendarTrend([row('2025-12-29', 1, 4), row('2025-12-22', 1, 4)], { start: '2025-12-01', end: '2026-01-31' }, 'year')
  assert.deepEqual(yearly.map(point => [point.key, point.entries]), [['2025', 1], ['2026', 1]])
  assert.deepEqual(spendCalendarTrend(entries, { start: '2026-12-01', end: '2026-11-01' }), [])
})
