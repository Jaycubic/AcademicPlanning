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
      { name: 'Manage Major & Minor Records', href: '/majorminor', icon: AcademicCapIcon, roles: ['admin', 'Faculty'] },
      { name: 'Manage Annexure Records', href: '/annexure', icon: DocumentIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Manage Course Allocation Records', href: '/annexureStudent', icon: CalendarIcon, roles: ['admin', 'Faculty'] },
      { name: 'Manage Foundation Core Records', href: '/foundation-core-planning', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Manage Negative Prerequisites Records', href: '/negative-courses', icon: XMarkIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Academic Audit
  {
    type: 'group',
    name: 'Academic Audit',
    icon: ClipboardDocumentListIcon,
    children: [
      { name: 'Audit Undergraduate Records', href: '/auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Audit Postgraduate & Masters Records', href: '/pg-auditing-console', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Manage Undergraduate Audit Records', href: '/degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Manage Postgraduate & Masters Audit Records', href: '/pg-degree-progress-audit', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
      { name: 'Manage Study Abroad Records', href: '/study-abroad', icon: MapPinIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Academic Master Data
  {
    type: 'group',
    name: 'Academic Master',
    icon: BuildingOfficeIcon,
    children: [
      { name: 'Manage Student Master Records', href: '/student-master', icon: UsersIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite'] },
      { name: 'Manage Academic Cluster Records', href: '/academic-cluster', icon: BuildingOfficeIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Manage CourseAreaMaster Records', href: '/coursearea-master', icon: BookOpenIcon, roles: ['admin', 'Faculty', 'user'] },
    ]
  },

  // Group: Faculty Management
  {
    type: 'group',
    name: 'Faculty Admin',
    icon: IdentificationIcon,
    children: [
      { name: 'Manage Faculty Records', href: '/faculty', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
      { name: 'Manage Faculty Activation Records', href: '/faculty-activation', icon: KeyIcon, roles: ['admin', 'AdminLite'] },
    ]
  },

  {
    type: 'group',
    name: 'Course Feedback',
    icon: ClipboardDocumentIcon,
    children: [
      { name: 'Manage End-Term Faculty Feedback Records', href: '/faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
      { name: 'Manage Mid-Term Faculty Feedback Records', href: '/midterm-faculty-feedback', icon: ClipboardDocumentIcon, roles: ['admin', 'AdminLite', 'user'] },
    ],
  },
  {
    type: 'group',
    name: 'Sports Admin',
    icon: TrophyIcon,
    children: [
      { name: 'Manage Sports Attendance Records', href: '/sports-dashboard', icon: HomeIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
      { name: 'Manage Registered-Students Records', href: '/sports-registered', icon: TrophyIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
      { name: 'Manage Sports Schedule Records', href: '/sports-schedule', icon: CalendarIcon, roles: ['admin', 'Student', 'user', 'Council', 'AdminLite', 'SportsFaculty', 'SportsVisitingFaculty'] },
    ],
  },

  // Group: Miscellaneous
  {
    type: 'group',
    name: 'Miscellaneous',
    icon: QueueListIcon,
    children: [
      { name: 'Manage Task Allocation', href: '/task-manager', icon: ClipboardDocumentListIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite'] },
      { name: 'Manage Academic Calendar Records', href: '/calendar', icon: CalendarIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite', 'Student', 'Council'] },
      { name: 'Student ID cards Generation', href: '/id-cards', icon: IdentificationIcon, roles: ['admin', 'AdminLite'] },
    ]
  },
  { name: 'Manage Users Records', href: '/users', icon: UserGroupIcon, roles: ['admin'] },
  { name: 'Documentation & License', href: '/profile', icon: FolderOpenIcon, roles: ['admin', 'Faculty', 'user', 'AdminLite', 'Council'] },
]

export const SECONDARY_NAVIGATION = [
  { name: 'Settings', href: '/settings', icon: Cog6ToothIcon, roles: ['admin'] },
  { name: 'Logout', href: '#', icon: ArrowLeftOnRectangleIcon, roles: ['admin', 'Student', 'user', 'SportsFaculty'] },
]
