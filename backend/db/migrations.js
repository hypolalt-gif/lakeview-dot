function getExistingColumns(db, tableName) {
  try {
    return db.prepare(`PRAGMA table_info(${tableName})`).all().map(c => c.name);
  } catch {
    return [];
  }
}

function addColumnIfMissing(db, tableName, columnName, columnDef) {
  const cols = getExistingColumns(db, tableName);
  if (cols.length > 0 && !cols.includes(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      applied_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_id TEXT UNIQUE,
      discord_username TEXT,
      discord_avatar TEXT,
      email TEXT,
      password_hash TEXT,
      is_admin INTEGER DEFAULT 0,
      last_login TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      username TEXT,
      is_director INTEGER DEFAULT 0,
      is_executive INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id TEXT UNIQUE NOT NULL,
      user_id INTEGER REFERENCES users(id),
      discord_id TEXT UNIQUE,
      discord_username TEXT,
      roblox_username TEXT,
      display_name TEXT NOT NULL,
      callsign TEXT,
      rank TEXT NOT NULL DEFAULT 'Probationary',
      division TEXT DEFAULT 'HOD',
      join_date TEXT DEFAULT CURRENT_TIMESTAMP,
      status TEXT DEFAULT 'Active',
      training_status TEXT DEFAULT 'Not Started',
      supervisor_id INTEGER REFERENCES employees(id),
      total_hours REAL DEFAULT 0,
      weekly_hours REAL DEFAULT 0,
      monthly_hours REAL DEFAULT 0,
      last_clock_in TEXT,
      last_clock_out TEXT,
      is_on_duty INTEGER DEFAULT 0,
      notes TEXT,
      is_oos INTEGER DEFAULT 0,
      oos_role TEXT,
      is_fto INTEGER DEFAULT 0,
      is_management INTEGER DEFAULT 0,
      is_executive INTEGER DEFAULT 0,
      is_deputy INTEGER DEFAULT 0,
      is_director INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rank_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      level INTEGER NOT NULL,
      discord_role_id TEXT,
      can_clock_in INTEGER DEFAULT 1,
      is_management INTEGER DEFAULT 0,
      is_executive INTEGER DEFAULT 0,
      description TEXT,
      color TEXT DEFAULT '#64748b'
    );

    CREATE TABLE IF NOT EXISTS employee_ranks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      old_rank TEXT,
      new_rank TEXT NOT NULL,
      changed_by INTEGER REFERENCES employees(id),
      reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS divisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      leadership_text TEXT,
      logo_path TEXT,
      can_clock_in INTEGER DEFAULT 1,
      config_json TEXT DEFAULT '{}',
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS employee_divisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      old_division TEXT,
      new_division TEXT NOT NULL,
      changed_by INTEGER REFERENCES employees(id),
      reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS employee_division_memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      division_code TEXT NOT NULL,
      role_in_division TEXT DEFAULT 'Member',
      is_primary INTEGER DEFAULT 0,
      assigned_by INTEGER REFERENCES employees(id),
      assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(employee_id, division_code)
    );

    CREATE TABLE IF NOT EXISTS employee_callsigns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      callsign TEXT NOT NULL,
      assigned_by INTEGER REFERENCES employees(id),
      assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,
      is_active INTEGER DEFAULT 1,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS employee_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      history_id TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      change_type TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      reason TEXT,
      changed_by INTEGER REFERENCES employees(id),
      source TEXT DEFAULT 'website',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS attendance_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      shift_type TEXT DEFAULT 'On Duty',
      clock_in TEXT NOT NULL,
      clock_out TEXT,
      break_start_time TEXT,
      break_seconds INTEGER DEFAULT 0,
      duration_minutes INTEGER DEFAULT 0,
      status TEXT DEFAULT 'active',
      source TEXT DEFAULT 'discord',
      clock_in_ip TEXT,
      notes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS attendance_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      correction_id TEXT,
      session_id INTEGER REFERENCES attendance_sessions(id),
      employee_id INTEGER REFERENCES employees(id),
      original_value TEXT,
      corrected_value TEXT,
      reason TEXT NOT NULL,
      created_by INTEGER REFERENCES employees(id),
      approved_by INTEGER REFERENCES employees(id),
      status TEXT DEFAULT 'Applied',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS application_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      fields_json TEXT NOT NULL DEFAULT '[]',
      auto_assign_rank TEXT DEFAULT 'Probationary',
      auto_assign_division TEXT DEFAULT 'HOD',
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id TEXT UNIQUE NOT NULL,
      discord_id TEXT,
      discord_username TEXT,
      roblox_username TEXT,
      category_id INTEGER REFERENCES application_categories(id),
      type TEXT NOT NULL,
      answers TEXT NOT NULL DEFAULT '{}',
      status TEXT DEFAULT 'Submitted',
      reviewer_id INTEGER REFERENCES employees(id),
      review_notes TEXT,
      interview_date TEXT,
      submitted_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS application_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      application_id INTEGER NOT NULL REFERENCES applications(id),
      reviewer_id INTEGER REFERENCES employees(id),
      decision TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS loa_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      reason TEXT NOT NULL,
      start_date TEXT NOT NULL,
      expected_return TEXT NOT NULL,
      additional_info TEXT,
      status TEXT DEFAULT 'Pending',
      reviewed_by INTEGER REFERENCES employees(id),
      review_notes TEXT,
      approved_at TEXT,
      actual_return TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      assignment_type TEXT DEFAULT 'Operations',
      division_code TEXT,
      assigned_to INTEGER NOT NULL REFERENCES employees(id),
      assigned_by INTEGER REFERENCES employees(id),
      due_date TEXT,
      shift_start TEXT,
      shift_end TEXT,
      location TEXT,
      status TEXT DEFAULT 'Assigned',
      priority TEXT DEFAULT 'Normal',
      completed_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      schedule_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      event_type TEXT NOT NULL DEFAULT 'Shift',
      division_code TEXT,
      start_time TEXT NOT NULL,
      end_time TEXT,
      location TEXT,
      description TEXT,
      assigned_employees_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'Scheduled',
      created_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS training_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      record_id TEXT UNIQUE NOT NULL,
      trainee_employee_id INTEGER NOT NULL REFERENCES employees(id),
      fto_employee_id INTEGER REFERENCES employees(id),
      stage TEXT DEFAULT 'Phase 1',
      status TEXT DEFAULT 'In Progress',
      pass_fail TEXT DEFAULT 'Pending',
      notes TEXT,
      started_at TEXT DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS training_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT UNIQUE NOT NULL,
      training_record_id INTEGER REFERENCES training_records(id),
      trainee_employee_id INTEGER NOT NULL REFERENCES employees(id),
      instructor_employee_id INTEGER REFERENCES employees(id),
      session_date TEXT NOT NULL,
      topic TEXT NOT NULL,
      duration_minutes INTEGER DEFAULT 30,
      score INTEGER,
      evaluation_notes TEXT,
      result TEXT DEFAULT 'Completed',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS certification_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      division_code TEXT,
      is_required_for_duty INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS certifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      certification_name TEXT NOT NULL,
      issued_by INTEGER REFERENCES employees(id),
      issued_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT,
      status TEXT DEFAULT 'Active',
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS fto_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id TEXT UNIQUE NOT NULL,
      trainee_employee_id INTEGER NOT NULL REFERENCES employees(id),
      fto_employee_id INTEGER NOT NULL REFERENCES employees(id),
      assigned_by INTEGER REFERENCES employees(id),
      status TEXT DEFAULT 'Active',
      notes TEXT,
      assigned_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id TEXT UNIQUE NOT NULL,
      complainant_discord_id TEXT,
      complainant_name TEXT,
      subject_employee_id INTEGER REFERENCES employees(id),
      subject_name TEXT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence TEXT,
      evidence_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'Submitted',
      assigned_to INTEGER REFERENCES employees(id),
      assigned_investigator_id INTEGER REFERENCES employees(id),
      outcome TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS oos_cases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id TEXT UNIQUE NOT NULL,
      complaint_id INTEGER REFERENCES complaints(id),
      title TEXT NOT NULL,
      subject_employee_id INTEGER REFERENCES employees(id),
      subject_name TEXT,
      assigned_agent_id INTEGER REFERENCES employees(id),
      lead_agent_id INTEGER REFERENCES employees(id),
      status TEXT DEFAULT 'Submitted',
      priority TEXT DEFAULT 'Normal',
      summary TEXT,
      findings TEXT,
      outcome TEXT,
      closed_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS oos_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      evidence_id TEXT,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      evidence_type TEXT NOT NULL DEFAULT 'Link',
      description TEXT,
      url TEXT,
      content TEXT,
      discord_message_link TEXT,
      is_restricted INTEGER DEFAULT 1,
      added_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS investigation_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      author_id INTEGER REFERENCES employees(id),
      findings TEXT NOT NULL,
      recommendation TEXT,
      status TEXT DEFAULT 'Submitted',
      reviewed_by INTEGER REFERENCES employees(id),
      review_notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS disciplinary_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action_id TEXT UNIQUE NOT NULL,
      case_id INTEGER REFERENCES oos_cases(id),
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      action_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence TEXT,
      status TEXT DEFAULT 'Pending Secondary Review',
      proposed_by INTEGER NOT NULL REFERENCES employees(id),
      secondary_reviewer_id INTEGER REFERENCES employees(id),
      secondary_approved INTEGER,
      secondary_approved_at TEXT,
      secondary_notes TEXT,
      lead_agent_id INTEGER REFERENCES employees(id),
      lead_approved INTEGER,
      lead_approved_at TEXT,
      lead_notes TEXT,
      is_severe INTEGER DEFAULT 0,
      finalized_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS disciplinary_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action_id INTEGER NOT NULL REFERENCES disciplinary_actions(id),
      approver_id INTEGER NOT NULL REFERENCES employees(id),
      approval_stage TEXT NOT NULL,
      decision TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS roadwork_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      location TEXT NOT NULL,
      road_affected TEXT,
      work_type TEXT NOT NULL,
      description TEXT NOT NULL,
      proposed_start TEXT,
      proposed_end TEXT,
      equipment TEXT,
      personnel TEXT,
      safety_info TEXT,
      status TEXT DEFAULT 'Submitted',
      reviewed_by INTEGER REFERENCES employees(id),
      review_notes TEXT,
      approved_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      equipment_required TEXT,
      personnel_required TEXT,
      images_json TEXT DEFAULT '[]',
      approved_by INTEGER REFERENCES employees(id),
      discord_message_id TEXT,
      is_public INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS roadwork_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES roadwork_requests(id),
      reviewer_id INTEGER REFERENCES employees(id),
      decision TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      division TEXT,
      status TEXT DEFAULT 'Available',
      assigned_to INTEGER REFERENCES employees(id),
      condition TEXT DEFAULT 'Good',
      equipment TEXT,
      notes TEXT,
      last_inspection TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vehicle_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      assigned_by INTEGER REFERENCES employees(id),
      assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,
      unassigned_at TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      record_id TEXT UNIQUE NOT NULL,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id),
      reported_by INTEGER REFERENCES employees(id),
      issue_description TEXT NOT NULL,
      work_performed TEXT,
      status TEXT DEFAULT 'Open',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      author_id INTEGER REFERENCES employees(id),
      is_public INTEGER DEFAULT 1,
      is_pinned INTEGER DEFAULT 0,
      discord_message_id TEXT,
      division_code TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id TEXT,
      user_id INTEGER REFERENCES users(id),
      employee_id INTEGER REFERENCES employees(id),
      recipient_discord_id TEXT,
      target_role TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT DEFAULT 'general',
      is_read INTEGER DEFAULT 0,
      link TEXT,
      discord_sent INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'Policy',
      division_code TEXT,
      content TEXT NOT NULL,
      url TEXT,
      min_rank_level INTEGER DEFAULT 1,
      author_id INTEGER REFERENCES employees(id),
      is_public INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      discord_id TEXT NOT NULL,
      shift_type TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT,
      status TEXT DEFAULT 'active',
      break_start_time TEXT,
      total_break_seconds INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS role_counts (
      role_name TEXT PRIMARY KEY,
      count INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT UNIQUE NOT NULL,
      action_type TEXT NOT NULL,
      actor_id INTEGER,
      actor_discord_id TEXT,
      actor_name TEXT,
      target_employee_id INTEGER,
      target_discord_id TEXT,
      previous_value TEXT,
      new_value TEXT,
      reason TEXT,
      source TEXT DEFAULT 'website',
      related_record_id TEXT,
      metadata TEXT,
      details TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      category TEXT DEFAULT 'general',
      description TEXT,
      updated_by TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS discord_role_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      role_id TEXT,
      category TEXT DEFAULT 'rank',
      rank_level INTEGER DEFAULT 0,
      description TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS discord_channel_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      channel_id TEXT,
      guild_id TEXT,
      description TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS pending_sync_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT,
      task_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      attempts INTEGER DEFAULT 0,
      max_attempts INTEGER DEFAULT 5,
      last_error TEXT,
      status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      next_retry_at TEXT DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS discord_panels (
      panel_key TEXT PRIMARY KEY,
      panel_type TEXT NOT NULL,
      channel_id TEXT,
      message_id TEXT,
      guild_id TEXT,
      config_json TEXT DEFAULT '{}',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS login_codes (
      code TEXT PRIMARY KEY,
      discord_id TEXT NOT NULL,
      discord_username TEXT,
      discord_avatar TEXT,
      roles_json TEXT DEFAULT '[]',
      expires_at TEXT NOT NULL,
      used INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Safely extend any pre-existing tables
  addColumnIfMissing(db, 'attendance_corrections', 'correction_id', 'TEXT');
  addColumnIfMissing(db, 'attendance_corrections', 'employee_id', 'INTEGER');
  addColumnIfMissing(db, 'attendance_corrections', 'status', "TEXT DEFAULT 'Applied'");

  addColumnIfMissing(db, 'applications', 'roblox_username', 'TEXT');
  addColumnIfMissing(db, 'applications', 'category_id', 'INTEGER');

  addColumnIfMissing(db, 'assignments', 'assignment_type', "TEXT DEFAULT 'Operations'");
  addColumnIfMissing(db, 'assignments', 'division_code', 'TEXT');
  addColumnIfMissing(db, 'assignments', 'shift_start', 'TEXT');
  addColumnIfMissing(db, 'assignments', 'shift_end', 'TEXT');
  addColumnIfMissing(db, 'assignments', 'location', 'TEXT');

  addColumnIfMissing(db, 'certifications', 'status', "TEXT DEFAULT 'Active'");

  addColumnIfMissing(db, 'oos_cases', 'subject_name', 'TEXT');
  addColumnIfMissing(db, 'oos_cases', 'priority', "TEXT DEFAULT 'Normal'");
  addColumnIfMissing(db, 'oos_cases', 'outcome', 'TEXT');

  addColumnIfMissing(db, 'oos_evidence', 'evidence_id', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'discord_message_link', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'is_restricted', 'INTEGER DEFAULT 1');

  addColumnIfMissing(db, 'notifications', 'notification_id', 'TEXT');
  addColumnIfMissing(db, 'notifications', 'recipient_discord_id', 'TEXT');
  addColumnIfMissing(db, 'notifications', 'target_role', 'TEXT');
  addColumnIfMissing(db, 'notifications', 'discord_sent', 'INTEGER DEFAULT 0');

  addColumnIfMissing(db, 'audit_logs', 'target_discord_id', 'TEXT');
  addColumnIfMissing(db, 'audit_logs', 'details', 'TEXT');

  addColumnIfMissing(db, 'system_settings', 'category', "TEXT DEFAULT 'general'");
  addColumnIfMissing(db, 'divisions', 'updated_at', 'TEXT');
  addColumnIfMissing(db, 'discord_role_mappings', 'category', "TEXT DEFAULT 'rank'");
  addColumnIfMissing(db, 'discord_role_mappings', 'rank_level', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'discord_channel_mappings', 'guild_id', 'TEXT');
  addColumnIfMissing(db, 'pending_sync_tasks', 'task_id', 'TEXT');
  addColumnIfMissing(db, 'pending_sync_tasks', 'completed_at', 'TEXT');

  const permissionMigration = '003_independent_division_permissions';
  const permissionMigrationApplied = db.prepare('SELECT 1 FROM migrations WHERE name = ?').get(permissionMigration);
  if (!permissionMigrationApplied) {
    const applyPermissionMigration = db.transaction(() => {
      const divisions = [
        ['HOD', 'Heavy Operations Division', 'Heavy Operations Division membership and leadership.', 'Heavy Operations Leadership'],
        ['FTO', 'Field Training Bureau', 'Field Training Bureau membership and leadership.', 'Field Training Leadership'],
        ['OOS', 'Office of Operator Standards', 'Restricted investigations and accountability operations.', 'OOS Leadership'],
        ['COD', 'Construction Operations Division', 'Construction operations and work-zone safety.', 'Construction Operations Leadership'],
        ['DCC', 'DOT Communications Center', 'Coordinates department communications, dispatch, and operational information flow.', 'Communications Center Leadership'],
        ['CCD', 'Community Coordination Division', 'Community outreach and cross-department coordination.', 'Community Coordination Leadership']
      ];
      const insertDivision = db.prepare(`
        INSERT OR IGNORE INTO divisions (code, name, description, leadership_text, config_json)
        VALUES (?, ?, ?, ?, '{}')
      `);
      for (const division of divisions) insertDivision.run(...division);

      db.prepare(`UPDATE rank_definitions SET is_management = 0 WHERE name = 'Field Supervisor'`).run();
      db.prepare(`UPDATE employees SET is_management = 0 WHERE rank = 'Field Supervisor'`).run();

      const insertMembership = db.prepare(`
        INSERT OR IGNORE INTO employee_division_memberships
          (employee_id, division_code, role_in_division, is_primary)
        VALUES (?, ?, ?, ?)
      `);
      const validDivisions = new Set(divisions.map(([code]) => code));
      const employees = db.prepare(`
        SELECT e.id, e.division, e.is_oos, e.oos_role, e.is_fto, e.is_management,
               COALESCE(r.is_management, 0) AS rank_is_management,
               COALESCE(r.is_executive, 0) AS rank_is_executive
        FROM employees e
        LEFT JOIN rank_definitions r ON r.name = e.rank
        WHERE e.employee_id != 'SYS'
      `).all();
      for (const employee of employees) {
        const primaryDivision = String(employee.division || '').toUpperCase();
        const isManagementRank = employee.is_management || employee.rank_is_management || employee.rank_is_executive;
        if (validDivisions.has(primaryDivision) && !isManagementRank) {
          insertMembership.run(employee.id, primaryDivision, 'Member', 1);
        }
        if (employee.is_fto && primaryDivision !== 'FTO') {
          insertMembership.run(employee.id, 'FTO', 'Member', 0);
        }
        if (employee.is_oos || primaryDivision === 'OOS') {
          const supervisory = ['Supervisory Agent', 'Supervisor', 'Lead Agent', 'Department Oversight']
            .includes(employee.oos_role);
          insertMembership.run(employee.id, 'OOS', supervisory ? 'Supervisor' : 'Member', primaryDivision === 'OOS' ? 1 : 0);
          if (supervisory) {
            db.prepare(`
              UPDATE employee_division_memberships
              SET role_in_division = 'Supervisor'
              WHERE employee_id = ? AND division_code = 'OOS' AND role_in_division = 'Member'
            `).run(employee.id);
          }
        }
      }

      const roleMappings = [
        ['HOD', process.env.ROLE_HOD || '', 'division', 'Heavy Operations Division membership'],
        ['FTO', process.env.ROLE_FTO || '', 'division', 'Field Training Bureau membership'],
        ['OOS', process.env.OOS_ROLE_ID || '', 'division', 'Office of Operator Standards membership'],
        ['COD', process.env.ROLE_COD || '', 'division', 'Construction Operations Division membership'],
        ['DCC', process.env.ROLE_DCC || '', 'division', 'DOT Communications Center membership'],
        ['CCD', process.env.ROLE_CCD || '', 'division', 'Community Coordination Division membership']
      ];
      const insertRoleMapping = db.prepare(`
        INSERT OR IGNORE INTO discord_role_mappings (name, role_id, category, rank_level, description)
        VALUES (?, ?, ?, 0, ?)
      `);
      for (const mapping of roleMappings) insertRoleMapping.run(...mapping);

      const clockSetting = db.prepare(`SELECT value FROM system_settings WHERE key = 'clock_in_eligibility'`).get();
      if (clockSetting) {
        try {
          const config = JSON.parse(clockSetting.value);
          if (Array.isArray(config.allowedDivisions) && !config.allowedDivisions.includes('DCC')) {
            config.allowedDivisions.push('DCC');
            db.prepare(`UPDATE system_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'clock_in_eligibility'`)
              .run(JSON.stringify(config));
          }
        } catch {
          // Keep administrator-provided malformed settings untouched for explicit repair.
        }
      }

      db.prepare('INSERT INTO migrations (name) VALUES (?)').run(permissionMigration);
    });
    applyPermissionMigration();
  }

  // Indexes using verified column names
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_employees_discord ON employees(discord_id);
    CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
    CREATE INDEX IF NOT EXISTS idx_employees_division ON employees(division);
    CREATE INDEX IF NOT EXISTS idx_attendance_emp ON attendance_sessions(employee_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_active ON attendance_sessions(is_active);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action_type);
    CREATE INDEX IF NOT EXISTS idx_notifications_emp ON notifications(employee_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_discord ON notifications(recipient_discord_id);
    CREATE INDEX IF NOT EXISTS idx_sync_status ON pending_sync_tasks(status, next_retry_at);
    CREATE INDEX IF NOT EXISTS idx_oos_cases_status ON oos_cases(status);
    CREATE INDEX IF NOT EXISTS idx_disciplinary_status ON disciplinary_actions(status);
  `);

  db.prepare(`INSERT OR IGNORE INTO migrations (name) VALUES (?)`).run('002_full_dot_schema_aligned');
}

module.exports = { runMigrations };
