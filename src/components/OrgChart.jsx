import { AlertTriangle, ChevronRight } from 'lucide-react'
import { buildOrgChart, NO_CLIENT_SECTIONS } from '../lib/orgChart'
import { roleLabel } from '../lib/workforcePlanning'
import PersonPhoto from './PersonPhoto'
import '../pages/WorkforcePlanning.css'

// Shared by Team Distribution (ops view, with the unassigned-clients check) and the
// company Org Chart page that every employee can open.
export default function OrgChart({ profiles, clients, showUnassigned = true }) {
  const { sections, unassignedClients } = buildOrgChart(profiles, clients)

  return (
    <div className="org-chart">
      {sections.map((section, index) => (
        <section className="org-level" key={section.key}>
          <div className="org-level-label"><span>{section.label}</span><small>{section.people.length}</small></div>
          <div className="org-people-grid">
            {section.people.map(({ profile, clients: assigned, isLead }) => (
              <article className={`org-person-card${isLead ? ' is-lead' : ''}`} key={profile.id}>
                <div className="org-person-heading">
                  <PersonPhoto name={profile.full_name} url={profile.avatar_url}/>
                  <div><strong>{profile.full_name}</strong><span>{roleLabel(profile.position || profile.role)}</span></div>
                  {isLead && <span className="org-lead-badge">Lead</span>}
                  <span className="org-count">{assigned.length}</span>
                </div>
                <div className="client-chip-list compact">
                  {assigned.slice(0, 6).map(client => <span key={client.id}>{client.name}</span>)}
                  {assigned.length > 6 && <span>+{assigned.length - 6} more</span>}
                  {!assigned.length && !NO_CLIENT_SECTIONS.has(section.key) && <em>No clients assigned</em>}
                </div>
              </article>
            ))}
          </div>
          {index < sections.length - 1 && <div className="org-connector"><ChevronRight size={14}/></div>}
        </section>
      ))}
      {showUnassigned && (
        <section className="card unassigned-clients-card">
          <div><AlertTriangle size={16}/><strong>Clients without a delivery team</strong></div>
          <div className="client-chip-list">
            {unassignedClients.map(client => <span key={client.id}>{client.name}</span>)}
            {!unassignedClients.length && <em>Every active client has at least one assignment.</em>}
          </div>
        </section>
      )}
    </div>
  )
}
