// Client Roster team pickers. `team` is the plural used in copy ("No email marketers in team"), because
// the Email picker's label is a service, not a job title, so "No {label}s" read "No Emails in team".
export const ROLE_GROUPS = [
  { key: 'cs_ids', label: 'Creative Strategist', team: 'creative strategists', position: 'creative_strategist', color: 'var(--green)' },
  { key: 'mb_ids', label: 'Media Buyer', team: 'media buyers', position: 'media_buyer', color: 'var(--accent)' },
  { key: 'email_ids', label: 'Email', team: 'email marketers', position: 'email_marketer', color: '#0ea5e9' },
  { key: 'editor_ids', label: 'Editor', team: 'editors', position: 'editor', color: '#8b5cf6' },
  { key: 'designer_ids', label: 'Designer', team: 'designers', position: 'designer', color: '#ec4899' },
  { key: 'ugc_ids', label: 'UGC Manager', team: 'UGC managers', position: 'ugc_manager', color: '#f59e0b' },
]

// clients.email_ids comes with 20261212110000_clients_email_ids.sql. Until it runs, the Email picker stays
// hidden and is never written, so saving a client keeps working.
export function roleGroupsFor(emailReady) {
  return emailReady ? ROLE_GROUPS : ROLE_GROUPS.filter(group => group.key !== 'email_ids')
}

export function emptyTeamText(group) {
  return `No ${group.team} in team`
}

// The assignment columns a roster save writes: only the pickers on screen, so email_ids is left out
// while the column does not exist.
export function rosterAssignmentPayload(form, roleGroups) {
  return Object.fromEntries(roleGroups.map(group => [group.key, form[group.key] || []]))
}
