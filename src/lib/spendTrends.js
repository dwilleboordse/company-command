import { dateKey, parseReportingDate } from './reportingPeriods.js'
import { planToday } from './planReview.js'
import { isCompleteSpendEntry, lastCompletedSpendWeek, summarizeSpend } from './spendAnalytics.js'

// Month rule for the Monthly overview: a logging week belongs to the month that
// holds most of its seven days. That is the month of the day three days after
// week_start (the Thursday of a Monday-start week). So Nov 30 – Dec 6 is a
// December week, Dec 28, 2026 – Jan 3, 2027 is a December week (4 days in
// December) and Dec 29, 2025 – Jan 4, 2026 is a January week.
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function validMonth(month) {
  return typeof month === 'string' && MONTH_PATTERN.test(month)
}

// Uses the Monday week the row is saved under (spendWeekKey), so a legacy row
// always lands in the same month as its week in spendMonthWeeks and coverage.
export function spendWeekMonth(weekStart) {
  const monday = parseReportingDate(spendWeekKey(weekStart))
  return monday ? dateKey(addDays(monday, 3)).slice(0, 7) : null
}

// The Monday-start logging week a saved row belongs to. Legacy rows that start
// on another weekday map to the Monday week holding most of their days.
export function spendWeekKey(weekStart) {
  const date = parseReportingDate(weekStart)
  if (!date) return null
  const middle = addDays(date, 3)
  return dateKey(addDays(middle, -((middle.getDay() + 6) % 7)))
}

export function spendMonthWeeks(month) {
  if (!validMonth(month)) return []
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(year, monthNumber - 1, 1)
  // First Monday whose Thursday falls in this month: the Monday of the week
  // that holds the month's first Thursday.
  const firstThursday = addDays(first, (4 - first.getDay() + 7) % 7)
  const weeks = []
  for (let monday = addDays(firstThursday, -3); spendWeekMonth(dateKey(monday)) === month; monday = addDays(monday, 7)) {
    weeks.push(dateKey(monday))
  }
  return weeks
}

export function spendInMonth(entries, month) {
  return entries.filter(row => spendWeekMonth(row.week_start) === month)
}

// Monthly and yearly chart points on the Analytics tab, by the same month rule
// as the Monthly tab, so both show the same numbers for a month. Rows are
// those in the period (by week_start); each point is the month or year that
// holds most of a row's week.
export function spendCalendarTrend(entries, period, grain = 'month') {
  const first = spendWeekMonth(period?.start)
  const last = spendWeekMonth(period?.end)
  if (!first || !last || first > last) return []
  const inPeriod = entries.filter(row => row.week_start >= period.start && row.week_start <= period.end)
  const keyOf = row => {
    const month = spendWeekMonth(row.week_start)
    return month && grain === 'year' ? month.slice(0, 4) : month
  }
  const points = []
  const start = grain === 'year' ? `${first.slice(0, 4)}-01` : first
  for (let month = start; month <= last; month = shiftSpendMonth(month, grain === 'year' ? 12 : 1)) {
    const key = grain === 'year' ? month.slice(0, 4) : month
    const [year, monthNumber] = month.split('-').map(Number)
    const date = new Date(year, monthNumber - 1, 1)
    points.push({
      key,
      label: grain === 'year' ? key : date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
      fullLabel: grain === 'year' ? key : spendMonthLabel(month),
      ...summarizeSpend(inPeriod.filter(row => keyOf(row) === key)),
    })
  }
  return points
}

export function shiftSpendMonth(month, amount) {
  if (!validMonth(month)) return null
  const [year, monthNumber] = month.split('-').map(Number)
  return dateKey(new Date(year, monthNumber - 1 + amount, 1)).slice(0, 7)
}

export function currentSpendMonth(today = new Date()) {
  return planToday(today).slice(0, 7)
}

// The month the Monthly tab opens on: the month of the latest week that is due for logging, so the
// first days of a month (no week due yet) still open on a month with numbers in it.
export function latestDueSpendMonth(today = new Date()) {
  return spendWeekMonth(lastCompletedSpendWeek(today))
}

export function spendMonthLabel(month) {
  if (!validMonth(month)) return ''
  const [year, monthNumber] = month.split('-').map(Number)
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

const finiteShare = value => (typeof value === 'number' && Number.isFinite(value) ? value : null)

// Same rounding as the page's toFixed(1). Math.round(value * 10) / 10 differs
// on values such as 0.15 or 4.35 (shown as 0.1% and 4.3%, but rounded up).
const oneDecimal = value => Number(value.toFixed(1))

// Change in DDU share, in percentage points (15.3% vs 13.3% = +2.0 pts).
// Both shares are rounded to the one decimal the page shows before
// subtracting, so the change always matches the two figures on screen, and
// "0.0 pts" is always flat.
export function shareChange(current, previous) {
  const now = finiteShare(current)
  const before = finiteShare(previous)
  if (now === null || before === null) return { direction: 'none', points: null, current: now, previous: before }
  const points = oneDecimal(oneDecimal(now) - oneDecimal(before))
  const direction = points > 0 ? 'up' : points < 0 ? 'down' : 'flat'
  return { direction, points: points === 0 ? 0 : points, current: now, previous: before }
}

// This week's share vs the client's most recent earlier week that has a share
// (complete entry with total spend above zero). Earlier weeks with zero spend
// are skipped, because a share cannot be worked out for them.
export function weeklyShareTrend(clientEntries, week) {
  const current = summarizeSpend(clientEntries.filter(row => row.week_start === week)).share
  const earlier = clientEntries.filter(row => typeof row.week_start === 'string' && row.week_start < week)
  const weeks = [...new Set(earlier.map(row => row.week_start))].sort().reverse()
  for (const previousWeek of weeks) {
    const previous = summarizeSpend(earlier.filter(row => row.week_start === previousWeek)).share
    if (previous !== null) return { ...shareChange(current, previous), previousWeek }
  }
  return { ...shareChange(current, null), previousWeek: null, isNew: current !== null && !earlier.length }
}

// This month's share vs the previous calendar month's, both using the month rule above.
export function monthlyShareTrend(clientEntries, month) {
  const previousMonth = shiftSpendMonth(month, -1)
  const current = summarizeSpend(spendInMonth(clientEntries, month)).share
  const previous = summarizeSpend(spendInMonth(clientEntries, previousMonth)).share
  const firstMonth = spendMonthWeeks(month)[0] || `${month}-01`
  const isNew = !clientEntries.some(row => typeof row.week_start === 'string' && row.week_start < firstMonth)
  return { ...shareChange(current, previous), previousMonth, isNew: current !== null && previous === null && isNew }
}

// Which of the month's weeks are due (ended by the last completed logging week)
// and which of those have no complete entry yet.
export function spendMonthCoverage(clientEntries, month, lastDueWeek) {
  const weeks = spendMonthWeeks(month)
  const due = weeks.filter(week => week <= lastDueWeek)
  const complete = new Set(clientEntries.filter(isCompleteSpendEntry).map(row => spendWeekKey(row.week_start)))
  const logged = due.filter(week => complete.has(week))
  return { weeks, due, logged, missing: due.filter(week => !complete.has(week)) }
}

export function formatShareChange(change) {
  if (!change || change.points === null) return null
  const arrow = change.direction === 'up' ? '▲' : change.direction === 'down' ? '▼' : '■'
  const sign = change.points > 0 ? '+' : change.points < 0 ? '−' : ''
  return `${arrow} ${sign}${Math.abs(change.points).toFixed(1)} pts`
}
