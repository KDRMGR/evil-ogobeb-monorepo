/* Per-user staff capabilities layered over the role.
 *
 * `staff_roles.permissions` (jsonb) holds { <key>: true|false } overrides. The
 * effective value for a key is `permissions[key] ?? ROLE_BASELINE[role][key]`.
 * super_admin is always all-true and can't be locked out.
 *
 * IMPORTANT: ROLE_BASELINE below must stay in sync with public.role_baseline()
 * in the sabalive migration 20260909110000_capability_permissions.sql — the SQL
 * copy is what the privileged RPCs enforce, this copy drives the UI. (Keys in
 * the 'Platform menu' group are UI-only and intentionally not in the SQL copy.)
 */

export const CAPABILITIES = [
  { key: 'view_dashboards', label: 'View dashboards', group: 'Overview' },
  { key: 'manage_users', label: 'Manage users', group: 'Users & staff' },
  // Open a user's profile page (details, coins & diamonds, bag, badges, frames, followers, live history, sign-in &
  // devices) AND assign / remove what is on it: Bag items, Lucky ID, badges, frames. Restrict / lift / status on the
  // page still need Manage users; Edit profile stays Master-only. On by default for a Master.
  { key: 'view_user_profile', label: 'View user profile & assign items', group: 'Users & staff' },
  { key: 'manage_admins', label: 'Manage admins', group: 'Users & staff' },
  { key: 'manage_agencies', label: 'Manage agencies', group: 'Operations' },
  { key: 'manage_hosts', label: 'Manage hosts', group: 'Operations' },
  { key: 'manage_coins', label: 'Configure coins & gifts', group: 'Operations' },
  { key: 'run_payroll', label: 'Run payroll', group: 'Operations' },
  // The monthly diamond reset (Economy -> Diamond Reset, sabalive migration 20261026140000). Master and Super Admin only: on by default for a Master (an explicit false blocks it),
  // never openable by a lower role even if it is saved on one (the database also requires the Master role).
  { key: 'reset_diamonds', label: 'Diamond reset (monthly)', group: 'Operations' },
  // Pull a wallet-to-wallet coin transfer back (coins go from the recipient back to the sender; all or nothing, a reason is required). Enforced server-side by
  // staff_can_pull_back_coins() (sabalive migration 20261106140000): Super Admin always, a Master unless an explicit false blocks it, any other account only when this is
  // granted. A Master / Super Admin may pull back any transfer, every other account only one it sent.
  { key: 'pull_back_coins', label: 'Pull back coin transfers', group: 'Operations' },
  // See everyone (sabalive migration 20261110110000): lifts "Limit each admin to their own chain" for this account, READ-only, and reads the people-and-coins tables a Master reads
  // (profiles, wallets and ledger, staff accounts, coin transfers and grants, gifts). No write power; withdrawals, applications, live requests, bank details and sign-in / device
  // data keep their own switches. For a Global / Country / Sub Admin or Agency only; a Master and Super Admin always see everyone.
  { key: 'view_all_users', label: 'See all users & their data (outside my chain)', group: 'Users & staff' },
  // The Transfers pages of User Management (Transfer Requests / Host / Agency / Sub Admin / Country / Global), in the Master panel and the Super panel. On by default for a Master (an explicit false
  // hides them), Super Admin always, any other account only when switched on in Access Control. The pages only REVEAL: every move is still checked by the database against the account's own
  // role and scope (a Country Admin can only move what is under it; handing a panel seat to another user stays Master-only), so a grant never gives more than the role could already do.
  { key: 'manage_transfers', label: 'Transfers (host, agency, sub admin, country, global)', group: 'Users & staff' },
  { key: 'edit_config', label: 'Edit app config', group: 'System' },
  { key: 'manage_infra', label: 'Manage infrastructure', group: 'System' },
  { key: 'view_audit', label: 'Access audit logs', group: 'System' },
  { key: 'impersonate', label: 'Impersonate accounts', group: 'System' },
  { key: 'export_data', label: 'Export data', group: 'System' },
  // Master left-menu items that had no switch of their own. UI-only (menu + route
  // guard); no RPC checks them, so they are deliberately absent from the SQL
  // role_baseline() and off by default for every role until a Super Admin turns
  // them on per account.
  { key: 'view_reports', label: 'Reports & analytics', group: 'Platform menu' },
  { key: 'manage_live_requests', label: 'Live requests', group: 'Platform menu' },
  { key: 'manage_lucky_box', label: 'Lucky Box', group: 'Platform menu' },
  { key: 'manage_badges', label: 'Badge management', group: 'Platform menu' },
  { key: 'manage_leaderboard_frame', label: 'Leaderboard frame', group: 'Platform menu' },
  { key: 'manage_profile_frames', label: 'Profile frames', group: 'Platform menu' },
  { key: 'manage_content', label: 'Content / settings', group: 'Platform menu' },
  { key: 'manage_system', label: 'System management', group: 'Platform menu' },
  // Watch any live from the panel without being seen. Super Admin has it; a Master only when a Super Admin
  // switches it on for that account (OFF by default). Enforced server-side (staff_can_ghost_watch, migration
  // 20261006160000). Never for Global / Country / Sub Admin or Agency: the page only exists under Super and Master.
  { key: 'monitor_lives', label: 'Live monitor (ghost view)', group: 'Platform menu' },
  // Also enforced server-side (staff_cap_on): on by default for a Master, an explicit false blocks.
  { key: 'manage_levels', label: 'Levels (XP & images)', group: 'Platform menu' },
  { key: 'manage_support', label: 'Support chat', group: 'Platform menu' },
  // Give users profile tags (Master -> Tags). Enforced server-side by staff_can_manage_tags() (migration 20261021190000): Super Admin always, a Master
  // by default (an explicit false blocks), any other staff account only with this switched on.
  { key: 'manage_tags', label: 'Tags (give profile tags)', group: 'Platform menu' },
]

export const CAPABILITY_KEYS = CAPABILITIES.map((c) => c.key)

const set = (...keys) => Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, keys.includes(k)]))
const ALL = Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, true]))

export const ROLE_BASELINE = {
  super_admin: ALL,
  admin: set('view_dashboards', 'manage_users', 'view_user_profile', 'manage_agencies', 'manage_hosts', 'manage_coins', 'export_data', 'manage_levels', 'manage_support', 'manage_tags', 'reset_diamonds', 'pull_back_coins', 'view_all_users', 'manage_transfers'),
  agency_manager: set('view_dashboards', 'manage_hosts', 'export_data'),
  sub_admin: set('view_dashboards', 'manage_hosts'),
  country_admin: set('view_dashboards', 'manage_hosts'),
  global_admin: set('view_dashboards', 'manage_hosts'),
}

export function roleBaseline(roleRaw) {
  return ROLE_BASELINE[roleRaw] || set()
}

/* Effective capability map for a staff_roles row ({ role, permissions }). */
export function effectivePermissions(staffRole) {
  if (!staffRole) return set()
  if (staffRole.role === 'super_admin') return ALL
  const base = roleBaseline(staffRole.role)
  const over = staffRole.permissions || {}
  return Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, typeof over[k] === 'boolean' ? over[k] : !!base[k]]))
}

export function can(staffRole, key) {
  if (!staffRole) return false
  if (staffRole.role === 'super_admin') return true
  return effectivePermissions(staffRole)[key] === true
}

/* What turning a capability ON beyond the role's default does, per role.
 * A granted switch works for ANY staff account whatever its panel: the role only sets the default (the chart in
 * Access Control); an explicit grant overrides it. For a Global / Country / Sub Admin or Agency account a grant
 *  - adds a "Granted access" entry to the account's own menu that opens the matching page (Master or Super page,
 *    see GRANT_PAGES) — and only that page, with a way back; and
 *  - opens, in the database, exactly that feature's data (staff_can() + the "Granted <key>" policies, migrations
 *    20261006100000 / 20261006140000 / 20261007100000).
 * Manage users and Run payroll are served from the account's own panel (Users actions / a Withdrawals page).
 * Manage hosts and View dashboards are already on by default for these roles. Impersonate and Export data have
 * no feature behind them for these roles yet: they can be switched on and saved, and nothing opens.
 */
const ALL_LOWER = ['global_admin', 'country_admin', 'sub_admin', 'agency_manager']
export const LOWER_ROLE_GRANTS = {
  manage_users: { roles: ['global_admin', 'country_admin', 'sub_admin'], gives: 'Restrict / lift / set inactive on the Users page' },
  view_user_profile: { roles: ALL_LOWER, gives: "Open a user's profile page (incl. sign-in & devices) and assign / remove Bag items, Lucky ID, badges and frames; restrict / lift need Manage users" },
  run_payroll: { roles: ALL_LOWER, gives: 'A Withdrawals page: see and approve / reject payouts' },
  manage_agencies: { roles: ALL_LOWER, gives: 'Agency Management: agencies, requests, commission plans' },
  manage_coins: { roles: ALL_LOWER, gives: 'Coin & Gift and Store pages (gifts, packages, items, Lucky IDs, transactions)' },
  manage_live_requests: { roles: ALL_LOWER, gives: 'Live Requests: review and approve go-live requests' },
  manage_levels: { roles: ALL_LOWER, gives: 'Levels (XP & images)' },
  manage_support: { roles: ALL_LOWER, gives: 'Support chat' },
  manage_tags: { roles: ALL_LOWER, gives: 'Tags: create tags and give them to users' },
  view_all_users: { roles: ALL_LOWER, gives: 'Sees every user and their data like a Master, even outside its own chain (read-only; pair it with "View user profile" to open a user\'s page)' },
  manage_transfers: { roles: ['global_admin', 'country_admin', 'sub_admin'], gives: 'User Management -> Transfers: Transfer Requests, Host, Agency, Sub Admin, Country, Global (every move is still limited to what is under this account)' },
  pull_back_coins: { roles: ALL_LOWER, gives: 'A Pull back button on the coin transfers this account sent (coins return from the recipient; a reason is required)' },
  manage_lucky_box: { roles: ALL_LOWER, gives: 'Lucky Box settings' },
  manage_badges: { roles: ALL_LOWER, gives: 'Badge management' },
  manage_leaderboard_frame: { roles: ALL_LOWER, gives: 'Leaderboard frame' },
  manage_profile_frames: { roles: ALL_LOWER, gives: 'Profile frames' },
  manage_content: { roles: ALL_LOWER, gives: 'Banners, legal pages, announcements, live emojis' },
  view_reports: { roles: ALL_LOWER, gives: 'Reports & analytics' },
  manage_admins: { roles: ALL_LOWER, gives: "Admin Management pages (what each action may do is still limited by the account's own place in the ladder)" },
  edit_config: { roles: ALL_LOWER, gives: 'Application Config (rates, fees, switches; app release controls stay Super Admin only)' },
  manage_infra: { roles: ALL_LOWER, gives: 'System overview, Infrastructure, Integrations, Backups' },
  manage_system: { roles: ALL_LOWER, gives: 'System Management' },
  view_audit: { roles: ALL_LOWER, gives: 'Audit logs and Security' },
  monitor_lives: { roles: ALL_LOWER, gives: 'Live Monitor: watch any live without being seen, and the Stream Test (Agora against MS cloud speed)' },
  export_data: { roles: ALL_LOWER, gives: 'Nothing to open yet for this role' },
  impersonate: { roles: ALL_LOWER, gives: 'Nothing to open yet (no feature behind this switch)' },
}

/* The pages (path prefixes) a granted switch opens for a lower-role account — under /admin (Master) or /super. */
export const GRANT_PAGES = {
  // exactly /admin/users/<id> — not the Users list or the other User Management pages
  view_user_profile: [/^\/admin\/users\/[0-9a-f-]{36}$/i],
  manage_agencies: ['/admin/agencies'],
  manage_coins: ['/admin/store', '/admin/coins/sellers', '/admin/coins/gifts', '/admin/coins/packages', '/admin/coins/transactions', '/admin/coins/gift-history'],
  manage_live_requests: ['/admin/live'],
  manage_levels: ['/admin/levels'],
  manage_support: ['/admin/support'],
  manage_tags: ['/admin/tags'],
  manage_transfers: ['/admin/users/transfers', '/admin/users/transfer-host', '/admin/users/transfer-agency', '/admin/users/transfer-sub-admin', '/admin/users/transfer-country', '/admin/users/transfer-global'],
  manage_lucky_box: ['/admin/lucky-box'],
  manage_badges: ['/admin/badges'],
  manage_leaderboard_frame: ['/admin/leaderboard'],
  manage_profile_frames: ['/admin/frames'],
  manage_content: ['/admin/content'],
  view_reports: ['/admin/reports'],
  manage_admins: ['/admin/admins'],
  edit_config: ['/admin/config'],
  manage_system: ['/admin/system'],
  monitor_lives: ['/admin/live-monitor', '/admin/stream-test'],
  view_audit: ['/super/audit', '/super/security'],
  manage_infra: ['/super/system', '/super/infrastructure', '/super/integrations', '/super/backups'],
}

const isMasterOrAbove = (roleRaw) => roleRaw === 'admin' || roleRaw === 'super_admin'

/* Can switching `key` ON for an account with this role have any effect? */
export function canGrant(roleRaw, key) {
  if (isMasterOrAbove(roleRaw)) return true
  return !!LOWER_ROLE_GRANTS[key]?.roles.includes(roleRaw)
}

/* Does this lower-role account hold an explicit grant for `key` that is wired for its role? */
export function hasGrant(staffRole, key) {
  if (!staffRole || isMasterOrAbove(staffRole.role)) return false
  return staffRole.permissions?.[key] === true && !!LOWER_ROLE_GRANTS[key]?.roles.includes(staffRole.role)
}

const underPrefix = (pathname, prefix) => (prefix instanceof RegExp ? prefix.test(pathname) : pathname === prefix || pathname.startsWith(prefix + '/'))

/* May a lower-role account open this /admin or /super path (a page one of its grants unlocks)? */
export function grantedPathAllowed(staffRole, pathname) {
  if (!staffRole || isMasterOrAbove(staffRole.role)) return false
  return Object.entries(GRANT_PAGES).some(([key, prefixes]) => hasGrant(staffRole, key) && prefixes.some((p) => underPrefix(pathname, p)))
}
