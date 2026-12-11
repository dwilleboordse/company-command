import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowDownAZ, ArrowUp, ChevronDown, ChevronUp, ExternalLink, FileWarning, Lock, Minus, Pencil, Plus, Search, Tags, Trash2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../lib/reportingData'
import {
  HR_LOG_TABLE, HR_STATUSES, HR_TOPICS_TABLE, MONTH_NAMES,
  boardMonth, categoryKey, categoryOptions, currentStaffNames, entryDay, entryForm, entryPayload, filterEntries, listedName, memberOptions,
  monthTrend, monthlyCounts, moveTopic, optionList, parseTopicLines, previousMonth, severityOptions, sortTopics,
  localDay, sortTopicsAlphabetically, topicOptions, trendIsGood, trendText, validateEntry, validateTopicName, withCategory, yearOptions,
} from '../lib/hrLog'

const STATUS_BADGE = { Open: 'amber', Escalated: 'red', 'No Action': 'gray' }
const CATEGORY_BADGE = { Complaint: 'red', Compliment: 'green', 'Leave of Absence': 'blue' }
// Chart colours, checked for colour-blind separation and contrast on the light and dark card (dataviz validator).
const SERIES = [
  { key: 'complaint', label: 'Complaints', one: 'complaint', color: '#c42020' },
  { key: 'compliment', label: 'Compliments', one: 'compliment', color: '#1fb855' },
  { key: 'leave', label: 'Leave of absence', one: 'leave of absence', color: '#3b82f6' },
  { key: 'other', label: 'Other', one: 'other', color: '#8b95a7' },
]
const muted = { color: 'var(--text-muted)' }
const tileLabel = { fontFamily: 'var(--font-mono)', fontSize: 10, textTransform: 'uppercase', letterSpacing: 1, fontWeight: 700, ...muted }
const short = month => MONTH_NAMES[month - 1].slice(0, 3)

function fmtDay(value) {
  if (!value) return '—'
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// Only active CEO and management accounts; the database enforces the same rule.
function canUseHrLog(profile) {
  return Boolean(profile && profile.is_active !== false && ['ceo', 'management'].includes(profile.role))
}

async function loadHrLog() {
  const [entries, staff, topics] = await Promise.all([
    fetchAllRows(() => supabase.from(HR_LOG_TABLE).select('*').order('created_at', { ascending: false }).order('id')),
    fetchAllRows(() => supabase.from('team_member_tenures').select('full_name,end_date').order('full_name').order('id')),
    fetchAllRows(() => supabase.from(HR_TOPICS_TABLE).select('name,sort_order').order('sort_order').order('name')),
  ])
  if (entries.error) throw new Error(entries.error.code === 'PGRST205' || entries.error.code === '42P01'
    ? 'The HR log table has not been added to the database yet.' : entries.error.message)
  // The team list only suggests names; if it cannot load, names can still be typed.
  const names = currentStaffNames(staff.data)
  return {
    entries: entries.data || [],
    names,
    topics: topics.data || [],
    topicsError: topics.error ? (topics.error.code === 'PGRST205' || topics.error.code === '42P01'
      ? 'The topic list has not been added to the database yet.' : topics.error.message) : '',
  }
}

function CategoryChip({ category }) {
  if (!category) return null
  return <span className={`badge ${CATEGORY_BADGE[categoryKey(category)] || 'gray'}`}>{categoryKey(category) || category}</span>
}

// `htmlFor` ties the label to its control so screen readers name it; `extra` (a link) sits beside the label, not in it.
function Field({ label, htmlFor, required, hint, extra, children }) {
  return (
    <div className="form-group">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <label htmlFor={htmlFor}>{label}{required && <span style={{ color: 'var(--red)' }}> *</span>}</label>{extra}
      </div>
      {children}
      {hint && <p style={{ fontSize: 10, ...muted, marginTop: 4 }}>{hint}</p>}
    </div>
  )
}

function OpenLink({ href, label }) {
  if (!/^https:\/\//.test(href.trim())) return null
  return (
    <a href={href.trim()} target="_blank" rel="noopener noreferrer" style={{ fontSize: 10, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--accent)' }}>
      {label} <ExternalLink size={10}/>
    </a>
  )
}

// Escape closes, focus moves into the dialog and back to where it was, Tab stays inside.
function useDialog(onClose, busy) {
  const dialogRef = useRef(null)
  const current = useRef({ onClose, busy })
  useEffect(() => { current.current = { onClose, busy } }, [onClose, busy])
  useEffect(() => {
    const previousFocus = document.activeElement
    const dialog = dialogRef.current
    if (!dialog) return undefined
    const focusable = () => [...dialog.querySelectorAll('button, input, select, textarea, a[href]')]
      .filter(element => !element.matches(':disabled') && element.getClientRects().length > 0)
    ;(focusable()[0] || dialog).focus()
    function handleKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!current.current.busy) current.current.onClose()
      }
      if (event.key !== 'Tab') return
      const elements = focusable()
      if (!elements.length) { event.preventDefault(); return }
      const first = elements[0], last = elements[elements.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus()
    }
  }, [])
  return dialogRef
}

// A save refused because the database has no message_link column yet (the HR Log v2 SQL not run).
function saveProblem(error) {
  return error?.code === 'PGRST204' && /message_link/.test(error.message || '')
    ? 'The forwarded message link can be saved once the HR Log v2 database update has run. Clear that field to save the rest.'
    : error?.message
}

// Database refusals on the topic list, worded for the page: a name another tab just added, or an account that may not write.
function topicProblem(error, fallback) {
  if (error?.code === '23505') return 'That topic is already on the list (maybe in other capitals). Reload to see it.'
  if (error?.code === '42501') return 'Only an active CEO or management account can change the topic list.'
  return error?.message || fallback
}

function EntryModal({ entry, names, topics, onClose, onSaved }) {
  const isNew = !entry?.id
  const [form, setForm] = useState(() => entryForm(entry))
  const [showForwarded, setShowForwarded] = useState(() => Boolean(entry?.message_link))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dialogRef = useDialog(onClose, saving)
  const id = useId()
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const topicList = topicOptions(topics, form.topic_category)

  async function handleSave() {
    const problem = validateEntry(form, entry)
    if (problem) { setError(problem); return }
    setSaving(true)
    setError('')
    const payload = entryPayload(form, entry)
    const query = isNew
      ? supabase.from(HR_LOG_TABLE).insert(payload).select('id')
      : supabase.from(HR_LOG_TABLE).update(payload).eq('id', entry.id).select('id')
    const { data, error: saveError } = await query
    if (saveError || !data?.length) {
      setError(saveProblem(saveError) || 'Nothing was saved. Only an active CEO or management account can write to the HR log.')
      setSaving(false)
      return
    }
    await onSaved()
    onClose()
  }

  async function handleDelete() {
    if (!window.confirm(`Delete "${entry.subject}" about ${entry.team_member}? This cannot be undone.`)) return
    setSaving(true)
    const { data, error: deleteError } = await supabase.from(HR_LOG_TABLE).delete().eq('id', entry.id).select('id')
    if (deleteError || !data?.length) { setError(deleteError?.message || 'Nothing was deleted.'); setSaving(false); return }
    await onSaved()
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 680 }} onClick={event => event.stopPropagation()}
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}>
        <div style={{ marginBottom: 18 }}>
          <h2 id={`${id}-title`} className="modal-title" style={{ marginBottom: 3 }}>{isNew ? 'Log an HR issue' : entry.subject}</h2>
          <p style={{ fontSize: 11, ...muted, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <CategoryChip category={form.category}/>
            {form.severity && <span>{form.severity}</span>}
            <span>{isNew ? 'Same fields as the ClickUp form. Only Dennis and management can see this.'
              : `Logged ${fmtDay(localDay(entry.created_at))}${entry.updated_at && entry.updated_at !== entry.created_at ? ` · last changed ${fmtDay(localDay(entry.updated_at))}` : ''}`}</span>
          </p>
        </div>

        <datalist id="hr-names">{names.map(name => <option key={name} value={name}/>)}</datalist>

        <Field label="Subject" htmlFor={`${id}-subject`} required>
          <input id={`${id}-subject`} value={form.subject} onChange={event => set('subject', event.target.value)} maxLength={200}/>
        </Field>
        <Field label="This log is about which team member?" htmlFor={`${id}-member`} required hint="Pick a name or type one.">
          <input id={`${id}-member`} value={form.team_member} onChange={event => set('team_member', event.target.value)} list="hr-names" maxLength={120} autoComplete="off"/>
        </Field>
        <Field label="Tell us what happened" htmlFor={`${id}-what`} required>
          <textarea id={`${id}-what`} value={form.what_happened} onChange={event => set('what_happened', event.target.value)} rows={5} maxLength={5000}/>
        </Field>

        <div className="grid-2">
          <Field label="Incident date" htmlFor={`${id}-date`}>
            <input id={`${id}-date`} type="date" value={form.incident_date} onChange={event => set('incident_date', event.target.value)}/>
          </Field>
          <Field label="Status" htmlFor={`${id}-status`}>
            <select id={`${id}-status`} value={form.status} onChange={event => set('status', event.target.value)}>
              {HR_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
            </select>
          </Field>
          <Field label="Category" htmlFor={`${id}-category`} required>
            <select id={`${id}-category`} value={form.category} onChange={event => { const value = event.target.value; setForm(current => withCategory(current, value)) }}>
              {categoryOptions(form.category).map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </Field>
          <Field label="Severity level" htmlFor={`${id}-severity`} required>
            <select id={`${id}-severity`} value={form.severity} onChange={event => set('severity', event.target.value)}>
              {!form.severity && <option value="">Pick one</option>}
              {severityOptions(form.category, form.severity).map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </Field>
          <Field label="Topic category" htmlFor={`${id}-topic`} hint={topics.length ? undefined : 'No topics yet. Add them with "Topics" on the HR Log page.'}>
            <select id={`${id}-topic`} value={form.topic_category} onChange={event => set('topic_category', event.target.value)}>
              <option value="">No topic</option>
              {topicList.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </Field>
          <div/>
          <Field label="Complaint in Slack" htmlFor={`${id}-slack`} hint="The message the issue is about. For a reply in a thread, the thread's first message."
            extra={<OpenLink href={form.slack_link} label="Open"/>}>
            <input id={`${id}-slack`} value={form.slack_link} onChange={event => set('slack_link', event.target.value)} placeholder="https://…slack.com/archives/…" maxLength={500}/>
          </Field>
          {showForwarded ? (
            <Field label="Forwarded message" htmlFor={`${id}-message`} hint="The message forwarded to the HR log, when it is not the complaint itself."
              extra={<OpenLink href={form.message_link} label="Open"/>}>
              <input id={`${id}-message`} value={form.message_link} onChange={event => set('message_link', event.target.value)} placeholder="https://…slack.com/archives/…" maxLength={500}/>
            </Field>
          ) : (
            <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowForwarded(true)}><Plus size={12}/> Forwarded message link</button>
            </div>
          )}
        </div>

        <div className="grid-2">
          <Field label="Follow up?">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input type="checkbox" checked={form.follow_up} onChange={event => set('follow_up', event.target.checked)} style={{ width: 'auto' }}/> Yes
            </label>
            {form.follow_up && <input type="date" value={form.follow_up_date} onChange={event => set('follow_up_date', event.target.value)} aria-label="Follow-up date" style={{ marginTop: 6 }}/>}
          </Field>
          <Field label="Consequences?">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input type="checkbox" checked={form.consequences} onChange={event => set('consequences', event.target.checked)} style={{ width: 'auto' }}/> Yes
            </label>
            {form.consequences && <textarea value={form.what_consequences} onChange={event => set('what_consequences', event.target.value)} rows={2} maxLength={2000} placeholder="What consequences" style={{ marginTop: 6 }}/>}
          </Field>
        </div>

        <Field label="Agreements with the team member" htmlFor={`${id}-agreements`}>
          <textarea id={`${id}-agreements`} value={form.agreements} onChange={event => set('agreements', event.target.value)} rows={2} maxLength={2000}/>
        </Field>

        {error && <p style={{ color: 'var(--red)', fontSize: 12, marginBottom: 10 }}>{error}</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div>{!isNew && <button className="btn btn-danger btn-sm" disabled={saving} onClick={handleDelete}>Delete</button>}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" disabled={saving} onClick={onClose}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={saving} onClick={handleSave}>{saving ? 'Saving…' : isNew ? 'Log it' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function TopicsModal({ topics, loadError, onClose, onChanged }) {
  const list = sortTopics(topics)
  const [text, setText] = useState('')
  const [renaming, setRenaming] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const dialogRef = useDialog(onClose, busy)
  const id = useId()

  async function run(work) {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const problem = await work()
      if (problem) setError(problem)
      await onChanged()
    } catch (failure) {
      setError(failure.message)
    }
    setBusy(false)
  }

  const saveOrder = changed => run(async () => {
    const results = await Promise.all(changed.map(topic => supabase.from(HR_TOPICS_TABLE).update({ sort_order: topic.sort_order }).eq('name', topic.name).select('name')))
    const failed = results.find(result => result.error || !result.data?.length)
    return failed ? topicProblem(failed.error, 'The new order was not saved. Only an active CEO or management account can change the topic list.') : ''
  })

  const addTopics = () => run(async () => {
    const { add, skipped } = parseTopicLines(text, topics)
    if (!add.length) return skipped.length ? `Already on the list: ${skipped.join(', ')}.` : 'Type a topic name.'
    const { data, error: insertError } = await supabase.from(HR_TOPICS_TABLE).insert(add).select('name')
    if (insertError || !data?.length) return topicProblem(insertError, 'Nothing was added.')
    setText('')
    setNote(`Added ${data.length}.${skipped.length ? ` Already on the list: ${skipped.join(', ')}.` : ''}`)
    return ''
  })

  const rename = () => !busy && run(async () => {
    const problem = validateTopicName(renaming.value, topics, renaming.name)
    if (problem) return problem
    const { data, error: updateError } = await supabase.from(HR_TOPICS_TABLE).update({ name: renaming.value.trim() }).eq('name', renaming.name).select('name')
    if (updateError || !data?.length) return topicProblem(updateError, 'The topic was not renamed. Only an active CEO or management account can change the topic list.')
    setRenaming(null)
    return ''
  })

  const remove = name => {
    if (!window.confirm(`Remove "${name}" from the topic list? Entries that already use it keep it.`)) return
    run(async () => {
      const { data, error: deleteError } = await supabase.from(HR_TOPICS_TABLE).delete().eq('name', name).select('name')
      return deleteError || !data?.length ? topicProblem(deleteError, 'Nothing was removed. Only an active CEO or management account can change the topic list.') : ''
    })
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520 }} onClick={event => event.stopPropagation()}
        ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1}>
        <h2 id={`${id}-title`} className="modal-title" style={{ marginBottom: 3 }}>Topics</h2>
        <p style={{ fontSize: 11, ...muted, marginBottom: 14 }}>
          The topic category options for each entry, in this order. The Slack bot picks from the same list.
          Renaming or removing a topic leaves entries that already use it as they are.
        </p>
        {loadError ? <p style={{ color: 'var(--red)', fontSize: 12, marginBottom: 12 }}>{loadError}</p> : (
          <>
            {list.length === 0 ? (
              <div style={{ fontSize: 12, ...muted, padding: '14px 0' }}>No topics yet. Paste the options below, one per line (the ClickUp ones work as they are).</div>
            ) : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', marginBottom: 14, maxHeight: 320, overflowY: 'auto' }}>
                {list.map((topic, index) => (
                  <div key={topic.name} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderTop: index ? '1px solid var(--border-light)' : 'none' }}>
                    {renaming?.name === topic.name ? (
                      <>
                        <input value={renaming.value} onChange={event => setRenaming({ ...renaming, value: event.target.value })} maxLength={80} autoFocus
                          aria-label={`New name for ${topic.name}`}
                          onKeyDown={event => { if (event.key === 'Enter') rename(); if (event.key === 'Escape') { event.stopPropagation(); setRenaming(null) } }} style={{ flex: 1, fontSize: 12 }}/>
                        <button className="btn btn-primary btn-sm" disabled={busy} onClick={rename}>Save</button>
                        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRenaming(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <span style={{ flex: 1, fontSize: 12 }}>{topic.name}</span>
                        <button className="btn btn-ghost btn-icon" disabled={busy || index === 0} title="Move up" aria-label={`Move ${topic.name} up`}
                          onClick={() => saveOrder(moveTopic(topics, topic.name, -1).changed)}><ChevronUp size={13}/></button>
                        <button className="btn btn-ghost btn-icon" disabled={busy || index === list.length - 1} title="Move down" aria-label={`Move ${topic.name} down`}
                          onClick={() => saveOrder(moveTopic(topics, topic.name, 1).changed)}><ChevronDown size={13}/></button>
                        <button className="btn btn-ghost btn-icon" disabled={busy} title="Rename" aria-label={`Rename ${topic.name}`}
                          onClick={() => setRenaming({ name: topic.name, value: topic.name })}><Pencil size={12}/></button>
                        <button className="btn btn-ghost btn-icon" disabled={busy} title="Remove" aria-label={`Remove ${topic.name}`}
                          onClick={() => remove(topic.name)}><Trash2 size={12}/></button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
            <Field label="Add topics" htmlFor={`${id}-add`} hint="One per line. Names already on the list are skipped.">
              <textarea id={`${id}-add`} value={text} onChange={event => setText(event.target.value)} rows={3} placeholder="One topic per line"/>
            </Field>
          </>
        )}
        {error && <p style={{ color: 'var(--red)', fontSize: 12, marginBottom: 10 }}>{error}</p>}
        {note && <p style={{ color: 'var(--green)', fontSize: 12, marginBottom: 10 }}>{note}</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div>{list.length > 1 && !loadError && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => saveOrder(sortTopicsAlphabetically(topics).changed)}><ArrowDownAZ size={12}/> Sort A to Z</button>
          )}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={onClose}>Close</button>
            {!loadError && <button className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={addTopics}>{busy ? 'Saving…' : 'Add'}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

function Tile({ label, value, children }) {
  return (
    <div className="card" style={{ padding: '14px 16px' }}>
      <div style={tileLabel}>{label}</div>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 800, marginTop: 8 }}>{value}</div>
      {children}
    </div>
  )
}

function TrendLine({ trend, category, versus }) {
  const good = trendIsGood(category, trend.direction)
  const color = good === null ? 'var(--text-muted)' : good ? 'var(--green)' : 'var(--red)'
  const Icon = trend.direction === 'up' ? ArrowUp : trend.direction === 'down' ? ArrowDown : Minus
  return (
    <div style={{ fontSize: 11, marginTop: 4, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
      <span style={{ color, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 2 }}><Icon size={12}/>{trendText(trend)}</span>
      <span style={muted}>vs {versus} ({trend.previous})</span>
    </div>
  )
}

const PLOT = 110

function MonthlyChart({ months, year, focus, onPick }) {
  const [hover, setHover] = useState(null)
  const shownSeries = SERIES.filter(series => series.key !== 'other' || months.some(month => month.other))
  const max = Math.max(1, ...months.map(month => month.total))
  const columns = '104px repeat(12, minmax(26px, 1fr))'
  return (
    <div style={{ overflowX: 'auto' }}>
      <div style={{ minWidth: 104 + 12 * 30 }}>
        <div style={{ display: 'grid', gridTemplateColumns: columns, alignItems: 'end', borderBottom: '1px solid var(--border)' }}>
          <div/>
          {months.map((month, index) => {
            const parts = shownSeries.filter(series => month[series.key])
            const tip = `${MONTH_NAMES[index]} ${year}: ${month.total} logged${parts.length ? `, ${parts.map(series => `${month[series.key]} ${series.one}`).join(', ')}` : ''}`
            return (
              <button key={month.month} type="button" aria-label={`${tip}. Show this month.`} onClick={() => onPick(month.month)}
                onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}
                style={{ position: 'relative', height: PLOT + 18, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center',
                  background: hover === index ? 'var(--bg-hover)' : 'transparent', border: 0, padding: 0, cursor: 'pointer', opacity: hover !== null && hover !== index ? 0.7 : 1 }}>
                {month.total > 0 && <span style={{ fontSize: 10, fontWeight: 700, marginBottom: 2, fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>{month.total}</span>}
                <span style={{ display: 'flex', flexDirection: 'column-reverse', gap: 2, width: '60%', maxWidth: 24 }}>
                  {parts.map((series, partIndex) => (
                    <span key={series.key} style={{ display: 'block', background: series.color, height: Math.max(3, Math.round((month[series.key] / max) * PLOT) - 2),
                      borderRadius: partIndex === parts.length - 1 ? '4px 4px 0 0' : 0 }}/>
                  ))}
                </span>
                {hover === index && (
                  // Beside the column, inside the plot, so the scroll box never clips it.
                  <span role="tooltip" style={{ position: 'absolute', top: 2, zIndex: 5, minWidth: 150, textAlign: 'left', pointerEvents: 'none', whiteSpace: 'nowrap',
                    ...(index > 8 ? { right: '100%', marginRight: 4 } : { left: '100%', marginLeft: 4 }),
                    background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', boxShadow: 'var(--shadow-md)', padding: '8px 10px', fontSize: 11, color: 'var(--text-primary)' }}>
                    <span style={{ display: 'block', fontWeight: 700, marginBottom: 4 }}>{MONTH_NAMES[index]} {year}</span>
                    {shownSeries.map(series => (
                      <span key={series.key} style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                        <span style={{ width: 10, height: 2, background: series.color, borderRadius: 1 }}/>
                        <strong style={{ color: 'var(--text-primary)', minWidth: 14, fontVariantNumeric: 'tabular-nums' }}>{month[series.key]}</strong>{series.label}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: columns, fontSize: 11, fontVariantNumeric: 'tabular-nums' }}>
          <div/>
          {months.map(month => (
            <div key={month.month} style={{ textAlign: 'center', padding: '5px 0 3px', fontWeight: month.month === focus ? 800 : 500, color: month.month === focus ? 'var(--text-primary)' : 'var(--text-muted)' }}>{short(month.month)}</div>
          ))}
          {shownSeries.map(series => [
            <div key={`${series.key}-label`} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: series.color, flexShrink: 0 }}/>{series.label}
            </div>,
            ...months.map(month => (
              <div key={`${series.key}-${month.month}`} style={{ textAlign: 'center', padding: '3px 0', color: month[series.key] ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: month[series.key] ? 600 : 400 }}>
                {month[series.key] || '·'}
              </div>
            )),
          ])}
        </div>
      </div>
    </div>
  )
}

function MonthlyBoard({ entries, year, month, filtered, onPick }) {
  const focus = boardMonth(year, month)
  const before = previousMonth(Number(year), focus)
  const months = useMemo(() => monthlyCounts(entries, year), [entries, year])
  const yearEntries = filterEntries(entries, { year })
  const versus = `${short(before.month)}${before.year !== Number(year) ? ` ${before.year}` : ''}`
  const complaints = monthTrend(entries, year, focus, 'Complaint')
  const compliments = monthTrend(entries, year, focus, 'Compliment')
  const open = yearEntries.filter(entry => entry.status === 'Open').length
  const escalated = yearEntries.filter(entry => entry.status === 'Escalated').length
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, marginBottom: 12 }}>
        <Tile label={`Logged in ${year}`} value={yearEntries.length}>
          <div style={{ fontSize: 11, marginTop: 4, ...muted }}>{open} open · {escalated} escalated</div>
        </Tile>
        <Tile label={`Logged in ${MONTH_NAMES[focus - 1]}`} value={months[focus - 1].total}/>
        <Tile label={`Complaints in ${MONTH_NAMES[focus - 1]}`} value={complaints.current}><TrendLine trend={complaints} category="Complaint" versus={versus}/></Tile>
        <Tile label={`Compliments in ${MONTH_NAMES[focus - 1]}`} value={compliments.current}><TrendLine trend={compliments} category="Compliment" versus={versus}/></Tile>
      </div>
      <div className="card" style={{ padding: '14px 16px', marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
          <div style={tileLabel}>Logged per month, {year}</div>
          <div style={{ fontSize: 10, ...muted }}>{filtered ? 'Counts follow the filters above. ' : ''}Click a month to list it.</div>
        </div>
        <MonthlyChart months={months} year={year} focus={focus} onPick={onPick}/>
      </div>
    </>
  )
}

export default function HRLog() {
  const { profile } = useAuth()
  const allowed = canUseHrLog(profile)
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [filters, setFilters] = useState({ search: '', member: '', category: '', status: '', year: '', month: '' })
  const [editing, setEditing] = useState(null)
  const [managingTopics, setManagingTopics] = useState(false)
  const setFilter = (key, value) => setFilters(current => ({ ...current, [key]: value }))

  const reload = async () => {
    try { setData(await loadHrLog()); setLoadError('') } catch (error) { setLoadError(error.message) }
  }
  useEffect(() => {
    if (!allowed) return undefined
    let cancelled = false
    loadHrLog().then(result => { if (!cancelled) setData(result) }, error => { if (!cancelled) setLoadError(error.message) })
    return () => { cancelled = true }
  }, [allowed])

  const entries = useMemo(() => data?.entries ?? [], [data])
  const shown = useMemo(() => filterEntries(entries, filters), [entries, filters])
  const categories = useMemo(() => optionList(categoryOptions(''), entries, 'category'), [entries])
  const members = useMemo(() => memberOptions(data?.names ?? [], entries), [data, entries])
  const years = useMemo(() => yearOptions(entries), [entries])
  // The board shows a whole year by month, so it follows every filter except year and month.
  const boardYear = filters.year || String(new Date().getFullYear())
  const boardEntries = useMemo(() => filterEntries(entries, { ...filters, year: '', month: '' }), [entries, filters])
  const narrowed = Boolean(filters.search.trim() || filters.member || filters.category || filters.status)

  if (!allowed) {
    return <div className="page-body"><div className="empty-state"><Lock size={18}/><p style={{ marginTop: 8 }}>The HR Log is for the CEO and management only.</p></div></div>
  }

  return (
    <>
      <div className="page-header">
        <h1 className="page-title">HR Log</h1>
        <p className="page-subtitle">HR issues, complaints, compliments and leave. Only Dennis and management can see this page.</p>
      </div>
      <div className="page-body">
        {loadError ? (
          <div className="card" style={{ padding: 20, color: 'var(--red)', fontSize: 12 }}>The HR log could not load: {loadError}</div>
        ) : !data ? (
          <div className="loading-screen" style={{ minHeight: 240, background: 'transparent' }}><div className="spinner"/></div>
        ) : (
          <>
            <div className="card" style={{ padding: 12, marginBottom: 16, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '2 1 200px' }}>
                <Search size={13} style={{ position: 'absolute', left: 9, top: 10, ...muted }}/>
                <input value={filters.search} onChange={event => setFilter('search', event.target.value)} placeholder="Search subject, name, what happened" style={{ paddingLeft: 28, fontSize: 12 }}/>
              </div>
              <select value={filters.member} onChange={event => setFilter('member', event.target.value)} aria-label="Team member" style={{ flex: '1 1 150px', fontSize: 12 }}>
                <option value="">Everyone</option>
                {members.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
              <select value={filters.category} onChange={event => setFilter('category', event.target.value)} aria-label="Category" style={{ flex: '1 1 140px', fontSize: 12 }}>
                <option value="">Any category</option>
                {categories.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
              <select value={filters.status} onChange={event => setFilter('status', event.target.value)} aria-label="Status" style={{ flex: '1 1 120px', fontSize: 12 }}>
                <option value="">Any status</option>
                {HR_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
              </select>
              <select value={filters.year} onChange={event => setFilter('year', event.target.value)} aria-label="Year" style={{ flex: '0 1 110px', fontSize: 12 }}>
                <option value="">All years</option>
                {years.map(year => <option key={year} value={year}>{year}</option>)}
              </select>
              <select value={filters.month} onChange={event => setFilter('month', event.target.value)} aria-label="Month" style={{ flex: '0 1 130px', fontSize: 12 }}>
                <option value="">All months</option>
                {MONTH_NAMES.map((name, index) => <option key={name} value={String(index + 1)}>{name}</option>)}
              </select>
              <button className="btn btn-ghost btn-sm" onClick={() => setManagingTopics(true)} title="Edit the topic category list"><Tags size={12}/> Topics</button>
              <button className="btn btn-primary btn-sm" onClick={() => setEditing({})}><Plus size={12}/> Log an issue</button>
            </div>

            <MonthlyBoard entries={boardEntries} year={boardYear} month={filters.month} filtered={narrowed}
              onPick={month => setFilters(current => ({ ...current, year: boardYear, month: String(month) }))}/>

            <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 12 }}>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Team member</th><th>Subject</th><th>Category</th><th>Severity</th><th>Status</th><th>Follow-up</th><th>Slack</th></tr></thead>
                  <tbody>
                    {shown.length === 0 && (
                      <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, ...muted }}>
                        {entries.length ? 'Nothing matches these filters.' : 'Nothing logged yet. Use "Log an issue" to add the first one.'}
                      </td></tr>
                    )}
                    {shown.map(entry => (
                      <tr key={entry.id} onClick={() => setEditing(entry)} style={{ cursor: 'pointer' }}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{fmtDay(entryDay(entry))}{!entry.incident_date && <div style={{ fontSize: 9, ...muted }}>day logged</div>}</td>
                        <td style={{ fontSize: 12 }}>
                          <button className="btn btn-ghost btn-sm" style={{ padding: 0, fontWeight: 700 }} title="Show only this person"
                            onClick={event => { event.stopPropagation(); setFilter('member', listedName(members, entry.team_member)) }}>{entry.team_member}</button>
                        </td>
                        <td style={{ fontSize: 12, maxWidth: 320 }}>
                          <div style={{ fontWeight: 650 }}>{entry.subject}</div>
                          <div style={{ fontSize: 10, ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.what_happened}</div>
                        </td>
                        <td style={{ fontSize: 12 }}><CategoryChip category={entry.category}/>{entry.topic_category && <div style={{ fontSize: 10, ...muted, marginTop: 3 }}>{entry.topic_category}</div>}</td>
                        <td style={{ fontSize: 12 }}>{entry.severity}</td>
                        <td><span className={`badge ${STATUS_BADGE[entry.status] || 'gray'}`}>{entry.status}</span></td>
                        <td style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{entry.follow_up ? (entry.follow_up_date ? fmtDay(entry.follow_up_date) : 'Yes') : <span style={muted}>—</span>}</td>
                        <td>{entry.slack_link
                          ? <a href={entry.slack_link} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()} title="Open the complaint in Slack" aria-label="Open the complaint in Slack" style={{ color: 'var(--accent)' }}><ExternalLink size={13}/></a>
                          : <span style={muted}>—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p style={{ fontSize: 10, ...muted, display: 'flex', alignItems: 'center', gap: 5 }}>
              <FileWarning size={11}/> Older entries stay in the ClickUp form "HR Issue Tracking Log". Click a row to see or change it.
            </p>
          </>
        )}
      </div>
      {editing && <EntryModal entry={editing.id ? editing : null} names={members} topics={data?.topics ?? []} onClose={() => setEditing(null)} onSaved={reload}/>}
      {managingTopics && <TopicsModal topics={data?.topics ?? []} loadError={data?.topicsError ?? ''} onClose={() => setManagingTopics(false)} onChanged={reload}/>}
    </>
  )
}
