// HR Log (CEO and management only): the HR issue log in the CCC, same fields as the ClickUp form
// "HR Issue Tracking Log". Its old entries stay in ClickUp (Vanessa, 26 Nov 2026: start fresh).

import { dateKey, parseReportingDate } from './reportingPeriods.js'

export const HR_LOG_TABLE = 'hr_log_entries'
export const HR_TOPICS_TABLE = 'hr_log_topics'
export const HR_STATUSES = ['Open', 'Escalated', 'No Action']
// Vanessa, 11 Dec 2026. The HR Log bot in Slack writes exactly these strings.
export const CATEGORY_OPTIONS = ['Complaint', 'Compliment', 'Leave of Absence']
export const SEVERITY_BY_CATEGORY = {
  Complaint: ['Minor', 'Moderate', 'Critical'],
  Compliment: ['Notable', 'Commendable', 'Outstanding'],
  'Leave of Absence': ['Not applicable'],
}
export const SEVERITY_OPTIONS = [...new Set(Object.values(SEVERITY_BY_CATEGORY).flat())]
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const EMPTY_ENTRY = {
  subject: '', team_member: '', what_happened: '', incident_date: '',
  status: 'No Action', category: 'Complaint', severity: 'Minor', topic_category: '',
  slack_link: '', message_link: '', follow_up: false, follow_up_date: '', consequences: false, what_consequences: '', agreements: '',
}

const clean = value => (typeof value === 'string' ? value.trim() : '')
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase()
// A real calendar day (YYYY-MM-DD), checked in local time so every time zone agrees.
const isDay = value => Boolean(parseReportingDate(value))
const isLink = value => /^https:\/\//.test(value) && value.length <= 500

// The listed spelling of a category ('complaint ' -> 'Complaint'), or null for anything else.
export function categoryKey(category) {
  return CATEGORY_OPTIONS.find(option => same(option, category)) ?? null
}

// A list plus the current value when it is not on the list, so an old or custom value still shows on edit.
function withCurrent(list, current) {
  const text = clean(current)
  return text && !list.some(option => same(option, text)) ? [...list, text] : list
}

export function categoryOptions(current) {
  return withCurrent(CATEGORY_OPTIONS, current)
}

// The severity levels for a category; a category off the list gets every level.
export function severityOptions(category, current) {
  const key = categoryKey(category)
  return withCurrent(key ? SEVERITY_BY_CATEGORY[key] : SEVERITY_OPTIONS, current)
}

// A new category keeps the severity when it fits, else takes the category's first level.
export function withCategory(form, category) {
  const key = categoryKey(category)
  const fits = !key || SEVERITY_BY_CATEGORY[key].some(level => same(level, form.severity))
  return { ...form, category, severity: fits ? form.severity : SEVERITY_BY_CATEGORY[key][0] }
}

export function entryForm(entry) {
  if (!entry) return { ...EMPTY_ENTRY }
  const form = {}
  for (const key of Object.keys(EMPTY_ENTRY)) {
    const value = entry[key]
    form[key] = typeof EMPTY_ENTRY[key] === 'boolean' ? value === true : (value ?? '')
  }
  // The pickers' own spelling ('complaint ' -> 'Complaint'), so a row in other capitals shows its real value, not the first option.
  const key = categoryKey(form.category)
  if (key) form.category = key
  const level = (key ? SEVERITY_BY_CATEGORY[key] : SEVERITY_OPTIONS).find(option => same(option, form.severity))
  if (level) form.severity = level
  return form
}

// The first problem, worded for the person filling the form, or '' when it can be saved.
// `saved` is the row being edited: a severity it already had stays allowed, so an old row can still be saved.
export function validateEntry(form, saved = null) {
  if (!clean(form.subject)) return 'Add a subject.'
  if (!clean(form.team_member)) return 'Say which team member this is about.'
  if (!clean(form.what_happened)) return 'Tell what happened.'
  if (clean(form.subject).length > 200) return 'The subject is too long (200 characters at most).'
  if (clean(form.team_member).length > 120) return 'The team member name is too long.'
  if (clean(form.what_happened).length > 5000) return 'What happened is too long (5,000 characters at most).'
  if (form.incident_date && !isDay(form.incident_date)) return 'The incident date is not a valid date.'
  if (!HR_STATUSES.includes(form.status)) return 'Pick a status: Open, Escalated or No Action.'
  if (!clean(form.category)) return 'Pick a category.'
  if (!clean(form.severity)) return 'Pick a severity level.'
  if (clean(form.category).length > 60 || clean(form.severity).length > 60) return 'Category and severity are 60 characters at most.'
  const key = categoryKey(form.category)
  if (key && !SEVERITY_BY_CATEGORY[key].some(level => same(level, form.severity)) && !(saved && same(saved.severity, form.severity))) {
    return `Pick a severity level for ${key.toLowerCase()}: ${SEVERITY_BY_CATEGORY[key].join(', ')}.`
  }
  if (clean(form.topic_category).length > 80) return 'The topic category is too long (80 characters at most).'
  if (clean(form.slack_link) && !isLink(clean(form.slack_link))) return 'The Slack link should be the full link, starting with https://'
  if (clean(form.message_link) && !isLink(clean(form.message_link))) return 'The forwarded message link should be the full link, starting with https://'
  if (form.follow_up && form.follow_up_date && !isDay(form.follow_up_date)) return 'The follow-up date is not a valid date.'
  if (clean(form.what_consequences).length > 2000 || clean(form.agreements).length > 2000) return 'Consequences and agreements are 2,000 characters at most.'
  return ''
}

// What is saved: trimmed text, empty optional fields as null, follow-up and consequence details only when ticked.
// `saved` is the row being edited. message_link is only sent when there is one to write or to clear, so saving
// keeps working on a database that does not have the column yet (PostgREST refuses unknown columns).
export function entryPayload(form, saved = null) {
  const opt = value => clean(value) || null
  return {
    subject: clean(form.subject),
    team_member: clean(form.team_member),
    what_happened: clean(form.what_happened),
    incident_date: form.incident_date || null,
    status: form.status,
    category: clean(form.category),
    severity: clean(form.severity),
    topic_category: opt(form.topic_category),
    slack_link: opt(form.slack_link),
    ...(clean(form.message_link) || saved?.message_link ? { message_link: opt(form.message_link) } : {}),
    follow_up: form.follow_up === true,
    follow_up_date: form.follow_up === true ? (form.follow_up_date || null) : null,
    consequences: form.consequences === true,
    what_consequences: form.consequences === true ? opt(form.what_consequences) : null,
    agreements: opt(form.agreements),
  }
}

// The calendar day of a timestamp where the reader is: logged at 00:30 on 1 Feb in Dubai or Manila is 1 Feb,
// though the database's UTC time still says 31 Jan.
export function localDay(timestamp) {
  if (!timestamp) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(timestamp))) return String(timestamp) // a plain day is already a day
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? String(timestamp).slice(0, 10) : dateKey(date)
}

// The day an entry belongs to: the incident date, or the day it was logged when no incident date was given.
export function entryDay(entry) {
  return entry.incident_date || localDay(entry.created_at)
}

// Defaults first, then anything already used, without duplicates (case-insensitive).
export function optionList(defaults, entries, key) {
  const seen = new Map()
  for (const value of [...defaults, ...entries.map(entry => entry[key])]) {
    const text = clean(value)
    if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text)
  }
  return [...seen.values()]
}

// Names on the team list who are still on the team today: no end date, or a last day still to come.
export function currentStaffNames(rows, today = new Date()) {
  const day = dateKey(today)
  return (rows || []).filter(row => !row.end_date || row.end_date >= day).map(row => row.full_name)
}

// Everyone on the team now plus anyone already logged, A to Z, once each (the team list's spelling wins).
export function memberOptions(staffNames, entries) {
  return optionList(staffNames, entries, 'team_member').sort((a, b) => a.localeCompare(b))
}

export function filterEntries(entries, { search = '', member = '', status = '', category = '', year = '', month = '' } = {}) {
  const needle = clean(search).toLowerCase()
  const monthText = month ? String(month).padStart(2, '0') : ''
  return entries
    .filter(entry => !clean(member) || same(entry.team_member, member))
    .filter(entry => !status || entry.status === status)
    .filter(entry => !category || same(entry.category, category))
    .filter(entry => !year || entryDay(entry).startsWith(String(year)))
    .filter(entry => !monthText || entryDay(entry).slice(5, 7) === monthText)
    .filter(entry => !needle || [entry.subject, entry.team_member, entry.what_happened, entry.topic_category, entry.agreements, entry.what_consequences]
      .some(text => clean(text).toLowerCase().includes(needle)))
    .sort((a, b) => entryDay(b).localeCompare(entryDay(a)) || String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
}

// The spelling the person filter lists for a name, so a name typed in other capitals selects the same entry.
export function listedName(names, name) {
  const key = clean(name).toLowerCase()
  return names.find(listed => listed.toLowerCase() === key) ?? clean(name)
}

export function yearsOf(entries) {
  return [...new Set(entries.map(entry => entryDay(entry).slice(0, 4)).filter(Boolean))].sort().reverse()
}

// The year filter: every year with entries plus this year, newest first.
export function yearOptions(entries, today = new Date()) {
  return [...new Set([String(today.getFullYear()), ...yearsOf(entries)])].sort().reverse()
}

// ── Monthly board ─────────────────────────────────────────────

const COUNT_KEYS = { Complaint: 'complaint', Compliment: 'compliment', 'Leave of Absence': 'leave' }

// Twelve months of one year, each split by category. A category off the list counts as "other".
export function monthlyCounts(entries, year) {
  const months = MONTH_NAMES.map((_, index) => ({ month: index + 1, complaint: 0, compliment: 0, leave: 0, other: 0, total: 0 }))
  const prefix = `${year}-`
  for (const entry of entries) {
    const day = entryDay(entry)
    if (!day.startsWith(prefix)) continue
    const row = months[Number(day.slice(5, 7)) - 1]
    if (!row) continue
    row[COUNT_KEYS[categoryKey(entry.category)] ?? 'other'] += 1
    row.total += 1
  }
  return months
}

export function previousMonth(year, month) {
  return month === 1 ? { year: Number(year) - 1, month: 12 } : { year: Number(year), month: month - 1 }
}

// One category this month against the month before (January compares with the December before it).
// percent is null when last month had none: there is nothing to divide by.
export function monthTrend(entries, year, month, category) {
  const count = (y, m) => filterEntries(entries, { year: String(y), month: String(m), category }).length
  const before = previousMonth(year, month)
  const current = count(year, month)
  const previous = count(before.year, before.month)
  const change = current - previous
  return {
    current, previous, change,
    percent: previous ? Math.round((change / previous) * 100) : null,
    direction: change > 0 ? 'up' : change < 0 ? 'down' : 'flat',
  }
}

// "+1 (+50%)", "+2 (new)", "-2 (-100%)" or "No change".
export function trendText(trend) {
  if (!trend.change) return 'No change'
  const sign = trend.change > 0 ? '+' : '−'
  const amount = `${sign}${Math.abs(trend.change)}`
  return trend.percent === null ? `${amount} (new)` : `${amount} (${sign}${Math.abs(trend.percent)}%)`
}

// Whether a move is good news: more compliments is good, more complaints is bad. Null when it is neither.
export function trendIsGood(category, direction) {
  if (direction === 'flat') return null
  const key = categoryKey(category)
  if (key === 'Complaint') return direction === 'down'
  if (key === 'Compliment') return direction === 'up'
  return null
}

// The month the board looks at: the month filter, else this month in this year,
// else December of a past year or January of a future one.
export function boardMonth(year, month, today = new Date()) {
  if (month) return Number(month)
  const thisYear = today.getFullYear()
  if (Number(year) === thisYear) return today.getMonth() + 1
  return Number(year) < thisYear ? 12 : 1
}

// ── Topic list ───────────────────────────────────────────────

export function sortTopics(topics) {
  return [...topics].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
}

// The topic names in list order, plus an entry's old topic when it is no longer on the list.
export function topicOptions(topics, current) {
  return withCurrent(sortTopics(topics).map(topic => topic.name), current)
}

// '' when the name can be saved. `renaming` is the topic's old name, which may keep its own spelling.
export function validateTopicName(name, topics, renaming = '') {
  const text = clean(name)
  if (!text) return 'Type a topic name.'
  if (text.length > 80) return 'A topic name is 80 characters at most.'
  if (topics.some(topic => same(topic.name, text) && !same(topic.name, renaming))) return `"${text}" is already on the list.`
  return ''
}

// Pasted lines (one topic each, bullets and blank lines ignored) as new topics after the last one.
export function parseTopicLines(text, topics) {
  const add = []
  const skipped = []
  let order = topics.reduce((max, topic) => Math.max(max, topic.sort_order ?? 0), 0)
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const name = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()
    if (!name) continue
    if (validateTopicName(name, [...topics, ...add])) { skipped.push(name); continue }
    order += 1
    add.push({ name, sort_order: order })
  }
  return { add, skipped }
}

// The list after moving one topic up (-1) or down (+1), numbered 1, 2, 3…; only rows whose number changed need saving.
export function moveTopic(topics, name, step) {
  const list = sortTopics(topics)
  const from = list.findIndex(topic => topic.name === name)
  const to = from + step
  if (from < 0 || to < 0 || to >= list.length) return { list, changed: [] }
  const [moved] = list.splice(from, 1)
  list.splice(to, 0, moved)
  return renumber(list, topics)
}

export function sortTopicsAlphabetically(topics) {
  return renumber([...topics].sort((a, b) => a.name.localeCompare(b.name)), topics)
}

function renumber(list, original) {
  const before = new Map(original.map(topic => [topic.name, topic.sort_order]))
  const numbered = list.map((topic, index) => ({ ...topic, sort_order: index + 1 }))
  return { list: numbered, changed: numbered.filter(topic => before.get(topic.name) !== topic.sort_order) }
}
