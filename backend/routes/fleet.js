const express = require('express');
const db = require('../database');
const { generateId, sanitizeString } = require('../utils/security');
const { logAudit, createNotification } = require('../utils/audit');
const { broadcast } = require('../services/realtime');
const { verifyToken, verifyBotOrToken, requireEmployee, requireManagement } = require('../middleware/auth');

const router = express.Router();
const VEHICLE_STATUSES = ['Available', 'Assigned', 'In Use', 'Maintenance', 'Out of Service'];

// List fleet vehicles (Employees can view fleet, Management can manage)
router.get('/', verifyBotOrToken, (req, res) => {
  try {
    const { status, division } = req.query;
    let sql = `
      SELECT v.*, e.display_name as assigned_employee_name, e.callsign as assigned_callsign
      FROM vehicles v
      LEFT JOIN employees e ON v.assigned_to = e.id
      WHERE 1=1
    `;
    const params = [];
    if (status) { sql += ` AND v.status = ?`; params.push(status); }
    if (division) { sql += ` AND v.division = ?`; params.push(division); }
    sql += ` ORDER BY v.vehicle_id ASC`;
    const vehicles = db.prepare(sql).all(...params);

    const maintenance = db.prepare(`
      SELECT m.*, v.vehicle_id as vehicle_code, v.name as vehicle_name, e.display_name as reporter_name
      FROM maintenance_records m
      JOIN vehicles v ON m.vehicle_id = v.id
      LEFT JOIN employees e ON m.reported_by = e.id
      ORDER BY m.created_at DESC LIMIT 100
    `).all();

    res.json({ vehicles, maintenance });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Vehicle (Management+)
router.post('/', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const { vehicleId, name, type, division = 'HOD', condition = 'Good', equipment, notes } = req.body;
    if (!name || !type) return res.status(400).json({ error: 'Vehicle name and type are required.' });

    const code = sanitizeString(vehicleId || generateId('VEH'), 32);
    db.prepare(`
      INSERT INTO vehicles (vehicle_id, name, type, division, status, condition, equipment, notes, last_inspection)
      VALUES (?, ?, ?, ?, 'Available', ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(code, sanitizeString(name, 100), sanitizeString(type, 60), division, condition, sanitizeString(equipment || '', 500), sanitizeString(notes || '', 1000));

    logAudit({
      actionType: 'VEHICLE_CREATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: code,
      newValue: { name, type, division },
      source: req.authSource || 'website'
    });

    broadcast('fleet:updated', { action: 'created', vehicleId: code });
    res.status(201).json({ success: true, vehicleId: code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Edit Vehicle / Assign / Unassign (Management+)
router.patch('/:vehicleId', verifyBotOrToken, requireManagement, (req, res) => {
  try {
    const veh = db.prepare('SELECT * FROM vehicles WHERE vehicle_id = ? OR id = ?').get(req.params.vehicleId, req.params.vehicleId);
    if (!veh) return res.status(404).json({ error: 'Vehicle not found' });

    const { name, type, division, status, assignedTo, condition, equipment, notes } = req.body;
    if (status && !VEHICLE_STATUSES.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Allowed: ${VEHICLE_STATUSES.join(', ')}` });
    }

    let nextAssigned = veh.assigned_to;
    let nextStatus = status || veh.status;

    if (assignedTo !== undefined) {
      if (assignedTo === null || assignedTo === '') {
        nextAssigned = null;
        if (nextStatus === 'Assigned' || nextStatus === 'In Use') nextStatus = 'Available';
        db.prepare(`UPDATE vehicle_assignments SET unassigned_at = CURRENT_TIMESTAMP WHERE vehicle_id = ? AND unassigned_at IS NULL`).run(veh.id);
      } else {
        const emp = db.prepare('SELECT id, display_name, discord_id FROM employees WHERE id = ? OR employee_id = ? OR discord_id = ?')
          .get(assignedTo, assignedTo, assignedTo);
        if (!emp) return res.status(404).json({ error: 'Assigned employee not found' });
        nextAssigned = emp.id;
        if (!status) nextStatus = 'Assigned';
        db.prepare(`UPDATE vehicle_assignments SET unassigned_at = CURRENT_TIMESTAMP WHERE vehicle_id = ? AND unassigned_at IS NULL`).run(veh.id);
        db.prepare(`INSERT INTO vehicle_assignments (vehicle_id, employee_id, assigned_by) VALUES (?, ?, ?)`)
          .run(veh.id, emp.id, req.employee?.id || null);

        createNotification({
          recipientEmployeeId: emp.id,
          recipientDiscordId: emp.discord_id,
          category: 'fleet',
          title: `Vehicle Assigned: ${veh.vehicle_id}`,
          message: `You have been assigned vehicle ${veh.name} (${veh.vehicle_id}).`,
          link: '/portal/fleet'
        });
      }
    }

    db.prepare(`
      UPDATE vehicles SET
        name = COALESCE(?, name),
        type = COALESCE(?, type),
        division = COALESCE(?, division),
        status = ?,
        assigned_to = ?,
        condition = COALESCE(?, condition),
        equipment = COALESCE(?, equipment),
        notes = COALESCE(?, notes)
      WHERE id = ?
    `).run(name ?? null, type ?? null, division ?? null, nextStatus, nextAssigned, condition ?? null, equipment ?? null, notes ?? null, veh.id);

    logAudit({
      actionType: 'VEHICLE_UPDATED',
      actorId: req.employee?.id || null,
      actorName: req.employee?.display_name || 'Management',
      relatedRecordId: veh.vehicle_id,
      newValue: { status: nextStatus, assignedTo: nextAssigned, condition },
      source: req.authSource || 'website'
    });

    broadcast('fleet:updated', { action: 'updated', vehicleId: veh.vehicle_id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Report vehicle issue or record maintenance (Any active employee can report issues; Management can complete maintenance)
router.post('/:vehicleId/maintenance', verifyToken, requireEmployee, (req, res) => {
  try {
    const veh = db.prepare('SELECT * FROM vehicles WHERE vehicle_id = ? OR id = ?').get(req.params.vehicleId, req.params.vehicleId);
    if (!veh) return res.status(404).json({ error: 'Vehicle not found' });

    const { issueDescription, workPerformed, status = 'Open', setVehicleStatus } = req.body;
    if (!issueDescription) return res.status(400).json({ error: 'issueDescription is required' });

    const recordId = generateId('MNT');
    db.prepare(`
      INSERT INTO maintenance_records (record_id, vehicle_id, reported_by, issue_description, work_performed, status, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, CASE WHEN ? = 'Completed' THEN CURRENT_TIMESTAMP ELSE NULL END)
    `).run(recordId, veh.id, req.employee.id, sanitizeString(issueDescription, 1000), sanitizeString(workPerformed || '', 1000), status, status);

    if (setVehicleStatus && VEHICLE_STATUSES.includes(setVehicleStatus) && req.permissions?.isManagement) {
      db.prepare(`UPDATE vehicles SET status = ?, last_inspection = CURRENT_TIMESTAMP WHERE id = ?`).run(setVehicleStatus, veh.id);
    }

    logAudit({
      actionType: 'VEHICLE_MAINTENANCE_LOGGED',
      actorId: req.employee.id,
      actorName: req.employee.display_name,
      relatedRecordId: recordId,
      newValue: { vehicleId: veh.vehicle_id, status, issueDescription },
      source: 'website'
    });

    broadcast('fleet:updated', { action: 'maintenance', vehicleId: veh.vehicle_id });
    res.status(201).json({ success: true, recordId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
