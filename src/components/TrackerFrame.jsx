import { useEffect, useRef, useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { createSsoResponder, resultNotice, trackerOrigin, trackerSsoUrl } from '../lib/revisionTrackerEmbed'

// A page of the tracker app (ddu-revision-tracker), shown in this dashboard and signed in with its login (no access
// key): see src/lib/revisionTrackerEmbed.js for the handshake. VITE_REVISION_TRACKER_URL can point at a test copy.
// The Revision Tracker and the Production Tracker are both pages of that app, so both use this frame.
const BASE = import.meta.env.VITE_REVISION_TRACKER_URL
const ORIGIN = trackerOrigin(BASE)

export default function TrackerFrame({ path, title, subtitle, icon, tabName }) {
  const Icon = icon
  const ssoUrl = trackerSsoUrl(BASE, path)
  const frameRef = useRef(null)
  const tabRef = useRef(null)
  const [result, setResult] = useState(null)
  const [popupBlocked, setPopupBlocked] = useState(false)

  useEffect(() => {
    const handle = createSsoResponder({
      trackerOrigin: ORIGIN,
      isTrustedSource: source => source === frameRef.current?.contentWindow || (tabRef.current && source === tabRef.current),
      getAccessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
      onResult: setResult,
    })
    window.addEventListener('message', handle)
    return () => window.removeEventListener('message', handle)
  }, [])

  function openInNewTab() {
    // Not "noopener": the tracker tab needs this window to hand it the sign-in. It drops the link right after.
    const tab = window.open(ssoUrl, tabName)
    setPopupBlocked(!tab)
    if (tab) { tabRef.current = tab; tab.focus() }
  }

  const notice = popupBlocked ? 'Your browser blocked the new tab. Allow pop-ups for this site and try again.' : resultNotice(result)

  return (
    <>
      <div className="page-header">
        <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4, color: 'var(--accent)' }}>
              <ShieldCheck size={13}/>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase' }}>Management + CEO</span>
            </div>
            <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Icon size={18}/> {title}</h1>
            <p className="page-subtitle">{subtitle}</p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={openInNewTab}><ExternalLink size={13}/> Open in new tab</button>
        </div>
        {notice && <p role="status" style={{ marginTop: 10, fontSize: 12, color: 'var(--red)' }}>{notice}</p>}
      </div>
      <div style={{ flex: 1, display: 'flex', padding: '12px 16px 16px' }}>
        <iframe
          ref={frameRef}
          src={ssoUrl}
          title={title}
          referrerPolicy="strict-origin"
          style={{ flex: 1, width: '100%', minHeight: 'calc(100vh - 140px)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', background: 'var(--bg-card)' }}
        />
      </div>
    </>
  )
}
