// ═══════════════════════════════════════════════
// LAKEVIEW DOT - DATABASE SETUP
// ═══════════════════════════════════════════════

const Database = require('better-sqlite3');
const path = require('path');
require('dotenv').config();

const DB_PATH = process.env.DATABASE_PATH || './database.sqlite';
const db = new Database(path.resolve(DB_PATH));

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// ═══════════════════════════════════════════════
// CREATE ALL TABLES
// ═══════════════════════════════════════════════

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discord_id TEXT UNIQUE NOT NULL,
    discord_username TEXT,
    discord_avatar TEXT,
    email TEXT,
    password_hash TEXT,
    is_admin INTEGER DEFAULT 0,
    last_login TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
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
    rank TEXT NOT NULL DEFAULT 'Junior Operator',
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
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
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

  CREATE TABLE IF NOT EXISTS employee_divisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    old_division TEXT,
    new_division TEXT NOT NULL,
    changed_by INTEGER REFERENCES employees(id),
    reason TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS attendance_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    clock_in TEXT NOT NULL,
    clock_out TEXT,
    duration_minutes INTEGER,
    source TEXT DEFAULT 'discord',
    clock_in_ip TEXT,
    notes TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS attendance_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES attendance_sessions(id),
    original_value TEXT,
    corrected_value TEXT,
    reason TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES employees(id),
    approved_by INTEGER REFERENCES employees(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id TEXT UNIQUE NOT NULL,
    discord_id TEXT NOT NULL,
    discord_username TEXT NOT NULL,
    type TEXT NOT NULL,
    answers TEXT NOT NULL,
    status TEXT DEFAULT 'Submitted',
    reviewer_id INTEGER REFERENCES employees(id),
    review_notes TEXT,
    interview_date TEXT,
    submitted_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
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
    assigned_to INTEGER NOT NULL REFERENCES employees(id),
    assigned_by INTEGER NOT NULL REFERENCES employees(id),
    due_date TEXT,
    status TEXT DEFAULT 'Assigned',
    priority TEXT DEFAULT 'Normal',
    completed_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    author_id INTEGER REFERENCES employees(id),
    is_public INTEGER DEFAULT 1,
    is_pinned INTEGER DEFAULT 0,
    discord_message_id TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id),
    employee_id INTEGER REFERENCES employees(id),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info',
    is_read INTEGER DEFAULT 0,
    link TEXT,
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
    personnel INTEGER,
    safety_info TEXT,
    status TEXT DEFAULT 'Submitted',
    reviewed_by INTEGER REFERENCES employees(id),
    review_notes TEXT,
    approved_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_id TEXT UNIQUE NOT NULL,
    complainant_discord_id TEXT,
    complainant_name TEXT,
    subject_employee_id INTEGER REFERENCES employees(id),
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    evidence TEXT,
    status TEXT DEFAULT 'Submitted',
    assigned_to INTEGER REFERENCES employees(id),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS oos_cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id TEXT UNIQUE NOT NULL,
    complaint_id INTEGER REFERENCES complaints(id),
    title TEXT NOT NULL,
    subject_employee_id INTEGER REFERENCES employees(id),
    assigned_agent_id INTEGER REFERENCES employees(id),
    lead_agent_id INTEGER REFERENCES employees(id),
    status TEXT DEFAULT 'Awaiting Review',
    summary TEXT,
    findings TEXT,
    closed_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS oos_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    case_id INTEGER NOT NULL REFERENCES oos_cases(id),
    evidence_type TEXT NOT NULL,
    description TEXT NOT NULL,
    url TEXT,
    content TEXT,
    added_by INTEGER NOT NULL REFERENCES employees(id),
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
    status TEXT DEFAULT 'Proposed',
    proposed_by INTEGER NOT NULL REFERENCES employees(id),
    secondary_reviewer_id INTEGER REFERENCES employees(id),
    secondary_approved INTEGER DEFAULT 0,
    secondary_approved_at TEXT,
    secondary_notes TEXT,
    lead_agent_id INTEGER REFERENCES employees(id),
    lead_approved INTEGER DEFAULT 0,
    lead_approved_at TEXT,
    lead_notes TEXT,
    is_severe INTEGER DEFAULT 0,
    finalized_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS fto_trainees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    fto_id INTEGER REFERENCES employees(id),
    start_date TEXT DEFAULT CURRENT_TIMESTAMP,
    status TEXT DEFAULT 'In Training',
    current_stage INTEGER DEFAULT 1,
    total_stages INTEGER DEFAULT 5,
    notes TEXT,
    completed_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS fto_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trainee_id INTEGER NOT NULL REFERENCES fto_trainees(id),
    fto_id INTEGER NOT NULL REFERENCES employees(id),
    session_type TEXT NOT NULL,
    session_date TEXT DEFAULT CURRENT_TIMESTAMP,
    duration_minutes INTEGER,
    score INTEGER,
    passed INTEGER,
    feedback TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS certifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    certification_name TEXT NOT NULL,
    issued_by INTEGER REFERENCES employees(id),
    issued_at TEXT DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT,
    notes TEXT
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

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT UNIQUE NOT NULL,
    action_type TEXT NOT NULL,
    actor_id INTEGER REFERENCES employees(id),
    actor_discord_id TEXT,
    target_employee_id INTEGER REFERENCES employees(id),
    previous_value TEXT,
    new_value TEXT,
    reason TEXT,
    source TEXT DEFAULT 'website',
    related_record_id TEXT,
    metadata TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT,
    updated_by INTEGER REFERENCES employees(id),
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS discord_role_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    role_id TEXT NOT NULL,
    description TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS discord_channel_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    channel_id TEXT NOT NULL,
    description TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS pending_sync_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 5,
    last_error TEXT,
    status TEXT DEFAULT 'Pending',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    next_retry_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS role_counts (
    role_name TEXT PRIMARY KEY,
    count INTEGER DEFAULT 0,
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

  CREATE INDEX IF NOT EXISTS idx_employees_discord ON employees(discord_id);
  CREATE INDEX IF NOT EXISTS idx_employees_status ON employees(status);
  CREATE INDEX IF NOT EXISTS idx_attendance_employee ON attendance_sessions(employee_id);
  CREATE INDEX IF NOT EXISTS idx_attendance_active ON attendance_sessions(is_active);
  CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_logs(actor_id);
  CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
  CREATE INDEX IF NOT EXISTS idx_notifications_employee ON notifications(employee_id);
  CREATE INDEX IF NOT EXISTS idx_shifts_discord ON shifts(discord_id);
`);

const defaultSettings = [
  ['department_name', 'Lakeview City Department of Transportation', 'Department name'],
  ['clock_in_min_rank', 'Junior Operator', 'Minimum rank to clock in'],
  ['clock_in_allow_trainees', 'false', 'Allow trainees to clock in'],
  ['clock_in_allow_loa', 'false', 'Allow LOA employees to clock in'],
  ['require_secondary_review', 'true', 'Require secondary review for discipline'],
  ['require_lead_approval_severe', 'true', 'Require Lead Agent approval for severe punishments'],
  ['employee_id_prefix', 'LVDOT', 'Employee ID prefix'],
  ['callsign_prefix', 'LV', 'Callsign prefix'],
];

const insertSetting = db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, description) VALUES (?, ?, ?)`);
for (const [key, value, desc] of defaultSettings) {
  insertSetting.run(key, value, desc);
}

const defaultRoles = [
  ['Junior Operator', process.env.ROLE_JUNIOR_OPERATOR || '1481850852145758382'],
  ['Operator', process.env.ROLE_OPERATOR || '1481850725712527501'],
  ['Senior Operator', process.env.ROLE_SENIOR_OPERATOR || '1481850605751369728'],
  ['Specialist', process.env.ROLE_SPECIALIST || '1481850400146460814'],
  ['Crew', process.env.ROLE_CREW || '1481850246916083772'],
  ['Field', process.env.ROLE_FIELD || '1481850116817289216'],
  ['Management', process.env.ROLE_MANAGEMENT || '1532925152206000279'],
  ['Executive', process.env.ROLE_EXECUTIVE || '1484290934383448146'],
  ['On Duty', process.env.ROLE_ON_DUTY || '1492308716689686698'],
  ['Probationary', process.env.ROLE_PROBATIONARY || '1479193210113888307'],
  ['LOA', process.env.ROLE_LOA || '570254808804753429'],
];

const insertRole = db.prepare(`INSERT OR IGNORE INTO discord_role_mappings (name, role_id) VALUES (?, ?)`);
for (const [name, roleId] of defaultRoles) {
  insertRole.run(name, roleId);
}

console.log('✅ Database initialized successfully');
console.log(`📁 Location: ${path.resolve(DB_PATH)}`);

module.exports = db;