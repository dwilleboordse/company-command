// Team Distribution (was "Design & CS", Vanessa's Loom 11 Dec 2026): media buyers and email sit next to
// strategy and production so the page shows the allocation for every team.
import { parseIds } from './workforcePlanning.js'

export const TEAM_DISTRIBUTION_TITLE = 'Team Distribution'
export const TEAM_DISTRIBUTION_PATH = '/team-distribution'
export const LEGACY_TEAM_DISTRIBUTION_PATH = '/design-cs'

// Media buyers and email are counted by client, not by concepts. design_cs_capacity_settings and
// design_cs_people only know CS, editor, designer and UGC, so these roles have no limit and no utilization.
export const ACCOUNT_TEAM_ROLES = [
  { key: 'media_buyer', field: 'mb_ids', position: 'media_buyer', title: 'Media buyers', singular: 'media buyer', listsUnassigned: true },
  // Vanessa 15 Dec 2026: email is an add-on most clients don't buy, so the section shows only clients that have
  // an email person. New email clients get one through the Client Roster's Email picker.
  { key: 'email_marketer', field: 'email_ids', position: 'email_marketer', title: 'Email', singular: 'email marketer', listsUnassigned: false },
]

export const ACCOUNT_TEAM_FIELDS = ACCOUNT_TEAM_ROLES.map(role => role.field)

// clients.email_ids arrives with 20261212110000_clients_email_ids.sql. Pages select clients with '*',
// so a row without the key means the column is not there yet: read it as empty and never write it.
export function hasEmailAssignments(clients = []) {
  return clients.some(client => client && Object.hasOwn(client, 'email_ids'))
}

function isLiveClient(client) {
  return client?.is_active !== false && !client?.is_archived
}

function formatAmount(value) {
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 1 })
}

export function buildAccountTeamWorkloads({ clients = [], profiles = [] }) {
  const liveClients = clients.filter(isLiveClient)
  const activeProfiles = profiles.filter(profile => profile?.id && profile.is_active !== false)

  return ACCOUNT_TEAM_ROLES.map(role => {
    const roleProfileIds = new Set(activeProfiles.filter(profile => profile.position === role.position).map(profile => profile.id))
    const people = activeProfiles
      .filter(profile => roleProfileIds.has(profile.id))
      .map(profile => {
        const assignments = liveClients.flatMap(client => {
          const ids = parseIds(client[role.field])
          if (!ids.includes(profile.id)) return []
          return [{
            id: `${role.key}:${client.id}`,
            client_id: client.id,
            client_name_snapshot: client.name || '',
            assignment_count: ids.length,
            workload_share: 1 / ids.length,
          }]
        })
        const clientEquivalents = assignments.reduce((sum, item) => sum + item.workload_share, 0)
        return {
          source_key: `${role.key}:${profile.id}`,
          profile_id: profile.id,
          display_name: profile.full_name || 'Unnamed teammate',
          discipline: role.key,
          clients: assignments.length,
          clientEquivalents,
          utilization: null,
          status: 'no_limit',
          assignments,
          capacityLabel: `${assignments.length} client${assignments.length === 1 ? '' : 's'}${clientEquivalents !== assignments.length ? ` · ${formatAmount(clientEquivalents)} full-client equivalents` : ''}`,
        }
      })

    const unassignedClients = !role.listsUnassigned ? [] : liveClients
      .filter(client => !parseIds(client[role.field]).length)
      .map(client => ({ id: `${role.key}:${client.id}`, client_id: client.id, client_name_snapshot: client.name || '' }))
      .sort((a, b) => a.client_name_snapshot.localeCompare(b.client_name_snapshot))

    // Same rule as the other sections: a teammate from another position (the Client Roster "Other roles"
    // list) or an inactive account keeps the assignment but gets no card here.
    const unmatchedIds = [...new Set(liveClients.flatMap(client => parseIds(client[role.field])))]
      .filter(id => !roleProfileIds.has(id))

    return { ...role, people, unassignedClients, unmatchedIds }
  })
}

export function accountTeamsByKey(accountTeams = []) {
  return Object.fromEntries(accountTeams.map(team => [team.key, team]))
}
