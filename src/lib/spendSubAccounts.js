// Spend sub-accounts: one client logs spend in parts (Freshguard: NL and DE),
// and every view still sees one entry per client per week, the sum of the parts.
//
// Storage: clients.spend_sub_accounts is a JSON array of labels (["NL","DE"]);
// spend_entries.sub_account holds the label, '' for a whole-client row.
// The unique key is (client_id, week_start, sub_account).

import { isCompleteSpendEntry, spendNumber, SPEND_FIELDS, summarizeSpend } from './spendAnalytics.js'

export const MAX_SUB_ACCOUNTS = 8
export const MAX_SUB_ACCOUNT_LENGTH = 40
const AMOUNT_FIELDS = ['ddu_spend', 'total_spend', ...SPEND_FIELDS]

const label = value => (typeof value === 'string' ? value.trim() : '')

// The client's configured sub-accounts, trimmed, blanks and repeats dropped
// (repeats compared without case, first spelling kept).
export function spendSubAccounts(client) {
  const raw = Array.isArray(client?.spend_sub_accounts) ? client.spend_sub_accounts : []
  const seen = new Set()
  const result = []
  for (const value of raw) {
    const name = label(value)
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    result.push(name)
  }
  return result
}

export const hasSpendSubAccounts = client => spendSubAccounts(client).length > 0

// "NL, DE" -> ["NL","DE"]. An empty box means no sub-accounts.
export function parseSubAccountInput(text) {
  const names = String(text ?? '').split(/[,\n]/).map(label).filter(Boolean)
  const lower = names.map(name => name.toLowerCase())
  if (lower.some((name, index) => lower.indexOf(name) !== index)) throw new Error('Each sub-account needs a different name.')
  if (names.length === 1) throw new Error('Add at least two sub-accounts, or leave the box empty for none.')
  if (names.length > MAX_SUB_ACCOUNTS) throw new Error(`Use at most ${MAX_SUB_ACCOUNTS} sub-accounts.`)
  if (names.some(name => name.length > MAX_SUB_ACCOUNT_LENGTH)) throw new Error(`Keep each sub-account name to ${MAX_SUB_ACCOUNT_LENGTH} characters or fewer.`)
  return names
}

export const subAccountOf = entry => label(entry?.sub_account)

// Which configured sub-accounts still lack a complete entry for one week.
// parts: the raw spend rows saved for this client and week (each has
// sub_account, '' for a whole-client row). subAccounts: the client's
// configured labels, in order. Returns the missing labels, in that order.
// A complete whole-client row covers the week on its own (John Carlo, 23 Dec
// 2026): weeks logged before a client was split stay logged.
export function missingSubAccounts(parts, subAccounts) {
  const complete = (parts || []).filter(isCompleteSpendEntry)
  if (complete.some(part => !subAccountOf(part))) return []
  const logged = new Set(complete.map(part => subAccountOf(part).toLowerCase()))
  return (subAccounts || []).filter(name => !logged.has(label(name).toLowerCase()))
}

// A summed amount exists only when every part has one: NL by platform plus DE
// as totals only gives no platform breakdown, rather than NL's alone under a
// headline that includes DE.
function sumField(parts, field) {
  const values = parts.map(part => part?.[field])
  if (values.every(value => value === undefined)) return undefined
  const numbers = values.map(spendNumber)
  return numbers.some(value => value === null) ? null : numbers.reduce((sum, value) => sum + value, 0)
}

const latest = (parts, field) => parts.map(part => part?.[field]).filter(Boolean).sort().at(-1) ?? null

function orderParts(parts, subAccounts) {
  const rank = name => {
    const index = subAccounts.findIndex(account => account.toLowerCase() === name.toLowerCase())
    return index === -1 ? subAccounts.length + (name ? 1 : 0) : index
  }
  return [...parts].sort((a, b) => rank(subAccountOf(a)) - rank(subAccountOf(b)) || subAccountOf(a).localeCompare(subAccountOf(b)))
}

// One entry per client and week. A client without sub-accounts whose week has
// a single whole-client row gets that row back untouched. Otherwise the parts
// are summed into a new entry that keeps them in `parts` and lists the
// configured sub-accounts that are not logged yet in `missingSubAccounts`.
export function rollUpSpendEntries(entries, clients = []) {
  const accountsByClient = new Map(clients.map(client => [client.id, spendSubAccounts(client)]))
  const groups = new Map()
  for (const entry of entries || []) {
    const key = `${entry.client_id}\u0000${entry.week_start}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(entry)
  }
  const result = []
  for (const group of groups.values()) {
    const [first] = group
    const subAccounts = accountsByClient.get(first.client_id) || []
    if (!subAccounts.length && group.length === 1 && !subAccountOf(first)) {
      result.push(first)
      continue
    }
    const parts = orderParts(group, subAccounts)
    const rolled = {
      id: `rollup:${first.client_id}:${first.week_start}`,
      client_id: first.client_id,
      week_start: first.week_start,
      sub_account: null,
      parts,
      missingSubAccounts: subAccounts.length ? missingSubAccounts(parts, subAccounts) : [],
      created_at: latest(parts, 'created_at'),
      updated_at: latest(parts, 'updated_at'),
    }
    for (const field of AMOUNT_FIELDS) {
      const value = sumField(parts, field)
      if (value !== undefined) rolled[field] = value
    }
    if (parts.some(part => part.notes !== undefined)) {
      rolled.notes = parts.filter(part => label(part.notes)).map(part => `${subAccountOf(part) || 'Whole client'}: ${label(part.notes)}`).join('\n')
    }
    result.push(rolled)
  }
  // Same order the loaders ask the database for: newest week first, then id.
  return result.sort((a, b) => b.week_start.localeCompare(a.week_start) || String(a.id).localeCompare(String(b.id)))
}

// The raw row behind one sub-account of a (rolled-up or plain) entry.
export function spendPartFor(entry, subAccount = '') {
  if (!entry) return null
  const parts = entry.parts || [entry]
  return parts.find(part => subAccountOf(part).toLowerCase() === label(subAccount).toLowerCase()) || null
}

// Submitted Creative Leadership reviews freeze each client's spend for the
// week (guard_creative_lead_review). A split client's snapshot line carries its
// parts, so the frozen view applies the same completeness rule as the live one.
export function snapshotSpendEntries(snapshot, clients = []) {
  const accountsByClient = new Map(clients.map(client => [client.id, spendSubAccounts(client)]))
  return (Array.isArray(snapshot) ? snapshot : []).map(line => {
    if (!Array.isArray(line?.parts)) return line
    const parts = line.parts.map(part => ({ ...part, client_id: line.client_id, week_start: line.week_start }))
    const subAccounts = accountsByClient.get(line.client_id) || []
    return { ...line, parts, missingSubAccounts: subAccounts.length ? missingSubAccounts(parts, subAccounts) : [] }
  })
}

const partsOf = entries => (Array.isArray(entries) ? entries : entries ? [entries] : []).flatMap(entry => entry.parts || [entry])

// Sub-accounts the log form offers: the configured ones, plus any label an
// existing row already uses (so an old row stays editable after a rename).
// Takes one entry or a list of entries.
export function subAccountChoices(client, entries) {
  const choices = spendSubAccounts(client)
  for (const part of partsOf(entries)) {
    const name = subAccountOf(part)
    if (!choices.some(choice => choice.toLowerCase() === name.toLowerCase())) choices.push(name)
  }
  return choices
}

export const subAccountName = name => name || 'Whole client'

// One line per sub-account under a client row: the sums of that sub-account's
// rows in the selected period (one week or one month of entries), plus the row
// itself when the period holds exactly one.
export function subAccountSummaries(client, entries) {
  const parts = partsOf(entries)
  return subAccountChoices(client, entries).map(subAccount => {
    const own = parts.filter(part => subAccountOf(part).toLowerCase() === subAccount.toLowerCase())
    return { subAccount, part: own.length === 1 ? own[0] : null, complete: own.length > 0 && own.every(isCompleteSpendEntry), ...summarizeSpend(own) }
  })
}
