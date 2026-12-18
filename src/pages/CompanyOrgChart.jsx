import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import OrgChart from '../components/OrgChart'

// Vanessa 18 Dec 2026: the company org chart for every employee. It reads the same CCC roles
// as the Agency org chart tab in Team Distribution, so it updates when people join or leave.
// RLS: active accounts can read the team list and every signed-in user can read clients.
async function loadOrgChart() {
  const [profileResult, clientResult] = await Promise.all([
    supabase.from('profiles').select('id,full_name,position,role,department,avatar_url,is_active').eq('is_active', true).order('full_name'),
    // '*' because clients.email_ids may not exist yet (see lib/teamDistribution.js).
    supabase.from('clients').select('*').order('name'),
  ])
  if (profileResult.error) throw profileResult.error
  if (clientResult.error) throw clientResult.error
  return { profiles: profileResult.data || [], clients: clientResult.data || [] }
}

export default function CompanyOrgChart() {
  const [state, setState] = useState({ loading: true, error: '', data: null })

  useEffect(() => {
    let cancelled = false
    loadOrgChart()
      .then(data => { if (!cancelled) setState({ loading: false, error: '', data }) })
      .catch(error => { if (!cancelled) setState({ loading: false, error: error.message || 'Unable to load the org chart.', data: null }) })
    return () => { cancelled = true }
  }, [])

  if (state.loading) return <div className="loading-screen"><div className="spinner"/></div>

  return (
    <>
      <div className="page-header planning-page-header">
        <div>
          <div className="planning-eyebrow">Company</div>
          <h1 className="page-title">Org Chart</h1>
          <p className="page-subtitle">Who does what at DDU Media, by team, with the clients each person works on.</p>
        </div>
      </div>
      <div className="page-body planning-page">
        {state.error
          ? <div className="empty-state"><p>{state.error}</p></div>
          : <OrgChart profiles={state.data.profiles} clients={state.data.clients} showUnassigned={false}/>}
      </div>
    </>
  )
}
