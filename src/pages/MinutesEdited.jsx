import { Clock } from 'lucide-react'
import TrackerFrame from '../components/TrackerFrame'

// Minutes edited per video editor (Vanessa and Dennis, #ai-engineer 21-22 Dec 2026). The page is served by the tracker
// app, which already reads the Ads Board, but it is its own page here, not part of the Revision Tracker.
export default function MinutesEdited() {
  return (
    <TrackerFrame
      path="/minutes"
      title="Minutes Edited"
      subtitle="Length of the finished videos per editor, with tasks done by editors and designers"
      icon={Clock}
      tabName="ddu-minutes-edited"
    />
  )
}
