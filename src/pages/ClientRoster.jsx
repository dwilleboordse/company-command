import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'
import { guardClientFields } from '../lib/allocationAssignments'
import { getRoleDiscipline } from '../lib/creativeStrategyRoles'
import { hasEmailAssignments } from '../lib/teamDistribution'
import { formatCreatorTarget, packageFormValues, packagePayload, validateClientPackage } from '../lib/clientPackage'
import { canSetEngagementEnd, engagementDateFormValues, engagementDatesChanged, engagementDatesPayload, validateEngagementDates } from '../lib/clientEngagementDates'
import ClientPackageFields from '../components/ClientPackageFields'
import { Plus, Search, Archive, Edit2, LayoutGrid, LayoutList } from 'lucide-react'

function parseIds(val) {
  if (!val) return []
  try {
    const ids = Array.isArray(val) ? val : JSON.parse(val)
    return Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && id))] : []
  } catch { return [] }
}
function initials(name='') {
  return name.split(' ').map(n=>n[0]).join('').toUpperCase().slice(0,2)||'?'
}

const CHANNELS = ['meta','google','tiktok','snapchat','applovin']
const CHANNEL_LABELS = {meta:'Meta',google:'Google',tiktok:'TikTok',snapchat:'Snapchat',applovin:'Applovin'}
const CHANNEL_COLORS = {meta:'#1877f2',google:'#34a853',tiktok:'#010101',snapchat:'#fffc00',applovin:'#e8473f'}

const ROLE_GROUPS = [
  { key:'cs_ids',       label:'Creative Strategist', position:'creative_strategist', color:'var(--green)' },
  { key:'mb_ids',       label:'Media Buyer',          position:'media_buyer',         color:'var(--accent)' },
  { key:'email_ids',    label:'Email',                position:'email_marketer',      color:'#0ea5e9' },
  { key:'editor_ids',   label:'Editor',               position:'editor',              color:'#8b5cf6' },
  { key:'designer_ids', label:'Designer',             position:'designer',            color:'#ec4899' },
  { key:'ugc_ids',      label:'UGC Manager',          position:'ugc_manager',         color:'#f59e0b' },
]

// clients.email_ids comes with 20261212110000_clients_email_ids.sql. Until it runs, the Email picker stays
// hidden and is never written, so saving a client keeps working.
function roleGroupsFor(emailReady) {
  return emailReady ? ROLE_GROUPS : ROLE_GROUPS.filter(rg => rg.key !== 'email_ids')
}

// ── MEMBER PILL ──────────────────────────────────────────────
function MemberPill({ member, color, onRemove }) {
  return (
    <span style={{display:'inline-flex',alignItems:'center',gap:4,padding:'2px 4px 2px 8px',borderRadius:100,
      background:`${color}12`,border:`1px solid ${color}30`,fontSize:11,color,fontWeight:500}}>
      <span style={{width:16,height:16,borderRadius:'50%',background:`${color}20`,
        display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:7,fontWeight:700,color}}>
        {initials(member.full_name)}
      </span>
      {member.full_name}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onRemove() }}
          title={`Remove ${member.full_name}`}
          aria-label={`Remove ${member.full_name}`}
          style={{
            marginLeft:2, width:16, height:16, borderRadius:'50%',
            border:'none', background:'transparent', color,
            display:'inline-flex', alignItems:'center', justifyContent:'center',
            cursor:'pointer', fontSize:11, lineHeight:1, padding:0, opacity:0.7,
          }}
          onMouseEnter={e => e.currentTarget.style.opacity = '1'}
          onMouseLeave={e => e.currentTarget.style.opacity = '0.7'}
        >×</button>
      )}
    </span>
  )
}

// ── MULTI-SELECT DROPDOWN ────────────────────────────────────
// Teammates from other roles are listed under the role's own people (Jhon, 3 Dec 2026: Gino is a media buyer
// and the CS for Dymac). Assigning someone this way does not change their position, so workload pages still
// count them in their own role.
function MultiSelect({ label, ids, members, others = [], onChange, color }) {
  const [open, setOpen] = useState(false)
  const selected = ids.map(id => members.find(member => member.id === id) || others.find(member => member.id === id) || {
    id,
    full_name: `Unavailable teammate · ${id.slice(0, 8)}`,
    unavailable: true,
  })
  return (
    <div style={{position:'relative'}}>
      <div style={{fontSize:10,fontFamily:'var(--font-mono)',color:'var(--text-muted)',
        textTransform:'uppercase',letterSpacing:1,marginBottom:4,fontWeight:600}}>{label}</div>
      <div onClick={()=>setOpen(!open)}
        style={{display:'flex',alignItems:'center',gap:6,flexWrap:'wrap',cursor:'pointer',
          padding:'6px 10px',borderRadius:'var(--radius)',
          border:`1.5px solid ${open?color:'var(--border)'}`,
          background:'var(--bg-input)',minHeight:34,transition:'border-color 0.12s'}}>
        {selected.length===0
          ? <span style={{fontSize:12,color:'var(--text-muted)'}}>Unassigned · click to add</span>
          : selected.map(m=>(
              <MemberPill key={m.id} member={m} color={color}
                onRemove={() => onChange(ids.filter(x => x !== m.id))}/>
            ))}
        <span style={{marginLeft:'auto',fontSize:10,color:'var(--text-muted)'}}>▾</span>
      </div>
      {selected.some(member => member.unavailable) && (
        <p style={{fontSize:11,color:'var(--amber)',margin:'5px 0 0'}}>
          Unavailable teammates are inactive, missing, or no longer in this role. Their assignments are preserved until you remove them.
        </p>
      )}
      {open&&(
        <>
          <div style={{position:'fixed',inset:0,zIndex:90}} onClick={()=>setOpen(false)}/>
          <div style={{position:'absolute',top:'calc(100% + 4px)',left:0,right:0,zIndex:100,
            background:'var(--bg-card)',border:'1px solid var(--border)',borderRadius:'var(--radius-lg)',
            boxShadow:'var(--shadow-md)',maxHeight:200,overflowY:'auto',padding:6}}>
            {members.length===0
              ? <div style={{padding:'8px 10px',fontSize:12,color:'var(--text-muted)'}}>No {label}s in team</div>
              : members.map(m=>renderRow(m))}
            {others.length>0&&(
              <>
                <div style={{padding:'8px 10px 4px',fontSize:10,fontFamily:'var(--font-mono)',color:'var(--text-muted)',
                  textTransform:'uppercase',letterSpacing:1,fontWeight:600,borderTop:'1px solid var(--border)',marginTop:4}}>
                  Other roles
                </div>
                {others.map(m=>renderRow(m, true))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )

  function renderRow(m, otherRole = false) {
                  const sel=ids.includes(m.id)
                  return (
                    <div key={m.id} onClick={()=>{onChange(sel?ids.filter(x=>x!==m.id):[...ids,m.id])}}
                      style={{display:'flex',alignItems:'center',gap:8,padding:'7px 10px',
                        borderRadius:'var(--radius)',cursor:'pointer',
                        background:sel?`${color}10`:'transparent',transition:'background 0.1s'}}>
                      <div style={{width:24,height:24,borderRadius:'50%',flexShrink:0,
                        border:`1.5px solid ${sel?color:'var(--border)'}`,
                        background:sel?`${color}15`:'var(--bg)',
                        display:'flex',alignItems:'center',justifyContent:'center',
                        fontSize:9,fontWeight:700,color:sel?color:'var(--text-muted)'}}>
                        {initials(m.full_name)}
                      </div>
                      <div style={{flex:1}}>
                        <div style={{fontSize:12,fontWeight:sel?600:400,color:sel?color:'var(--text-primary)'}}>{m.full_name}</div>
                        {otherRole&&m.position&&<div style={{fontSize:10,color:'var(--text-muted)'}}>{m.position.replace(/_/g,' ')}</div>}
                      </div>
                      {sel&&<span style={{fontSize:13,color}}>✓</span>}
                    </div>
                  )
  }
}

// ── CLIENT MODAL (Add/Edit) ──────────────────────────────────
function ClientModal({ client, allMembers, roleGroups, onClose, onSave }) {
  const isEdit = !!client
  const blank = {name:'',...packageFormValues(),
    cs_ids:[],mb_ids:[],email_ids:[],editor_ids:[],designer_ids:[],ugc_ids:[],
    channels:{meta:false,google:false,tiktok:false,snapchat:false,applovin:false}}

  const [form, setForm] = useState(isEdit ? {
    name: client.name||'',
    ...packageFormValues(client),
    cs_ids: parseIds(client.cs_ids),
    mb_ids: parseIds(client.mb_ids),
    email_ids: parseIds(client.email_ids),
    editor_ids: parseIds(client.editor_ids),
    designer_ids: parseIds(client.designer_ids),
    ugc_ids: parseIds(client.ugc_ids),
    channels: client.channels||{meta:false,google:false,tiktok:false,snapchat:false,applovin:false},
  } : blank)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Start and end dates are kept on the client's Churn Analysis record, which only
  // management can write. Ops can add clients; the date fields are hidden for them (Vanessa, 13 Oct).
  const { isManagement, profile } = useAuth()
  const canSetEnd = canSetEngagementEnd(client)
  const editClientId = client?.id
  const [dates, setDates] = useState(engagementDateFormValues(null))
  const [dateRecord, setDateRecord] = useState(null)
  const [datesReady, setDatesReady] = useState(!isEdit || !isManagement)
  const [datesLoadFailed, setDatesLoadFailed] = useState(false)
  const datesEditable = isManagement && datesReady && !datesLoadFailed
  // Once the client row is saved, a retry after a failed date save must not insert
  // the client again or re-run the stale edit guard.
  const [savedClientId, setSavedClientId] = useState(null)

  useEffect(() => {
    if (!isEdit || !isManagement) return
    let cancelled = false
    supabase.from('client_churn_profiles')
      .select('engagement_start,engagement_end')
      .eq('client_id', editClientId)
      .maybeSingle()
      .then(({ data, error: loadError }) => {
        if (cancelled) return
        if (loadError) {
          // Keep the rest of the form usable; the dates stay locked and are not saved.
          setDatesLoadFailed(true)
          setError('Could not load the client dates, so they are locked: ' + loadError.message)
        } else {
          setDateRecord(data)
          setDates(engagementDateFormValues(data))
        }
        setDatesReady(true)
      })
    return () => { cancelled = true }
  }, [isEdit, isManagement, editClientId])

  function toggleChannel(ch) {
    setForm(f=>({...f,channels:{...f.channels,[ch]:!f.channels[ch]}}))
  }

  async function saveDates(clientId) {
    if (!datesEditable) return
    const hasNewDates = Boolean(dates.engagement_start || (canSetEnd && dates.engagement_end))
    const needed = isEdit ? engagementDatesChanged(dateRecord, dates, { canSetEnd }) : hasNewDates
    if (!needed) return
    const { error: dateError } = await supabase.from('client_churn_profiles')
      .upsert(engagementDatesPayload({ clientId, form: dates, canSetEnd, profileId: profile?.id }), { onConflict: 'client_id' })
    if (dateError) throw new Error(`The client was saved, but the dates were not (${dateError.message}). Press the button again to retry the dates.`)
  }

  async function handleSave() {
    if (saving || !datesReady) return
    const validationError = !form.name.trim() ? 'Enter a client name.'
      : validateClientPackage(form, { requirePackage: !isEdit })
        || (datesEditable ? validateEngagementDates(dates, { canSetEnd }) : '')
    if (validationError) { setError(validationError); return }
    setError('')
    setSaving(true)
    if (savedClientId) {
      try {
        await saveDates(savedClientId)
        await onSave()
        onClose()
      } catch (saveError) {
        setError('Save failed: ' + saveError.message)
      } finally {
        setSaving(false)
      }
      return
    }
    // Build payload without updated_at (may not exist on all schemas)
    const payload = {
      name: form.name.trim(),
      ...packagePayload(form),
      cs_ids: form.cs_ids,
      mb_ids: form.mb_ids,
      ...(roleGroups.some(rg => rg.key === 'email_ids') ? { email_ids: form.email_ids } : {}),
      editor_ids: form.editor_ids,
      designer_ids: form.designer_ids,
      ugc_ids: form.ugc_ids,
      assigned_cs_id: form.cs_ids[0]||null,
      channels: form.channels,
    }
    try {
      if (isEdit) {
        // Assignment arrays and package details are shared with Client Allocations.
        // Match the values this editor opened so a stale form cannot undo another operator's changes.
        const updateQuery = guardClientFields(
          supabase.from('clients').update(payload).eq('id', client.id),
          client,
          Object.keys(payload),
        )
        const {data: savedClient, error: saveError} = await updateQuery
          .select()
        if (saveError) throw saveError
        if (!savedClient?.length) {
          await onSave()
          throw new Error('This client changed since you opened it, or you no longer have editing access. Your draft is still here. Close and reopen the client to load the latest assignments before trying again.')
        }
        setSavedClientId(client.id)
        await saveDates(client.id)
      } else {
        const {data:newClient, error: saveError} = await supabase.from('clients')
          .insert({...payload, is_active:true, is_archived:false}).select().single()
        if (saveError) throw saveError
        if (!newClient?.id) throw new Error('The client could not be created. Please ask the CEO to check your client editing permissions.')
        // Client Health derives missing weekly reviews from the roster. Creating
        // a client must not create an unreviewed zero-score health observation.
        setSavedClientId(newClient.id)
        await saveDates(newClient.id)
      }
      await onSave()
      onClose()
    } catch (saveError) {
      setError('Save failed: ' + saveError.message)
    } finally {
      setSaving(false)
    }
  }

  const membersFor = (position) => allMembers.filter(m=>getRoleDiscipline(m.position)===position)
  const othersFor = (position) => allMembers.filter(m=>getRoleDiscipline(m.position)!==position)

  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="modal" style={{maxWidth:580}} onClick={e=>e.stopPropagation()}>
        <h2 className="modal-title">{isEdit?'Edit Client':'Add Client'}</h2>

        <div className="form-group">
          <label htmlFor="roster-client-name">Client Name *</label>
          <input id="roster-client-name" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Abriga" autoFocus required/>
        </div>

        {isManagement && (<>
        <div className="grid-2">
          <div className="form-group">
            <label htmlFor="roster-client-start">Start Date</label>
            <input id="roster-client-start" type="date" value={dates.engagement_start}
              disabled={!datesEditable}
              onChange={e=>setDates({...dates,engagement_start:e.target.value})}/>
          </div>
          <div className="form-group">
            <label htmlFor="roster-client-end">{canSetEnd ? 'End Date (paused on)' : 'End Date'}</label>
            <input id="roster-client-end" type="date" value={canSetEnd ? dates.engagement_end : ''}
              disabled={!datesEditable || !canSetEnd}
              onChange={e=>setDates({...dates,engagement_end:e.target.value})}/>
          </div>
        </div>
        <p style={{fontSize:11,color:'var(--text-muted)',margin:'-6px 0 12px'}}>
          {canSetEnd
            ? 'Same dates as Churn Analysis. Tenure stops on the end date; a paused client is not counted as churn.'
            : 'Same dates as Churn Analysis. The end date is the day the client leaves, set once they are paused or leave.'}
        </p>
        </>)}

        <ClientPackageFields value={form} onChange={setForm} requirePackage={!isEdit} showConcepts/>

        {/* Channels */}
        <div className="form-group">
          <label>Media Channels</label>
          <div style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:4}}>
            {CHANNELS.map(ch=>{
              const on = form.channels[ch]
              return (
                <div key={ch} onClick={()=>toggleChannel(ch)}
                  style={{display:'flex',alignItems:'center',gap:6,padding:'5px 12px',borderRadius:100,
                    cursor:'pointer',border:`2px solid ${on?CHANNEL_COLORS[ch]:'var(--border)'}`,
                    background:on?`${CHANNEL_COLORS[ch]}15`:'var(--bg-input)',transition:'all 0.12s',
                    fontSize:12,fontWeight:on?600:400,color:on?CHANNEL_COLORS[ch]:'var(--text-secondary)'}}>
                  {CHANNEL_LABELS[ch]}
                </div>
              )
            })}
          </div>
        </div>

        {/* Team Assignment */}
        <div className="form-group">
          <label>Team Assignment</label>
          <p style={{fontSize:12,color:'var(--text-secondary)',margin:'4px 0 8px'}}>
            Select multiple teammates in each role. Creative strategist, editor, designer, and UGC workload is divided equally within that role. Media buyers and email are counted by client on Team Distribution.
          </p>
          <div style={{display:'flex',flexDirection:'column',gap:10,marginTop:4}}>
            {roleGroups.map(rg=>(
              <MultiSelect key={rg.key} label={rg.label}
                ids={form[rg.key]} members={membersFor(rg.position)} others={othersFor(rg.position)}
                onChange={ids=>setForm({...form,[rg.key]:ids})}
                color={rg.color}/>
            ))}
          </div>
        </div>

        {error && <p role="alert" style={{color:'var(--red)',fontSize:12,marginTop:12}}>{error}</p>}
        <div className="flex gap-2 mt-4">
          <button className="btn btn-primary" onClick={handleSave} disabled={saving||!datesReady||!form.name.trim()}>
            {saving?'Saving...':isEdit?'Save Changes':'Add Client'}
          </button>
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

// ── CARD VIEW ────────────────────────────────────────────────
function ClientCard({ client, allMembers, roleGroups, onEdit, onArchive }) {
  const channels = client.channels||{}
  const creatives = client.creatives||{}
  const activeChannels = CHANNELS.filter(ch=>channels[ch])
  const totalVideo = (creatives.video?.concepts||0)*(creatives.video?.variations||0)
  const totalUgc = (creatives.ugc?.concepts||0)*(creatives.ugc?.variations||0)
  const totalStatic = (creatives.static?.concepts||0)*(creatives.static?.variations||0)
  const totalAds = totalVideo+totalUgc+totalStatic

  return (
    <div className="card" style={{padding:0,overflow:'hidden',display:'flex',flexDirection:'column'}}>
      {/* Header */}
      <div style={{padding:'14px 16px',borderBottom:'1px solid var(--border)',
        display:'flex',alignItems:'center',justifyContent:'space-between'}}>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <div style={{width:36,height:36,borderRadius:'var(--radius)',background:'var(--accent-dim)',
            display:'flex',alignItems:'center',justifyContent:'center',
            fontSize:13,fontWeight:700,color:'var(--accent)',flexShrink:0}}>
            {client.name?.slice(0,2).toUpperCase()}
          </div>
          <div>
            <div style={{fontSize:13,fontWeight:700,color:'var(--text-primary)'}}>{client.name}</div>
            {client.package_type&&<div style={{fontSize:10,color:'var(--text-muted)',fontFamily:'var(--font-mono)'}}>{client.package_type}</div>}
          </div>
        </div>
        <div className="flex gap-1">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={()=>onEdit(client)}><Edit2 size={13}/></button>
          <button className="btn btn-ghost btn-icon btn-sm" style={{color:'var(--amber)'}}
            onClick={()=>onArchive(client)} title="Archive client"><Archive size={13}/></button>
        </div>
      </div>

      {/* Channels */}
      {activeChannels.length>0&&(
        <div style={{padding:'8px 16px',borderBottom:'1px solid var(--border)',display:'flex',gap:6,flexWrap:'wrap'}}>
          {activeChannels.map(ch=>(
            <span key={ch} style={{fontSize:9,fontFamily:'var(--font-mono)',fontWeight:600,
              padding:'2px 7px',borderRadius:100,textTransform:'uppercase',
              background:`${CHANNEL_COLORS[ch]}15`,color:CHANNEL_COLORS[ch],letterSpacing:0.5}}>
              {CHANNEL_LABELS[ch]}
            </span>
          ))}
        </div>
      )}

      {/* Monthly Creative Package */}
      {totalAds>0&&(
        <div style={{padding:'8px 16px',borderBottom:'1px solid var(--border)'}}>
          <div style={{fontSize:9,fontFamily:'var(--font-mono)',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:600,marginBottom:6}}>Monthly Package</div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            {totalVideo>0&&(
              <div style={{textAlign:'center',padding:'4px 10px',borderRadius:'var(--radius)',background:'var(--bg)',border:'1px solid var(--border)'}}>
                <div style={{fontSize:14,fontWeight:700,color:'var(--accent)'}}>{totalVideo}</div>
                <div style={{fontSize:9,color:'var(--text-muted)',fontFamily:'var(--font-mono)',textTransform:'uppercase'}}>
                  Videos
                  <span style={{display:'block',color:'var(--text-muted)',fontWeight:400}}>
                    {creatives.video?.concepts||0}c × {creatives.video?.variations||0}v
                  </span>
                </div>
              </div>
            )}
            {totalUgc>0&&(
              <div style={{textAlign:'center',padding:'4px 10px',borderRadius:'var(--radius)',background:'var(--bg)',border:'1px solid var(--border)'}}>
                <div style={{fontSize:14,fontWeight:700,color:'#f59e0b'}}>{totalUgc}</div>
                <div style={{fontSize:9,color:'var(--text-muted)',fontFamily:'var(--font-mono)',textTransform:'uppercase'}}>
                  UGC
                  <span style={{display:'block',color:'var(--text-muted)',fontWeight:400}}>
                    {creatives.ugc?.concepts||0}c × {creatives.ugc?.variations||0}v
                  </span>
                </div>
              </div>
            )}
            {totalStatic>0&&(
              <div style={{textAlign:'center',padding:'4px 10px',borderRadius:'var(--radius)',background:'var(--bg)',border:'1px solid var(--border)'}}>
                <div style={{fontSize:14,fontWeight:700,color:'#8b5cf6'}}>{totalStatic}</div>
                <div style={{fontSize:9,color:'var(--text-muted)',fontFamily:'var(--font-mono)',textTransform:'uppercase'}}>
                  Statics
                  <span style={{display:'block',color:'var(--text-muted)',fontWeight:400}}>
                    {creatives.static?.concepts||0}c × {creatives.static?.variations||0}v
                  </span>
                </div>
              </div>
            )}
            <div style={{marginLeft:'auto',textAlign:'right',display:'flex',flexDirection:'column',justifyContent:'center'}}>
              <div style={{fontSize:18,fontWeight:800,color:'var(--text-primary)'}}>{totalAds}</div>
              <div style={{fontSize:9,color:'var(--text-muted)',fontFamily:'var(--font-mono)',textTransform:'uppercase'}}>total/mo</div>
            </div>
          </div>
        </div>
      )}

      <div style={{padding:'8px 16px',borderBottom:'1px solid var(--border)'}}>
        <div style={{fontSize:9,fontFamily:'var(--font-mono)',color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:600,marginBottom:6}}>Creators to source / month</div>
        <div style={{display:'flex',gap:16,flexWrap:'wrap',fontSize:12}}>
          <span>UGC: <strong>{formatCreatorTarget(client.ugc_creators_per_month)}</strong></span>
          <span>Seeding: <strong>{formatCreatorTarget(client.seeding_creators_per_month)}</strong></span>
          <span>Tribe: <strong>{formatCreatorTarget(client.tribe_creators_per_month)}</strong></span>
        </div>
      </div>

      {/* Team */}
      <div style={{padding:'10px 16px',flex:1,display:'flex',flexDirection:'column',gap:8}}>
        {roleGroups.map(rg=>{
          const ids = parseIds(client[rg.key])
          const members = ids.map(id=>allMembers.find(m=>m.id===id)).filter(Boolean)
          if (!members.length) return null
          return (
            <div key={rg.key}>
              <div style={{fontSize:9,fontFamily:'var(--font-mono)',color:'var(--text-muted)',
                textTransform:'uppercase',letterSpacing:1,marginBottom:4,fontWeight:600}}>{rg.label}</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:4}}>
                {members.map(m=><MemberPill key={m.id} member={m} color={rg.color}/>)}
              </div>
            </div>
          )
        })}
        {roleGroups.every(rg=>parseIds(client[rg.key]).length===0)&&(
          <div style={{fontSize:11,color:'var(--text-muted)',fontStyle:'italic'}}>No team assigned yet</div>
        )}
      </div>
    </div>
  )
}

// ── TABLE ROW ────────────────────────────────────────────────
function ClientTableRow({ client, allMembers, roleGroups, onEdit, onArchive }) {
  const channels = client.channels||{}
  const creatives = client.creatives||{}
  const activeChannels = CHANNELS.filter(ch=>channels[ch])
  const totalAds =
    (creatives.video?.concepts||0)*(creatives.video?.variations||0)+
    (creatives.ugc?.concepts||0)*(creatives.ugc?.variations||0)+
    (creatives.static?.concepts||0)*(creatives.static?.variations||0)

  return (
    <tr>
      <td>
        <div style={{display:'flex',alignItems:'center',gap:10}}>
          <div style={{width:30,height:30,borderRadius:'var(--radius)',background:'var(--accent-dim)',
            display:'flex',alignItems:'center',justifyContent:'center',fontSize:11,fontWeight:700,color:'var(--accent)',flexShrink:0}}>
            {client.name?.slice(0,2).toUpperCase()}
          </div>
          <div>
            <div style={{fontWeight:600,fontSize:13}}>{client.name}</div>
            {client.package_type&&<div style={{fontSize:10,color:'var(--text-muted)',fontFamily:'var(--font-mono)'}}>{client.package_type}</div>}
          </div>
        </div>
      </td>
      <td>
        <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
          {activeChannels.map(ch=>(
            <span key={ch} style={{fontSize:9,padding:'1px 6px',borderRadius:100,fontFamily:'var(--font-mono)',fontWeight:600,
              background:`${CHANNEL_COLORS[ch]}15`,color:CHANNEL_COLORS[ch]}}>{CHANNEL_LABELS[ch]}</span>
          ))}
          {activeChannels.length===0&&<span style={{fontSize:11,color:'var(--text-muted)'}}>—</span>}
        </div>
      </td>
      <td style={{fontSize:12}}>
        {totalAds>0?<span style={{fontWeight:600,color:'var(--accent)'}}>{totalAds}/mo</span>:<span style={{color:'var(--text-muted)'}}>—</span>}
      </td>
      <td style={{fontSize:11,whiteSpace:'nowrap'}}>
        <div>UGC: {formatCreatorTarget(client.ugc_creators_per_month)}</div>
        <div>Seeding: {formatCreatorTarget(client.seeding_creators_per_month)}</div>
        <div>Tribe: {formatCreatorTarget(client.tribe_creators_per_month)}</div>
      </td>
      {roleGroups.map(rg=>{
        const ids = parseIds(client[rg.key])
        const members = ids.map(id=>allMembers.find(m=>m.id===id)).filter(Boolean)
        return (
          <td key={rg.key}>
            <div style={{display:'flex',flexDirection:'column',gap:3}}>
              {members.length===0
                ? <span style={{fontSize:11,color:'var(--text-muted)'}}>—</span>
                : members.map(m=>(
                    <span key={m.id} style={{fontSize:11,color:rg.color,fontWeight:500}}>{m.full_name}</span>
                  ))
              }
            </div>
          </td>
        )
      })}
      <td>
        <div className="flex gap-1">
          <button className="btn btn-ghost btn-icon btn-sm" onClick={()=>onEdit(client)}><Edit2 size={12}/></button>
          <button className="btn btn-ghost btn-icon btn-sm" style={{color:'var(--amber)'}}
            onClick={()=>onArchive(client)} title="Archive"><Archive size={12}/></button>
        </div>
      </td>
    </tr>
  )
}

// ── MAIN PAGE ────────────────────────────────────────────────
export default function ClientRoster() {
  const { isManagement, isOps } = useAuth()
  const [clients, setClients] = useState([])
  const [allMembers, setAllMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [view, setView] = useState('card') // 'card' | 'table'
  const [showAdd, setShowAdd] = useState(false)
  const [editClient, setEditClient] = useState(null)
  const [activeTab, setActiveTab] = useState('active') // 'active' | 'archived'

  useEffect(()=>{load()},[])

  async function load() {
    setLoading(true)
    const [{data:clientData},{data:memberData}] = await Promise.all([
      supabase.from('clients').select('*').eq('is_active',true).order('name'),
      supabase.from('profiles').select('id,full_name,position,avatar_url').eq('is_active', true).order('full_name'),
    ])
    setClients(clientData||[])
    setAllMembers(memberData||[])
    setLoading(false)
  }

  async function archiveClient(client) {
    if (!confirm(`Archive "${client.name}"? It will be hidden but not deleted — you can restore it any time.`)) return
    const { data, error } = await supabase.from('clients').update({is_archived:true}).eq('id',client.id).select()
    if (error) { alert('Archive failed: ' + error.message); return }
    if (!data || data.length === 0) {
      alert('Archive did not apply — your account may not have permission to edit clients. Ask the CEO to check RLS policies for the clients table.')
      return
    }
    setClients(prev=>prev.map(c=>c.id===client.id?{...c,is_archived:true}:c))
  }

  async function restoreClient(client) {
    const { data, error } = await supabase.from('clients').update({is_archived:false}).eq('id',client.id).select()
    if (error) { alert('Restore failed: ' + error.message); return }
    if (!data || data.length === 0) {
      alert('Restore did not apply — your account may not have permission to edit clients. Ask the CEO to check RLS policies for the clients table.')
      return
    }
    setClients(prev=>prev.map(c=>c.id===client.id?{...c,is_archived:false}:c))
  }

  if (!isManagement && !isOps) return (
    <div className="page-body" style={{display:'flex',alignItems:'center',justifyContent:'center',minHeight:'60vh'}}>
      <p style={{color:'var(--text-muted)'}}>Management access only.</p>
    </div>
  )

  const roleGroups = roleGroupsFor(hasEmailAssignments(clients))
  const activeClients = clients.filter(c=>!c.is_archived)
  const archivedClients = clients.filter(c=>c.is_archived)
  const filtered = activeClients.filter(c=>!search||c.name.toLowerCase().includes(search.toLowerCase()))
  const unassigned = filtered.filter(c=>roleGroups.every(rg=>parseIds(c[rg.key]).length===0))

  return (
    <>
      <div className="page-header">
        <div className="flex items-center justify-between" style={{flexWrap:'wrap',gap:10}}>
          <div>
            <h1 className="page-title">Client Roster</h1>
            <p className="page-subtitle">Single source of truth — drives Spend Tracker, Change Log, and all dashboards</p>
          </div>
          <button className="btn btn-primary btn-sm" onClick={()=>setShowAdd(true)}>
            <Plus size={14}/> Add Client
          </button>
        </div>
      </div>

      <div className="page-body">
        {/* Stats */}
        <div className="stat-row">
          <div className="stat-box"><div className="stat-box-label">Active Clients</div><div className="stat-box-value">{activeClients.length}</div></div>
          <div className="stat-box"><div className="stat-box-label">Fully Assigned</div><div className="stat-box-value text-green">{activeClients.filter(c=>roleGroups.some(rg=>parseIds(c[rg.key]).length>0)).length}</div></div>
          <div className="stat-box"><div className="stat-box-label">Unassigned</div><div className="stat-box-value text-red">{unassigned.length}</div></div>
          <div className="stat-box"><div className="stat-box-label">Archived</div><div className="stat-box-value text-muted">{archivedClients.length}</div></div>
        </div>

        {/* Tabs: Active / Archived */}
        <div className="tabs" style={{marginBottom:0}}>
          <button className={`tab ${activeTab==='active'?'active':''}`} onClick={()=>setActiveTab('active')}>
            Active Clients ({activeClients.length})
          </button>
          <button className={`tab ${activeTab==='archived'?'active':''}`} onClick={()=>setActiveTab('archived')}>
            <Archive size={12} style={{marginRight:4}}/> Archived ({archivedClients.length})
          </button>
        </div>

        {/* Search + View Toggle */}
        <div className="flex items-center gap-3 mb-4" style={{flexWrap:'wrap',marginTop:16}}>
          <div style={{position:'relative',flex:1,maxWidth:300}}>
            <Search size={14} style={{position:'absolute',left:10,top:'50%',transform:'translateY(-50%)',color:'var(--text-muted)'}}/>
            <input value={search} onChange={e=>setSearch(e.target.value)}
              placeholder="Search clients..." style={{paddingLeft:32}}/>
          </div>
          <div style={{display:'flex',border:'1.5px solid var(--border)',borderRadius:'var(--radius)',overflow:'hidden'}}>
            <button onClick={()=>setView('card')}
              style={{padding:'6px 12px',border:'none',cursor:'pointer',fontSize:12,fontFamily:'var(--font-body)',
                background:view==='card'?'var(--accent)':'transparent',
                color:view==='card'?'#fff':'var(--text-secondary)',transition:'all 0.12s',
                display:'flex',alignItems:'center',gap:6}}>
              <LayoutGrid size={13}/> Cards
            </button>
            <button onClick={()=>setView('table')}
              style={{padding:'6px 12px',border:'none',cursor:'pointer',fontSize:12,fontFamily:'var(--font-body)',
                background:view==='table'?'var(--accent)':'transparent',
                color:view==='table'?'#fff':'var(--text-secondary)',transition:'all 0.12s',
                display:'flex',alignItems:'center',gap:6}}>
              <LayoutList size={13}/> Table
            </button>
          </div>
        </div>

        {unassigned.length>0&&!search&&(
          <div style={{padding:'8px 14px',background:'var(--amber-dim)',border:'1px solid var(--amber)',
            borderRadius:'var(--radius)',marginBottom:16,fontSize:11,color:'var(--amber)',fontFamily:'var(--font-mono)'}}>
            ⚠ {unassigned.length} client{unassigned.length!==1?'s':''} with no team assigned
          </div>
        )}

        {loading ? (
          <div className="loading-screen" style={{minHeight:200,background:'transparent'}}><div className="spinner"/></div>
        ) : activeTab==='archived' ? (
          /* ── ARCHIVED TAB ── */
          archivedClients.length===0
            ? <div className="empty-state"><p>No archived clients.</p></div>
            : <div className="card" style={{padding:0,overflow:'hidden'}}>
                {archivedClients.filter(c=>!search||c.name.toLowerCase().includes(search.toLowerCase())).map((c,i,arr)=>(
                  <div key={c.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',
                    padding:'12px 16px',borderBottom:i<arr.length-1?'1px solid var(--border)':'none'}}>
                    <div style={{display:'flex',alignItems:'center',gap:10}}>
                      <div style={{width:32,height:32,borderRadius:'var(--radius)',background:'var(--bg)',
                        border:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'center',
                        fontSize:11,fontWeight:700,color:'var(--text-muted)'}}>
                        {c.name?.slice(0,2).toUpperCase()}
                      </div>
                      <div>
                        <div style={{fontSize:13,fontWeight:600,color:'var(--text-secondary)'}}>{c.name}</div>
                        {c.package_type&&<div style={{fontSize:10,color:'var(--text-muted)',fontFamily:'var(--font-mono)'}}>{c.package_type}</div>}
                      </div>
                    </div>
                    <button className="btn btn-ghost btn-sm" onClick={()=>restoreClient(c)}>Restore</button>
                  </div>
                ))}
              </div>
        ) : filtered.length===0 ? (
          <div className="empty-state"><p>No clients found.</p></div>
        ) : view==='card' ? (
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(300px,1fr))',gap:16}}>
            {filtered.map(c=>(
              <ClientCard key={c.id} client={c} allMembers={allMembers} roleGroups={roleGroups}
                onEdit={setEditClient} onArchive={archiveClient}/>
            ))}
          </div>
        ) : (
          <div className="card" style={{padding:0,overflow:'hidden'}}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Channels</th>
                    <th>Monthly Ads</th>
                    <th>Creators to source / month</th>
                    {roleGroups.map(rg=><th key={rg.key} style={{color:rg.color}}>{rg.label}</th>)}
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(c=>(
                    <ClientTableRow key={c.id} client={c} allMembers={allMembers} roleGroups={roleGroups}
                      onEdit={setEditClient} onArchive={archiveClient}/>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}


      </div>

      {showAdd&&<ClientModal allMembers={allMembers} roleGroups={roleGroups} onClose={()=>setShowAdd(false)} onSave={load}/>}
      {editClient&&<ClientModal client={editClient} allMembers={allMembers} roleGroups={roleGroups} onClose={()=>setEditClient(null)} onSave={load}/>}
    </>
  )
}
