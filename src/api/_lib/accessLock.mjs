/** Urgent production lock — set LUMO_ACCESS_LOCKED=0 on Vercel to restore client access. */
export const MAINTENANCE_ERROR =
  'App access temporarily paused. Payment and license entry are disabled while we fix the system.';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isAccessLocked() {
  const raw = String(process.env.LUMO_ACCESS_LOCKED ?? '').trim().toLowerCase();
  if (raw === '0' || raw === 'false' || raw === 'off' || raw === 'no') return false;
  if (raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes') return true;
  return true;
}

export function maintenancePayload() {
  return { ok: false, error: MAINTENANCE_ERROR };
}

function normalizePath(pathname) {
  return String(pathname || '')
    .replace(/\/+$/, '')
    .split('?')[0] || '/';
}

/** Path-only checks (no body) — run at the API edge before any route handler. */
export function isPathBlockedForWrites(method, pathname) {
  if (!isAccessLocked()) return false;
  const m = String(method || 'GET').toUpperCase();
  if (!WRITE_METHODS.has(m)) return false;
  const path = normalizePath(pathname);

  if (path.startsWith('/api/payments/')) return true;

  if (path === '/api/licenses/claim' || path === '/api/licenses/verify' || path === '/api/licenses/release') {
    return true;
  }
  if (path.startsWith('/api/licenses/') && /activate/i.test(path)) return true;

  return false;
}

export function isClientPaymentBypassBody(body) {
  if (!body || typeof body !== 'object') return false;
  if (body.paymentClaimed === true) return true;
  const status = String(body.status || '').trim().toLowerCase();
  return status === 'approved';
}

export function isSessionLicenseBypassBody(body) {
  if (!body || typeof body !== 'object') return false;
  const bot = body.bot && typeof body.bot === 'object' ? body.bot : {};
  if (String(bot.licenseKey || '').trim()) return true;
  const access = String(body.accessStatus || '').trim().toLowerCase();
  return access === 'licensed' || access === 'paid' || access === 'approved';
}