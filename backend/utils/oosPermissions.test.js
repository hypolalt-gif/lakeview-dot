const test = require('node:test');
const assert = require('node:assert/strict');
const { computeOOSPermissions } = require('./oosPermissions');

test('executive rank grants full OOS access even without OOS membership', () => {
  const permissions = computeOOSPermissions(
    { rank: 'Director', is_director: 1, is_executive: 1, is_admin: 1, status: 'Active' },
    {},
    true
  );

  assert.deepEqual(permissions, {
    isOOS: false,
    isOOSSupervisor: true,
    isOOSLead: true,
    canReviewOOS: true,
    canLeadOOS: true
  });
});

test('inactive executive does not receive OOS access', () => {
  const permissions = computeOOSPermissions(
    { rank: 'Director', is_director: 1, is_executive: 1, is_admin: 1, status: 'Terminated' },
    {},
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

test('explicit OOS membership grants only the capabilities of its OOS role', () => {
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Agent', status: 'Active' }),
    { isOOS: true, isOOSSupervisor: false, isOOSLead: false, canReviewOOS: false, canLeadOOS: false }
  );
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Lead Agent', status: 'Active' }),
    { isOOS: true, isOOSSupervisor: true, isOOSLead: true, canReviewOOS: true, canLeadOOS: true }
  );
  assert.deepEqual(
    computeOOSPermissions({ is_oos: 1, oos_role: 'Department Oversight', status: 'Active' }),
    { isOOS: true, isOOSSupervisor: true, isOOSLead: true, canReviewOOS: true, canLeadOOS: true }
  );
});

test('FTO membership does not grant OOS access', () => {
  const permissions = computeOOSPermissions(
    { rank: 'Executive', is_fto: 1, is_management: 1, status: 'Active' },
    new Set(['FTO']),
    false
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
