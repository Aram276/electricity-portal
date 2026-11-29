/**
 * Role-Based Access Control (RBAC) & Permissions Helper
 * Projects: Electricity Directorate & Room 19 Admin Portal
 * Security policy: FAIL-CLOSED — missing or unrecognized roles default to VIEWER (Read-Only).
 */

export const ROLES = {
  ADMIN: 'ADMIN',     // بەڕێوەبەری سەرەکی - Full access
  STAFF: 'STAFF',     // فەرمانبەری ژووری ١٩ - Create, Edit, Deliver, WhatsApp
  VIEWER: 'VIEWER'    // تەنها بینەر - Read-only, Search, Print, Export Excel
};

export const ROLE_CONFIG = {
  ADMIN: {
    label: 'بەڕێوەبەری سەرەکی',
    badgeClass: 'bg-red-500/20 text-red-600 dark:text-red-400 border-red-500/30',
    description: 'دەسەڵاتی تەواو بەسەر سەرجەم بەشەکان، سڕینەوە، و بەڕێوەبردنی ستاف'
  },
  STAFF: {
    label: 'فەرمانبەری ژووری ١٩',
    badgeClass: 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/30',
    description: 'دەسەڵاتی داخڵکردنی خێرا، تەسلیمکردنەوە، و دەستکاریکردنی فایل'
  },
  VIEWER: {
    label: 'تەنها بینەر (Viewer)',
    badgeClass: 'bg-blue-500/20 text-blue-600 dark:text-blue-400 border-blue-500/30',
    description: 'تەنها بینینی داتاکان، گەڕان، چاپی پسوولە و داگرتنی ئێکسڵ'
  }
};

/**
 * Determine staff role with strict fail-closed default (VIEWER).
 */
export function getStaffRole(staff) {
  if (!staff || typeof staff !== 'object') return ROLES.VIEWER;
  const raw = String(staff.role || '').toUpperCase().trim();
  if (raw === 'ADMIN') return ROLES.ADMIN;
  if (raw === 'STAFF') return ROLES.STAFF;
  return ROLES.VIEWER;
}

/**
 * Can create new records or use Daily Quick Intake
 */
export function canCreate(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN || role === ROLES.STAFF;
}

/**
 * Can edit existing records or change status/KYC
 */
export function canEdit(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN || role === ROLES.STAFF;
}

/**
 * Can deliver records (Fast Delivery Checkout)
 */
export function canDeliver(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN || role === ROLES.STAFF;
}

/**
 * Can send WhatsApp broadcasts
 */
export function canSendBroadcast(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN || role === ROLES.STAFF;
}

/**
 * Can delete records or move to Recycle Bin
 */
export function canDelete(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN;
}

/**
 * Can import Excel files (Overwrite / Merge)
 */
export function canImportExcel(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN;
}

/**
 * Can manage staff accounts, footer, WhatsApp templates, backups, and reset data
 */
export function canManageSettings(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN;
}

/**
 * Can open the Settings tab (Admin gets full settings; Staff can only change their own password; Viewer cannot access)
 */
export function canAccessSettings(staff) {
  const role = getStaffRole(staff);
  return role === ROLES.ADMIN || role === ROLES.STAFF;
}

/**
 * Is the user restricted to read-only mode?
 */
export function isViewer(staff) {
  return getStaffRole(staff) === ROLES.VIEWER;
}
