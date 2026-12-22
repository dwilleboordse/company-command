import { Repeat } from 'lucide-react'
import TrackerFrame from '../components/TrackerFrame'

export default function RevisionTracker() {
  return (
    <TrackerFrame
      title="Revision Tracker"
      subtitle="Ads Board revisions per editor and designer, signed in with your Command Center account"
      icon={Repeat}
      tabName="ddu-revision-tracker"
    />
  )
}
