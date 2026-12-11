import assert from 'node:assert/strict'
import test from 'node:test'
import { emptyTeamText, ROLE_GROUPS, roleGroupsFor, rosterAssignmentPayload } from './clientRosterRoles.js'

const form = {
  cs_ids: ['cs-1'], mb_ids: ['mb-1'], email_ids: ['em-1'], editor_ids: [], designer_ids: ['de-1'], ugc_ids: [],
}

test('an empty picker reads naturally for every role, Email included', () => {
  const byKey = Object.fromEntries(ROLE_GROUPS.map(group => [group.key, emptyTeamText(group)]))
  assert.equal(byKey.email_ids, 'No email marketers in team')
  assert.equal(byKey.mb_ids, 'No media buyers in team')
  assert.equal(byKey.ugc_ids, 'No UGC managers in team')
  assert.ok(ROLE_GROUPS.every(group => !/Emails|undefined/.test(emptyTeamText(group))))
})

test('before clients.email_ids exists a roster save never sends email_ids', () => {
  const groups = roleGroupsFor(false)
  assert.equal(groups.some(group => group.key === 'email_ids'), false)
  assert.deepEqual(rosterAssignmentPayload(form, groups), {
    cs_ids: ['cs-1'], mb_ids: ['mb-1'], editor_ids: [], designer_ids: ['de-1'], ugc_ids: [],
  })
})

test('once the column exists the Email picker is saved next to media buyers', () => {
  const payload = rosterAssignmentPayload(form, roleGroupsFor(true))
  assert.deepEqual(payload.email_ids, ['em-1'])
  assert.deepEqual(payload.mb_ids, ['mb-1'])
  assert.deepEqual(Object.keys(payload), ['cs_ids', 'mb_ids', 'email_ids', 'editor_ids', 'designer_ids', 'ugc_ids'])
})
