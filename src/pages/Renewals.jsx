import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExternalLink, RefreshCw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useDialog } from '../lib/useDialog'
import { useAuth } from '../contexts/AuthContext'
import {
  RENEWALS_API, ROLES, STATES, applyChanges, callRenewals, cannotMake, changedSince, daysText, formatDay, groupClients, missedLast, momentText, onlyPart, openEntry, packageText, peopleOptions, savedText, teamText, typedCounts, wentThrough, whenText,
} from '../lib/renewals'
import './Renewals.css'

const URL_ = import.meta.env.VITE_RENEWALS_API || RENEWALS_API
const OLD_MS = 5 * 60_000 // a tab that comes back to the front after this long reads the list again
const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// longLogin: making the tasks runs for minutes and is written down as this person, so it starts with a fresh hour of login.
async function api(options, longLogin = false) {
  // A refresh that fails doesn't mean the login has ended: the one we have may be good, and the server checks how long it lasts.
  const session = (longLogin && (await supabase.auth.refreshSession()).data.session) || (await supabase.auth.getSession()).data.session
  const token = session?.access_token
  if (!token) throw Object.assign(new Error('Your login has ended. Refresh the page and sign in again.'), { code: 'login' })
  return callRenewals({ url: URL_, token, ...options })
}

export default function Renewals() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [params, setParams] = useSearchParams()
  const last = useRef(0), reading = useRef(false), readAt = useRef(0)
  const said = useRef(null)
  const changes = useRef([]) // what was confirmed or started here, in order

  const load = useCallback(async (fresh = false) => {
    const mine = ++last.current, from = changes.current.length
    setLoading(true); reading.current = true
    try {
      const next = await api({ query: fresh ? '?fresh=1' : '' })
      if (mine !== last.current) return
      readAt.current = Date.now()
      setData(applyChanges(next, changes.current.slice(from))); setError('') // reading takes up to 15 seconds: keep what happened here meanwhile
    } catch (e) {
      if (mine === last.current) { readAt.current = 0; setError(e.message) }
    } finally {
      if (mine === last.current) { setLoading(false); reading.current = false }
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the page
  useEffect(() => { load() }, [load])

  // A tab left open overnight still shows yesterday: which clients are late, and which ones can be made.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && !reading.current && Date.now() - readAt.current > OLD_MS) load() }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [load])

  // The server showed a list it is reading again right now: fetch the new one once.
  const refreshing = data?.refreshing
  useEffect(() => {
    if (!refreshing) return undefined
    const t = setTimeout(() => load(), 30_000)
    return () => clearTimeout(t)
  }, [refreshing, load])

  const patch = useCallback((client, day, change) => {
    changes.current.push({ client, day, change })
    setData(d => d && applyChanges(d, [{ client, day, change }]))
  }, [])

  // While tasks are being made, ask how far it is. One missed answer is made up for by the next; after three the page says so.
  const [silent, setSilent] = useState(false)
  const making = (data?.clients ?? []).filter(c => c.state === 'making').map(c => `${c.id} ${c.day}`).join(',')
  useEffect(() => {
    if (!making) return undefined
    let off = false, missed = 0
    const t = setInterval(() => {
      for (const [client, day] of making.split(',').map(x => x.split(' '))) {
        api({ query: `?client=${client}&day=${day}` }).then(
          r => { if (off) return; missed = 0; setSilent(false); if (r.state) patch(client, day, { saved: r.saved, state: r.state }) },
          () => { if (!off && ++missed >= 3) setSilent(true) },
        )
      }
    }, 5000)
    return () => { off = true; clearInterval(t); setSilent(false) }
  }, [making, patch])

  const wanted = params.get('client'), wantedDay = params.get('day')
  const open = data && wanted ? openEntry(data.clients, wanted, wantedDay) : null
  // The row that opened the window has moved to another section, so there is no place for the focus to go back to.
  const closed = !open
  useEffect(() => { if (message && closed && document.activeElement === document.body) said.current?.focus() }, [message, closed])
  const show = c => { setMessage(''); setParams(c ? { client: c.id, day: c.day } : {}, { replace: true }) }
  const groups = useMemo(() => groupClients(data?.clients ?? []), [data])
  const count = (...states) => (data?.clients ?? []).filter(c => !c.test && states.includes(c.state)).length

  return (
    <div>
      <div className="page-header">
        <div className="flex" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h1 className="page-title">Renewal</h1>
            <p className="page-subtitle">Confirm each client&apos;s next batch: the same package, or new amounts and people</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => load(true)} disabled={loading}>
            <RefreshCw size={13}/> {loading ? 'Reading ClickUp...' : 'Refresh'}
          </button>
        </div>
      </div>
      <div className="page-body">
        {error && <div className="rnw-box red" role="alert">{error}</div>}
        <div role="status">{message && <div className="rnw-box green" ref={said} tabIndex={-1}>{message}</div>}</div>
        {!data && !error && <div className="empty-state"><div className="spinner" style={{ margin: '0 auto' }}/><p>Reading the clients from ClickUp. The first time takes up to half a minute.</p></div>}
        {data && wanted && !open && <div className="rnw-box amber" role="alert">The client you opened is not on this list{loading ? '' : ' any more. Its status or its New Month changed in ClickUp'}.</div>}
        {data && !data.ready && <div className="rnw-box amber">You can look around, but confirming is not possible yet: the table for it is missing in the database.</div>}
        {data && <>
          <div className="stat-row">
            <Stat label="To confirm" value={count('late', 'needs')} tone={count('late', 'needs') ? 'var(--amber)' : undefined}/>
            <Stat label="Of those late" value={count('late')} tone={count('late') ? 'var(--red)' : undefined}/>
            <Stat label="Confirmed, no tasks yet" value={count('confirmed')}/>
            <Stat label="Done" value={count('done', 'none', 'skipped')} tone="var(--green)"/>
          </div>
          {groups.map(g => (g.clients.length > 0 || g.empty) && (
            <section key={g.key} style={{ marginBottom: 22 }}>
              <div className="section-header"><h2 className="section-title">{g.title}</h2></div>
              {g.clients.length === 0 ? <div className="card" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{g.empty}</div>
                : <div className="card rnw-list">{g.clients.map(c => <Row key={`${c.id} ${c.day}`} client={c} data={data} onOpen={() => show(c)}/>)}</div>}
            </section>
          ))}
          <div className="rnw-foot">
            {data.undated.length > 0 && <p>No renewal date in ClickUp (New Month): {data.undated.join(', ')}.</p>}
            {data.left.length > 0 && <p>Not shown because of their status: {data.left.map(c => `${c.name} (${c.status})`).join(', ')}.</p>}
            {data.readAt && <p>Read from ClickUp on {momentText(data.readAt)}{data.refreshing ? ', a new read is running' : ''}. Renewal dates are the Dubai day.</p>}
          </div>
        </>}
      </div>
      {open && <RenewalDialog key={open.id} client={open} askedDay={wantedDay} data={data} silent={silent} patch={patch} reload={load} onClose={text => { show(null); if (text) setMessage(text) }}/>}
    </div>
  )
}

function Stat({ label, value, tone }) {
  return <div className="stat-box"><div className="stat-box-label">{label}</div><div className="stat-box-value" style={tone ? { color: tone } : undefined}>{value}</div></div>
}

function Row({ client: c, data, onOpen }) {
  const state = STATES[c.state]
  const skipped = c.state === 'skipped'
  const finished = c.state === 'done' || c.state === 'none' || skipped
  const batch = c.saved?.status === 'created' ? `${c.saved.batch}B, ${s(c.saved.total, 'task')}, made here` : c.batch ? `${c.batch.batch}B, ${c.batch.more ? 'more than ' : ''}${s(c.batch.tasks, 'task')}${c.batch.made ? `, made ${formatDay(c.batch.made)}` : ''}` : null
  const missed = missedLast(c)
  return (
    <button type="button" className="rnw-row" onClick={onOpen}>
      <span className="rnw-name">{c.name}{c.test && <span className="badge gray" style={{ marginLeft: 6 }}>Test</span>}
        {c.saved && c.state !== 'done' && <span className="rnw-sub">{savedText(c.saved)}</span>}
        {c.moved && <span className="rnw-sub">New Month is {formatDay(c.moved)} in ClickUp now</span>}
        {c.open && <span className="rnw-sub rnw-warn">Also confirmed for {formatDay(c.open.day)}, but that batch is not in ClickUp</span>}
        {missed && <span className="rnw-sub rnw-warn">No batch in ClickUp for the renewal of {formatDay(missed)}</span>}</span>
      <span>{formatDay((finished && c.next) || c.day)}<span className="rnw-sub">{finished && c.next && c.next !== c.day ? `next renewal ${whenText(c.next, data.today)}` : whenText(c.day, data.today)}</span></span>
      <span>{skipped ? 'Tasks entered by hand' : finished && batch ? batch : packageText(shownAmounts(c), data.types)}<span className="rnw-sub">{teamText(shownTeam(c)) || (c.saved ? 'No CS or media buyer' : 'No CS or media buyer on Client Info')}</span></span>
      <span><span className={`badge ${state.tone}`}>{state.label}</span></span>
    </button>
  )
}
// What was confirmed counts once it is confirmed; until then what Client Info says.
const readable = c => c.saved && !c.saved.broken && !c.saved.skip
const shownAmounts = c => (readable(c) ? c.saved.counts : c.amounts)
const shownTeam = c => (readable(c) ? Object.fromEntries(Object.entries(c.saved.team).map(([role, p]) => [role, [p.name]])) : c.team)

function RenewalDialog({ client, askedDay, data, silent, patch, reload, onClose }) {
  const { profile } = useAuth()
  const [busy, setBusy] = useState('')
  const [dirty, setDirty] = useState(false)
  // The confirmation the form was filled from. When somebody else changes it meanwhile, the form stays as it is and says so.
  const [base, setBase] = useState({ day: client.day, saved: client.saved, n: 0 })
  const mine = base.day === client.day ? base.saved : null
  const theirs = (mine?.at ?? null) !== (client.saved?.at ?? null)
  const running = client.state === 'making' || client.state === 'stopped' || client.saved?.status === 'created'
  const form = !running && client.state !== 'done' && client.state !== 'skipped' // somebody else can start the batch while this is open: then there is nothing left to save
  const close = useCallback(text => {
    if (!text && dirty && form && !window.confirm('Close without saving what you changed?')) return
    onClose(typeof text === 'string' ? text : '')
  }, [dirty, form, onClose])
  const dialogRef = useDialog(close, Boolean(busy), true)
  const id = useId()
  const batch = client.state === 'none' ? null : client.saved?.batch ?? client.batch?.batch
  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy && e.detail < 2) close() }}>{/* detail 2: the second click of a double click on the row */}
      <div className="modal rnw-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} ref={dialogRef} tabIndex={-1}>
        <div className="rnw-head">
          <div>
            <h2 className="modal-title" id={`${id}-title`}>{client.name}</h2>
            <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Renewal {formatDay(client.day, true)} ({whenText(client.day, data.today)}){batch ? `, batch ${batch}B` : ''}{' · '}
              <a href={client.url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', whiteSpace: 'nowrap' }}>Client Info <ExternalLink size={11}/></a>
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={() => close()} disabled={Boolean(busy)} aria-label="Close"><X size={16}/></button>
        </div>
        {running ? <RunView client={client} silent={silent} patch={patch} reload={reload} busy={busy} setBusy={setBusy} onClose={onClose}/>
          : client.state === 'skipped' ? <SkippedView client={client} patch={patch} reload={reload} busy={busy} setBusy={setBusy} onClose={onClose}/>
          : !form ? <DoneView client={client}/>
            : <PlanForm key={base.n} client={client} me={profile?.id} saved={mine} dirty={dirty} data={data} patch={patch} reload={reload} busy={busy} setBusy={setBusy} setDirty={setDirty} onSaved={onClose}
              notice={<>
                {askedDay && askedDay !== client.day && <div className="rnw-box amber" role="alert"><strong>This is the renewal of {formatDay(client.day)}</strong>You opened the one of {formatDay(askedDay)}. That day has passed, or New Month changed in ClickUp.{dirty ? ' What you filled in is still here.' : ''}</div>}
                {client.open && <div className="rnw-box amber"><strong>{formatDay(client.open.day)} was confirmed too{client.open.by ? `, by ${client.open.by}` : ''}</strong>There is no batch for that renewal in ClickUp. This form is only about {formatDay(client.day)}.</div>}
                {theirs && <div className="rnw-box red" role="alert"><strong>{client.saved ? (client.saved.byId && client.saved.byId === profile?.id ? 'This renewal is confirmed already, with your own login' : `${client.saved.by || 'Somebody'} confirmed this renewal while you had it open`) : 'Somebody undid this confirmation while you had it open'}</strong>
                  What you see below is not the latest, so it can&apos;t be saved.
                  <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={() => { setDirty(false); setBase(b => ({ day: client.day, saved: client.saved, n: b.n + 1 })) }}>Show the latest</button></div>}
              </>} theirs={theirs}/>}
      </div>
    </div>
  )
}

/** The batch was made without this page: only say so. */
function DoneView({ client }) {
  return (
    <div className="rnw-scroll">
      <div className={`rnw-box ${onlyPart(client) ? 'amber' : 'green'}`}><strong>{client.batch.batch}B is in ClickUp</strong>
        {client.batch.more ? 'More than ' : ''}{s(client.batch.tasks, 'task')}{client.batch.made ? `, made ${formatDay(client.batch.made)}` : ''}. {onlyPart(client) ? `The package on Client Info is ${s(client.batch.whole, 'task')}, so this can be only a part of it. This page only makes a whole batch: add what is missing in ClickUp. ` : ''}{client.next === client.day ? (onlyPart(client) ? '' : 'It is the batch for this renewal, so there is nothing to confirm.') : `The next renewal is ${formatDay(client.next, true)}. You can confirm that one from 8 days before.`}</div>
    </div>
  )
}

/** Somebody skipped this renewal: which ones, who, and the way back. */
function SkippedView({ client, patch, reload, busy, setBusy, onClose }) {
  const [error, setError] = useState('')
  const { saved } = client
  async function undo() {
    if (!window.confirm(`Undo this skip? ${client.name} will ask for a batch again for ${daysText(saved.skip)}.`)) return
    setBusy('undo'); setError('')
    const undone = (text, state) => { setBusy(''); patch(client.id, client.day, { saved: null, state }); reload(); onClose(text) }
    try {
      undone(`The skip of ${client.name} is undone.`, (await api({ body: { action: 'undo', client: client.id, day: client.day, seen: saved.at } })).state)
    } catch (e) {
      const now = await api({ query: `?client=${client.id}&day=${client.day}` }).catch(() => null)
      if (wentThrough({ action: 'undo', code: e.code, now })) { undone(`The answer got lost, but the skip of ${client.name} is undone.`, now.state); return }
      setError(e.message); setBusy(''); if (e.code !== 'login') reload()
    }
  }
  return <>
    <div className="rnw-scroll">
      {error && <div className="rnw-box red" role="alert">{error}</div>}
      <div className="rnw-box blue"><strong>{savedText(saved)}</strong>The tasks are entered in ClickUp by hand, so this page makes none. This covers {saved.skip.length === 1 ? 'the renewal' : 'the renewals'} of {daysText(saved.skip)}.</div>
      {saved.note && <p className="rnw-hint">Note: {saved.note}</p>}
      <p className="rnw-hint">{SLACK_GOES_ON}</p>
    </div>
    <div className="rnw-actions"><button type="button" className="btn btn-danger" onClick={undo} disabled={Boolean(busy)}>{busy === 'undo' ? 'Undoing...' : 'Undo skip'}</button></div>
  </>
}
const SLACK_GOES_ON = 'The Slack reminders don\'t know about a skip. They still come until a new batch is in ClickUp.'

const UNDO = 'Undo this confirmation? The amounts, the people and the note that were saved with it are deleted.'

/** Making the tasks: how far it is, how it ended, and Finish when it stopped. */
function RunView({ client, silent, patch, reload, busy, setBusy, onClose }) {
  const [error, setError] = useState('')
  const { saved } = client, r = saved.result
  const pct = Math.min(100, Math.round((saved.progress / Math.max(1, saved.total)) * 100))
  const copying = r?.tasks != null // the server writes this down when the Ads Board part is done
  async function act(action) {
    if (action === 'undo' && !window.confirm(UNDO)) return
    setBusy(action); setError('')
    try {
      const out = await api({ body: { action, client: client.id, day: client.day, seen: saved.at } }, action === 'resume')
      setBusy('')
      patch(client.id, client.day, { saved: out.saved, state: out.state })
      if (action === 'undo') onClose(`The confirmation of ${client.name} is undone.`)
    } catch (e) { setError(e.message); setBusy(''); if (e.code !== 'login') reload() }
  }
  return <>
    <div className="rnw-scroll">
      {error && <div className="rnw-box red" role="alert">{error}</div>}
      {client.moved && <div className="rnw-box amber"><strong>New Month was moved to {formatDay(client.moved)} in ClickUp</strong>That was after this batch was started. It stays the batch for this renewal, so no second one is made.</div>}
      {client.state === 'making' && <div className="rnw-box blue"><strong role="status">Making {saved.batch}B in ClickUp</strong>
        <div className="rnw-bar" role="progressbar" aria-label="Tasks made" aria-valuemin={0} aria-valuemax={saved.total} aria-valuenow={saved.progress}><div style={{ width: `${pct}%` }}/></div>
        {copying ? 'The Ads Board is done, now the client folder.' : saved.progress < saved.total ? `${saved.progress} of ${saved.total} tasks.` : 'All tasks are on the Ads Board, now they are being checked.'} It goes on when you close this window.
        {silent && <p role="alert" style={{ marginTop: 6 }}>The server hasn&apos;t answered for a while, so this can be behind. Check your connection. The tasks are made on the server, not in this window, so refresh the page in a few minutes to see where it stands.</p>}</div>}
      {client.state === 'stopped' && <div className="rnw-box red" role="alert"><strong>{copying ? 'The copy into the client folder stopped' : saved.progress < saved.total ? `It stopped at ${saved.progress} of ${saved.total} tasks` : 'It stopped while checking the tasks'}</strong>
        {r?.error ?? 'The run gave no sign of life for three minutes. Nothing is doubled: press Finish and only the missing tasks are made.'}</div>}
      {saved.status === 'created' && <div className="rnw-box green"><strong>{saved.batch}B is in ClickUp</strong>
        {s(r?.tasks ?? saved.total, 'task')} on the Ads Board{r?.clientTasks != null ? `, ${s(r.clientTasks, 'task')} in the client folder` : ''}. {r?.firstId && <a href={`https://app.clickup.com/t/${encodeURIComponent(r.firstId)}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>Open the first one</a>}</div>}
      {r?.problems?.length > 0 && <div className="rnw-box amber"><strong>Check these in ClickUp</strong><ul>{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
      <Lines lines={saved.lines}/>
      <p className="rnw-hint">{savedText(saved)}{saved.note ? `. Note: ${saved.note}` : ''}</p>
    </div>
    {client.state === 'stopped' && !saved.broken && <div className="rnw-actions">
      {saved.undo && <button type="button" className="btn btn-danger" onClick={() => act('undo')} disabled={Boolean(busy)}>{busy === 'undo' ? 'Undoing...' : 'Undo confirmation'}</button>}
      <button type="button" className="btn btn-primary" onClick={() => act('resume')} disabled={Boolean(busy)}>{busy === 'resume' ? 'Starting...' : 'Finish'}</button></div>}
  </>
}

function Lines({ lines }) {
  if (!lines.length) return null
  return <ul className="rnw-lines">{lines.map(l => <li key={l.key}><span>{l.label}{l.subtasks ? `, with ${l.subtasks}` : ''}</span>{l.numbers && <code>{l.numbers}</code>}</li>)}</ul>
}

function PlanForm({ client, me, saved, dirty, theirs, notice, data, patch, reload, busy, setBusy, setDirty, onSaved }) {
  const [changed, setChanged] = useState(Boolean(saved && !saved.asIs))
  const [edits, setEdits] = useState(() => Object.fromEntries(Object.entries(saved?.overrides?.counts ?? {}).map(([k, v]) => [k, String(v)])))
  const [picks, setPicks] = useState(() => saved?.overrides?.people ?? {})
  const [anyway, setAnyway] = useState(saved?.overrides?.anyway ?? null) // the question (plan.doubtful.key) a person said yes to
  const [note, setNote] = useState(saved?.note ?? '')
  const [plan, setPlan] = useState(null)
  const [planKey, setPlanKey] = useState('')
  const [error, setError] = useState('')
  const [dropped, setDropped] = useState('')
  const [sure, setSure] = useState(false) // asked "are you sure"
  const [ready, setReady] = useState(false) // and long enough ago that a double click can't have answered it
  const [tries, setTries] = useState(0)
  const [skipping, setSkipping] = useState(0) // 0 = not asked, else how many renewals
  const id = useId()
  const first = useRef(true)
  const told = useRef(false)
  const makeButton = useRef(null), wasSure = useRef(false)
  useEffect(() => {
    if (!sure) { if (wasSure.current && document.activeElement === document.body) makeButton.current?.focus(); wasSure.current = false; return undefined }
    wasSure.current = true
    const t = setTimeout(() => setReady(true), 1000)
    return () => { clearTimeout(t); setReady(false) }
  }, [sure])

  const { counts, bad } = typedCounts(changed ? edits : {})
  const key = JSON.stringify([counts, picks, anyway])
  const current = plan && planKey === key && !bad.length // the plan on the screen belongs to what is typed

  // Every change asks the server for the plan again, so what is on the screen is always what would be made.
  const blocked = bad.length > 0
  useEffect(() => {
    if (blocked) return undefined
    let off = false
    const [c, p, a] = JSON.parse(key)
    const t = setTimeout(() => {
      first.current = false
      api({ body: { action: 'plan', client: client.id, day: client.day, counts: c, people: p, anyway: a } }).then(
        out => { if (!off) { setPlan(out); setPlanKey(key); setError(''); if (out.exists && !told.current) { told.current = true; reload(true) } } }, // the list may not know that batch yet
        e => {
          if (off) return
          if (e.code === 'person' && e.role in p) { setPicks(x => Object.fromEntries(Object.entries(x).filter(([role]) => role !== e.role))); setDropped(e.message); return } // ask again without that person
          setError(e.message)
          if (e.code === 'moved') reload(true)
        },
      )
    }, first.current ? 0 : 600)
    return () => { off = true; clearTimeout(t) }
  }, [key, blocked, client.id, client.day, tries, reload])

  const skipDays = client.skipDays ?? [client.day]
  const touch = () => { setDirty(true); setSure(false) }
  async function send(action, extra = {}) {
    if (action === 'undo' && !window.confirm(UNDO)) return
    const create = Boolean(extra.create)
    setBusy(create ? 'create' : action); setError('')
    try {
      const out = await api({ body: { action, client: client.id, day: client.day, seen: saved?.at ?? null, ...(action === 'confirm' ? { counts, people: picks, anyway, note, hash: plan.hash } : {}), ...extra } }, create)
      setDirty(false); setBusy('')
      patch(client.id, client.day, { saved: out.saved, state: out.state })
      if (action === 'skip') onSaved(`${client.name} is skipped for ${daysText(out.saved.skip)}. No tasks are made.`)
      else if (!create) onSaved(action === 'undo' ? `The confirmation of ${client.name} is undone.` : `${client.name} is confirmed for ${formatDay(client.day)}.${out.saved.total ? ' No tasks are made yet.' : ''}`)
    } catch (e) {
      if (e.plan) { setPlan(e.plan); setPlanKey(key) }
      // No answer doesn't mean it didn't start: look before anyone presses again.
      const now = e.saved !== undefined ? e : ['offline', 'down', 'unsure', 'started'].includes(e.code) ? await api({ query: `?client=${client.id}&day=${client.day}` }).catch(() => null) : null
      if (now?.state) patch(client.id, client.day, { saved: now.saved, state: now.state })
      if (wentThrough({ action, code: e.code, before: saved, now, me })) {
        setDirty(false); setBusy('')
        if (now.saved?.skip) onSaved(`The answer got lost, but ${client.name} is skipped for ${daysText(now.saved.skip)}.`)
        else if (action === 'undo') onSaved(`The answer got lost, but the confirmation of ${client.name} is undone.`)
        else if (['confirmed', 'none'].includes(now.state)) onSaved(`The answer got lost, but ${client.name} is confirmed for ${formatDay(client.day)}.${now.saved.total ? ' No tasks are made yet.' : ''}`)
        return // else the tasks are being made, and the window shows how far that is
      }
      setSure(false)
      if (['blocked', 'moved', 'near'].includes(e.code)) reload(true)
      if (e.code !== 'newer') setError(e.message) // that one is said at the top, with a button
      setBusy('')
    }
  }

  const why = cannotMake(client, data.today)
  const nothing = plan?.tasks === 0
  const canSave = Boolean(current && !theirs && !plan.blockers.length && !busy && data.ready)
  const since = current && !dirty ? changedSince(saved, plan, data.types) : []
  const rows = plan ? data.types.filter(t => changed || plan.counts[t.key] > 0 || plan.last?.tasks[t.key] > 0 || Number(plan.amounts[t.key]) > 0 || plan.amounts[t.key] === 'no number') : []
  return <>
    <div className="rnw-scroll">
      {notice}
      {saved && <div className="rnw-box blue"><strong>{savedText(saved)}</strong>{saved.total ? 'The tasks are not made yet.' : 'No creatives this time, so there are no tasks to make.'}</div>}
      {since.length > 0 && <div className="rnw-box amber" role="alert"><strong>ClickUp changed since it was confirmed</strong><ul>{since.map((x, i) => <li key={i}>{x}</li>)}</ul>What you see below is what would be made now.</div>}
      {dropped && <div className="rnw-box amber" role="alert">{dropped}</div>}
      {!plan && !error && <div className="empty-state"><div className="spinner" style={{ margin: '0 auto' }}/><p>Reading every task of this client to find the next numbers.</p></div>}
      {plan && <>
        <fieldset className="rnw-part" disabled={Boolean(busy)}>
          <legend>Package</legend>
          <div className="rnw-choice">
            <label><input type="radio" name={`${id}-mode`} checked={!changed} onChange={() => { setChanged(false); touch() }}/><span>Renews as it is</span></label>
            <label><input type="radio" name={`${id}-mode`} checked={changed} onChange={() => { setChanged(true); touch() }}/><span>Package changed</span></label>
          </div>
          {rows.length > 0 && <div className={`table-wrap${current || bad.length ? '' : ' rnw-stale'}`}><table className="rnw-amounts">
            <thead><tr><th scope="col">Service</th><th scope="col">{plan.last ? `Batch ${plan.last.batch}B` : 'Last batch'}</th><th scope="col">Client Info</th><th scope="col">Batch {plan.batch}B</th></tr></thead>
            <tbody>{rows.map(t => {
              const info = plan.amounts[t.key], n = plan.counts[t.key]
              return <tr key={t.key}>
                <td>{t.label}</td>
                <td>{plan.last ? (t.key === 'trybe' && plan.last.tasks.trybe ? s(plan.last.tasks.trybe, 'week') : plan.last.tasks[t.key]) : '-'}</td>
                <td>{info ?? 'empty'}</td>
                <td className={!changed && n !== (info ?? 0) ? 'is-new' : undefined}>{changed
                  ? <input inputMode="numeric" maxLength={4} aria-label={`${t.label} in batch ${plan.batch}B`} aria-invalid={bad.includes(t.key)} value={edits[t.key] ?? (info === 'no number' ? '' : String(n))} onChange={e => { setEdits(x => ({ ...x, [t.key]: e.target.value })); touch() }}/>
                  : n}</td>
              </tr>
            })}</tbody>
          </table></div>}
          {bad.length > 0 && <p className="rnw-hint" style={{ color: 'var(--red)' }} role="alert">Fill in a whole number from 0 to 500 for {bad.map(k => data.types.find(t => t.key === k)?.label ?? k).join(', ')}.</p>}
          {changed && <p className="rnw-hint">These amounts count for this renewal only. Client Info in ClickUp stays as it is.{nothing && ' If this client gets no creatives from now on, set every amount to 0 on Client Info too. Until then the reminders keep asking for a batch.'}</p>}
        </fieldset>

        <fieldset className="rnw-part" disabled={Boolean(busy)}>
          <legend>Team for this batch</legend>
          <div className="rnw-team">{ROLES.map(r => <Person key={r.key} role={r} plan={plan} data={data} picks={picks} onPick={v => { setPicks(x => ({ ...x, [r.key]: v })); touch() }}/>)}</div>
        </fieldset>

        {plan.blockers.length > 0 && <div className="rnw-box red" role="alert"><strong>Solve this first</strong><ul>{plan.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul></div>}
        {plan.doubtful && <label className="rnw-check"><input type="checkbox" checked={anyway === plan.doubtful.key} disabled={Boolean(busy)} onChange={e => { setAnyway(e.target.checked ? plan.doubtful.key : null); touch() }}/><span>{plan.doubtful.text}</span></label>}
        {plan.flags.length > 0 && <div className="rnw-box amber"><strong>Please check</strong><ul>{plan.flags.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}

        {!nothing && <div className={`rnw-part${current ? '' : ' rnw-stale'}`} aria-busy={!current}>
          <h3>What goes into ClickUp{current ? '' : ' (working it out...)'}</h3>
          <Lines lines={plan.lines}/>
          <p className="rnw-hint" style={{ marginBottom: 8 }}>{s(plan.tasks, 'task')} on the Ads Board{plan.tasks > plan.mainTasks ? ` (${plan.mainTasks} main tasks and ${s(plan.tasks - plan.mainTasks, 'subtask')})` : ''}, {plan.clientTasks} of them also in the client folder as Processing. Due {plan.days.map(d => formatDay(d)).join(', ')}.</p>
          <details><summary>See all task names</summary>
            <ul className="rnw-names">{plan.names.map((n, i) => <li key={i}>{n.name}<span className="rnw-sub">{n.adType}, due {formatDay(n.due)}, {n.to ?? 'nobody assigned'}{n.subtasks ? `, ${s(n.subtasks, 'subtask')}` : ''}</span></li>)}</ul></details>
        </div>}

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor={`${id}-note`}>Note (optional)</label>
          <textarea id={`${id}-note`} rows={2} maxLength={1000} value={note} disabled={Boolean(busy)} onChange={e => { setNote(e.target.value); touch() }} placeholder="Shown on this page only, it doesn't go into ClickUp"/>
        </div>
      </>}
    </div>
    <div className="rnw-actions">
      {error && <div className="rnw-box red" role="alert" style={{ flex: '1 1 100%', margin: 0 }}>{error} {!current && !blocked && <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 6 }} onClick={() => { setError(''); setTries(n => n + 1) }}>Try again</button>}</div>}
      {skipping > 0 ? <>
        <div className="rnw-why">
          <p role="alert">No tasks are made. Use this when the team enters them in ClickUp by hand. {SLACK_GOES_ON}</p>
          <label htmlFor={`${id}-skip`} style={{ marginTop: 8 }}>Skip</label>
          <select id={`${id}-skip`} autoFocus value={skipping} onChange={e => setSkipping(Number(e.target.value))} disabled={Boolean(busy)}>
            {skipDays.map((d, i) => <option key={d} value={i + 1}>{i ? `${i + 1} renewals: ` : 'Only '}{daysText(skipDays.slice(0, i + 1))}</option>)}
          </select>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => setSkipping(0)} disabled={Boolean(busy)}>Back</button>
        <button type="button" className="btn btn-primary" onClick={() => send('skip', { renewals: skipping, note })} disabled={Boolean(busy) || theirs || !data.ready}>{busy === 'skip' ? 'Skipping...' : 'Skip'}</button>
      </> : sure ? <>
        <p className="rnw-why" role="alert">This makes {s(plan.tasks, 'task')} on the Ads Board and {plan.clientTasks} in the client folder. The people on them get ClickUp notifications, and this page can&apos;t take the tasks back.</p>
        <button type="button" autoFocus className="btn btn-ghost" onClick={() => setSure(false)} disabled={Boolean(busy)}>Back</button>{/* the question took the place of the button that had the focus */}
        <button type="button" className="btn btn-primary" onClick={() => send('confirm', { create: true })} disabled={!canSave || !ready}>{busy === 'create' ? 'Starting...' : `Yes, make ${s(plan.tasks, 'task')}`}</button>
      </> : <>
        <p className="rnw-why">{plan && !nothing ? why : ''}</p>
        {!saved && <button type="button" className="btn btn-ghost" onClick={() => setSkipping(1)} disabled={Boolean(busy) || theirs || !data.ready}>Skip</button>}
        {saved && <button type="button" className="btn btn-danger" onClick={() => send('undo')} disabled={Boolean(busy) || theirs}>{busy === 'undo' ? 'Undoing...' : 'Undo confirmation'}</button>}
        <button type="button" className={`btn ${why || nothing ? 'btn-primary' : 'btn-ghost'}`} onClick={() => send('confirm')} disabled={!canSave}>{busy === 'confirm' ? 'Saving...' : saved ? 'Save changes' : why || nothing ? 'Confirm' : 'Only confirm'}</button>
        {!why && !nothing && <button type="button" ref={makeButton} className="btn btn-primary" onClick={() => setSure(true)} disabled={!canSave}>Confirm and make the tasks</button>}
      </>}
    </div>
  </>
}

function Person({ role, plan, data, picks, onPick }) {
  const id = useId()
  const optional = role.key === 'mediaBuyer'
  if (!optional && !plan.needs.includes(role.key)) {
    return <div className="form-group"><p className="rnw-label">{role.label}</p><p className="rnw-hint" style={{ padding: '7px 0' }}>Not needed for this package</p></div>
  }
  const mine = role.key in picks ? picks[role.key] : plan.team[role.key]?.id ?? null
  const picked = plan.team[role.key]?.id === mine ? plan.team[role.key] : null
  const { first, rest } = peopleOptions(data.people, data.roles[role.key] ?? [], picked)
  const before = plan.before[role.key], info = plan.infoTeam[role.key]
  const option = p => <option key={p.id} value={p.id}>{p.name}</option>
  return (
    <div className="form-group">
      <label htmlFor={id}>{role.label}</label>
      <select id={id} value={mine ?? ''} onChange={e => onPick(e.target.value ? Number(e.target.value) : null)}>
        {optional ? <option value="">Nobody</option> : mine === null && <option value="" disabled>Pick someone</option>}
        <optgroup label={`${role.label} for clients now`}>{first.map(option)}</optgroup>
        <optgroup label="Everyone else in ClickUp">{rest.map(option)}</optgroup>
      </select>
      <p className="rnw-hint">{[before && `${before.batch}B: ${before.name}`, `Client Info: ${info?.length ? info.join(', ') : 'empty'}`].filter(Boolean).join(' · ')}</p>
    </div>
  )
}
