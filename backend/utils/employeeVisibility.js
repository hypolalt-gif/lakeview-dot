const FIELD_SETS = {
  self: [
    'id', 'employee_id', 'discord_username', 'roblox_username', 'display_name',
    'callsign', 'rank', 'division', 'status', 'training_status', 'is_on_duty',
    'total_hours', 'weekly_hours', 'supervisor_id', 'hire_date', 'created_at',
    'updated_at'
  ],
  directory: [
    'id', 'employee_id', 'display_name', 'rank', 'division', 'callsign',
    'status', 'is_on_duty'
  ],
  division: [
    'id', 'employee_id', 'display_name', 'rank', 'division', 'callsign',
    'status', 'is_on_duty', 'total_hours', 'weekly_hours'
  ],
  management: [
    'id', 'employee_id', 'discord_id', 'discord_username', 'roblox_username',
    'display_name', 'callsign', 'rank', 'division', 'status', 'training_status',
    'is_on_duty', 'total_hours', 'weekly_hours', 'supervisor_id', 'hire_date',
    'created_at', 'updated_at'
  ],
  executive: [
    'id', 'employee_id', 'user_id', 'discord_id', 'discord_username',
    'roblox_username', 'display_name', 'callsign', 'rank', 'division',
    'status', 'training_status', 'is_on_duty', 'total_hours', 'weekly_hours',
    'supervisor_id', 'notes', 'is_management', 'is_executive', 'is_deputy',
    'is_director', 'is_oos', 'oos_role', 'is_fto', 'hire_date', 'created_at',
    'updated_at'
  ]
};

function serializeEmployee(employee, visibility = 'directory') {
  if (!employee) return null;
  const allowedFields = FIELD_SETS[visibility] || FIELD_SETS.directory;
  const serialized = Object.fromEntries(
    allowedFields
      .filter((field) => Object.prototype.hasOwnProperty.call(employee, field))
      .map((field) => [field, employee[field]])
  );
  if (visibility === 'directory' && serialized.status &&
    !['Active', 'LOA'].includes(serialized.status)) {
    serialized.status = 'Unavailable';
  }
  return serialized;
}

module.exports = { serializeEmployee };
