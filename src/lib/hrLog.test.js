import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMPTY_ENTRY, boardMonth, categoryKey, categoryOptions, currentStaffNames, entryDay, entryForm, entryPayload, filterEntries, listedName, memberOptions,
  monthTrend, monthlyCounts, moveTopic, optionList, parseTopicLines, severityOptions, sortTopicsAlphabetically, topicOptions,
  localDay, trendIsGood, trendText, validateEntry, validateTopicName, withCategory, yearOptions, yearsOf,
} from './hrLog.js'

// Made-up people and events only: this repository is public.
const filled = { ...EMPTY_ENTRY, subject: 'Missed weekly call', team_member: 'Test Person', what_happened: 'Did not join the call.' }

test('the form asks for subject, team member and what happened before anything else', () => {
  assert.equal(validateEntry(EMPTY_ENTRY), 'Add a subject.')
  assert.equal(validateEntry({ ...filled, team_member: '  ' }), 'Say which team member this is about.')
  assert.equal(validateEntry({ ...filled, what_happened: '' }), 'Tell what happened.')
  assert.equal(validateEntry(filled), '')
})

test('dates, status, link and lengths are checked the way the database checks them', () => {
  assert.equal(validateEntry({ ...filled, incident_date: '2027-02-30' }), 'The incident date is not a valid date.')
  assert.equal(validateEntry({ ...filled, incident_date: '2027-01-05' }), '', 'a real date passes in any time zone')
  assert.equal(validateEntry({ ...filled, status: 'Closed' }), 'Pick a status: Open, Escalated or No Action.')
  assert.equal(validateEntry({ ...filled, category: ' ' }), 'Pick a category.')
  assert.equal(validateEntry({ ...filled, severity: '' }), 'Pick a severity level.')
  assert.match(validateEntry({ ...filled, slack_link: 'slack.com/archives/x' }), /https:\/\//)
  assert.equal(validateEntry({ ...filled, slack_link: 'https://example.slack.com/archives/C1/p1' }), '')
  assert.match(validateEntry({ ...filled, subject: 'x'.repeat(201) }), /200/)
  assert.match(validateEntry({ ...filled, what_happened: 'x'.repeat(5001) }), /5,000/)
  assert.equal(validateEntry({ ...filled, follow_up: true, follow_up_date: '2027-13-01' }), 'The follow-up date is not a valid date.')
})

test('the saved row is trimmed, empty optional fields are null, and unticked details are dropped', () => {
  const payload = entryPayload({
    ...filled, subject: '  Missed weekly call ', topic_category: '  ', slack_link: '',
    follow_up: false, follow_up_date: '2027-01-10', consequences: false, what_consequences: 'warning', agreements: ' ',
  })
  assert.equal(payload.subject, 'Missed weekly call')
  assert.equal(payload.topic_category, null)
  assert.equal(payload.slack_link, null)
  assert.equal(payload.follow_up_date, null, 'no follow-up date without a follow-up')
  assert.equal(payload.what_consequences, null, 'no consequence text without consequences')
  assert.equal(payload.agreements, null)
  assert.equal(payload.incident_date, null)
  const ticked = entryPayload({ ...filled, follow_up: true, follow_up_date: '2027-01-10', consequences: true, what_consequences: ' Written warning ' })
  assert.deepEqual([ticked.follow_up, ticked.follow_up_date, ticked.consequences, ticked.what_consequences], [true, '2027-01-10', true, 'Written warning'])
  assert.deepEqual(Object.keys(entryPayload({ ...filled, message_link: 'https://example.slack.com/archives/C1/p2' })).sort(), Object.keys(EMPTY_ENTRY).sort(), 'every form field is saved, nothing else')
  assert.deepEqual(Object.keys(payload).sort(), Object.keys(EMPTY_ENTRY).filter(key => key !== 'message_link').sort(), 'an empty forwarded link is not sent')
})

test('editing starts from the saved row, with nulls as empty fields', () => {
  const form = entryForm({ ...filled, incident_date: null, follow_up: null, slack_link: null, id: 'x', created_at: 'y' })
  assert.equal(form.incident_date, '')
  assert.equal(form.follow_up, false)
  assert.equal(form.slack_link, '')
  assert.equal('id' in form, false)
  assert.deepEqual(entryForm(null), EMPTY_ENTRY)
})

const rows = [
  { id: 1, subject: 'Late to meeting', team_member: 'Test Person', what_happened: 'Late twice', status: 'No Action', category: 'Complaint', incident_date: '2027-01-12', created_at: '2027-01-12T09:00:00Z' },
  { id: 2, subject: 'Great client feedback', team_member: 'Other Person', what_happened: 'Client praised the edit', status: 'No Action', category: 'Compliment', incident_date: null, created_at: '2027-02-01T09:00:00Z' },
  { id: 3, subject: 'Missed deadline', team_member: 'test person ', what_happened: 'Brief late', status: 'Escalated', category: 'complaint', incident_date: '2026-12-30', created_at: '2027-01-02T09:00:00Z' },
]

test('filters by person, status, category, year and text, newest first', () => {
  assert.deepEqual(filterEntries(rows).map(row => row.id), [2, 1, 3], 'no incident date uses the day it was logged')
  assert.deepEqual(filterEntries(rows, { member: 'Test Person' }).map(row => row.id), [1, 3], 'name match ignores case and spaces')
  assert.deepEqual(filterEntries(rows, { status: 'Escalated' }).map(row => row.id), [3])
  assert.deepEqual(filterEntries(rows, { category: 'Complaint' }).map(row => row.id), [1, 3])
  assert.deepEqual(filterEntries(rows, { year: '2027' }).map(row => row.id), [2, 1])
  assert.deepEqual(filterEntries(rows, { search: 'CLIENT' }).map(row => row.id), [2])
  assert.equal(entryDay({ created_at: null, incident_date: null }), '')
  assert.deepEqual(yearsOf(rows), ['2027', '2026'])
})

test('a name in other capitals or with spaces picks the listed spelling and filters the same person', () => {
  const names = ['Test Person', 'Other Person']
  assert.equal(listedName(names, ' test person '), 'Test Person')
  assert.equal(listedName(names, 'New Person '), 'New Person', 'a name not listed yet is kept, trimmed')
  assert.deepEqual(filterEntries(rows, { member: ' TEST PERSON ' }).map(row => row.id), [1, 3])
  assert.deepEqual(filterEntries(rows, { member: '  ' }).map(row => row.id), [2, 1, 3], 'blank means everyone')
})

test('option lists keep the form defaults first and add what was typed before, once', () => {
  assert.deepEqual(optionList(['Complaint', 'Compliment', 'Leave of Absence'], rows, 'category'), ['Complaint', 'Compliment', 'Leave of Absence'])
  assert.deepEqual(optionList(['Minor'], [{ severity: 'Major' }, { severity: 'minor' }, { severity: ' Major ' }, {}], 'severity'), ['Minor', 'Major'])
})

test('category is one of three and each has its own severity levels, the strings the Slack bot writes', () => {
  assert.deepEqual(categoryOptions(''), ['Complaint', 'Compliment', 'Leave of Absence'])
  assert.deepEqual(categoryOptions('complaint'), ['Complaint', 'Compliment', 'Leave of Absence'], 'other capitals are the same category')
  assert.deepEqual(categoryOptions('Old custom'), ['Complaint', 'Compliment', 'Leave of Absence', 'Old custom'], 'an old custom category stays visible')
  assert.deepEqual(severityOptions('Complaint', 'Minor'), ['Minor', 'Moderate', 'Critical'])
  assert.deepEqual(severityOptions('compliment ', ''), ['Notable', 'Commendable', 'Outstanding'])
  assert.deepEqual(severityOptions('Leave of Absence', ''), ['Not applicable'])
  assert.deepEqual(severityOptions('Complaint', 'Major'), ['Minor', 'Moderate', 'Critical', 'Major'], 'an old level stays visible on edit')
  assert.equal(severityOptions('Old custom', '').length, 7, 'a category off the list gets every level')
  assert.equal(categoryKey(' leave of absence'), 'Leave of Absence')
  assert.equal(categoryKey('Praise'), null)
})

test('changing the category keeps a severity that fits and otherwise takes the first level', () => {
  const form = { ...EMPTY_ENTRY, category: 'Complaint', severity: 'Moderate' }
  assert.equal(withCategory(form, 'Compliment').severity, 'Notable')
  assert.equal(withCategory(form, 'Leave of Absence').severity, 'Not applicable')
  assert.equal(withCategory({ ...form, severity: 'Critical' }, 'Complaint').severity, 'Critical')
  assert.equal(withCategory({ ...form, severity: 'Major' }, 'Complaint').severity, 'Minor', 'an old level is replaced once the category is picked again')
  assert.equal(withCategory(form, 'Old custom').severity, 'Moderate', 'a custom category keeps whatever level it had')
  assert.equal(withCategory(form, 'Compliment').category, 'Compliment')
})

test('the severity has to fit the category, except an old level the row already had', () => {
  assert.match(validateEntry({ ...filled, category: 'Compliment', severity: 'Minor' }), /Notable, Commendable, Outstanding/)
  assert.match(validateEntry({ ...filled, category: 'Complaint', severity: 'Major' }), /Minor, Moderate, Critical/)
  assert.equal(validateEntry({ ...filled, category: 'Complaint', severity: 'Major' }, { severity: 'Major' }), '', 'an old row can still be saved')
  assert.equal(validateEntry({ ...filled, category: 'Leave of Absence', severity: 'Not applicable' }), '')
  assert.equal(validateEntry({ ...filled, category: 'Old custom', severity: 'Whatever' }), '', 'a custom category is not checked')
})

test('the forwarded message link is checked and saved like the complaint link', () => {
  assert.match(validateEntry({ ...filled, message_link: 'http://example.slack.com/x' }), /forwarded message link/)
  assert.match(validateEntry({ ...filled, message_link: `https://${'x'.repeat(500)}` }), /forwarded message link/)
  assert.equal(validateEntry({ ...filled, message_link: 'https://example.slack.com/archives/C1/p2?thread_ts=1.2' }), '')
  assert.equal(entryPayload({ ...filled, message_link: ' https://example.slack.com/archives/C1/p2 ' }).message_link, 'https://example.slack.com/archives/C1/p2')
  assert.equal(entryForm({ ...filled, message_link: null }).message_link, '')
})

test('an empty forwarded link is left out of the save, so saving works before the database has the column', () => {
  assert.equal('message_link' in entryPayload({ ...filled, message_link: '' }), false, 'new entry, no link')
  assert.equal('message_link' in entryPayload({ ...filled, message_link: '' }, { id: 'x', slack_link: null }), false, 'old row from before the column')
  assert.equal('message_link' in entryPayload({ ...filled, message_link: '' }, { id: 'x', message_link: null }), false, 'nothing to clear')
  assert.equal(entryPayload({ ...filled, message_link: ' ' }, { id: 'x', message_link: 'https://example.slack.com/archives/C1/p2' }).message_link, null, 'a cleared link is cleared')
  assert.equal(entryPayload({ ...filled, message_link: 'https://example.slack.com/archives/C1/p2' }).message_link, 'https://example.slack.com/archives/C1/p2')
})

test('an old row in other capitals opens with the spelling the pickers use, and an old level stays as it was', () => {
  const form = entryForm({ ...filled, category: 'complaint ', severity: 'critical' })
  assert.equal(form.category, 'Complaint')
  assert.equal(form.severity, 'Critical')
  assert.equal(entryForm({ ...filled, category: 'Complaint', severity: 'Major' }).severity, 'Major')
  assert.equal(entryForm({ ...filled, category: 'Old custom', severity: 'notable' }).severity, 'Notable')
  assert.equal(validateEntry(form), '')
})

test('month filter, alone or with a year', () => {
  assert.deepEqual(filterEntries(rows, { month: '1' }).map(row => row.id), [1])
  assert.deepEqual(filterEntries(rows, { month: 12 }).map(row => row.id), [3])
  assert.deepEqual(filterEntries(rows, { year: '2027', month: '2' }).map(row => row.id), [2], 'no incident date uses the month it was logged')
  assert.deepEqual(filterEntries(rows, { year: '2026', month: '1' }).map(row => row.id), [])
  assert.deepEqual(filterEntries(rows, { month: '' }).map(row => row.id), [2, 1, 3])
})

test('team member options are the whole team plus anyone logged, once each, A to Z', () => {
  assert.deepEqual(memberOptions(['Zed Person', 'Test Person', 'New Starter'], rows), ['New Starter', 'Other Person', 'Test Person', 'Zed Person'])
  assert.deepEqual(memberOptions([], [{ team_member: 'b person' }, { team_member: 'B Person ' }, { team_member: 'A Person' }]), ['A Person', 'b person'])
})

test('an entry with no incident date counts on the day it was logged where the reader is, not in UTC', () => {
  // Half past midnight on 1 Feb local time: in Dubai or Manila the database's UTC time still says 31 Jan.
  const loggedFirst = new Date(2027, 1, 1, 0, 30).toISOString()
  const entry = { category: 'Complaint', incident_date: null, created_at: loggedFirst }
  assert.equal(entryDay(entry), '2027-02-01')
  assert.equal(monthlyCounts([entry], 2027)[1].complaint, 1, 'counted in February')
  assert.equal(monthlyCounts([entry], 2027)[0].total, 0, 'not in January')
  assert.deepEqual(filterEntries([entry], { year: '2027', month: '2' }), [entry])
  const newYear = { category: 'Compliment', incident_date: null, created_at: new Date(2027, 0, 1, 0, 15).toISOString() }
  assert.deepEqual(yearsOf([newYear]), ['2027'], 'logged just after midnight on 1 Jan belongs to the new year')
  assert.equal(localDay('2027-03-01'), '2027-03-01', 'a plain day is left alone')
  assert.equal(localDay(null), '')
  assert.equal(entryDay({ incident_date: '2027-02-01', created_at: new Date(2027, 0, 31, 23, 0).toISOString() }), '2027-02-01', 'the incident date wins')
})

test('the team list holds everyone still on the team today, including someone whose last day is still to come', () => {
  const rows = [
    { full_name: 'Test Person', end_date: null },
    { full_name: 'Leaving Soon', end_date: '2027-01-31' },
    { full_name: 'Left Already', end_date: '2027-01-09' },
    { full_name: 'Last Day Today', end_date: '2027-01-10' },
  ]
  assert.deepEqual(currentStaffNames(rows, new Date(2027, 0, 10, 23, 0)), ['Test Person', 'Leaving Soon', 'Last Day Today'])
  assert.deepEqual(currentStaffNames(null), [])
})

test('year options always hold this year, also into 2027', () => {
  assert.deepEqual(yearOptions([], new Date(2027, 0, 3)), ['2027'])
  assert.deepEqual(yearOptions(rows, new Date(2026, 11, 12)), ['2027', '2026'])
  assert.deepEqual(yearOptions([{ incident_date: '2025-05-01' }], new Date(2027, 5, 1)), ['2027', '2025'])
})

const board = [
  { category: 'Complaint', incident_date: '2026-12-03' },
  { category: 'Complaint', incident_date: '2026-12-20' },
  { category: 'Compliment', incident_date: '2026-12-09' },
  { category: 'Complaint', incident_date: '2027-01-04' },
  { category: 'complaint', incident_date: '2027-01-05' },
  { category: 'Complaint', incident_date: '2027-01-30' },
  { category: 'Compliment', incident_date: null, created_at: '2027-01-15T10:00:00Z' },
  { category: 'Leave of Absence', incident_date: '2027-01-08' },
  { category: 'Praise', incident_date: '2027-01-09' },
  { category: 'Compliment', incident_date: '2027-03-01' },
  { category: 'Complaint', incident_date: '', created_at: '' },
]

test('monthly counts split each month of the year by category, and an unknown category counts as other', () => {
  const months = monthlyCounts(board, 2027)
  assert.equal(months.length, 12)
  assert.deepEqual(months[0], { month: 1, complaint: 3, compliment: 1, leave: 1, other: 1, total: 6 })
  assert.deepEqual(months[1], { month: 2, complaint: 0, compliment: 0, leave: 0, other: 0, total: 0 })
  assert.equal(months[2].compliment, 1)
  assert.equal(months.reduce((sum, month) => sum + month.total, 0), 7, 'only 2027 rows, and a row with no day is left out')
  assert.deepEqual(monthlyCounts(board, '2026')[11], { month: 12, complaint: 2, compliment: 1, leave: 0, other: 0, total: 3 })
  assert.equal(monthlyCounts([], 2027).every(month => month.total === 0), true)
})

test('January compares with the December before it', () => {
  assert.deepEqual(monthTrend(board, 2027, 1, 'Complaint'), { current: 3, previous: 2, change: 1, percent: 50, direction: 'up' })
  assert.deepEqual(monthTrend(board, '2027', 1, 'Compliment'), { current: 1, previous: 1, change: 0, percent: 0, direction: 'flat' })
  assert.deepEqual(monthTrend(board, 2027, 2, 'Complaint'), { current: 0, previous: 3, change: -3, percent: -100, direction: 'down' })
})

test('a month after an empty month says "new", never a divide-by-zero percent', () => {
  const trend = monthTrend(board, 2027, 1, 'Leave of Absence')
  assert.deepEqual(trend, { current: 1, previous: 0, change: 1, percent: null, direction: 'up' })
  assert.equal(trendText(trend), '+1 (new)')
  const empty = monthTrend([], 2027, 6, 'Complaint')
  assert.deepEqual(empty, { current: 0, previous: 0, change: 0, percent: null, direction: 'flat' })
  assert.equal(trendText(empty), 'No change')
  assert.equal(trendText({ change: 1, percent: 50 }), '+1 (+50%)')
  assert.equal(trendText({ change: -3, percent: -100 }), '−3 (−100%)')
  assert.equal(trendText({ change: 0, percent: 0 }), 'No change')
  for (const text of [trendText(trend), trendText(empty)]) assert.doesNotMatch(text, /NaN|Infinity/)
})

test('more complaints is bad news, more compliments is good news', () => {
  assert.equal(trendIsGood('Complaint', 'up'), false)
  assert.equal(trendIsGood('Complaint', 'down'), true)
  assert.equal(trendIsGood('Compliment', 'up'), true)
  assert.equal(trendIsGood('Compliment', 'down'), false)
  assert.equal(trendIsGood('Complaint', 'flat'), null)
  assert.equal(trendIsGood('Leave of Absence', 'up'), null)
})

test('the board looks at the month filter, else this month, else the end or start of the picked year', () => {
  const today = new Date(2027, 3, 10)
  assert.equal(boardMonth('2027', '', today), 4)
  assert.equal(boardMonth('2027', '9', today), 9)
  assert.equal(boardMonth('2026', '', today), 12)
  assert.equal(boardMonth('2028', '', today), 1)
})

const topics = [
  { name: 'Attendance', sort_order: 2 },
  { name: 'Communication', sort_order: 1 },
  { name: 'Deadlines', sort_order: 2 },
]

test('topic options follow the list order and keep an old topic visible', () => {
  assert.deepEqual(topicOptions(topics, ''), ['Communication', 'Attendance', 'Deadlines'])
  assert.deepEqual(topicOptions(topics, 'attendance'), ['Communication', 'Attendance', 'Deadlines'])
  assert.deepEqual(topicOptions(topics, 'Gone topic'), ['Communication', 'Attendance', 'Deadlines', 'Gone topic'])
  assert.deepEqual(topicOptions([], ''), [])
})

test('topic names are trimmed, 80 characters at most and unique whatever the capitals', () => {
  assert.equal(validateTopicName('  ', topics), 'Type a topic name.')
  assert.match(validateTopicName('x'.repeat(81), topics), /80/)
  assert.match(validateTopicName(' attendance ', topics), /already on the list/)
  assert.equal(validateTopicName('ATTENDANCE', topics, 'Attendance'), '', 'renaming may change only the capitals')
  assert.equal(validateTopicName('Workload', topics), '')
})

test('pasted lines become new topics after the last one, skipping blanks, bullets and repeats', () => {
  const { add, skipped } = parseTopicLines('- Workload\n\n* attendance\n2. Tools  \r\nWorkload\n• Pay', topics)
  assert.deepEqual(add, [{ name: 'Workload', sort_order: 3 }, { name: 'Tools', sort_order: 4 }, { name: 'Pay', sort_order: 5 }])
  assert.deepEqual(skipped, ['attendance', 'Workload'])
  assert.deepEqual(parseTopicLines('', []).add, [])
})

test('moving a topic renumbers the list and only changed rows are saved', () => {
  const { list, changed } = moveTopic(topics, 'Deadlines', -1)
  assert.deepEqual(list.map(topic => [topic.name, topic.sort_order]), [['Communication', 1], ['Deadlines', 2], ['Attendance', 3]])
  assert.deepEqual(changed.map(topic => topic.name), ['Attendance'])
  assert.deepEqual(moveTopic(topics, 'Communication', -1).changed, [], 'the first topic cannot move up')
  assert.deepEqual(moveTopic(topics, 'Missing', 1).changed, [])
  assert.deepEqual(sortTopicsAlphabetically(topics).list.map(topic => topic.name), ['Attendance', 'Communication', 'Deadlines'])
})
