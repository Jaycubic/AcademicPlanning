import { Suspense, lazy, Component } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { Center, Spinner, Text, Button } from '@chakra-ui/react'
import PropTypes from 'prop-types'
import Layout from './components/layout/Layout'
import ProtectedRoute from './components/auth/ProtectedRoute'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import MaintenanceGate from './components/auth/MaintenanceGate'

// Lazy load components
const Dashboard = lazy(() => import('./features/operations/pages/Dashboard'))
const Users = lazy(() => import('./features/people/pages/Users'))
const MajorMinor = lazy(() => import('./features/students/pages/StudentsMajorMinor'))
const Faculty = lazy(() => import('./features/people/pages/Faculty'))
const Academic = lazy(() => import('./features/students/pages/SDAHManager'))
const Profile = lazy(() => import('./features/people/pages/Profile'))
const Annexure = lazy(() => import('./features/curriculum/pages/Annexure'))
const EmployeeDashboard = lazy(() => import('./features/people/pages/EmployeeDashboard'))
const Settings = lazy(() => import('./features/people/pages/Settings'))
const ParentInfo = lazy(() => import('./features/students/pages/SDAHManager'))
const AnnexureStudent = lazy(() => import('./features/students/pages/AnnexureStudent'))
const CourseAreaMasterManager = lazy(() => import('./features/curriculum/pages/CourseAreaMasterManager'))
const StudentMaster = lazy(() => import('./features/students/pages/StudentMaster'))
const TaskManager = lazy(() => import('./features/operations/pages/TaskManager'))
const EndTermSemFacultyFeedback = lazy(() => import('./features/feedback/pages/EndTermSemFacultyFeedback'))
const MidTermSemFacultyFeedback = lazy(() => import('./features/feedback/pages/MidTermSemFacultyFeedback'))
const SportsStudent = lazy(() => import('./features/sports/pages/SportsStudentUniqueSchedule'))
const SportsRegistredStudent = lazy(() => import('./features/sports/pages/SportsRegisteredStudents'))
const SportsDashboard = lazy(() => import('./features/sports/pages/SportsAttendanceDashboard'))
const SportsAttendanceOverrideLogs = lazy(() => import('./features/sports/pages/SportsAttendanceOverrideLogs'))
const SportsSpecialExemptionDashboard = lazy(() => import('./features/sports/pages/SportsSpecialExemptionDashboard'))
const LoadSportsAttendanceDashboard = lazy(() => import('./features/sports/pages/LoadSportsAttendanceDashboard'))
const FacultyActivation = lazy(() => import('./features/people/pages/FacultyActivation'))
const DegreeProgressAudit = lazy(() => import('./features/audits/pages/DegreeProgressAudit'))
const AuditingConsole = lazy(() => import('./features/audits/pages/AuditingConsole'))
const FoundationCorePlanning = lazy(() => import('./features/curriculum/pages/FoundationCorePlanning'))
const IDcards = lazy(() => import('./features/students/pages/IDcards'))
const FourthYearIDCards = lazy(() => import('./features/students/pages/FourthYearIDCards'))
const NegativeCourses = lazy(() => import('./features/curriculum/pages/NegativeCourses'))
const Calendar = lazy(() => import('./features/curriculum/pages/Calendar'))
const StudyAbroadData = lazy(() => import('./features/students/pages/StudyAbroadData'))
const PgDegreeProgressAudit = lazy(() => import('./features/audits/pages/PgDegreeProgressAudit'))
const PgAuditingConsole = lazy(() => import('./features/audits/pages/PgAuditingConsole'))
const SpecsCoursePreq = lazy(() => import('./features/curriculum/pages/SpecsCoursePreq'))
const FacultyProfile = lazy(() => import('./features/people/pages/FacultyProfile'))
const MyFacultyProfile = lazy(() => import('./features/people/pages/MyFacultyProfile'))
const VisitingFacultyMidTermFeedback = lazy(() => import('./features/feedback/pages/VisitingFacultyMidTermFeedback'))
const EndTermFacultyDashboard = lazy(() => import('./features/feedback/pages/EndTermFacultyDashboard'))
const AuditCommunicationDashboard = lazy(() => import('./features/audits/pages/AuditCommunicationDashboard'))
const EndTermFeedbackAdminDashboard = lazy(() => import('./features/feedback/pages/EndTermFeedbackAdminDashboard'))
const CertificatesTable = lazy(() => import('./features/operations/pages/CertificatesTable'))
const VisitingFacultyPayment = lazy(() => import('./features/people/pages/VisitingFacultyPayment'))
const FacultyPaymentView = lazy(() => import('./features/people/pages/FacultyPaymentView'))
const PhotoUpload = lazy(() => import('./features/students/pages/PhotoUpload'))
const MasterClassRegistration = lazy(() => import('./features/sports/pages/MasterClassRegistration'))
const PhotoIdDashboard = lazy(() => import('./features/students/pages/PhotoIdDashboard'))
const SportsMasterClassEventSetup = lazy(() => import('./features/sports/pages/SportsMasterClassEventSetup'))
const SportsMasterClassDashboard = lazy(() => import('./features/sports/pages/SportsMasterClassDashboard'))
const SportsMasterClassQrManager = lazy(() => import('./features/sports/pages/SportsMasterClassQrManager'))
const SportsMasterClassRegistrationSettings = lazy(() => import('./features/sports/pages/SportsMasterClassRegistrationSettings'))

// ===== PLANNING ENGINE =====
const PlanningCockpit = lazy(() => import('./features/planning/pages/PlanningCockpit'))
const PlanningGroupScreen = lazy(() => import('./components/planning/workflow/PlanningGroupScreen'))
const ElectivesPortal = lazy(() => import('./features/electives/pages/ElectivesPortal'))
const ProgramChangePortal = lazy(() => import('./features/electives/pages/ProgramChangePortal'))
const ProgramChangeStaff = lazy(() => import('./features/electives/pages/ProgramChangeStaff'))
const ProgramChangeAdmin = lazy(() => import('./features/electives/pages/ProgramChangeAdmin'))
// ===== END PLANNING ENGINE =====

// Loading fallback component (restored to Chakra for theme consistency)
const LoadingFallback = () => (
  <Center h="100vh">
    <Spinner size="xl" color="vrv.500" thickness="4px" />
  </Center>
);

// Error boundary to recover automatically when a chunk fails to fetch after a deployment
class ChunkErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }

  static getDerivedStateFromError(error) {
    const isChunkError =
      error?.name === 'ChunkLoadError' ||
      (error?.message && (
        error.message.includes('Failed to fetch dynamically imported module') ||
        error.message.includes('error loading dynamically imported module')
      ));
    return { hasError: true, isChunkError: Boolean(isChunkError) };
  }

  componentDidCatch(error) {
    if (this.state.isChunkError) {
      const key = 'chunk_eb_reload';
      const last = sessionStorage.getItem(key);
      const now = Date.now();
      if (!last || now - Number(last) > 10000) {
        sessionStorage.setItem(key, String(now));
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Center h="100vh" flexDirection="column" gap={4}>
          <Text fontSize="lg" fontWeight="600" color="gray.700">
            A new version of the application was deployed.
          </Text>
          <Button colorScheme="blue" onClick={() => window.location.reload()}>
            Refresh Page
          </Button>
        </Center>
      );
    }
    return this.props.children;
  }
}

ChunkErrorBoundary.propTypes = {
  children: PropTypes.node,
};

function App() {
  return (
    <MaintenanceGate>
    <Router>
      <ChunkErrorBoundary>
        <Suspense fallback={<LoadingFallback />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/PhotoUpload" element={<PhotoUpload />} />
          <Route path="/MasterClassRegistration" element={<MasterClassRegistration />} />
          <Route path="/electives" element={<ElectivesPortal />} />
          <Route path="/program-change" element={<ProgramChangePortal />} />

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
            <Route path="/coursearea-master" element={<CourseAreaMasterManager />} />
            <Route path="/student-master" element={<StudentMaster />} />
            <Route path="/faculty-feedback" element={<EndTermSemFacultyFeedback />} />
            <Route path="/midterm-faculty-feedback" element={<MidTermSemFacultyFeedback />} />
            <Route path="/sports-schedule" element={<SportsStudent />} />
            <Route path="/sports-registered" element={<SportsRegistredStudent />} />
            <Route path="/sports-dashboard" element={<SportsDashboard />} />
            <Route path="/sports-special-exemptions" element={<SportsSpecialExemptionDashboard />} />
            <Route path="/load-sports-attendance" element={<LoadSportsAttendanceDashboard />} />
            <Route path="/sports-override-logs" element={<SportsAttendanceOverrideLogs />} />
            <Route path="/sports-masterclass-events" element={<SportsMasterClassEventSetup />} />
            <Route path="/sports-masterclass-dashboard" element={<SportsMasterClassDashboard />} />
            <Route path="/sports-masterclass-qr" element={<SportsMasterClassQrManager />} />
            <Route path="/sports-masterclass-settings" element={<SportsMasterClassRegistrationSettings />} />
            <Route path="/faculty-activation" element={<FacultyActivation />} />
            <Route path="/degree-progress-audit" element={<DegreeProgressAudit />} />
            <Route path="/auditing-console" element={<AuditingConsole />} />
            <Route path="/foundation-core-planning" element={<FoundationCorePlanning />} />
            <Route path="/id-cards" element={<IDcards />} />
            <Route path="/fourth-year-id-cards" element={<FourthYearIDCards />} />
            <Route path="/negative-courses" element={<NegativeCourses />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/study-abroad" element={<StudyAbroadData />} />
            <Route path="/specs-course-preq" element={<SpecsCoursePreq />} />
            <Route path="/pg-degree-progress-audit" element={<PgDegreeProgressAudit />} />
            <Route path="/pg-auditing-console" element={<PgAuditingConsole />} />
            <Route path="/faculty-profile" element={<FacultyProfile />} />
            <Route path="/my-profile" element={<MyFacultyProfile />} />
            <Route path="/my-course-feedback" element={<VisitingFacultyMidTermFeedback />} />
            <Route path="/my-end-term-feedback" element={<EndTermFacultyDashboard />} />
            <Route path="/faculty-feedback-dashboard" element={<EndTermFeedbackAdminDashboard />} />
            <Route path="/audit-communication" element={<AuditCommunicationDashboard />} />
            <Route path="/certificates" element={<CertificatesTable />} />
            <Route path="/visiting-faculty-payment" element={<VisitingFacultyPayment />} />
            <Route path="/my-payments" element={<FacultyPaymentView />} />
            <Route path="/photo-id-dashboard" element={<PhotoIdDashboard />} />
            {/* ===== PLANNING ENGINE ===== */}
            <Route path="/planning" element={<Navigate to="/planning/prepare" replace />} />
            <Route path="/planning/prepare" element={<PlanningGroupScreen group="prepare" />} />
            <Route path="/planning/prepare/:stage" element={<PlanningGroupScreen group="prepare" />} />
            <Route path="/planning/allocate" element={<PlanningGroupScreen group="allocate" />} />
            {/* Student Electives moved to Build and Capacity Planning was retired: keep old links working */}
            <Route path="/planning/allocate/electives" element={<Navigate to="/planning/build/electives" replace />} />
            <Route path="/planning/allocate/capacity" element={<Navigate to="/planning/build/electives" replace />} />
            <Route path="/planning/allocate/:stage" element={<PlanningGroupScreen group="allocate" />} />
            <Route path="/planning/build" element={<PlanningGroupScreen group="build" />} />
            <Route path="/planning/build/:stage" element={<PlanningGroupScreen group="build" />} />
            <Route path="/planning/workflow" element={<Navigate to="/planning/prepare" replace />} />
            <Route path="/planning/console" element={<Navigate to="/planning/prepare" replace />} />
            <Route path="/planning/grid" element={<Navigate to="/planning/build" replace />} />
            <Route path="/planning/workspace" element={<Navigate to="/planning/build" replace />} />
            <Route path="/planning/review" element={<Navigate to="/planning/build" replace />} />
            <Route path="/planning/reports" element={<Navigate to="/planning/build" replace />} />
            <Route path="/planning/home" element={<Navigate to="/planning/prepare" replace />} />
            <Route path="/annexureStudent" element={<Navigate to="/planning/allocate" replace />} />
            <Route path="/planning/:cycleId" element={<PlanningCockpit />} />
            <Route path="/planning/:cycleId/:stage" element={<PlanningCockpit />} />
            <Route path="/planning/*" element={<Navigate to="/planning/prepare" replace />} />
            <Route path="/course-electives/admin" element={<Navigate to="/planning/build/electives" replace />} />
            <Route path="/program-change/review" element={<ProgramChangeStaff />} />
            <Route path="/program-change/admin" element={<ProgramChangeAdmin />} />
            {/* ===== END PLANNING ENGINE ===== */}
            <Route path="/" element={<Dashboard />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </ChunkErrorBoundary>
  </Router>
    </MaintenanceGate>
  )
}

export default App
