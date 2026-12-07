const OOS_SUPERVISORY_ROLES = new Set([
  'Supervisory Agent',
  'Supervisor',
  'Lead Agent',
  'Department Oversight'
]);
const OOS_LEADERSHIP_ROLES = new Set(['Lead Agent', 'Department Oversight']);
const INACTIVE_STATUSES = new Set(['Terminated', 'Blacklisted', 'Archived', 'Inactive']);

function computeOOSPermissions(employee, divisionRoles = {}, isExecutive = false) {
  const activeEmployee = !employee || !INACTIVE_STATUSES.has(employee.status);
  const isOOS = Boolean(activeEmployee && (employee?.is_oos || divisionRoles.OOS));
  const role = employee?.oos_role;
  const divisionRole = divisionRoles.OOS;

  return {
    isOOS,
    isOOSSupervisor: activeEmployee && (isExecutive || (isOOS && (OOS_SUPERVISORY_ROLES.has(role) || ['Supervisor', 'Director'].includes(divisionRole)))),
    isOOSLead: activeEmployee && (isExecutive || (isOOS && (OOS_LEADERSHIP_ROLES.has(role) || divisionRole === 'Director'))),
    canReviewOOS: Boolean(activeEmployee && (isExecutive || (isOOS && (OOS_SUPERVISORY_ROLES.has(role) || ['Supervisor', 'Director'].includes(divisionRole))))),
    canLeadOOS: Boolean(activeEmployee && (isExecutive || (isOOS && (OOS_LEADERSHIP_ROLES.has(role) || divisionRole === 'Director'))))
  };
}

module.exports = { computeOOSPermissions };
