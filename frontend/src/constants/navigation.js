import {
  LayoutDashboard,
  Building2,
  UserCog,
  Boxes,
  Store,
  HardHat,
  CalendarCheck,
  Wallet,
  Receipt,
  FileBarChart2,
  ScrollText,
  Bell,
  Settings,
  User,
} from 'lucide-react';
import { ROLES } from '../constants';

/**
 * Single source of truth for sidebar structure. `roles: null` means visible to everyone.
 */
export const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [{ label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, roles: null }],
  },
  {
    label: 'Site Management',
    roles: [ROLES.SUPER_ADMIN],
    items: [
      { label: 'Sites', to: '/sites', icon: Building2, roles: [ROLES.SUPER_ADMIN] },
      { label: 'Site Admins', to: '/site-admins', icon: UserCog, roles: [ROLES.SUPER_ADMIN] },
    ],
  },
  {
    label: 'Procurement',
    items: [
      { label: 'Materials', to: '/materials', icon: Boxes, roles: null },
      { label: 'Vendors', to: '/vendors', icon: Store, roles: null },
    ],
  },
  {
    label: 'Workforce',
    items: [
      { label: 'Workers', to: '/workers', icon: HardHat, roles: null },
      { label: 'Attendance', to: '/attendance', icon: CalendarCheck, roles: null },
    ],
  },
  {
    label: 'Finance',
    items: [{ label: 'Expenses', to: '/expenses', icon: Receipt, roles: null }],
  },
  {
    label: 'Reports & Audit',
    items: [
      { label: 'Reports', to: '/reports', icon: FileBarChart2, roles: null },
      { label: 'Activity Logs', to: '/activity-logs', icon: ScrollText, roles: null },
    ],
  },
  {
    label: 'Account',
    items: [{ label: 'Profile', to: '/profile', icon: User, roles: null }],
  },
];
