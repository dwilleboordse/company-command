/* global process */
// Adds a team member: a login plus their row in profiles. The service key here can do anything, so the caller is
// checked first. The database decides who may (account_admin_level), read with the caller's own login:
// the CEO can give any role; the AI engineer can add regular team members (athlete) only.
const ROLES = ['athlete', 'management', 'ceo', 'ai_engineer']

async function accountAdminLevel(supabaseUrl, serviceKey, authorization) {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization || '')?.[1]
  if (!token) return null
  const res = await fetch(`${supabaseUrl}/rest/v1/rpc/account_admin_level`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: serviceKey, Authorization: `Bearer ${token}` },
    body: '{}',
  })
  if (!res.ok) return null
  const level = await res.json()
  return level === 'ceo' || level === 'ai_engineer' ? level : null
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const supabaseUrl = process.env.VITE_SUPABASE_URL

  if (!serviceKey || !supabaseUrl) {
    return res.status(500).json({ error: 'Missing SUPABASE_SERVICE_ROLE_KEY in Vercel environment variables.' })
  }

  let level = null
  try {
    level = await accountAdminLevel(supabaseUrl, serviceKey, req.headers?.authorization)
  } catch {
    return res.status(503).json({ error: 'Your account could not be checked. Try again in a minute.' })
  }
  if (!level) return res.status(403).json({ error: 'Only the CEO or the AI engineer can add team members. Sign out and in again if that is you.' })

  const { email, password, full_name, role = 'athlete', position, department } = req.body ?? {}
  if (!email || !password || !full_name) {
    return res.status(400).json({ error: 'Email, password, and full name are required.' })
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'That role does not exist.' })
  if (role !== 'athlete' && level !== 'ceo') return res.status(403).json({ error: 'Only the CEO can give someone this role.' })

  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${serviceKey}`,
    'apikey': serviceKey,
  }

  // Step 1: Create auth user
  const authRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    }),
  })

  const authData = await authRes.json()
  if (!authRes.ok) {
    return res.status(400).json({ error: authData.message || authData.msg || JSON.stringify(authData) })
  }

  const userId = authData.id

  // Step 2: Insert profile directly — no trigger needed
  const profileRes = await fetch(`${supabaseUrl}/rest/v1/profiles`, {
    method: 'POST',
    headers: { ...headers, 'Prefer': 'resolution=merge-duplicates' },
    body: JSON.stringify({
      id: userId,
      email,
      full_name,
      role,
      position: position || null,
      department: department || null,
      is_active: true,
    }),
  })

  if (!profileRes.ok) {
    const profileErr = await profileRes.text()
    console.error('Profile insert failed:', profileErr)
    // Auth user was created — still return success, profile can be set via Admin edit
    return res.status(200).json({ success: true, userId, warning: 'Profile row not created — set manually in Admin.' })
  }

  return res.status(200).json({ success: true, userId })
}
