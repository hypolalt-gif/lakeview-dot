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

    CREATE TABLE IF NOT EXISTS website_content (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content_key TEXT UNIQUE NOT NULL,
      content_value TEXT NOT NULL,
      content_type TEXT DEFAULT 'text',
      section TEXT DEFAULT 'general',
      is_published INTEGER DEFAULT 1,
      version INTEGER DEFAULT 1,
      updated_by INTEGER REFERENCES employees(id),
      updated_by_name TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS website_content_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      content_key TEXT NOT NULL,
      content_value TEXT NOT NULL,
      version INTEGER NOT NULL,
      updated_by INTEGER REFERENCES employees(id),
      updated_by_name TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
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

    CREATE TABLE IF NOT EXISTS oos_evidence_access_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT UNIQUE NOT NULL,
      evidence_id INTEGER NOT NULL REFERENCES oos_evidence(id),
      accessed_by INTEGER REFERENCES employees(id),
      accessed_by_discord_id TEXT,
      action TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- ============================================================================
    -- Phase 2: Investigation Management Tables
    -- ============================================================================

    -- Investigative case notes (audited, author + timestamp)
    CREATE TABLE IF NOT EXISTS oos_case_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      author_id INTEGER NOT NULL REFERENCES employees(id),
      category TEXT DEFAULT 'General',
      content TEXT NOT NULL,
      is_private INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Case assignment change history
    CREATE TABLE IF NOT EXISTS oos_case_assignment_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      history_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      previous_agent_id INTEGER REFERENCES employees(id),
      new_agent_id INTEGER REFERENCES employees(id),
      changed_by INTEGER NOT NULL REFERENCES employees(id),
      reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Investigative leads
    CREATE TABLE IF NOT EXISTS oos_case_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      title TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'Open',
      assigned_to INTEGER REFERENCES employees(id),
      linked_evidence_id INTEGER REFERENCES oos_evidence(id),
      resolved_at TEXT,
      resolved_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Case findings linked to evidence
    CREATE TABLE IF NOT EXISTS oos_case_findings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      finding_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      linked_evidence_id INTEGER REFERENCES oos_evidence(id),
      recorded_by INTEGER NOT NULL REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Involved individuals in a case
    CREATE TABLE IF NOT EXISTS oos_case_involved_individuals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      individual_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      full_name TEXT NOT NULL,
      role_in_case TEXT,
      employee_id TEXT,
      contact_info TEXT,
      notes TEXT,
      added_by INTEGER NOT NULL REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Case tasks
    CREATE TABLE IF NOT EXISTS oos_case_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      title TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'Open',
      priority TEXT DEFAULT 'Normal',
      assigned_to INTEGER REFERENCES employees(id),
      due_date TEXT,
      completed_at TEXT,
      completed_by INTEGER REFERENCES employees(id),
      created_by INTEGER NOT NULL REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Case handover records
    CREATE TABLE IF NOT EXISTS oos_case_handovers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handover_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      from_agent_id INTEGER NOT NULL REFERENCES employees(id),
      to_agent_id INTEGER NOT NULL REFERENCES employees(id),
      to_supervisor_id INTEGER REFERENCES employees(id),
      summary TEXT NOT NULL,
      outstanding_tasks TEXT DEFAULT '[]',
      outstanding_leads TEXT DEFAULT '[]',
      pending_interviews TEXT DEFAULT '[]',
      status TEXT DEFAULT 'Pending',
      confirmed_at TEXT,
      confirmed_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    -- Case interviews
    CREATE TABLE IF NOT EXISTS oos_case_interviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      interview_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      title TEXT NOT NULL,
      participant_name TEXT NOT NULL,
      participant_role TEXT,
      interview_date TEXT,
      location TEXT,
      method TEXT,
      interviewer_id INTEGER NOT NULL REFERENCES employees(id),
      status TEXT DEFAULT 'Scheduled',
      notes TEXT,
      supporting_evidence_ids TEXT DEFAULT '[]',
      outcome TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Case closure requests
    CREATE TABLE IF NOT EXISTS oos_case_closure_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      closure_id TEXT UNIQUE NOT NULL,
      case_id INTEGER NOT NULL REFERENCES oos_cases(id),
      requested_by INTEGER NOT NULL REFERENCES employees(id),
      closure_summary TEXT NOT NULL,
      outstanding_items TEXT DEFAULT '[]',
      status TEXT DEFAULT 'Pending Review',
      reviewer_id INTEGER REFERENCES employees(id),
      reviewer_decision TEXT,
      reviewer_notes TEXT,
      reviewed_at TEXT,
      rejection_reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_oos_case_notes_case ON oos_case_notes(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_assignment_history_case ON oos_case_assignment_history(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_leads_case ON oos_case_leads(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_findings_case ON oos_case_findings(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_involved_case ON oos_case_involved_individuals(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_tasks_case ON oos_case_tasks(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_handovers_case ON oos_case_handovers(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_interviews_case ON oos_case_interviews(case_id);
    CREATE INDEX IF NOT EXISTS idx_oos_case_closure_requests_case ON oos_case_closure_requests(case_id);

    -- ============================================================================
    -- Phase 3: Forensics & Evidence Intelligence Tables
    -- ============================================================================

    -- Chain of custody records
    CREATE TABLE IF NOT EXISTS oos_evidence_custody (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      custody_id TEXT UNIQUE NOT NULL,
      evidence_id INTEGER NOT NULL REFERENCES oos_evidence(id),
      from_custodian_id INTEGER REFERENCES employees(id),
      to_custodian_id INTEGER NOT NULL REFERENCES employees(id),
      transfer_type TEXT NOT NULL DEFAULT 'Transfer',
      reason TEXT NOT NULL,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      confirmed_at TEXT,
      confirmed_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );

    -- Forensic annotations on evidence
    CREATE TABLE IF NOT EXISTS oos_evidence_annotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      annotation_id TEXT UNIQUE NOT NULL,
      evidence_id INTEGER NOT NULL REFERENCES oos_evidence(id),
      category TEXT NOT NULL DEFAULT 'General',
      content TEXT NOT NULL,
      author_id INTEGER NOT NULL REFERENCES employees(id),
      linked_finding_id INTEGER REFERENCES oos_case_findings(id),
      linked_report_id INTEGER REFERENCES investigation_reports(id),
      previous_content TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Evidence relationships (evidence-to-case, evidence-to-finding, evidence-to-report, evidence-to-evidence)
    CREATE TABLE IF NOT EXISTS oos_evidence_relationships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      relationship_id TEXT UNIQUE NOT NULL,
      source_evidence_id INTEGER NOT NULL REFERENCES oos_evidence(id),
      target_type TEXT NOT NULL DEFAULT 'case',
      target_id INTEGER NOT NULL,
      target_case_id INTEGER REFERENCES oos_cases(id),
      relationship_type TEXT NOT NULL DEFAULT 'Related',
      description TEXT,
      added_by INTEGER NOT NULL REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Evidence hash verification records
    CREATE TABLE IF NOT EXISTS oos_evidence_verification (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verification_id TEXT UNIQUE NOT NULL,
      evidence_id INTEGER NOT NULL REFERENCES oos_evidence(id),
      stored_hash TEXT NOT NULL,
      calculated_hash TEXT NOT NULL,
      match_result INTEGER NOT NULL DEFAULT 1,
      verified_by INTEGER NOT NULL REFERENCES employees(id),
      verified_at TEXT DEFAULT CURRENT_TIMESTAMP,
      notes TEXT
    );

    -- Evidence manifests
    CREATE TABLE IF NOT EXISTS oos_evidence_manifests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      manifest_id TEXT UNIQUE NOT NULL,
      case_id INTEGER REFERENCES oos_cases(id),
      generated_by INTEGER NOT NULL REFERENCES employees(id),
      export_format TEXT NOT NULL DEFAULT 'csv',
      record_count INTEGER DEFAULT 0,
      file_path TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_oos_evidence_custody_evidence ON oos_evidence_custody(evidence_id);
    CREATE INDEX IF NOT EXISTS idx_oos_evidence_custody_status ON oos_evidence_custody(status);
    CREATE INDEX IF NOT EXISTS idx_oos_evidence_annotations_evidence ON oos_evidence_annotations(evidence_id);
    CREATE INDEX IF NOT EXISTS idx_oos_evidence_relationships_source ON oos_evidence_relationships(source_evidence_id);
    CREATE INDEX IF NOT EXISTS idx_oos_evidence_verification_evidence ON oos_evidence_verification(evidence_id);
    CREATE INDEX IF NOT EXISTS idx_oos_evidence_manifests_case ON oos_evidence_manifests(case_id);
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

  addColumnIfMissing(db, 'disciplinary_actions', 'executive_override', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'disciplinary_actions', 'executive_override_reason', 'TEXT');
  addColumnIfMissing(db, 'disciplinary_actions', 'executive_override_at', 'TEXT');

  addColumnIfMissing(db, 'oos_cases', 'subject_name', 'TEXT');
  addColumnIfMissing(db, 'oos_cases', 'priority', "TEXT DEFAULT 'Normal'");
  addColumnIfMissing(db, 'oos_cases', 'outcome', 'TEXT');

  addColumnIfMissing(db, 'oos_evidence', 'evidence_id', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'discord_message_link', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'is_restricted', 'INTEGER DEFAULT 1');

  addColumnIfMissing(db, 'oos_evidence', 'file_name', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'file_path', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'file_size', 'INTEGER');
  addColumnIfMissing(db, 'oos_evidence', 'mime_type', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'disk_hash', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'original_discord_message_id', 'TEXT');
  addColumnIfMissing(db, 'oos_evidence', 'access_count', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'oos_evidence', 'last_accessed_at', 'TEXT');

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
    CREATE INDEX IF NOT EXISTS idx_website_content_key ON website_content(content_key);
    CREATE INDEX IF NOT EXISTS idx_website_content_section ON website_content(section);
    CREATE INDEX IF NOT EXISTS idx_website_content_published ON website_content(is_published);
    CREATE INDEX IF NOT EXISTS idx_website_content_versions_key ON website_content_versions(content_key);
  `);

  // ============================================================================
  // OOS Simulation Center tables (Phase 2B-4B)
  // Completely isolated from real OOS cases, evidence, reports, and disciplinary actions.
  // ============================================================================
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_scenarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scenario_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'Intermediate',
      subject_info TEXT NOT NULL DEFAULT '{}',
      initial_complaint TEXT NOT NULL,
      witness_statements TEXT NOT NULL DEFAULT '[]',
      available_evidence TEXT NOT NULL DEFAULT '[]',
      investigation_objectives TEXT NOT NULL DEFAULT '[]',
      procedural_considerations TEXT NOT NULL DEFAULT '[]',
      correct_findings TEXT NOT NULL DEFAULT '[]',
      evaluation_criteria TEXT NOT NULL DEFAULT '{}',
      is_enabled INTEGER DEFAULT 1,
      created_by INTEGER REFERENCES employees(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS simulation_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT UNIQUE NOT NULL,
      scenario_id TEXT NOT NULL REFERENCES simulation_scenarios(id),
      investigator_id INTEGER NOT NULL REFERENCES employees(id),
      category TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      completion_date TEXT DEFAULT CURRENT_TIMESTAMP,
      overall_score INTEGER NOT NULL DEFAULT 0,
      category_scores TEXT NOT NULL DEFAULT '{}',
      feedback TEXT,
      improvement_recommendations TEXT NOT NULL DEFAULT '[]',
      attempt_number INTEGER NOT NULL DEFAULT 1,
      evaluation_type TEXT NOT NULL DEFAULT 'rule-based',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS simulation_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT UNIQUE NOT NULL,
      attempt_id TEXT REFERENCES simulation_attempts(attempt_id),
      investigator_id INTEGER NOT NULL REFERENCES employees(id),
      scenario_id INTEGER NOT NULL REFERENCES simulation_scenarios(id),
      stage TEXT NOT NULL DEFAULT 'landing',
      notes TEXT NOT NULL DEFAULT '[]',
      evidence_reviewed TEXT NOT NULL DEFAULT '[]',
      witnesses_interviewed TEXT NOT NULL DEFAULT '[]',
      report_findings TEXT,
      report_recommendation TEXT,
      submitted INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_category ON simulation_scenarios(category);
    CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_enabled ON simulation_scenarios(is_enabled);
    CREATE INDEX IF NOT EXISTS idx_simulation_attempts_investigator ON simulation_attempts(investigator_id);
    CREATE INDEX IF NOT EXISTS idx_simulation_attempts_scenario ON simulation_attempts(scenario_id);
    CREATE INDEX IF NOT EXISTS idx_simulation_sessions_investigator ON simulation_sessions(investigator_id);
  `);

  // Seed default fictional scenarios if none exist
  const existingScenarios = db.prepare('SELECT count(*) as c FROM simulation_scenarios').get().c;
  if (existingScenarios === 0) {
    const insertScenario = db.prepare(`
      INSERT INTO simulation_scenarios
        (scenario_id, title, category, difficulty, description, subject_info, initial_complaint,
         witness_statements, available_evidence, investigation_objectives, procedural_considerations,
         correct_findings, evaluation_criteria, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `);

    const scenarios = [
      {
        scenario_id: 'SIM-001',
        title: 'Alleged Misuse of Department Vehicle',
        category: 'Employee Misconduct',
        difficulty: 'Beginner',
        subject_info: JSON.stringify({
          name: 'J. Reynolds',
          employee_id: 'SIM-2024-001',
          rank: 'Senior Operator',
          division: 'HOD',
          status: 'Active',
          fictional: true
        }),
        initial_complaint: 'A civilian reported that a Lakeview DOT vehicle was seen parked at a private residence for over 6 hours during a scheduled shift, with the operator allegedly using department fuel for personal errands.',
        witness_statements: JSON.stringify([
          {
            id: 'WS-001',
            name: 'Civilian Observer',
            role: 'Witness',
            statement: 'I saw a DOT truck with number 442 parked in front of 124 Oak Lane all afternoon. The driver got out and went inside the house multiple times. The truck was there from about 10:00 AM until 4:30 PM.',
            reliability: 'Medium'
          },
          {
            id: 'WS-002',
            name: 'Fleet Supervisor',
            role: 'Department',
            statement: 'Vehicle 442 was assigned to J. Reynolds for the morning shift. Fuel log shows 15 gallons used, which is higher than typical for the assigned route.',
            reliability: 'High'
          }
        ]),
        available_evidence: JSON.stringify([
          {
            id: 'EV-001',
            type: 'Fuel Log',
            description: 'Department fuel card transaction records for J. Reynolds showing purchases outside assigned route area.',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-002',
            type: 'GPS Data',
            description: 'Vehicle telematics showing vehicle 442 stationary at a residential address during shift hours.',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-003',
            type: 'Shift Schedule',
            description: 'J. Reynolds assigned shift log showing they were scheduled for field patrol during the reported timeframe.',
            relevance: 'Medium',
            fictional: true
          }
        ]),
        investigation_objectives: JSON.stringify([
          'Determine whether the vehicle was used for personal purposes during shift hours',
          'Verify the operator\u2019s location during the reported timeframe',
          'Assess whether department fuel policies were violated',
          'Determine appropriate outcome based on evidence'
        ]),
        procedural_considerations: JSON.stringify([
          'Operator has the right to respond to allegations before final determination',
          'Fuel misuse violations require documentation per department policy',
          'Progressive discipline applies for first-time minor violations'
        ]),
        correct_findings: JSON.stringify([
          'Vehicle was stationary at a non-department location during shift hours',
          'Fuel purchases were made outside the assigned patrol area',
          'Operator cannot account for time during the reported period',
          'Department vehicle and fuel use policies were likely violated'
        ]),
        evaluation_criteria: JSON.stringify({
          evidenceHandling: { weight: 20, keyItems: ['EV-001', 'EV-002'], description: 'Reviewed fuel log and GPS data' },
          investigativeProcedure: { weight: 20, keyItems: ['interview_witness', 'verify_shift'], description: 'Interviewed witnesses and verified shift assignment' },
          criticalThinking: { weight: 20, keyItems: ['identify_inconsistency'], description: 'Identified discrepancy between claimed duties and observed location' },
          reportQuality: { weight: 20, keyItems: ['clear_report', 'evidence_based'], description: 'Clear report with evidence-supported conclusions' },
          decisionMaking: { weight: 20, keyItems: ['proportionate_outcome'], description: 'Recommended proportionate disciplinary outcome' }
        })
      },
      {
        scenario_id: 'SIM-002',
        title: 'Conflicting Witness Statements in Traffic Incident',
        category: 'Conflicting Witness Statements',
        difficulty: 'Intermediate',
        subject_info: JSON.stringify({
          name: 'M. Torres',
          employee_id: 'SIM-2024-017',
          rank: 'Operator',
          division: 'COD',
          status: 'Active',
          fictional: true
        }),
        initial_complaint: 'Two civilians provided conflicting accounts of a traffic incident involving a Lakeview DOT construction vehicle. One claims the vehicle ran a red light; the other claims the vehicle had the right of way. The operator denies any violation.',
        witness_statements: JSON.stringify([
          {
            id: 'WS-001',
            name: 'Civilian Observer A',
            role: 'Witness',
            statement: 'I saw the DOT truck blow through the red light at Main and 5th. It almost hit my car.',
            reliability: 'Medium'
          },
          {
            id: 'WS-002',
            name: 'Civilian Observer B',
            role: 'Witness',
            statement: 'The truck had the green light. The other car turned in front of it.',
            reliability: 'Medium'
          },
          {
            id: 'WS-003',
            name: 'M. Torres (Operator)',
            role: 'Subject',
            statement: 'I had the green light and was proceeding through the intersection normally. The other vehicle turned left in front of me without yielding.',
            reliability: 'Low'
          }
        ]),
        available_evidence: JSON.stringify([
          {
            id: 'EV-001',
            type: 'Traffic Camera',
            description: 'Intersection camera footage (partial, obscured by vehicle).',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-002',
            type: 'Dash Cam',
            description: 'DOT vehicle dash cam recording (SD card recovered).',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-003',
            type: 'Scene Photos',
            description: 'Photos of vehicle positions and skid marks at the intersection.',
            relevance: 'Medium',
            fictional: true
          }
        ]),
        investigation_objectives: JSON.stringify([
          'Resolve conflicting witness accounts through physical evidence',
          'Determine whether the operator violated traffic laws',
          'Assess credibility of each witness statement',
          'Document findings and recommend outcome'
        ]),
        procedural_considerations: JSON.stringify([
          'Traffic violations require clear evidence before citation',
          'Conflicting statements must be reconciled with physical evidence',
          'Operator statements are considered but not determinative'
        ]),
        correct_findings: JSON.stringify([
          'Dash cam footage shows operator had green light',
          'Civilian Observer A statement contradicted by physical evidence',
          'Civilian Observer B statement consistent with dash cam',
          'No traffic violation by the operator identified'
        ]),
        evaluation_criteria: JSON.stringify({
          evidenceHandling: { weight: 20, keyItems: ['EV-002', 'EV-003'], description: 'Reviewed dash cam and scene photos to resolve conflicts' },
          investigativeProcedure: { weight: 20, keyItems: ['interview_all_witnesses'], description: 'Interviewed all three witnesses including the operator' },
          criticalThinking: { weight: 20, keyItems: ['identify_inconsistency'], description: 'Identified that Observer A contradicted dash cam evidence' },
          reportQuality: { weight: 20, keyItems: ['clear_report', 'evidence_based'], description: 'Clear report explaining how conflicts were resolved' },
          decisionMaking: { weight: 20, keyItems: ['proportionate_outcome'], description: 'Recommended no violation based on evidence' }
        })
      },
      {
        scenario_id: 'SIM-003',
        title: 'Unauthorized Access to Restricted Department Records',
        category: 'Unauthorized Access Allegations',
        difficulty: 'Advanced',
        subject_info: JSON.stringify({
          name: 'S. Chen',
          employee_id: 'SIM-2024-043',
          rank: 'Field Supervisor',
          division: 'HOD',
          status: 'Active',
          fictional: true
        }),
        initial_complaint: 'An audit flagged that employee S. Chen accessed confidential personnel records outside their assigned division and without a documented business need. The access occurred over a 3-week period.',
        witness_statements: JSON.stringify([
          {
            id: 'WS-001',
            name: 'Records Manager',
            role: 'Department',
            statement: 'The system logs show Chen accessed 14 confidential files across three divisions. None of these files were related to Chen\u2019s assigned duties or open cases.',
            reliability: 'High'
          },
          {
            id: 'WS-002',
            name: 'S. Chen (Subject)',
            role: 'Subject',
            statement: 'I was cross-referencing records for a roadwork coordination project. I believed I had authorization as a supervisor.',
            reliability: 'Low'
          }
        ]),
        available_evidence: JSON.stringify([
          {
            id: 'EV-001',
            type: 'Access Logs',
            description: 'System access logs showing 14 file accesses over 21 days, outside assigned division.',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-002',
            type: 'Policy Document',
            description: 'Department records access policy requiring documented business need and division alignment.',
            relevance: 'High',
            fictional: true
          },
          {
            id: 'EV-003',
            type: 'Training Records',
            description: 'Chen completed records handling training 8 months ago.',
            relevance: 'Medium',
            fictional: true
          }
        ]),
        investigation_objectives: JSON.stringify([
          'Determine the scope and duration of unauthorized access',
          'Assess whether a documented business need existed',
          'Evaluate the operator\u2019s claim of supervisory authorization',
          'Determine appropriate disciplinary outcome'
        ]),
        procedural_considerations: JSON.stringify([
          'Unauthorized access to confidential records is a serious policy violation',
          'Supervisory status does not grant blanket access to all records',
          'Training completion does not excuse policy violations'
        ]),
        correct_findings: JSON.stringify([
          '14 confidential files accessed outside assigned division',
          'No documented business need found for the accesses',
          'Claim of roadwork coordination not supported by any case or assignment records',
          'Unauthorized access policy violated'
        ]),
        evaluation_criteria: JSON.stringify({
          evidenceHandling: { weight: 20, keyItems: ['EV-001', 'EV-002'], description: 'Reviewed access logs and records access policy' },
          investigativeProcedure: { weight: 20, keyItems: ['verify_business_need'], description: 'Verified absence of documented business need' },
          criticalThinking: { weight: 20, keyItems: ['evaluate_claim'], description: 'Evaluated and rejected the supervisory authorization claim' },
          reportQuality: { weight: 20, keyItems: ['clear_report', 'evidence_based'], description: 'Clear report with evidence-supported conclusions' },
          decisionMaking: { weight: 20, keyItems: ['proportionate_outcome'], description: 'Recommended proportionate disciplinary outcome' }
        })
      }
    ];

    for (const s of scenarios) {
      insertScenario.run(
        s.scenario_id, s.title, s.category, s.difficulty, s.initial_complaint, s.subject_info,
        s.initial_complaint, s.witness_statements, s.available_evidence,
        s.investigation_objectives, s.procedural_considerations,
        s.correct_findings, s.evaluation_criteria,
        null
      );
    }
  }

  db.prepare(`INSERT OR IGNORE INTO migrations (name) VALUES (?)`).run('002_full_dot_schema_aligned');

  // Phase 4: Personnel Intelligence & Management Tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS oos_personnel_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      category TEXT NOT NULL DEFAULT 'General',
      content TEXT NOT NULL,
      is_private INTEGER DEFAULT 0,
      author_id INTEGER NOT NULL REFERENCES employees(id),
      previous_content TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_oos_personnel_notes_employee ON oos_personnel_notes(employee_id);
    CREATE INDEX IF NOT EXISTS idx_oos_personnel_notes_author ON oos_personnel_notes(author_id);
  `);

  // Phase 5: Ticket System Tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      ticket_id TEXT PRIMARY KEY,
      discord_id TEXT NOT NULL,
      discord_username TEXT NOT NULL,
      subject TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'general',
      priority TEXT NOT NULL DEFAULT 'Normal',
      roblox_user TEXT,
      roblox_id TEXT,
      dot_badge TEXT,
      issue_desc TEXT,
      ai_summary TEXT,
      status TEXT DEFAULT 'open',
      claimed_by TEXT,
      channel_id TEXT,
      message_id TEXT,
      guild_id TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
    CREATE INDEX IF NOT EXISTS idx_tickets_discord_id ON tickets(discord_id);
    CREATE INDEX IF NOT EXISTS idx_tickets_claimed_by ON tickets(claimed_by);
    CREATE INDEX IF NOT EXISTS idx_tickets_type ON tickets(type);
  `);

  // Phase 6: Advanced Ticketing, Voice/TTS, Automation, Bot Control, Tow/Work Logs, Public CMS & Granular Permissions
  addColumnIfMissing(db, 'tickets', 'priority', "TEXT DEFAULT 'Normal'");
  addColumnIfMissing(db, 'tickets', 'ai_summary', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'category', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'triage_reason', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'triage_indicators', "TEXT DEFAULT '[]'");
  addColumnIfMissing(db, 'tickets', 'triage_classified_at', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'triage_human_modified', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'tickets', 'escalated', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'tickets', 'reopened_count', 'INTEGER DEFAULT 0');
  addColumnIfMissing(db, 'tickets', 'first_response_at', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'closed_by', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'close_reason', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'assigned_staff_json', "TEXT DEFAULT '[]'");
  addColumnIfMissing(db, 'tickets', 'last_activity_at', 'TEXT');
  addColumnIfMissing(db, 'tickets', 'stale_notified_at', 'TEXT');

  db.exec(`
    CREATE TABLE IF NOT EXISTS ticket_categories (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      button_id TEXT NOT NULL,
      embed_color TEXT DEFAULT '#1e3a5f',
      default_priority TEXT DEFAULT 'Normal',
      assigned_roles_json TEXT DEFAULT '[]',
      category_channel_id TEXT,
      form_fields_json TEXT DEFAULT '[]',
      restricted_to_oos INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      sort_order INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ticket_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      note_id TEXT UNIQUE NOT NULL,
      ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id),
      author_discord_id TEXT,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      is_internal INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_notes_ticket ON ticket_notes(ticket_id);

    CREATE TABLE IF NOT EXISTS ticket_transcripts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transcript_id TEXT UNIQUE NOT NULL,
      ticket_id TEXT NOT NULL REFERENCES tickets(ticket_id),
      generated_by TEXT,
      format TEXT DEFAULT 'html',
      text_content TEXT NOT NULL,
      html_content TEXT NOT NULL,
      message_count INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ticket_transcripts_ticket ON ticket_transcripts(ticket_id);

    CREATE TABLE IF NOT EXISTS voice_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      announcement_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT DEFAULT 'department',
      priority TEXT DEFAULT 'normal',
      voice_channel_id TEXT,
      guild_id TEXT,
      voice_name TEXT,
      speech_rate INTEGER DEFAULT 0,
      volume INTEGER DEFAULT 100,
      schedule_cron TEXT,
      scheduled_for TEXT,
      status TEXT DEFAULT 'pending',
      enabled INTEGER DEFAULT 1,
      created_by TEXT,
      last_spoken_at TEXT,
      error_message TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS voice_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT UNIQUE NOT NULL,
      guild_id TEXT,
      channel_id TEXT,
      channel_name TEXT,
      text_spoken TEXT NOT NULL,
      provider TEXT,
      priority TEXT DEFAULT 'normal',
      requested_by TEXT,
      status TEXT DEFAULT 'completed',
      error_message TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS automation_jobs (
      job_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      enabled INTEGER DEFAULT 1,
      interval_minutes INTEGER DEFAULT 15,
      destination_channel_id TEXT,
      config_json TEXT DEFAULT '{}',
      last_run_at TEXT,
      last_status TEXT DEFAULT 'idle',
      last_error TEXT,
      next_run_at TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT UNIQUE NOT NULL,
      job_key TEXT NOT NULL REFERENCES automation_jobs(job_key),
      status TEXT NOT NULL,
      summary TEXT,
      error_message TEXT,
      started_at TEXT DEFAULT CURRENT_TIMESTAMP,
      finished_at TEXT
    );

    CREATE TABLE IF NOT EXISTS bot_heartbeat (
      bot_id TEXT PRIMARY KEY,
      bot_tag TEXT,
      status TEXT DEFAULT 'offline',
      uptime_seconds INTEGER DEFAULT 0,
      guild_count INTEGER DEFAULT 0,
      guilds_json TEXT DEFAULT '[]',
      commands_count INTEGER DEFAULT 0,
      registration_mode TEXT,
      voice_state_json TEXT DEFAULT '{}',
      last_heartbeat_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bot_command_configs (
      command_name TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      description TEXT,
      invocation_types TEXT DEFAULT '["slash"]',
      min_role TEXT DEFAULT 'everyone',
      enabled INTEGER DEFAULT 1,
      registered INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bot_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      level TEXT DEFAULT 'info',
      actor_discord_id TEXT,
      guild_id TEXT,
      message TEXT NOT NULL,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_bot_logs_cat ON bot_logs(category, created_at);

    CREATE TABLE IF NOT EXISTS tow_work_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      log_id TEXT UNIQUE NOT NULL,
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      log_type TEXT NOT NULL DEFAULT 'Tow Log',
      vehicle_unit TEXT,
      location TEXT NOT NULL,
      client_or_plate TEXT,
      summary TEXT NOT NULL,
      notes TEXT,
      status TEXT DEFAULT 'Completed',
      logged_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_tow_work_logs_emp ON tow_work_logs(employee_id);

    CREATE TABLE IF NOT EXISTS leadership_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      position TEXT NOT NULL,
      division_code TEXT,
      tier TEXT DEFAULT 'Executive',
      discord_handle TEXT,
      avatar_url TEXT,
      bio TEXT,
      sort_order INTEGER DEFAULT 0,
      is_published INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS faq_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      faq_id TEXT UNIQUE NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      category TEXT DEFAULT 'General',
      sort_order INTEGER DEFAULT 0,
      is_published INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS public_resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'Handbook',
      description TEXT,
      content TEXT,
      external_url TEXT,
      is_published INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS permission_definitions (
      perm_key TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permission_grants (
      role_name TEXT NOT NULL,
      perm_key TEXT NOT NULL REFERENCES permission_definitions(perm_key),
      granted INTEGER DEFAULT 1,
      PRIMARY KEY (role_name, perm_key)
    );

    CREATE TABLE IF NOT EXISTS user_permission_grants (
      employee_id INTEGER NOT NULL REFERENCES employees(id),
      perm_key TEXT NOT NULL REFERENCES permission_definitions(perm_key),
      granted INTEGER DEFAULT 1,
      PRIMARY KEY (employee_id, perm_key)
    );

    CREATE TABLE IF NOT EXISTS ai_knowledge (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      knowledge_text TEXT NOT NULL,
      added_by TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // AI knowledge: ensure table exists on pre-existing databases
  addColumnIfMissing(db, 'ai_knowledge', 'knowledge_text', 'TEXT NOT NULL');
  addColumnIfMissing(db, 'ai_knowledge', 'added_by', 'TEXT');
  addColumnIfMissing(db, 'ai_knowledge', 'created_at', 'TEXT DEFAULT CURRENT_TIMESTAMP');

  db.prepare(`INSERT OR IGNORE INTO migrations (name) VALUES (?)`).run('006_voice_tickets_automation_cms_perms');
}

module.exports = { runMigrations };
