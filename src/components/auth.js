// Login roles. Passwords are handled by Supabase Auth (never stored by the app itself).
// Super Admin = owner: everything, incl. adding / changing Admins.
// Admin       = everything in the system, but can only add / change normal Users.
// User        = only the pages given in Profile → Permissions.
export const ROLE_LABEL = { superadmin: 'Super Admin', admin: 'Admin', user: 'User' };
export const isAdminUser = (u) => u?.role === 'superadmin' || u?.role === 'admin';
export const isSuperAdmin = (u) => u?.role === 'superadmin';
/** Roles that `actor` may give to a user it adds or edits. */
export const rolesFor = (actor) => (isSuperAdmin(actor) ? ['superadmin', 'admin', 'user'] : isAdminUser(actor) ? ['user'] : []);
/** May `actor` change / deactivate `target`? (Admins manage only Users; nobody locks themselves out.) */
export const canManage = (actor, target) =>
  !!actor && !!target && actor.id !== target.id && (isSuperAdmin(actor) || (isAdminUser(actor) && target.role === 'user'));
/** Supabase Auth's minimum password length. */
export const MIN_PW = 6;
