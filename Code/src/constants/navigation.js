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
  KeyIcon
} from '@heroicons/react/24/outline'

export const NAVIGATION_DATA = [
  { name: 'Dashboard', href: '/', icon: HomeIcon, roles: ['admin', 'Faculty', 'user', 'SportsFaculty', 'SportsVisitingFaculty'] },

  // Group: Academic Planning
  {
    type: 'group',
    name: 'Academic Planning',
    icon: AcademicCapIcon,
    children: [
      { name: 'Major & Minor', href: '/majorminor', icon: AcademicCapIcon, roles: ['admin', 'Faculty'] },
      { name: 'Annexure', href: '/annexure', icon: DocumentIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Course Allocation', href: '/annexureStudent', icon: CalendarIcon, roles: ['admin', 'Faculty'] },
      { name: 'Foundation Core', href: '/foundation-core-planning', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Negative Prerequisites', href: '/negative-courses', icon: XMarkIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Academic Audit
  {
    type: 'group',
    name: 'Academic Audit',
    icon: ClipboardDocumentListIcon,
    children: [
      { name: 'UG Audit', href: '/auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'PG Audit', href: '/pg-auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'UG Audit Data Upload', href: '/degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'PG Audit Data Upload', href: '/pg-degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Study Abroad Data', href: '/study-abroad', icon: MapPinIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Academic Master Data
  {
    type: 'group',
    name: 'Academic Master',
    icon: BuildingOfficeIcon,
    children: [
      { name: 'Student Master', href: '/student-master', icon: UsersIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite'] },
      { name: 'Academic Cluster', href: '/academic-cluster', icon: BuildingOfficeIcon, roles: ['admin', 'AdminLite'] },
      { name: 'CourseAreaMaster', href: '/coursearea-master', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Faculty Management
  {
    type: 'group',
    name: 'Faculty Admin',
    icon: IdentificationIcon,
    children: [
      { name: 'Faculty Info', href: '/faculty', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Faculty Activation', href: '/faculty-activation', icon: KeyIcon, roles: ['admin', 'AdminLite'] },
    ]
  },

  {
    type: 'group',
    name: 'Course Feedback',
    icon: ClipboardDocumentIcon,
    children: [
      { name: 'End-Term Faculty Feedback', href: '/faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
      { name: 'Mid-Term Faculty Feedback', href: '/midterm-faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
    ],
  },
  {
    type: 'group',
    name: 'Sports Admin',
    icon: TrophyIcon,
    children: [
      { name: 'Attendance', href: '/sports-dashboard', icon: HomeIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
      { name: 'Registered-Students', href: '/sports-registered', icon: TrophyIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
      { name: 'Sports-Schedule', href: '/sports-schedule', icon: CalendarIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
    ],
  },

  // Group: Miscellaneous
  {
    type: 'group',
    name: 'Miscellaneous',
    icon: QueueListIcon,
    children: [
      { name: 'Task Manager', href: '/task-manager', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'] },
      { name: 'Calendar', href: '/calendar', icon: CalendarIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite', 'Student', 'Council'] },
      { name: 'ID cards', href: '/id-cards', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
    ]
  },
  { name: 'Users Admin', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
  { name: 'Documentation & License', href: '/profile', icon: FolderOpenIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite', 'Council'] },
]

export const SECONDARY_NAVIGATION = [
  { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
  { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, roles: ['admin', 'Student', 'user', 'SportsFaculty'] },
]
