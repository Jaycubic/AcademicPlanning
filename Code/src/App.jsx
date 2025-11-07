import { Suspense, lazy } from 'react'
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import Layout from './components/layout/Layout'
import ProtectedRoute from './components/auth/ProtectedRoute'
import Login from './pages/Login'
import NotFound from './pages/NotFound'

// Lazy load components
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Users = lazy(() => import('./pages/Users'))
const MajorMinor = lazy(() => import('./pages/StudentsMajorMinor'))
const Faculty = lazy(() => import('./pages/Faculty'))
const Academic = lazy(() => import('./pages/SDAHManager'))
const Profile = lazy(() => import('./pages/Profile'))
const Annexure = lazy(() => import('./pages/Annexure'))
const EmployeeDashboard = lazy(() => import('./pages/EmployeeDashboard'))
const Settings = lazy(() => import('./pages/Settings'))
const ParentInfo = lazy(() => import('./pages/SDAHManager'))
const AnnexureStudent = lazy(() => import('./pages/AnnexureStudent'))
const QueueDashboard = lazy(() => import('./pages/QueueDashboard'))
const QueueGrabber = lazy(() => import('./pages/QueueGrabber'))
const TaskManager = lazy(() => import('./pages/TaskManager'))
const ReportDay = lazy(() => import('./pages/ReportDay'))
const QueueCounterDashboard = lazy(() => import('./pages/QueueCounterDashboard'))
const StudentStatus = lazy(() => import('./pages/StudentStatusTracking'))

// Loading fallback component
const LoadingFallback = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
    <div style={{ width: 40, height: 40, border: '4px solid #f3f3f3', borderTop: '4px solid #3498db', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
    <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
  </div>
)

function App() {
  return (
    <Router>
      <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/task-manager" element={<TaskManager />} />
            <Route path="/users" element={<Users />} />
            <Route path="/majorminor" element={<MajorMinor />} />
            <Route path="/faculty" element={<Faculty />} />
            <Route path="/acadedmic" element={<Academic />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/annexure" element={<Annexure />} />
            <Route path="/academic-cluster" element={<ParentInfo />} />
            <Route path="/annexureStudent" element={<AnnexureStudent />} />
            <Route path="/employee" element={<EmployeeDashboard />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/queue-dashboard" element={<QueueDashboard />} />
            <Route path="/queue-grabber" element={<QueueGrabber />} />
            <Route path="/report-day" element={<ReportDay />} />
            <Route path="/report-day-dashboard" element={<QueueCounterDashboard />} />
            <Route path="/studentStatus" element={<StudentStatus />} />
            <Route path="/" element={<Dashboard />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Router>
  )
}

export default App