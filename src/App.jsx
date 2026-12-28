import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import Layout from './components/Layout'
import SectionBoundary from './components/SectionBoundary'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import OKRs from './pages/OKRs'
import Calendar from './pages/Calendar'
import Meetings from './pages/Meetings'
import CEOModels from './pages/CEOModels'
import Admin from './pages/Admin'
import Clients from './pages/Clients'
import TeamHealth from './pages/TeamHealth'
import ClientRoster from './pages/ClientRoster'
import Onboarding from './pages/Onboarding'
import SpendTracker from './pages/SpendTracker'
import Rewards from './pages/Rewards'
import Analytics from './pages/Analytics'
import HundredDayPlan from './pages/HundredDayPlan'
import Accountability from './pages/Accountability'
import ChurnAnalysis from './pages/ChurnAnalysis'
import { canUseCreativeLeadership } from './lib/creativeLeadership'
import { TEAM_DISTRIBUTION_PATH } from './lib/teamDistribution'
const Q4Workspace=lazy(()=>import('./pages/Q4Workspace'))
const TeamDistribution=lazy(()=>import('./pages/DesignCSOverview'))
const HiringRoadmap=lazy(()=>import('./pages/HiringRoadmap'))
const MonthlySurvey=lazy(()=>import('./pages/MonthlySurvey'))
const CreativeLeadership=lazy(()=>import('./pages/CreativeLeadership'))
const Incubator=lazy(()=>import('./pages/Incubator'))
const TeamChurn=lazy(()=>import('./pages/TeamChurn'))
const HRLog=lazy(()=>import('./pages/HRLog'))
const RevisionTracker=lazy(()=>import('./pages/RevisionTracker'))
const ProductionTracker=lazy(()=>import('./pages/ProductionTracker'))
const CompanyOrgChart=lazy(()=>import('./pages/CompanyOrgChart'))
const Renewals=lazy(()=>import('./pages/Renewals'))
function LoadingPage({children}){return <Suspense fallback={<div className="loading-screen"><div className="spinner"/></div>}>{children}</Suspense>}
function PR({children,ceo=false,mgmt=false,ops=false,ceoOps=false,creativeLeadership=false}){
 const {user,profile,loading,isOps,isManagement,hasFullAccess}=useAuth()
 if(loading)return <div className="loading-screen"><div className="spinner"/></div>
 if(!user)return <Navigate to="/login" replace/>
 if(creativeLeadership&&!canUseCreativeLeadership(profile))return <Navigate to="/" replace/>
 if(ceo&&!hasFullAccess)return <Navigate to="/" replace/>
 if(ceoOps&&!hasFullAccess&&!isOps)return <Navigate to="/" replace/>
 if(mgmt&&!isManagement&&!(ops&&isOps))return <Navigate to="/" replace/>
 return children
}
function AppRoutes(){const {user,loading}=useAuth();if(loading)return <div className="loading-screen"><div className="spinner"/></div>;return <Routes><Route path="/login" element={user?<Navigate to="/" replace/>:<Login/>}/><Route path="/" element={<PR><Layout/></PR>}><Route index element={<Dashboard/>}/><Route path="org-chart" element={<LoadingPage><CompanyOrgChart/></LoadingPage>}/><Route path="okrs" element={<LoadingPage><Q4Workspace initialTab="company"/></LoadingPage>}/><Route path="100-day-plan" element={<LoadingPage><Q4Workspace initialTab="plan"/></LoadingPage>}/><Route path="okrs/history" element={<OKRs/>}/><Route path="100-day-plan/history" element={<HundredDayPlan/>}/><Route path="monthly-survey" element={<LoadingPage><MonthlySurvey/></LoadingPage>}/><Route path="calendar" element={<Calendar/>}/><Route path="meetings" element={<Meetings/>}/><Route path="spend" element={<SpendTracker/>}/><Route path="creative-leadership" element={<PR creativeLeadership><LoadingPage><CreativeLeadership/></LoadingPage></PR>}/><Route path="changelog" element={<Navigate to="/" replace/>}/><Route path="rewards" element={<Rewards/>}/><Route path="accountability" element={<PR mgmt ops><Accountability/></PR>}/><Route path="clients" element={<PR mgmt ops><Clients/></PR>}/><Route path="team-health" element={<PR mgmt ops><TeamHealth/></PR>}/><Route path="hr-log" element={<PR mgmt><LoadingPage><SectionBoundary name="HR Log" page><HRLog/></SectionBoundary></LoadingPage></PR>}/><Route path="analytics" element={<PR mgmt><Analytics/></PR>}/><Route path="churn-analysis" element={<PR mgmt><ChurnAnalysis/></PR>}/><Route path="team-churn" element={<PR mgmt><LoadingPage><SectionBoundary name="Team Churn" page><TeamChurn/></SectionBoundary></LoadingPage></PR>}/><Route path="incubator" element={<PR mgmt><LoadingPage><SectionBoundary name="The Incubator" page><Incubator/></SectionBoundary></LoadingPage></PR>}/><Route path="revision-tracker" element={<PR mgmt><LoadingPage><SectionBoundary name="Revision Tracker" page><RevisionTracker/></SectionBoundary></LoadingPage></PR>}/><Route path="production-tracker" element={<PR mgmt><LoadingPage><SectionBoundary name="Production Tracker" page><ProductionTracker/></SectionBoundary></LoadingPage></PR>}/><Route path="minutes-edited" element={<Navigate to="/production-tracker" replace/>}/><Route path="client-roster" element={<PR mgmt ops><ClientRoster/></PR>}/><Route path="renewals" element={<PR mgmt ops><LoadingPage><SectionBoundary name="Renewal" page><Renewals/></SectionBoundary></LoadingPage></PR>}/><Route path="team-distribution" element={<PR ceoOps><LoadingPage><TeamDistribution/></LoadingPage></PR>}/><Route path="design-cs" element={<Navigate to={TEAM_DISTRIBUTION_PATH} replace/>}/><Route path="onboarding" element={<PR><Onboarding/></PR>}/><Route path="ceo" element={<PR ceo><CEOModels/></PR>}/><Route path="hiring-roadmap" element={<PR ceo><LoadingPage><HiringRoadmap/></LoadingPage></PR>}/><Route path="admin" element={<PR ceo><Admin/></PR>}/></Route></Routes>}
export default function App(){return <BrowserRouter><AuthProvider><AppRoutes/></AuthProvider></BrowserRouter>}
