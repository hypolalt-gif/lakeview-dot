const Database = require('better-sqlite3');
const path = require('path');
require('dotenv').config();

const DB_PATH = process.env.DATABASE_PATH || './database.sqlite';
const db = new Database(path.resolve(DB_PATH));

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discord_id TEXT UNIQUE NOT NULL,
    discord_username TEXT,
    discord_avatar TEXT,
    email TEXT,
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
    display_name TEXT NOT NULL,
    callsign TEXT,
    rank TEXT NOT NULL DEFAULT 'Junior Operator',
    division TEXT DEFAULT 'HOD',
    join_date TEXT DEFAULT CURRENT_TIMESTAMP,
    status TEXT DEFAULT 'Active',
    supervisor_id INTEGER REFERENCES employees(id),
    total_hours REAL DEFAULT 0,
    weekly_hours REAL DEFAULT 0,
    monthly_hours REAL DEFAULT 0,
    is_on_duty INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS loa_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT UNIQUE NOT NULL,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    reason TEXT NOT NULL,
    start_date TEXT NOT NULL,
    expected_return TEXT NOT NULL,
    status TEXT DEFAULT 'Pending',
    reviewed_by INTEGER REFERENCES employees(id),
    review_notes TEXT,
    approved_at TEXT,
    actual_return TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS attendance_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    clock_in TEXT NOT NULL,
    clock_out TEXT,
    duration_minutes INTEGER,
    source TEXT DEFAULT 'discord',
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    author_id INTEGER REFERENCES employees(id),
    is_public INTEGER DEFAULT 1,
    discord_message_id TEXT,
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
    status TEXT DEFAULT 'Submitted',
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
    status TEXT DEFAULT 'Submitted',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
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
    actor_discord_id TEXT,
    target_discord_id TEXT,
    details TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

console.log('✅ Database initialized successfully');
module.exports = db;