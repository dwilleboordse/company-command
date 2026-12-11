import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Repeat, ShieldCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { createSsoResponder, resultNotice, trackerOrigin, trackerSsoUrl } from '../lib/revisionTrackerEmbed'

// The Revision Tracker runs as its own app. It signs in with this dashboard's login (no access key):
// see src/lib/revisionTrackerEmbed.js for the handshake. VITE_REVISION_TRACKER_URL can point at a test copy.
const BASE = import.meta.env.VITE_REVISION_TRACKER_URL
const ORIGIN = trackerOrigin(BASE)
const SSO_URL = trackerSsoUrl(BASE)

export default function RevisionTracker() {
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
    const tab = window.open(SSO_URL, 'ddu-revision-tracker')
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
            <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Repeat size={18}/> Revision Tracker</h1>
            <p className="page-subtitle">Ads Board revisions per editor and designer, signed in with your Command Center account</p>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={openInNewTab}><ExternalLink size={13}/> Open in new tab</button>
        </div>
        {notice && <p role="status" style={{ marginTop: 10, fontSize: 12, color: 'var(--red)' }}>{notice}</p>}
      </div>
      <div style={{ flex: 1, display: 'flex', padding: '12px 16px 16px' }}>
        <iframe
          ref={frameRef}
          src={SSO_URL}
          title="Revision Tracker"
          referrerPolicy="strict-origin"
          style={{ flex: 1, width: '100%', minHeight: 'calc(100vh - 140px)', border: '1px solid var(--border)', borderRadius: 'var(--radius-lg)', background: 'var(--bg-card)' }}
        />
      </div>
    </>
  )
}
