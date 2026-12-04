import type {NavItemConfig, ThemeKey, UserRole} from '../types/foundation';

export const ROLE_TO_THEME: Record<UserRole, ThemeKey> = {
  admin: 'admin',
  supervisor: 'admin',
  counselor: 'counselor',
  student: 'student',
  parent: 'parent',
  finance: 'finance',
};

export const THEME_OPTIONS: ThemeKey[] = [
  'admin',
  'counselor',
  'student',
  'parent',
  'finance',
];

export const ALL_SYSTEM_ROLES: UserRole[] = [
  'admin',
  'supervisor',
  'counselor',
  'student',
  'parent',
  'finance',
];

export const ROLE_NAVIGATION_CONFIG: NavItemConfig[] = [
  {
    id: 'overview',
    labelKey: 'navigation.nav.overview',
    sectionGroup: 'workspace',
    allowedRoles: [
      'admin',
      'supervisor',
      'counselor',
      'student',
      'parent',
      'finance',
    ],
  },
  {
    id: 'staff',
    labelKey: 'navigation.nav.staff',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor'],
  },
  {
    id: 'settings',
    labelKey: 'navigation.nav.settings',
    sectionGroup: 'workspace',
    allowedRoles: ['admin'],
  },
  {
    id: 'students',
    labelKey: 'navigation.nav.students',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor'],
  },
  {
    id: 'counselors',
    labelKey: 'navigation.nav.counselors',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor'],
  },
  {
    id: 'planning',
    labelKey: 'navigation.nav.planning',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor', 'counselor', 'student'],
  },
  {
    id: 'studyReports',
    labelKey: 'navigation.nav.studyReports',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor', 'counselor', 'student', 'parent'],
  },
  {
    id: 'exams',
    labelKey: 'navigation.nav.exams',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor', 'counselor', 'student', 'parent'],
  },
  {
    id: 'counseling',
    labelKey: 'navigation.nav.counseling',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor', 'counselor', 'parent'],
  },
  {
    id: 'finance',
    labelKey: 'navigation.nav.finance',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'parent', 'finance'],
  },
  {
    id: 'reports',
    labelKey: 'navigation.nav.reports',
    sectionGroup: 'workspace',
    allowedRoles: ['admin', 'supervisor', 'counselor', 'finance'],
  },
  {
    id: 'uiShowcase',
    labelKey: 'navigation.nav.uiShowcase',
    sectionGroup: 'foundation',
    allowedRoles: [
      'admin',
      'supervisor',
      'counselor',
      'student',
      'parent',
      'finance',
    ],
  },
];

export function getNavigationForRole(role: UserRole): NavItemConfig[] {
  return ROLE_NAVIGATION_CONFIG.filter((item) =>
    item.allowedRoles.includes(role),
  );
}
