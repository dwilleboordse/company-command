import { useState } from 'react'
import { initials } from '../lib/workforcePlanning'

// The person's photo, or their initials when there is none or it doesn't load.
// alt is empty because the name always stands next to it.
export default function PersonPhoto({ name, url }) {
  const [failedUrl, setFailedUrl] = useState('')
  return (
    <div className="planning-avatar">
      {url && url !== failedUrl ? <img src={url} alt="" onError={() => setFailedUrl(url)}/> : initials(name || '')}
    </div>
  )
}
