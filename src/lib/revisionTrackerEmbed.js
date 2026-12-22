// The Revision Tracker (its own app on Vercel) shown inside the CCC without its access key.
// The tracker's /sso page says "ready"; the CCC answers with the signed-in user's Supabase access token,
// by postMessage to the tracker's exact origin only, never in a URL. The tracker checks the token with
// Supabase and lets in active CEO and management accounts (the people who see this page).

export const DEFAULT_REVISION_TRACKER_URL = 'https://ddu-revision-tracker.vercel.app'
export const READY = 'rt-sso-ready'
export const TOKEN = 'rt-sso-token'
export const RESULT = 'rt-sso-result'

/** The tracker's base URL (no trailing slash): https only, or http on localhost for development. */
export function trackerBaseUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim() || DEFAULT_REVISION_TRACKER_URL)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return DEFAULT_REVISION_TRACKER_URL
    if (url.username || url.password) return DEFAULT_REVISION_TRACKER_URL
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return DEFAULT_REVISION_TRACKER_URL
  }
}

export const trackerOrigin = base => new URL(trackerBaseUrl(base)).origin
// next: the tracker page to land on after sign-in (the tracker only follows its own paths).
export const trackerSsoUrl = (base, next) => `${trackerBaseUrl(base)}/sso${next ? `?next=${encodeURIComponent(next)}` : ''}`

export function tokenMessage(accessToken) {
  return { type: TOKEN, accessToken }
}

const REASONS = new Set(['bad-token', 'not-signed-in', 'no-profile', 'inactive', 'role', 'upstream', 'not-configured', 'cookie-blocked', 'bad-origin', 'no-session'])

/** What the CCC page shows when the tracker could not sign the person in. */
export function resultNotice(result) {
  if (!result || result.ok) return ''
  switch (result.reason) {
    case 'cookie-blocked': return 'Your browser kept the tracker from signing in inside this page. Use "Open in new tab".'
    case 'role': case 'inactive': return 'The tracker is open to active CEO and management accounts only.'
    case 'not-signed-in': case 'no-session': return 'Your sign-in has ended. Reload this page, or sign in again.'
    case 'not-configured': return 'Sign-in from the Command Center is not set up on the tracker yet. Use the tracker\'s access key for now.'
    default: return 'The tracker could not sign you in. Try "Open in new tab", or reload this page.'
  }
}

/**
 * Message handler for the CCC window. Answers "ready" only when the message comes from the tracker's exact origin
 * AND from a window this page opened or framed (isTrustedSource), and posts the token back to that origin only.
 * Returns what it did, for tests: 'sent', 'result', 'no-session' or 'ignored'.
 */
export function createSsoResponder({ trackerOrigin: origin, isTrustedSource, getAccessToken, onResult }) {
  return async function handleMessage(event) {
    if (!event || event.origin !== origin || !event.source || !isTrustedSource(event.source)) return 'ignored'
    const data = event.data
    if (!data || typeof data !== 'object') return 'ignored'
    if (data.type === READY) {
      let token = null
      try { token = await getAccessToken() } catch { token = null }
      if (typeof token !== 'string' || !token) {
        onResult?.({ ok: false, reason: 'no-session' })
        return 'no-session'
      }
      event.source.postMessage(tokenMessage(token), origin)
      return 'sent'
    }
    if (data.type === RESULT) {
      const reason = REASONS.has(data.reason) ? data.reason : undefined
      onResult?.({ ok: data.ok === true, reason })
      return 'result'
    }
    return 'ignored'
  }
}
