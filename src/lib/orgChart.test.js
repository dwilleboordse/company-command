import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOrgChart } from './orgChart.js'

const people = [
  { id: 'ceo', full_name: 'Dennis', role: 'ceo', position: 'management' },
  { id: 'ops', full_name: 'Vanessa', role: 'management', position: 'ops_manager' },
  { id: 'cs', full_name: 'Jared', role: 'employee', position: 'creative_strategist' },
  { id: 'head', full_name: 'Elish', role: 'employee', position: 'head_of_creative_strategy' },
  { id: 'mb', full_name: 'Ahmad', role: 'employee', position: 'media_buyer' },
  { id: 'ed', full_name: 'Aldous', role: 'employee', position: 'editor' },
  { id: 'ai', full_name: 'John Carlo', role: 'ai_engineer', position: 'ai_engineer' },
  { id: 'odd', full_name: 'No Position', role: 'employee', position: null },
]

const section = (chart, key) => chart.sections.find(item => item.key === key)
const ids = list => list.map(item => item.profile.id)

test('groups people into the six teams in order', () => {
  const chart = buildOrgChart(people, [])
  assert.deepEqual(chart.sections.map(item => item.key), ['leadership', 'operations', 'strategy', 'growth', 'production', 'engineering'])
  assert.deepEqual(ids(section(chart, 'leadership').people), ['ceo'])
  assert.deepEqual(ids(section(chart, 'operations').people), ['ops'])
  assert.deepEqual(ids(section(chart, 'strategy').people), ['head', 'cs'])
  assert.deepEqual(ids(section(chart, 'growth').people), ['mb'])
  assert.deepEqual(ids(section(chart, 'production').people), ['ed'])
  assert.deepEqual(ids(section(chart, 'engineering').people), ['ai'])
})

test('department leads are marked and listed first in their team', () => {
  const chart = buildOrgChart(people, [])
  const leads = chart.sections.flatMap(item => item.people).filter(item => item.isLead).map(item => item.profile.id)
  assert.deepEqual(leads, ['ceo', 'ops', 'head'])
  assert.deepEqual(ids(section(chart, 'strategy').people), ['head', 'cs'])
})

test('a person appears once, in the first team that matches', () => {
  const both = { id: 'both', full_name: 'Two Hats', role: 'ceo', position: 'ai_engineer' }
  const chart = buildOrgChart([both], [])
  const placements = chart.sections.filter(item => ids(item.people).includes('both')).map(item => item.key)
  assert.deepEqual(placements, ['leadership'])
})

test('people with no team position are reported, not dropped silently', () => {
  assert.deepEqual(buildOrgChart(people, []).unplaced.map(profile => profile.id), ['odd'])
})

test('clients attach through every delivery field and skip inactive or archived clients', () => {
  const clients = [
    { id: 1, name: 'TibaToes', cs_ids: ['cs'], editor_ids: '["ed"]' },
    { id: 2, name: 'LeVaye', mb_ids: ['mb'] },
    { id: 3, name: 'Old Client', cs_ids: ['cs'], is_active: false },
    { id: 4, name: 'Archived', cs_ids: ['cs'], is_archived: true },
    { id: 5, name: 'Legacy CS', assigned_cs_id: 'head' },
  ]
  const chart = buildOrgChart(people, clients)
  const clientsOf = id => chart.sections.flatMap(item => item.people).find(item => item.profile.id === id).clients.map(client => client.name)
  assert.deepEqual(clientsOf('cs'), ['TibaToes'])
  assert.deepEqual(clientsOf('ed'), ['TibaToes'])
  assert.deepEqual(clientsOf('mb'), ['LeVaye'])
  assert.deepEqual(clientsOf('head'), ['Legacy CS'])
})

test('unassigned clients are active clients with no delivery team', () => {
  const clients = [
    { id: 1, name: 'Staffed', cs_ids: ['cs'] },
    { id: 2, name: 'Empty' },
    { id: 3, name: 'Gone', is_active: false },
  ]
  assert.deepEqual(buildOrgChart(people, clients).unassignedClients.map(client => client.name), ['Empty'])
})
