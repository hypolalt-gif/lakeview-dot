const Database = require('better-sqlite3');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const { runMigrations } = require('./db/migrations');
const { seedDefaults } = require('./db/seed');

const rawDbPath = process.env.DATABASE_PATH || './database.sqlite';
const DB_PATH = path.isAbsolute(rawDbPath) ? rawDbPath : path.resolve(__dirname, rawDbPath);

const db = new Database(DB_PATH);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

runMigrations(db);
seedDefaults(db);

db.getDbPath = () => DB_PATH;
db.isTurso = false;

console.log(`✅ Database initialized successfully (${DB_PATH})`);
module.exports = db;
