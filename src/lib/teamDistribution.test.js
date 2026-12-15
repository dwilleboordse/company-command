import assert from 'node:assert/strict'
import test from 'node:test'
import { ACCOUNT_TEAM_FIELDS, accountTeamsByKey, buildAccountTeamWorkloads, hasEmailAssignments, LEGACY_TEAM_DISTRIBUTION_PATH, TEAM_DISTRIBUTION_PATH } from './teamDistribution.js'
import { buildAllocationSnapshot, buildRosterAllocations } from './workforcePlanning.js'
import { planAssignmentChange, ROLE_ASSIGNMENT_FIELDS } from './allocationAssignments.js'

const profiles = [
  { id: 'mb-1', full_name: 'Gino', position: 'media_buyer', is_active: true },
  { id: 'mb-2', full_name: 'Ahmad', position: 'media_buyer', is_active: true },
  { id: 'em-1', full_name: 'Elish', position: 'email_marketer', is_active: true },
  { id: 'cs-1', full_name: 'Paula', position: 'creative_strategist', is_active: true },
  { id: 'gone', full_name: 'Left', position: 'media_buyer', is_active: false },
]

test('the page moves to /team-distribution and both assignment fields are mapped', () => {
  assert.equal(TEAM_DISTRIBUTION_PATH, '/team-distribution')
  assert.equal(LEGACY_TEAM_DISTRIBUTION_PATH, '/design-cs')
  assert.deepEqual(ACCOUNT_TEAM_FIELDS, ['mb_ids', 'email_ids'])
  assert.equal(ROLE_ASSIGNMENT_FIELDS.media_buyer, 'mb_ids')
  assert.equal(ROLE_ASSIGNMENT_FIELDS.email_marketer, 'email_ids')
})

test('media buyers and email marketers get one card each with their live clients, shared clients split equally', () => {
  const clients = [
    { id: 'a', name: 'Atolea', mb_ids: ['mb-1'], email_ids: ['em-1'] },
    { id: 'b', name: 'Boostiva', mb_ids: ['mb-1', 'mb-2'], email_ids: [] },
    { id: 'c', name: 'Customlove', mb_ids: '["mb-2"]', email_ids: null },
    { id: 'd', name: 'Dropped', mb_ids: ['mb-1'], is_active: false },
    { id: 'e', name: 'Evermate', mb_ids: ['mb-1'], is_archived: true },
  ]
  const teams = accountTeamsByKey(buildAccountTeamWorkloads({ clients, profiles }))
  const [gino, ahmad] = teams.media_buyer.people
  assert.deepEqual(teams.media_buyer.people.map(person => person.display_name), ['Gino', 'Ahmad'])
  assert.deepEqual(gino.assignments.map(item => item.client_name_snapshot), ['Atolea', 'Boostiva'])
  assert.equal(gino.clients, 2)
  assert.equal(gino.clientEquivalents, 1.5)
  assert.equal(gino.capacityLabel, '2 clients · 1.5 full-client equivalents')
  assert.equal(ahmad.clients, 2)
  assert.equal(ahmad.assignments.find(item => item.client_id === 'b').assignment_count, 2)
  assert.equal(gino.utilization, null)
  assert.equal(gino.status, 'no_limit')
  assert.equal(gino.profile_id, 'mb-1')
  assert.deepEqual(teams.media_buyer.unassignedClients, [])

  assert.deepEqual(teams.email_marketer.people.map(person => [person.display_name, person.capacityLabel]), [['Elish', '1 client']])
  // Email lists only clients that have an email person (Vanessa 15 Dec 2026), never the clients without one.
  assert.deepEqual(teams.email_marketer.unassignedClients, [])
})

test('before the email_ids column exists the Email section is empty and nothing crashes', () => {
  const clients = [{ id: 'a', name: 'Atolea', mb_ids: ['mb-1'] }]
  assert.equal(hasEmailAssignments(clients), false)
  assert.equal(hasEmailAssignments([{ id: 'a', email_ids: [] }]), true)
  assert.equal(hasEmailAssignments([]), false)
  const email = accountTeamsByKey(buildAccountTeamWorkloads({ clients, profiles })).email_marketer
  assert.equal(email.people[0].clients, 0)
  assert.equal(email.people[0].capacityLabel, '0 clients')
  assert.deepEqual(email.unmatchedIds, [])
  const roster = buildRosterAllocations({ clients })
  assert.deepEqual(roster[0].email_profile_ids, [])
  assert.deepEqual(roster[0].media_buyer_profile_ids, ['mb-1'])
})

test('teammates from other positions or inactive accounts are kept but flagged, as in the other sections', () => {
  const clients = [{ id: 'a', name: 'Dymac', mb_ids: ['cs-1', 'gone', 'mb-2'], email_ids: ['mb-1'] }]
  const teams = accountTeamsByKey(buildAccountTeamWorkloads({ clients, profiles }))
  assert.deepEqual(teams.media_buyer.unmatchedIds, ['cs-1', 'gone'])
  assert.deepEqual(teams.email_marketer.unmatchedIds, ['mb-1'])
  // The share still divides by everyone on the client, like the other roles.
  assert.equal(teams.media_buyer.people.find(person => person.profile_id === 'mb-2').clientEquivalents, 1 / 3)
  assert.equal(teams.media_buyer.people.some(person => person.profile_id === 'gone'), false)
})

test('month-close snapshots are unchanged: media buyer and email stay out of design_cs_allocations', () => {
  const [row] = buildRosterAllocations({ clients: [{ id: 'a', name: 'Atolea', mb_ids: ['mb-1'], email_ids: ['em-1'] }], monthStart: '2026-12-01' })
  const [snapshot] = buildAllocationSnapshot([row])
  assert.equal(Object.hasOwn(snapshot, 'media_buyer_profile_ids'), false)
  assert.equal(Object.hasOwn(snapshot, 'email_profile_ids'), false)
})

test('drag and drop share and move work on mb_ids and email_ids without touching other roles', () => {
  const client = { mb_ids: ['mb-1'], email_ids: [], cs_ids: ['cs-1'] }
  assert.deepEqual(planAssignmentChange(client, 'media_buyer', 'mb-2', 'mb-1').updates, { mb_ids: ['mb-1', 'mb-2'] })
  assert.deepEqual(planAssignmentChange(client, 'media_buyer', 'mb-2', 'mb-1', 'move').updates, { mb_ids: ['mb-2'] })
  assert.deepEqual(planAssignmentChange(client, 'email_marketer', 'em-1', null).updates, { email_ids: ['em-1'] })
  assert.deepEqual(planAssignmentChange({}, 'email_marketer', 'em-1', null).updates, { email_ids: ['em-1'] })
})
