// The Renewal page (Clients > Renewal): what its server says, put in words and order. No network and no React here.
// The server is the renewal bot (repo client-renewal-reminder, api/renewals.mjs). It reads and writes ClickUp; this app
// only sends the signed-in person's own login along, and the database decides who may use it.
export const RENEWALS_API = 'https://ddu-renewal-bot.vercel.app/api/renewals'

// Vanessa, 24 Dec 2026: "CS, MB, Designer, Video Editor, UGC manager"
export const ROLES = [
  { key: 'strategist', label: 'CS' },
  { key: 'mediaBuyer', label: 'Media buyer' },
  { key: 'designer', label: 'Designer' },
  { key: 'editor', label: 'Video editor' },
  { key: 'ugcManager', label: 'UGC manager' },
]

export const STATES = {
  late: { label: 'Late', tone: 'red' },
  needs: { label: 'Confirm', tone: 'amber' },
  stopped: { label: 'Stopped', tone: 'red' },
  making: { label: 'Making tasks', tone: 'blue' },
  confirmed: { label: 'Confirmed', tone: 'blue' },
  later: { label: 'Coming up', tone: 'gray' },
  done: { label: 'In ClickUp', tone: 'green' },
  none: { label: 'No creatives', tone: 'green' }, // confirmed as media buying only: nothing to make
  skipped: { label: 'Skipped', tone: 'gray' }, // the team enters the tasks in ClickUp by hand
}

export const SECTIONS = [
  { key: 'now', title: 'Confirm now', empty: 'Nothing to confirm right now.', states: ['stopped', 'making', 'late', 'needs'] },
  { key: 'confirmed', title: 'Confirmed, tasks not made yet', empty: '', states: ['confirmed'] },
  { key: 'later', title: 'Coming up', empty: '', states: ['later'] },
  { key: 'done', title: 'Done for this renewal', empty: '', states: ['done', 'none', 'skipped'] },
]

/** The clients per section, soonest renewal first; finished ones by what comes next. */
export function groupClients(clients) {
  const order = { stopped: 0, making: 1, late: 2, needs: 3 }
  const by = (c) => [order[c.state] ?? 9, ['done', 'none', 'skipped'].includes(c.state) ? c.next : c.day, c.name]
  const compare = (a, b) => { const [x, y] = [by(a), by(b)]; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0 }
  return SECTIONS.map(s => ({ ...s, clients: clients.filter(c => s.states.includes(c.state)).sort(compare) }))
}

const MS_DAY = 86_400_000
const at = day => Date.parse(`${day}T00:00:00Z`)
export const daysBetween = (from, to) => Math.round((at(to) - at(from)) / MS_DAY)

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// By hand: toLocaleDateString writes "Sat 2 Jan" in one browser and "Sat, 2 Jan" in the next.
export function formatDay(day, year = false) {
  if (!day) return ''
  const d = new Date(at(day))
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ` ${d.getUTCFullYear()}` : ''}`
}

/** "in 7 days", "today", "3 days ago" */
export function whenText(day, today) {
  const n = daysBetween(today, day)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}

/** What a client has on Client Info, in one line: "10 statics, 10 video remixes". */
export function packageText(amounts, types) {
  const parts = types.filter(t => amounts[t.key] === 'no number' || amounts[t.key] > 0)
    .map(t => (amounts[t.key] === 'no number' ? `${t.label}: no number` : `${amounts[t.key]} ${lowerFirst(t.label, amounts[t.key])}`))
  if (parts.length) return parts.join(', ')
  return types.some(t => amounts[t.key] === 0) ? 'No creatives' : 'Nothing filled in on Client Info'
}
const ONE = { Statics: 'static', 'Video remixes': 'video remix', 'AppLovin videos': 'AppLovin video', 'UGC videos': 'UGC video', 'End Cards': 'End Card', 'Trybe creators': 'Trybe creator' }
const lowerFirst = (label, n) => (n === 1 ? ONE[label] : null) ?? (/^(AppLovin|UGC|End Card|Trybe)/.test(label) ? label : label.toLowerCase())

/**
 * The typed amounts as numbers. edits: { static: '8' }. bad = the fields that hold no whole number from 0 to 500.
 * Every typed one is sent, also when it equals the default: some defaults follow from others (creators from UGC videos),
 * so leaving out a typed 0 could bring a number back. Whether the package changed at all, the server works out.
 */
export function typedCounts(edits) {
  const counts = {}, bad = []
  for (const [key, typed] of Object.entries(edits)) {
    const text = String(typed).trim()
    if (/^\d{1,3}$/.test(text) && Number(text) <= 500) counts[key] = Number(text)
    else bad.push(key)
  }
  return { counts, bad }
}

/** A person picker: who does this role for a client today, then everybody else. The picked one is always in it. */
export function peopleOptions(people, roleIds, picked) {
  const first = new Set(roleIds)
  const list = { first: people.filter(p => first.has(p.id)), rest: people.filter(p => !first.has(p.id)) }
  if (picked && !people.some(p => p.id === picked.id)) list.first = [picked, ...list.first]
  return list
}

const andList = names => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])

/** "CS Ann Lee, Media buyer Ben Roe" from { strategist: ['Ann Lee'], ... } */
export function teamText(team, roles = ['strategist', 'mediaBuyer']) {
  return ROLES.filter(r => roles.includes(r.key) && team[r.key]?.length).map(r => `${r.label} ${andList(team[r.key])}`).join(', ')
}

/** Why the tasks can't be made yet, or null. */
export function cannotMake(client, today) {
  if (!client.makes) return 'Making the tasks from this page is not switched on for this client yet, so this only saves the confirmation.'
  if (today < client.makesFrom) return `You can confirm now. The tasks can be made from ${formatDay(client.makesFrom)}, 8 days before the renewal.`
  return null
}

/** A moment on this computer's clock: "24 Dec 14:05" */
export function momentText(moment) {
  const d = new Date(moment), two = n => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${two(d.getHours())}:${two(d.getMinutes())}`
}

/** "Mon 1 Feb and Mon 1 Mar" */
export const daysText = days => andList(days.map(d => formatDay(d)))

/** "Confirmed by Vanessa, 24 Dec 14:05, as it is", "Skipped by Vanessa, 25 Jan 10:12" */
export function savedText(saved) {
  if (!saved) return ''
  if (saved.skip) return `Skipped by ${saved.by || 'someone who left'}, ${momentText(saved.at)}`
  return `Confirmed by ${saved.by || 'someone who left'}, ${momentText(saved.at)}, ${saved.asIs ? 'as it is' : 'package changed'}`
}

/** The renewal before this one, when it passed without a batch in ClickUp; null when there is nothing to say about it. */
export function missedLast(client) {
  const { last, lastMade, day, open, test, amounts } = client
  if (!last || lastMade || last >= day || open || test) return null
  return Object.values(amounts ?? {}).some(n => n === 'no number' || n > 0) ? last : null // a client without creatives has no batches
}

/** A batch made without this page that has less than half of what Client Info says: probably only begun. */
export function onlyPart({ batch }) {
  return Boolean(batch && !batch.more && batch.whole && batch.tasks * 2 < batch.whole)
}

/**
 * The answer to a confirm or undo never came (code: why). now: what the server says about this renewal since. True when it
 * did go through, so the person isn't told that somebody else did it, or that it failed.
 */
export function wentThrough({ action, code, before, now, me }) {
  if (!['offline', 'down', 'unsure'].includes(code) || !now?.state) return false
  if (action === 'undo') return now.saved === null
  return Boolean(now.saved && me && now.saved.byId === me && now.saved.at !== (before?.at ?? null))
}

/**
 * What is different now from what was confirmed: Client Info or the Ads Board changed since. Every line in words, or none.
 */
export function changedSince(saved, plan, types) {
  if (!saved) return []
  const out = types.filter(t => (saved.counts[t.key] ?? 0) !== (plan.counts[t.key] ?? 0)).map(t => `${t.label}: ${saved.counts[t.key] ?? 0}, now ${plan.counts[t.key] ?? 0}`)
  for (const r of ROLES) {
    const [a, b] = [saved.team[r.key], plan.team[r.key]]
    if ((a?.id ?? null) !== (b?.id ?? null)) out.push(`${r.label}: ${a?.name ?? 'nobody'}, now ${b?.name ?? 'nobody'}`)
  }
  if (saved.batch !== plan.batch) out.push(`Batch: ${saved.batch}B, now ${plan.batch}B`)
  return out
}

/** The list with the changes that were made on this page while it was being read. */
export function applyChanges(data, changes) {
  if (!changes.length) return data
  return { ...data, clients: data.clients.map(c => changes.filter(x => x.client === c.id && x.day === c.day).reduce((now, x) => ({ ...now, ...x.change }), c)) }
}

/** The entry that is open: the client and the renewal in the address, or that client's other entry when the date has moved. */
export function openEntry(clients, id, day) {
  const own = clients.filter(c => c.id === id)
  return own.find(c => c.day === day) ?? own.find(c => c.state !== 'stopped') ?? own[0] ?? null
}

/** One call to the server. Throws an Error with .code, and what the server sent with it: a newer plan, or somebody else's confirmation. */
export async function callRenewals({ url = RENEWALS_API, token, query = '', body = null, fetchFn = fetch }) {
  let response
  try {
    response = await fetchFn(url + query, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  } catch {
    throw Object.assign(new Error('The renewal server can\'t be reached. Check your connection and try again.'), { code: 'offline' })
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) throw Object.assign(new Error(data?.message || 'The renewal server didn\'t answer properly. Try again in a minute.'), { code: data?.error || 'down', plan: data?.plan, saved: data?.saved, state: data?.state, role: data?.role })
  return data
}
