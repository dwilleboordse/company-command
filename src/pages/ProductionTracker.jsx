import { Clapperboard } from 'lucide-react'
import TrackerFrame from '../components/TrackerFrame'

// The Production Tracker: a leaderboard of the video editors against 25 to 35 minutes a week, then the minutes and tasks
// behind it. It started as the Minutes Edited page (#ai-engineer, 21-24 Dec 2026). The page is served by the tracker app,
// which already reads the Ads Board, but it is its own page here, not part of the Revision Tracker.
export default function ProductionTracker() {
  return (
    <TrackerFrame
      path="/minutes"
      title="Production Tracker"
      subtitle="Minutes edited per video editor against the weekly target, with tasks done by editors and designers"
      icon={Clapperboard}
      tabName="ddu-production-tracker"
    />
  )
}
