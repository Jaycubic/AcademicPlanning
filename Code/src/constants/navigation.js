// src/constants/navigation.js
import {
  HomeIcon,
  UserGroupIcon,
  AcademicCapIcon,
  MapPinIcon,
  UsersIcon,
  IdentificationIcon,
  QueueListIcon,
  ClipboardDocumentIcon,
  ClipboardDocumentCheckIcon,
  DocumentIcon,
  CalendarIcon,
  BuildingOfficeIcon,
  ClipboardDocumentListIcon,
  BookOpenIcon,
  TrophyIcon,
  XMarkIcon,
  Cog6ToothIcon,
  ArrowLeftOnRectangleIcon,
  FolderOpenIcon,
  KeyIcon,
  UserCircleIcon,
  EnvelopeIcon,
  ChartBarIcon,
  Cog8ToothIcon,
  TableCellsIcon,
  UserPlusIcon,
  DocumentChartBarIcon,
  CircleStackIcon,
  MapIcon,
  SparklesIcon,
  CloudArrowDownIcon,
} from '@heroicons/react/24/outline'

export const NAVIGATION_DATA = [
  { name: 'Dashboard', href: '/', icon: HomeIcon, roles: ['admin', 'Faculty', 'user', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin', 'Visiting Faculty'] },
  { name: 'My Profile', href: '/my-profile', icon: UserCircleIcon, roles: ['Visiting Faculty'] },
  { name: 'My Payments', href: '/my-payments', icon: ClipboardDocumentCheckIcon, roles: ['Visiting Faculty'] },

  // Group: Academic Planning
  {
    type: 'group',
    name: 'Academic Planning',
    icon: AcademicCapIcon,
    children: [
      { name: 'Planning Workflow (v2)', href: '/planning/workflow', icon: Cog8ToothIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'], activePrefixes: ['/planning/workflow'] },
      { name: 'Planning Console', href: '/planning/console', icon: Cog8ToothIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'], landingRoles: ['admin', 'Faculty', 'user', 'AdminLite'], activePrefixes: ['/planning/console'] },
      { name: 'Course Allocation', href: '/annexureStudent', icon: CalendarIcon, roles: ['admin', 'Faculty'] },
      { name: 'Planning Grid', href: '/planning/grid', icon: TableCellsIcon, roles: ['admin'], activePrefixes: ['/planning/grid'] },
      { name: 'Faculty Assignment', href: '/planning/workspace', icon: UserPlusIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'], activePrefixes: ['/planning/workspace'] },
      { name: 'Dean Review', href: '/planning/review', icon: ClipboardDocumentCheckIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'], activePrefixes: ['/planning/review'] },
      { name: 'Reports & Export', href: '/planning/reports', icon: DocumentChartBarIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'], activePrefixes: ['/planning/reports'] },
    ],
  },

  // Group: Academic Audit
  {
    type: 'group',
    name: 'Academic Audit',
    icon: ClipboardDocumentListIcon,
    children: [
      { name: 'Undergraduate Audit', href: '/auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Postgraduate & Masters Audit', href: '/pg-auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Communication Dashboard', href: '/audit-communication', icon: EnvelopeIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'UG Data Upload', href: '/degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'PG Data Upload', href: '/pg-degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
    ],
  },

  // Group: Academic References (source data the plan is computed from)
  {
    type: 'group',
    name: 'Academic References',
    icon: CircleStackIcon,
    children: [
      { name: 'Annexure Records', href: '/annexure', icon: DocumentIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Major & Minor Records', href: '/majorminor', icon: AcademicCapIcon, roles: ['admin', 'Faculty'] },
      { name: 'Foundation Core Records', href: '/foundation-core-planning', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Specialization Prerequisites', href: '/specs-course-preq', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Study Abroad Data Upload', href: '/study-abroad', icon: MapPinIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Negative Prerequisites Records', href: '/negative-courses', icon: XMarkIcon, roles: ['admin', 'Faculty', 'user'] },
    ],
  },

  // Group: Academic Master Data
  {
    type: 'group',
    name: 'Academic Master',
    icon: BuildingOfficeIcon,
    children: [
      { name: 'Student Master Records', href: '/student-master', icon: UsersIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite'] },
      { name: 'Academic Cluster Records', href: '/academic-cluster', icon: BuildingOfficeIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Course Area Master', href: '/coursearea-master', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
    ],
  },

  // Group: Faculty Management
  {
    type: 'group',
    name: 'Faculty Admin',
    icon: IdentificationIcon,
    children: [
      { name: 'Faculty Records', href: '/faculty', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Faculty Activation Records', href: '/faculty-activation', icon: KeyIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Faculty Profile', href: '/faculty-profile', icon: UserCircleIcon, roles: ['admin'] },
      { name: 'Visiting Faculty Payment', href: '/visiting-faculty-payment', icon: ClipboardDocumentCheckIcon, roles: ['admin'] },
    ],
  },

  {
    type: 'group',
    name: 'Course Feedback',
    icon: ClipboardDocumentIcon,
    children: [
      { name: 'Dashboard', href: '/faculty-feedback-dashboard', icon: ChartBarIcon, roles: ['admin'] },
      { name: 'End-Term Faculty Records', href: '/faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Mid-Term Faculty Records', href: '/midterm-faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
      { name: 'End-Term Feedback', href: '/my-end-term-feedback', icon: ClipboardDocumentCheckIcon, roles: ['admin', 'Faculty', 'Visiting Faculty'] },
      { name: 'Mid-Term Feedback', href: '/my-course-feedback', icon: ClipboardDocumentCheckIcon, roles: ['admin', 'Faculty', 'Visiting Faculty'] },
    ],
  },
  {
    type: 'group',
    name: 'Sports Admin',
    icon: TrophyIcon,
    children: [
      { name: 'Sports Attendance Records', href: '/sports-dashboard', icon: HomeIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'] },
      { name: 'Special Exemptions', href: '/sports-special-exemptions', icon: SparklesIcon, roles: ['admin', 'SportsSuperAdmin'] },
      { name: 'Registered-Students Records', href: '/sports-registered', icon: TrophyIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'] },
      { name: 'Sports Schedule Records', href: '/sports-schedule', icon: CalendarIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'] },
      { name: 'Attendance Override Logs', href: '/sports-override-logs', icon: ClipboardDocumentListIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSuperAdmin'] },
      { name: 'MasterClass Events', href: '/sports-masterclass-events', icon: TrophyIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSecretary', 'SportsSuperAdmin'] },
      { name: 'MasterClass Dashboard', href: '/sports-masterclass-dashboard', icon: HomeIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSecretary', 'SportsSuperAdmin'] },
      { name: 'MasterClass QR Codes', href: '/sports-masterclass-qr', icon: ClipboardDocumentListIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSecretary', 'SportsSuperAdmin'] },
      { name: 'MasterClass Registration Settings', href: '/sports-masterclass-settings', icon: ClipboardDocumentListIcon, roles: ['admin', 'SportsFaculty', 'SportsVisitingFaculty', 'SportsSecretary', 'SportsSuperAdmin'] },
      { name: 'Load Sports Attendance', href: '/load-sports-attendance', icon: CloudArrowDownIcon, roles: ['admin'] },
    ],
  },

  // Group: Miscellaneous
  {
    type: 'group',
    name: 'Miscellaneous',
    icon: QueueListIcon,
    children: [
      { name: 'Dean\'s Roll of Honour', href: '/certificates', icon: DocumentIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Photo & ID Dashboard', href: '/photo-id-dashboard', icon: ChartBarIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Student ID cards Generation', href: '/id-cards', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
      { name: '4th Year ID Cards Generation', href: '/fourth-year-id-cards', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Task Allocation', href: '/task-manager', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'] },
      { name: 'Academic Calendar Records', href: '/calendar', icon: CalendarIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite', 'Student', 'Council'] },
    ],
  },
  { name: 'Users', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
  { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
]

export const SECONDARY_NAVIGATION = [
  { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, roles: ['admin', 'Student', 'user', 'SportsFaculty', 'Visiting Faculty', 'SportsVisitingFaculty', 'SportsSecretary', 'SportsSuperAdmin'] },
]
