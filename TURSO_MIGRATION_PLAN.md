# PERSISTENCE MIGRATION PLAN — Render Ephemeral SQLite

## Problem
Render's free tier filesystem is ephemeral. SQLite stored at `./database.sqlite` is wiped on every restart/redeploy, including all user data, evidence uploads, transcripts, and Director Vault settings.

## Solution: Turso/libSQL (Free Tier)

Turso is a distributed SQLite-compatible database with a free tier that includes persistent storage. It keeps the same SQLite data model, so migrations and schema remain compatible.

## Migration Steps

### 1. Install Turso Client
```bash
cd backend
npm install @libsql/client
```

### 2. Add Environment Variables
Set these on Render (and in local `.env` for testing):
```
TURSO_DATABASE_URL=libsql://your-database.turso.io
TURSO_AUTH_TOKEN=your-turso-auth-token
```

### 3. Database Abstraction Layer
Create `backend/database-turso.js` that exports the same interface as `database.js` but uses `@libsql/client` (async). The existing `database.js` (better-sqlite3, sync) remains for local development.

In `server.js`, conditionally load:
```js
if (process.env.TURSO_DATABASE_URL) {
  module.exports = require('./database-turso');
} else {
  module.exports = require('./database');
}
```

### 4. Async Route Migration (Largest Task)
All route handlers currently use synchronous `db.prepare(sql).run(params)`. These must become `await db.prepare(sql).run(params)`.

Files to update (estimated):
- `backend/routes/*.js` — 30+ files, ~500+ db calls
- `backend/utils/*.js` — audit, security, employeeVisibility
- `backend/services/*.js` — realtime, sync

### 5. Data Migration
Export existing SQLite data:
```bash
sqlite3 database.sqlite .dump > backup.sql
```
Import into Turso via the Turso CLI or libsql client.

### 6. File Storage (Evidence, Attachments, Transcripts)
Render's filesystem is also ephemeral for uploads. Use:
- **Cloudflare R2** (free tier: 10 GB storage) — S3-compatible
- **Or**: Base64-encode small files and store in Turso (not recommended for large files)

Add `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` env vars.

### 7. Testing
- Export local SQLite data → import into Turso test instance
- Run full backend test suite (164 tests) against Turso
- Verify all API endpoints work with async db calls
- Verify Director Vault encryption works with Turso
- Verify file uploads work with R2

## Estimated Effort
- Database abstraction: 2-4 hours
- Route migration: 20-40 hours (500+ sync→async conversions)
- File storage migration: 4-8 hours
- Testing: 8-16 hours
- **Total: 40-70 hours**

## Current Status
Local development works perfectly with SQLite (all 164 backend tests pass, 42 bot tests pass, frontend build passes). Persistence fix is required only for Render production deploys.
