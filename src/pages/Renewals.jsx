import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ExternalLink, RefreshCw, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useDialog } from '../lib/useDialog'
import {
  RENEWALS_API, ROLES, STATES, callRenewals, cannotMake, formatDay, groupClients, packageText, peopleOptions, savedText, teamText, typedCounts, whenText,
} from '../lib/renewals'
import './Renewals.css'

const URL_ = import.meta.env.VITE_RENEWALS_API || RENEWALS_API
const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// longLogin: making the tasks runs for minutes and is written down as this person, so it starts with a fresh hour of login.
async function api(options, longLogin = false) {
  const { data } = longLogin ? await supabase.auth.refreshSession() : await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw Object.assign(new Error('Your login has ended. Refresh the page and sign in again.'), { code: 'login' })
  return callRenewals({ url: URL_, token, ...options })
}

export default function Renewals() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [params, setParams] = useSearchParams()
  const last = useRef(0)

  const load = useCallback(async (fresh = false) => {
    const mine = ++last.current
    setLoading(true)
    try {
      const next = await api({ query: fresh ? '?fresh=1' : '' })
      if (mine !== last.current) return
      setData(next); setError('')
    } catch (e) {
      if (mine === last.current) setError(e.message)
    } finally {
      if (mine === last.current) setLoading(false)
    }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read of the page
  useEffect(() => { load() }, [load])

  // The server showed a list it is reading again right now: fetch the new one once.
  const refreshing = data?.refreshing
  useEffect(() => {
    if (!refreshing) return undefined
    const t = setTimeout(() => load(), 30_000)
    return () => clearTimeout(t)
  }, [refreshing, load])

  const patch = useCallback((client, day, change) => {
    setData(d => d && { ...d, clients: d.clients.map(c => (c.id === client && c.day === day ? { ...c, ...change } : c)) })
  }, [])

  // While tasks are being made, ask how far it is.
  const making = (data?.clients ?? []).filter(c => c.state === 'making').map(c => `${c.id} ${c.day}`).join(',')
  useEffect(() => {
    if (!making) return undefined
    let off = false
    const t = setInterval(() => {
      for (const [client, day] of making.split(',').map(x => x.split(' '))) {
        api({ query: `?client=${client}&day=${day}` }).then(r => { if (!off && r.state) patch(client, day, { saved: r.saved, state: r.state }) }, () => {}) // a missed one is made up for by the next
      }
    }, 5000)
    return () => { off = true; clearInterval(t) }
  }, [making, patch])

  const open = data?.clients.find(c => c.id === params.get('client')) ?? null
  const show = id => { setMessage(''); setParams(id ? { client: id } : {}, { replace: true }) }
  const groups = useMemo(() => groupClients(data?.clients ?? []), [data])
  const count = (...states) => (data?.clients ?? []).filter(c => states.includes(c.state)).length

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
        <div role="status">{message && <div className="rnw-box green">{message}</div>}</div>
        {!data && !error && <div className="empty-state"><div className="spinner" style={{ margin: '0 auto' }}/><p>Reading the clients from ClickUp. The first time takes up to half a minute.</p></div>}
        {data && !data.ready && <div className="rnw-box amber">You can look around, but confirming is not possible yet: the table for it is missing in the database.</div>}
        {data && <>
          <div className="stat-row">
            <Stat label="To confirm" value={count('late', 'needs')} tone={count('late', 'needs') ? 'var(--amber)' : undefined}/>
            <Stat label="Of those late" value={count('late')} tone={count('late') ? 'var(--red)' : undefined}/>
            <Stat label="Confirmed, no tasks yet" value={count('confirmed', 'making', 'stopped')}/>
            <Stat label="Done" value={count('done', 'none')} tone="var(--green)"/>
          </div>
          {groups.map(g => (g.clients.length > 0 || g.empty) && (
            <section key={g.key} style={{ marginBottom: 22 }}>
              <div className="section-header"><h2 className="section-title">{g.title}</h2></div>
              {g.clients.length === 0 ? <div className="card" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{g.empty}</div>
                : <div className="card rnw-list">{g.clients.map(c => <Row key={c.id} client={c} data={data} onOpen={() => show(c.id)}/>)}</div>}
            </section>
          ))}
          <div className="rnw-foot">
            {data.undated.length > 0 && <p>No renewal date in ClickUp (New Month): {data.undated.join(', ')}.</p>}
            {data.left.length > 0 && <p>Not shown because of their status: {data.left.map(c => `${c.name} (${c.status})`).join(', ')}.</p>}
            {data.readAt && <p>Read from ClickUp at {new Date(data.readAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{data.refreshing ? ', a new read is running' : ''}. Renewal dates are the Dubai day.</p>}
          </div>
        </>}
      </div>
      {open && <RenewalDialog key={`${open.id} ${open.day}`} client={open} data={data} patch={patch} reload={load} onClose={text => { show(null); if (text) setMessage(text) }}/>}
    </div>
  )
}

function Stat({ label, value, tone }) {
  return <div className="stat-box"><div className="stat-box-label">{label}</div><div className="stat-box-value" style={tone ? { color: tone } : undefined}>{value}</div></div>
}

function Row({ client: c, data, onOpen }) {
  const state = STATES[c.state]
  const finished = c.state === 'done' || c.state === 'none'
  const batch = c.saved?.status === 'created' ? `${c.saved.batch}B, ${s(c.saved.total, 'task')}, made here` : c.batch ? `${c.batch.batch}B, ${c.batch.more ? 'more than ' : ''}${s(c.batch.tasks, 'task')}${c.batch.made ? `, first one made ${formatDay(c.batch.made)}` : ''}` : null
  return (
    <button type="button" className="rnw-row" onClick={onOpen}>
      <span className="rnw-name">{c.name}{c.test && <span className="badge gray" style={{ marginLeft: 6 }}>Test</span>}
        {c.saved && c.state !== 'done' && <span className="rnw-sub">{savedText(c.saved)}</span>}</span>
      <span>{formatDay(finished ? c.next : c.day)}<span className="rnw-sub">{finished && c.next !== c.day ? `next renewal ${whenText(c.next, data.today)}` : whenText(c.day, data.today)}</span></span>
      <span>{finished && batch ? batch : packageText(shownAmounts(c), data.types)}<span className="rnw-sub">{teamText(shownTeam(c)) || (c.saved ? 'No CS or media buyer' : 'No CS or media buyer on Client Info')}</span></span>
      <span><span className={`badge ${state.tone}`}>{state.label}</span></span>
    </button>
  )
}
// What was confirmed counts once it is confirmed; until then what Client Info says.
const shownAmounts = c => (c.saved ? c.saved.counts : c.amounts)
const shownTeam = c => (c.saved ? Object.fromEntries(Object.entries(c.saved.team).map(([role, p]) => [role, [p.name]])) : c.team)

function RenewalDialog({ client, data, patch, reload, onClose }) {
  const [busy, setBusy] = useState('')
  const [dirty, setDirty] = useState(false)
  const close = useCallback(text => {
    if (!text && dirty && !window.confirm('Close without saving what you changed?')) return
    onClose(typeof text === 'string' ? text : '')
  }, [dirty, onClose])
  const dialogRef = useDialog(close, Boolean(busy))
  const id = useId()
  const running = client.state === 'making' || client.state === 'stopped' || client.saved?.status === 'created'
  const batch = client.saved?.batch ?? client.batch?.batch
  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) close() }}>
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
        {running ? <RunView client={client} data={data} patch={patch} reload={reload} busy={busy} setBusy={setBusy}/>
          : client.state === 'done' ? <DoneView client={client}/>
            : <PlanForm client={client} data={data} patch={patch} reload={reload} busy={busy} setBusy={setBusy} setDirty={setDirty} onSaved={close}/>}
      </div>
    </div>
  )
}

/** The batch was made without this page: only say so. */
function DoneView({ client }) {
  return (
    <div className="rnw-scroll">
      <div className="rnw-box green"><strong>{client.batch.batch}B is in ClickUp</strong>
        {client.batch.more ? 'More than ' : ''}{s(client.batch.tasks, 'task')}{client.batch.made ? `, the first one made ${formatDay(client.batch.made)}` : ''}. The next renewal is {formatDay(client.next, true)}. You can confirm that one from 8 days before.</div>
    </div>
  )
}

/** Making the tasks: how far it is, how it ended, and Finish when it stopped. */
function RunView({ client, patch, reload, busy, setBusy }) {
  const [error, setError] = useState('')
  const { saved } = client, r = saved.result
  const pct = Math.min(100, Math.round((saved.progress / Math.max(1, saved.total)) * 100))
  async function finish() {
    setBusy('resume'); setError('')
    try {
      const out = await api({ body: { action: 'resume', client: client.id, day: client.day } }, true)
      patch(client.id, client.day, { saved: out.saved, state: out.state })
    } catch (e) { setError(e.message); if (e.code === 'started' || e.code === 'running') reload() } finally { setBusy('') }
  }
  return <>
    <div className="rnw-scroll">
      {error && <div className="rnw-box red" role="alert">{error}</div>}
      {client.state === 'making' && <div className="rnw-box blue" role="status"><strong>Making {saved.batch}B in ClickUp</strong>
        <div className="rnw-bar"><div style={{ width: `${pct}%` }}/></div>
        {saved.progress < saved.total ? `${saved.progress} of ${saved.total} tasks.` : 'The Ads Board is done, now the client folder.'} It goes on when you close this window.</div>}
      {client.state === 'stopped' && <div className="rnw-box red" role="alert"><strong>{saved.progress < saved.total ? `It stopped at ${saved.progress} of ${saved.total} tasks` : 'The copy into the client folder stopped'}</strong>
        {r?.error ?? 'The run gave no sign of life for three minutes. Nothing is doubled: press Finish and only the missing tasks are made.'}</div>}
      {saved.status === 'created' && <div className="rnw-box green"><strong>{saved.batch}B is in ClickUp</strong>
        {s(r?.tasks ?? saved.total, 'task')} on the Ads Board{r?.clientTasks != null ? `, ${s(r.clientTasks, 'task')} in the client folder` : ''}. {r?.firstId && <a href={`https://app.clickup.com/t/${encodeURIComponent(r.firstId)}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)' }}>Open the first one</a>}</div>}
      {r?.problems?.length > 0 && <div className="rnw-box amber"><strong>Check these in ClickUp</strong><ul>{r.problems.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
      <Lines lines={saved.lines}/>
      <p className="rnw-hint">{savedText(saved)}{saved.note ? `. Note: ${saved.note}` : ''}</p>
    </div>
    {client.state === 'stopped' && <div className="rnw-actions"><button type="button" className="btn btn-primary" onClick={finish} disabled={Boolean(busy)}>{busy ? 'Starting...' : 'Finish'}</button></div>}
  </>
}

function Lines({ lines }) {
  if (!lines.length) return null
  return <ul className="rnw-lines">{lines.map(l => <li key={l.key}><span>{l.label}{l.subtasks ? `, with ${l.subtasks}` : ''}</span>{l.numbers && <code>{l.numbers}</code>}</li>)}</ul>
}

function PlanForm({ client, data, patch, reload, busy, setBusy, setDirty, onSaved }) {
  const { saved } = client
  const [changed, setChanged] = useState(Boolean(saved && !saved.asIs))
  const [edits, setEdits] = useState(() => Object.fromEntries(Object.entries(saved?.overrides?.counts ?? {}).map(([k, v]) => [k, String(v)])))
  const [picks, setPicks] = useState(() => saved?.overrides?.people ?? {})
  const [note, setNote] = useState(saved?.note ?? '')
  const [plan, setPlan] = useState(null)
  const [planKey, setPlanKey] = useState('')
  const [error, setError] = useState('')
  const [sure, setSure] = useState(false)
  const [tries, setTries] = useState(0)
  const id = useId()
  const first = useRef(true)

  const { counts, bad } = typedCounts(changed ? edits : {})
  const key = JSON.stringify([counts, picks])
  const current = plan && planKey === key && !bad.length // the plan on the screen belongs to what is typed

  // Every change asks the server for the plan again, so what is on the screen is always what would be made.
  const blocked = bad.length > 0
  useEffect(() => {
    if (blocked) return undefined
    let off = false
    const [c, p] = JSON.parse(key)
    const t = setTimeout(() => {
      first.current = false
      api({ body: { action: 'plan', client: client.id, day: client.day, counts: c, people: p } }).then(
        out => { if (!off) { setPlan(out); setPlanKey(key); setError('') } },
        e => { if (!off) { setError(e.message); if (e.code === 'moved') reload(true) } },
      )
    }, first.current ? 0 : 600)
    return () => { off = true; clearTimeout(t) }
  }, [key, blocked, client.id, client.day, tries, reload])

  const touch = () => { setDirty(true); setSure(false) }
  async function send(action, extra = {}) {
    const create = Boolean(extra.create)
    setBusy(create ? 'create' : action); setError('')
    try {
      const out = await api({ body: { action, client: client.id, day: client.day, ...(action === 'confirm' ? { counts, people: picks, note, hash: plan.hash } : {}), ...extra } }, create)
      setDirty(false); setBusy('')
      patch(client.id, client.day, { saved: out.saved, state: out.state })
      if (!create) onSaved(action === 'undo' ? `The confirmation of ${client.name} is undone.` : `${client.name} is confirmed for ${formatDay(client.day)}.${out.saved.total ? ' No tasks are made yet.' : ''}`)
    } catch (e) {
      setSure(false)
      if (e.plan) { setPlan(e.plan); setPlanKey(key) }
      // No answer doesn't mean it didn't start: look before anyone presses again.
      const now = e.code === 'offline' || e.code === 'down' || e.code === 'started' ? await api({ query: `?client=${client.id}&day=${client.day}` }).catch(() => null) : null
      if (now?.saved && now.saved.status !== 'confirmed') patch(client.id, client.day, { saved: now.saved, state: now.state })
      setError(e.message); setBusy('')
    }
  }

  const why = cannotMake(client, data.today)
  const nothing = plan?.tasks === 0
  const canSave = Boolean(current && !plan.blockers.length && !busy && data.ready)
  const rows = plan ? data.types.filter(t => changed || plan.counts[t.key] > 0 || plan.last?.tasks[t.key] > 0 || Number(plan.amounts[t.key]) > 0 || plan.amounts[t.key] === 'no number') : []
  return <>
    <div className="rnw-scroll">
      {saved && <div className="rnw-box blue"><strong>{savedText(saved)}</strong>{saved.total ? 'The tasks are not made yet.' : 'No creatives this time, so there are no tasks to make.'}</div>}
      {!plan && !error && <div className="empty-state"><div className="spinner" style={{ margin: '0 auto' }}/><p>Reading every task of this client to find the next numbers.</p></div>}
      {plan && <>
        <fieldset className="rnw-part" disabled={Boolean(busy)}>
          <legend>Package</legend>
          <div className="rnw-choice">
            <label><input type="radio" name={`${id}-mode`} checked={!changed} onChange={() => { setChanged(false); touch() }}/><span>Renews as it is</span></label>
            <label><input type="radio" name={`${id}-mode`} checked={changed} onChange={() => { setChanged(true); touch() }}/><span>Package changed</span></label>
          </div>
          {rows.length > 0 && <div className="table-wrap"><table className="rnw-amounts">
            <thead><tr><th scope="col">Service</th><th scope="col">{plan.last ? `Batch ${plan.last.batch}B` : 'Last batch'}</th><th scope="col">Client Info</th><th scope="col">Batch {plan.batch}B</th></tr></thead>
            <tbody>{rows.map(t => {
              const info = plan.amounts[t.key], n = plan.counts[t.key]
              return <tr key={t.key}>
                <td>{t.label}</td>
                <td>{plan.last ? (t.key === 'trybe' && plan.last.tasks.trybe ? s(plan.last.tasks.trybe, 'week') : plan.last.tasks[t.key]) : '-'}</td>
                <td>{info ?? 'empty'}</td>
                <td className={!changed && n !== (info ?? 0) ? 'is-new' : undefined}>{changed
                  ? <input inputMode="numeric" maxLength={4} aria-label={`${t.label} in batch ${plan.batch}B`} aria-invalid={bad.includes(t.key)} value={edits[t.key] ?? String(n)} onChange={e => { setEdits(x => ({ ...x, [t.key]: e.target.value })); touch() }}/>
                  : n}</td>
              </tr>
            })}</tbody>
          </table></div>}
          {bad.length > 0 && <p className="rnw-hint" style={{ color: 'var(--red)' }} role="alert">Fill in a whole number from 0 to 500 for {bad.map(k => data.types.find(t => t.key === k)?.label ?? k).join(', ')}.</p>}
          {changed && <p className="rnw-hint">These amounts count for this renewal only. Client Info in ClickUp stays as it is.</p>}
        </fieldset>

        <fieldset className="rnw-part" disabled={Boolean(busy)}>
          <legend>Team for this batch</legend>
          <div className="rnw-team">{ROLES.map(r => <Person key={r.key} role={r} plan={plan} data={data} picks={picks} onPick={v => { setPicks(x => ({ ...x, [r.key]: v })); touch() }}/>)}</div>
        </fieldset>

        {plan.blockers.length > 0 && <div className="rnw-box red" role="alert"><strong>Solve this first</strong><ul>{plan.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul></div>}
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
      {sure ? <>
        <p className="rnw-why">This makes {s(plan.tasks, 'task')} on the Ads Board and {plan.clientTasks} in the client folder. The people on them get ClickUp notifications, and this page can&apos;t take the tasks back.</p>
        <button type="button" className="btn btn-ghost" onClick={() => setSure(false)} disabled={Boolean(busy)}>Back</button>
        <button type="button" className="btn btn-primary" onClick={() => send('confirm', { create: true })} disabled={!canSave}>{busy === 'create' ? 'Starting...' : `Yes, make ${s(plan.tasks, 'task')}`}</button>
      </> : <>
        <p className="rnw-why">{plan && !nothing ? why : ''}</p>
        {saved && <button type="button" className="btn btn-danger" onClick={() => send('undo')} disabled={Boolean(busy)}>{busy === 'undo' ? 'Undoing...' : 'Undo confirmation'}</button>}
        <button type="button" className={`btn ${why || nothing ? 'btn-primary' : 'btn-ghost'}`} onClick={() => send('confirm')} disabled={!canSave}>{busy === 'confirm' ? 'Saving...' : saved ? 'Save changes' : why || nothing ? 'Confirm' : 'Only confirm'}</button>
        {!why && !nothing && <button type="button" className="btn btn-primary" onClick={() => setSure(true)} disabled={!canSave}>Confirm and make the tasks</button>}
      </>}
    </div>
  </>
}

function Person({ role, plan, data, picks, onPick }) {
  const id = useId()
  const optional = role.key === 'mediaBuyer'
  if (!optional && !plan.needs.includes(role.key)) {
    return <div className="form-group"><label>{role.label}</label><p className="rnw-hint" style={{ padding: '7px 0' }}>Not needed for this package</p></div>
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
