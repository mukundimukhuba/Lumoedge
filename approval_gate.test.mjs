import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canActivateLicense,
  resolveSubscriptionStatus,
  SUBSCRIPTION_STATUS,
  approvalPatch,
  declinePatch,
} from './api/_lib/subscriptionStatus.mjs';
import {
  rowIsPaid,
  sanitizeSessionPutBody,
  demoteUnpaidSession,
  sessionLooksLicensed,
} from './api/_lib/sessionGate.mjs';
import { mergeClientRecord, pickAdminRole, normalizeAdminRole } from './api/_lib/clientMerge.mjs';

test('approval requires verified payment — legacy approved without pay stays pending', () => {
  assert.equal(
    resolveSubscriptionStatus({ status: 'approved', paymentVerified: false }),
    SUBSCRIPTION_STATUS.PENDING_PAYMENT,
  );
  assert.equal(canActivateLicense({ status: 'approved', paymentVerified: false }), false);
  assert.equal(
    canActivateLicense({
      status: 'approved',
      paymentVerified: true,
      paymentVerifiedSource: 'admin',
    }),
    true,
  );
});

test('decline patch clears payment so sessions demote', () => {
  const declined = declinePatch('super');
  assert.equal(declined.status, 'rejected');
  assert.equal(declined.paymentVerified, false);
  assert.equal(rowIsPaid(declined), false);
});

test('rejected row is never treated as paid even with a stale verified flag', () => {
  assert.equal(
    rowIsPaid({
      status: 'rejected',
      paymentVerified: true,
      paymentVerifiedSource: 'admin',
    }),
    false,
  );
});

test('unpaid session PUT cannot self-write licensed + licenseKey', () => {
  const body = sanitizeSessionPutBody(
    {
      accessStatus: 'licensed',
      bot: { licenseKey: 'LUMO-FAKE', status: 'active' },
    },
    'user@example.com',
    false,
  );
  assert.equal(body.accessStatus, 'pending');
  assert.equal(body.bot.licenseKey, '');
  assert.equal(body.requiresRepayment, true);
});

test('demoteUnpaidSession strips license keys', () => {
  const session = demoteUnpaidSession(
    { accessStatus: 'licensed', bot: { licenseKey: 'LUMO-X', status: 'active' } },
    'user@example.com',
  );
  assert.equal(session.accessStatus, 'pending');
  assert.equal(session.bot.licenseKey, '');
  assert.equal(sessionLooksLicensed(session), false);
});

test('client merge does not keep approved when paymentVerified is false', () => {
  const merged = mergeClientRecord(
    { email: 'a@b.com', status: 'approved', paymentVerified: true },
    { email: 'a@b.com', status: 'pending', paymentVerified: false },
  );
  // Without explicit revoke, paymentVerified sticks — but status follows payment.
  assert.equal(merged.paymentVerified, true);
  const revoked = mergeClientRecord(
    { email: 'a@b.com', status: 'approved', paymentVerified: true },
    { email: 'a@b.com', status: 'rejected', revokePaymentVerified: true, paymentVerified: false },
  );
  assert.equal(revoked.paymentVerified, false);
  assert.equal(revoked.status, 'pending');
});

test('pending mentor role cannot be demoted from admin by a stale pending copy', () => {
  assert.equal(pickAdminRole('admin', 'pending'), 'admin');
  assert.equal(normalizeAdminRole('pending'), 'pending');
  assert.equal(pickAdminRole('pending', 'admin'), 'admin');
});

test('approvalPatch marks real admin payment', () => {
  const patch = approvalPatch('LM-004821');
  assert.equal(patch.paymentVerified, true);
  assert.equal(patch.paymentVerifiedSource, 'admin');
  assert.equal(canActivateLicense(patch), true);
});
