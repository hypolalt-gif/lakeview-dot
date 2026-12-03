const OOS_SUPERVISORY_ROLES = new Set([
  'Supervisory Agent',
  'Supervisor',
  'Lead Agent',
  'Department Oversight'
]);
const OOS_LEADERSHIP_ROLES = new Set(['Lead Agent', 'Department Oversight']);

function computeOOSPermissions(employee, divisionCodes = new Set()) {
  const isOOS = Boolean(employee?.is_oos || divisionCodes.has('OOS'));
  const role = employee?.oos_role;

  return {
    isOOS,
    isOOSSupervisor: isOOS && OOS_SUPERVISORY_ROLES.has(role),
    isOOSLead: isOOS && OOS_LEADERSHIP_ROLES.has(role)
  };
}

module.exports = { computeOOSPermissions };
