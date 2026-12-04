const test = require('node:test');
const assert = require('node:assert/strict');
const { computeOOSPermissions } = require('./oosPermissions');

test('ordinary executive rank does not grant OOS access', () => {
  const permissions = computeOOSPermissions({
    rank: 'Director',
    is_director: 1,
    is_executive: 1,
    is_admin: 1
  });

  assert.deepEqual(permissions, {
    isOOS: false,
    isOOSSupervisor: false,
    isOOSLead: false,
    canReviewOOS: false,
    canLeadOOS: false
  });
});

test('explicit OOS membership grants only the capabilities of its OOS role', () => {
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Agent' }),
    { isOOS: true, isOOSSupervisor: false, isOOSLead: false, canReviewOOS: false, canLeadOOS: false }
  );
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Lead Agent' }),
    { isOOS: true, isOOSSupervisor: true, isOOSLead: true, canReviewOOS: true, canLeadOOS: true }
  );
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Department Oversight' }),
    { isOOS: true, isOOSSupervisor: true, isOOSLead: true, canReviewOOS: true, canLeadOOS: true }
  );
});

test('FTO membership does not grant OOS access', () => {
  const permissions = computeOOSPermissions(
    { rank: 'Executive', is_fto: 1, is_management: 1 },
    new Set(['FTO'])
  );

  assert.deepEqual(permissions, {
    isOOS: false,
    isOOSSupervisor: false,
    isOOSLead: false,
    canReviewOOS: false,
    canLeadOOS: false
  });
});

test('inactive employees lose OOS access even if legacy membership flags remain', () => {
  const permissions = computeOOSPermissions(
    { status: 'Terminated', is_oos: 1, oos_role: 'Department Oversight' },
    { OOS: 'Director' },
    true
  );
  assert.deepEqual(permissions, {
    isOOS: false,
    isOOSSupervisor: false,
    isOOSLead: false,
    canReviewOOS: false,
    canLeadOOS: false
  });
});
