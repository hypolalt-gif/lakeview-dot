const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-permission-migration-${process.pid}.sqlite`);

const db = require('../database');
const { runMigrations } = require('./migrations');

test('permission migration preserves configured values and repairs legacy memberships additively', (t) => {
  t.after(() => {
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${process.env.DATABASE_PATH}${suffix}`;
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  });

  const fieldEmployee = db.prepare(`
    INSERT INTO employees (employee_id, display_name, rank, division, status, is_management)
    VALUES ('MIG-FIELD', 'Migration Field Supervisor', 'Field Supervisor', 'HOD', 'Active', 1)
  `).run();
  const oosEmployee = db.prepare(`
    INSERT INTO employees (employee_id, display_name, rank, division, status, is_oos, oos_role)
    VALUES ('MIG-OOS', 'Migration OOS Supervisor', 'Operator', 'OOS', 'Active', 1, 'Supervisor')
  `).run();
  db.prepare(`UPDATE rank_definitions SET is_management = 1 WHERE name = 'Field Supervisor'`).run();
  db.prepare(`UPDATE discord_role_mappings SET role_id = '999999999999999981' WHERE name = 'HOD'`).run();
  db.prepare(`
    UPDATE system_settings
    SET value = ?
    WHERE key = 'clock_in_eligibility'
  `).run(JSON.stringify({
    allowedRanks: ['Operator'],
    allowedDivisions: ['HOD'],
    allowTrainees: false,
    blockOnLoa: true,
    blockSuspended: true,
    requireCertification: false,
    requireApprovedAssignment: false,
    requiredCertificationName: '',
    abandonedSessionMaxHours: 12
  }));
  db.prepare(`DELETE FROM employee_division_memberships WHERE employee_id IN (?, ?)`)
    .run(fieldEmployee.lastInsertRowid, oosEmployee.lastInsertRowid);
  db.prepare(`DELETE FROM migrations WHERE name = '003_independent_division_permissions'`).run();

  runMigrations(db);

  assert.equal(
    db.prepare(`SELECT role_id FROM discord_role_mappings WHERE name = 'HOD'`).get().role_id,
    '999999999999999981'
  );
  assert.equal(
    db.prepare(`
      SELECT role_in_division FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = 'HOD'
    `).get(fieldEmployee.lastInsertRowid).role_in_division,
    'Member'
  );
  assert.equal(
    db.prepare(`
      SELECT role_in_division FROM employee_division_memberships
      WHERE employee_id = ? AND division_code = 'OOS'
    `).get(oosEmployee.lastInsertRowid).role_in_division,
    'Supervisor'
  );
  assert.equal(db.prepare(`SELECT is_management FROM employees WHERE id = ?`).get(fieldEmployee.lastInsertRowid).is_management, 0);

  const clockPolicy = JSON.parse(db.prepare(`SELECT value FROM system_settings WHERE key = 'clock_in_eligibility'`).get().value);
  assert.deepEqual(clockPolicy.allowedDivisions, ['HOD', 'DCC']);
  assert.deepEqual(clockPolicy.allowedRanks, ['Operator']);
});
