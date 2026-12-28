import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useState, useRef, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../contexts/ThemeContext'
import HundredDayPlanReminder from './HundredDayPlanReminder'
import { canUseCreativeLeadership } from '../lib/creativeLeadership'
import { ACCESS_ROLE_LABELS } from '../lib/roleAccess'
import { AVATAR_TYPES, saveAvatar } from '../lib/avatarPhoto'
import { TEAM_DISTRIBUTION_PATH, TEAM_DISTRIBUTION_TITLE } from '../lib/teamDistribution'
import { LayoutDashboard, Target, LogOut, Settings, TrendingUp, TrendingDown, Users, DollarSign, Menu, X, Trophy, Heart, UserCheck, Sun, Moon, ClipboardList, BarChart3, Compass, ShieldCheck, Network, BriefcaseBusiness, Sprout, Repeat, UserMinus, ShieldAlert, Clock, RefreshCw } from 'lucide-react'

export default function Layout() {
  const { profile, signOut, hasFullAccess, isManagement, isOps } = useAuth()
  // HR records: active CEO and management accounts only (not ops, not the AI engineer), like the database rule.
  const canSeeHrLog = Boolean(profile && profile.is_active !== false && ['ceo', 'management'].includes(profile.role))
  const { theme, toggle } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url||null)
  const [photoError, setPhotoError] = useState('')
  const fileRef = useRef()

  useEffect(()=>{setSidebarOpen(false)},[location.pathname])

  async function handleSignOut() { await signOut(); navigate('/login') }
  async function handleAvatarUpload(e) {
    const file=e.target.files[0]; if (!file||!profile) return
    e.target.value='' // so picking the same file again after an error counts as a change
    setUploading(true); setPhotoError('')
    try { setAvatarUrl(await saveAvatar(supabase,profile.id,file)) }
    catch (error) { setPhotoError(error.message||'The photo was not saved. Try again.') }
    finally { setUploading(false) }
  }

  const initials=profile?.full_name?.split(' ').map(n=>n[0]).join('').toUpperCase().slice(0,2)||'??'
  const nl=({isActive})=>`nav-item ${isActive?'active':''}`

  return (
    <div className="app-layout">
      <button className="hamburger" aria-label={sidebarOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={sidebarOpen} onClick={()=>setSidebarOpen(o=>!o)}>
        {sidebarOpen?<X size={18} color="var(--text-primary)"/>:<Menu size={18} color="var(--text-primary)"/>}
      </button>
      <div className={`sidebar-overlay ${sidebarOpen?'open':''}`} onClick={()=>setSidebarOpen(false)}/>
      <aside className={`sidebar ${sidebarOpen?'open':''}`}>
        <div className="sidebar-logo"><h1>DDU MEDIA</h1><p>Command Center</p></div>
        <nav className="sidebar-nav">
          <p className="nav-section-label">Overview</p>
          <NavLink to="/" end className={nl}><LayoutDashboard size={16}/> Dashboard</NavLink>
          <NavLink to="/org-chart" className={nl}><Network size={16}/> Org Chart</NavLink>

          <p className="nav-section-label">Performance</p>
          <NavLink to="/okrs" className={nl}><Target size={16}/> OKRs</NavLink>
          <NavLink to="/100-day-plan" className={nl}><Compass size={16}/> 100-Day Plan</NavLink>
          <NavLink to="/monthly-survey" className={nl}><ClipboardList size={16}/> Monthly Survey</NavLink>

          <p className="nav-section-label">Tracking</p>
          <NavLink to="/spend" className={nl}><DollarSign size={16}/> Spend Tracker</NavLink>
          {canUseCreativeLeadership(profile) && <NavLink to="/creative-leadership" className={nl}><ClipboardList size={16}/> Creative Leadership</NavLink>}
          <NavLink to="/rewards" className={nl}><Trophy size={16}/> Rewards</NavLink>
          {(isManagement || isOps) && (
            <NavLink to="/accountability" className={nl}><ShieldCheck size={16}/> Accountability</NavLink>
          )}

          {isManagement&&(
            <>
              <p className="nav-section-label">Insights</p>
              <NavLink to="/analytics" className={nl}><BarChart3 size={16}/> Analytics</NavLink>
              <NavLink to="/churn-analysis" className={nl}><TrendingDown size={16}/> Churn Analysis</NavLink>
              <NavLink to="/team-churn" className={nl}><UserMinus size={16}/> Team Churn</NavLink>
              <NavLink to="/incubator" className={nl}><Sprout size={16}/> Incubator</NavLink>
              {/* Revision tracker: its own app, shown in this page and signed in with the CCC login (pages/RevisionTracker.jsx). */}
              <NavLink to="/revision-tracker" className={nl}><Repeat size={16}/> Revision Tracker</NavLink>
            </>
          )}

          {(isManagement || isOps) && (
            <>
              <p className="nav-section-label">Clients</p>
              <NavLink to="/client-roster" className={nl}><Users size={16}/> Client Roster</NavLink>
              {(hasFullAccess || isOps) && <NavLink to={TEAM_DISTRIBUTION_PATH} className={nl}><Network size={16}/> {TEAM_DISTRIBUTION_TITLE}</NavLink>}
              <NavLink to="/renewals" className={nl}><RefreshCw size={16}/> Renewal</NavLink>
              <NavLink to="/clients" className={nl}><Heart size={16}/> Client Health</NavLink>
              <p className="nav-section-label">Team</p>
              <NavLink to="/team-health" className={nl}><UserCheck size={16}/> Team Health</NavLink>
              {/* Minutes edited: a page of the tracker app, signed in like the Revision Tracker; management + CEO only. */}
              {isManagement && <NavLink to="/minutes-edited" className={nl}><Clock size={16}/> Minutes Edited</NavLink>}
              {canSeeHrLog && <NavLink to="/hr-log" className={nl}><ShieldAlert size={16}/> HR Log</NavLink>}
            </>
          )}

          {hasFullAccess&&(
            <>
              <p className="nav-section-label">Executive &amp; Admin</p>
              <NavLink to="/hiring-roadmap" className={nl}><BriefcaseBusiness size={16}/> Hiring Roadmap</NavLink>
              <NavLink to="/ceo" className={nl}><TrendingUp size={16}/> Models</NavLink>
              <NavLink to="/admin" className={nl}><Settings size={16}/> Admin</NavLink>
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <button onClick={toggle} style={{
            display:'flex', alignItems:'center', justifyContent:'space-between',
            width:'100%', padding:'8px 10px', borderRadius:'var(--radius)',
            border:'1.5px solid var(--border)', background:'var(--bg)',
            cursor:'pointer', marginBottom:8, color:'var(--text-secondary)',
            fontSize:12, fontWeight:500, fontFamily:'var(--font-body)',
            transition:'all 0.12s'
          }}>
            <span style={{display:'flex',alignItems:'center',gap:7}}>
              {theme==='dark' ? <Sun size={14}/> : <Moon size={14}/>}
              {theme==='dark' ? 'Light Mode' : 'Dark Mode'}
            </span>
            <span style={{
              width:32, height:18, borderRadius:100,
              background:theme==='dark'?'var(--accent)':'var(--border)',
              position:'relative', transition:'background 0.2s', flexShrink:0
            }}>
              <span style={{
                position:'absolute', top:2,
                left:theme==='dark'?14:2,
                width:14, height:14, borderRadius:'50%',
                background:'#fff',
                transition:'left 0.2s',
                boxShadow:'0 1px 3px rgba(0,0,0,0.2)'
              }}/>
            </span>
          </button>
                    <input ref={fileRef} type="file" accept={AVATAR_TYPES.join(',')} style={{display:'none'}} onChange={handleAvatarUpload}/>
          <div className="user-chip" onClick={()=>fileRef.current?.click()}>
            <div className="user-avatar">{avatarUrl||profile?.avatar_url?<img src={avatarUrl||profile?.avatar_url} alt=""/>:initials}</div>
            <div className="user-info">
              <div className="user-name">{profile?.full_name||'Loading...'}</div>
              <div className="user-role">{uploading?'Uploading...':ACCESS_ROLE_LABELS[profile?.role]||profile?.role||''}</div>
            </div>
            <button className="sign-out-btn" onClick={e=>{e.stopPropagation();handleSignOut()}}><LogOut size={15}/></button>
          </div>
          {photoError&&<div className="photo-error" role="alert">{photoError}</div>}
        </div>
      </aside>
      <main className="main-content"><HundredDayPlanReminder/><Outlet/></main>
    </div>
  )
}
