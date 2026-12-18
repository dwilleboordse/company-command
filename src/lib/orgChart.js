import { isCreativeStrategist, isHeadOfCreativeStrategy } from './creativeStrategyRoles.js'
import { ACCOUNT_TEAM_FIELDS } from './teamDistribution.js'
import { parseIds } from './workforcePlanning.js'

// Client columns that put a person on a client's delivery team.
export const DELIVERY_FIELDS = ['cs_ids', 'editor_ids', 'designer_ids', 'ugc_ids', ...ACCOUNT_TEAM_FIELDS]

// Order matters: a person shows in the first section that matches them.
export const ORG_SECTIONS = [
  { key: 'leadership', label: 'Leadership', match: profile => profile.role === 'ceo' || (profile.role === 'management' && profile.position === 'management') },
  { key: 'operations', label: 'Operations', match: profile => ['ops_manager', 'ops_assistant'].includes(profile.position) },
  { key: 'strategy', label: 'Creative Strategy', match: profile => isCreativeStrategist(profile) },
  { key: 'growth', label: 'Growth', match: profile => ['media_buyer', 'email_marketer'].includes(profile.position) },
  { key: 'production', label: 'Production', match: profile => ['editor', 'designer', 'ugc_manager'].includes(profile.position) },
  { key: 'engineering', label: 'AI Engineering', match: profile => profile.position === 'ai_engineer' },
]

// Department leads the CCC records today. Growth, Production and AI Engineering have no lead position yet.
export const isDepartmentLead = profile => profile.role === 'ceo' || profile.position === 'ops_manager' || isHeadOfCreativeStrategy(profile)

// Sections that never carry clients, so an empty client list is normal there.
export const NO_CLIENT_SECTIONS = new Set(['leadership', 'operations'])

export function buildOrgChart(profiles = [], clients = []) {
  const activeClients = clients.filter(client => client.is_active !== false && !client.is_archived)
  const clientsFor = profile => activeClients.filter(client =>
    DELIVERY_FIELDS.some(key => parseIds(client[key]).includes(profile.id)) || client.assigned_cs_id === profile.id)

  const placed = new Set()
  const sections = ORG_SECTIONS.map(({ key, label, match }) => {
    const people = profiles
      .filter(profile => !placed.has(profile.id) && match(profile))
      .map(profile => ({ profile, clients: clientsFor(profile), isLead: isDepartmentLead(profile) }))
      .sort((a, b) => Number(b.isLead) - Number(a.isLead))
    people.forEach(({ profile }) => placed.add(profile.id))
    return { key, label, people }
  })

  const unassignedClients = activeClients.filter(client => !DELIVERY_FIELDS.some(key => parseIds(client[key]).length))
  const unplaced = profiles.filter(profile => !placed.has(profile.id))
  return { sections, unassignedClients, unplaced }
}
