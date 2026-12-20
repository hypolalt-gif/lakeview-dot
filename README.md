# Lakeview DOT Management Ecosystem

Lakeview DOT is a free, self-hostable roleplay department portal with a shared
SQLite database, Express API, React website, and Discord.js bot.

## Requirements

- Windows 10/11
- Node.js 20 or newer
- A Discord application and bot
- Discord guild IDs, role IDs, and channel IDs for the features you enable

## Quick Start

1. Install dependencies:

   ```powershell
   npm install --prefix backend
   npm install --prefix bot
   npm install --prefix frontend
   ```

2. Copy the environment templates and fill in real credentials:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   Copy-Item bot\.env.example bot\.env
   Copy-Item frontend\.env.example frontend\.env
   ```

3. Generate strong values for `JWT_SECRET`, `SESSION_SECRET`, and
   `INTERNAL_API_KEY` in `backend/.env`. Use the same `INTERNAL_API_KEY` in
   `backend/.env` and `bot/.env`.

4. Generate `INITIAL_DIRECTOR_SETUP_KEY` with a secure random generator and
   keep it private. For example:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

   Set it only in the backend environment, then enter it once in the website's
   first-Director setup form. The endpoint refuses setup if this key is absent
   or incorrect, and setup closes after the first Director account is created.

5. Register the Discord OAuth2 redirect in the Discord Developer Portal. It
   must exactly match `DISCORD_REDIRECT_URI` and
   `VITE_DISCORD_REDIRECT_URI`.

6. Start everything:

   ```powershell
   .\start.bat
   ```

Local URLs:

- Website: http://localhost:5173
- Backend and WebSocket: http://localhost:3001
- Bot sync API: http://localhost:3002

## How to Start and Use (Simple Steps)

1. **Start everything:** Run `.\start.bat`
2. **Open the website:** Go to http://localhost:5173
3. **Start the bot:** The bot runs with start.bat too
4. **Open a ticket in Discord:** Type `.panel ticket` in a Discord channel
5. **Click a button:** Pick "General Support" or "Management"
6. **Fill the form:** Type your Roblox name, Roblox ID, DOT badge, and your issue
7. **A private channel opens:** Staff can see it and help you
8. **Staff claim or close:** Buttons on the ticket card let staff claim or close it

### Bot Text Commands

- `.panel ticket` — Open the support ticket panel
- `.welcome on` / `.welcome off` — Turn welcome messages on or off
- `.leave` — Leave the voice channel

### Slash Commands

Use `/` in Discord for: ping, login, profile, hours, clockin, clockout, status, assignments, training, announcements, loa, complaint, roadwork, and more.

## Discord Configuration Checklist

The administrator must supply real IDs from the target Discord servers; never
copy IDs from another server. In Discord Desktop, enable **User Settings →
Advanced → Developer Mode**. Then right-click a server icon, channel, or role
and choose **Copy Server ID**, **Copy Channel ID**, or **Copy Role ID**. To copy
a role ID, open **Server Settings → Roles** and use the role's context menu.

Configure these values in both the backend and bot environments where listed:

- Main DOT guild: `DISCORD_GUILD_ID`
- Rank roles: `ROLE_PROBATIONARY`, `ROLE_JUNIOR_OPERATOR`, `ROLE_OPERATOR`,
  `ROLE_SENIOR_OPERATOR`, `ROLE_SPECIALIST`, `ROLE_CREW`, `ROLE_FIELD`,
  `ROLE_MANAGEMENT`, `ROLE_EXECUTIVE`
- Duty and leave roles: `ROLE_ON_DUTY`, `ROLE_LOA`
- Division roles when used: `ROLE_HOD`, `ROLE_FTO`, `ROLE_COD`, `ROLE_DCC`,
  `ROLE_CCD`
- OOS server: `OOS_GUILD_ID`, `OOS_ROLE_ID`, `OOS_FORUM_CHANNEL_ID`,
  `OOS_LOG_CHANNEL_ID`
- Main-guild notification channels: `CHANNEL_ANNOUNCEMENTS`, `CHANNEL_LOA`,
  `CHANNEL_ROADWORK`, `CHANNEL_APPLICATIONS`, `CHANNEL_CLOCK_LOGS`,
  `CHANNEL_MANAGEMENT`, `CHANNEL_FTO_LOGS`, `CHANNEL_AUDIT`
- Optional recruitment/info channels: `CHANNEL_DIVISIONAL_INFORMATION`,
  `CHANNEL_APPLY_HERE`, `CHANNEL_CADET_NOTICES`, `CHANNEL_ROBLOX_GROUP`,
  `CHANNEL_PROBATIONARY_REQUEST`

Blank division or notification mappings are skipped. The bot's `.divisions`
and `.infotraining` text commands can resolve a unique exact channel name for
their optional recruitment channels. Other integrations use the configured
mapping IDs. Existing database mappings are retained; startup fills only
previously blank mappings from environment variables.

Enable the **Server Members Intent** and **Message Content Intent** under
**Discord Developer Portal → Application → Bot → Privileged Gateway Intents**.
The bot also needs permission to view/send messages and embeds in configured
channels, use application commands, and manage its assigned roles. Place the
bot's highest managed role above every role it must add/remove.

## OAuth and Deployment Configuration

The current public website is `https://lakeview-dot-sage.vercel.app/`. For
Discord OAuth, register that exact URL (including trailing slash) in **Discord
Developer Portal → Application → OAuth2 → Redirects**. If the site moves to a
custom domain, update the Discord redirect and all matching deployment values
together.

Set backend environment variables privately in the backend host:

- `DISCORD_CLIENT_ID`: the Discord application ID
- `DISCORD_CLIENT_SECRET`: the application's OAuth2 client secret; never put
  this in Vercel or a `VITE_*` variable
- `DISCORD_REDIRECT_URI=https://lakeview-dot-sage.vercel.app/`
- `FRONTEND_URL=https://lakeview-dot-sage.vercel.app`
- `CORS_ORIGIN=https://lakeview-dot-sage.vercel.app`
- `NODE_ENV=production`
- `BOT_API_URL=http://127.0.0.1:3002` when backend and bot run on one host
- `DATABASE_PATH`: an absolute path on persistent storage
- `INTERNAL_API_KEY`: a strong random value, identical in backend and bot
- `VAULT_ENCRYPTION_KEY`: 64-hex-char AES-256-GCM key for Director Vault encryption
- `DIRECTOR_FIRST_PASSWORD`: strong one-time password for first Director setup
- `BOT_SERVICE_KEY`: strong shared key for bot→backend vault service calls

Set these Vercel project environment variables, then redeploy the frontend:

- `VITE_API_BASE_URL`: the backend's public HTTPS URL (not localhost)
- `VITE_DISCORD_CLIENT_ID`: the Discord application ID
- `VITE_DISCORD_REDIRECT_URI=https://lakeview-dot-sage.vercel.app/`
- `VITE_DISCORD_INVITE_LINK`: the public DOT invite URL

Set the bot's `API_URL` to `http://127.0.0.1:3001` when it runs on the same
machine as the backend. `BOT_PORT` is the bot sync API's listener port (default
3002); it is distinct from the backend's `PORT`.

The backend OAuth callback exchanges the authorization code server-side and
matches an existing employee by exact Discord user ID. Browser OAuth also
requires the one-time `state` check. The application uses stateless seven-day
JWTs stored in browser local storage; logout removes the local token. Configure
the production client secret only in the backend host's secret environment.

### Free persistent hosting

Render's Free web services use ephemeral filesystems, cannot attach persistent
disks, and spin down when idle. Its Free Postgres database expires after 30
days. Therefore those free Render options are not suitable for permanent
SQLite-backed employee records.

For a no-paid-service deployment, run the backend, SQLite database, and bot on
one always-on machine with a durable local disk, and keep the Vercel frontend
pointed at a stable public HTTPS backend URL. The public website cannot reach a
private `localhost` backend. Provide a secure public HTTPS route to that
machine before changing the Vercel API URL or testing live authentication.
Back up the SQLite database regularly and keep copies on a separate device.

Do not commit `.env` files or database files. The `.gitignore` already excludes
them.

## AI Ticket Triage

The bot auto-triages support tickets opened through Discord using a configured
AI endpoint. Features:

- `AI_API_URL` — AI chat-completions endpoint (default `http://localhost:11434/v1/chat/completions`)
- `AI_API_KEY` — API key for the AI endpoint (optional when running local models)
- `AI_MODEL` — model name (default `lkd-ai`)
- `TICKET_LOG_CHANNEL_ID` — channel where closed-ticket transcripts are posted
- `MANAGEMENT_ALERTS_CHANNEL_ID` — channel for management-urgent ticket alerts
- `AI_LOG_CHANNEL_ID` — channel for AI processing logs
- `AI_KNOWLEDGE_CHANNEL_ID` — Discord channel synced into the `ai_knowledge` table

Bot AI commands:

- `.aiteach <topic> <content>` — add a knowledge entry (Management+)
- `.aiteach list` — list knowledge entries
- `.aiteach remove <id>` — remove a knowledge entry (Management+)
- `.ai assist <ticket-channel>` — copilot summary for a ticket (Management/Supervisory/Executive)

AI responses are server-side only; API keys never reach the browser.

Backend AI knowledge routes:

- `GET /api/ai/knowledge` — list knowledge entries
- `POST /api/ai/knowledge` — create an entry (Management+)
- `DELETE /api/ai/knowledge/:id` — delete an entry (Management only, audit logged)

Tickets carry `category` and `priority` fields. Category is auto-detected by AI
analysis; priority defaults to Normal and escalates to High/Urgent for
management tickets with urgent keywords.

Backend tests, bot tests, and frontend build:

```powershell
npm test --prefix backend
npm test --prefix bot
npm run build --prefix frontend
npm run lint --prefix frontend
```

The backend and bot suites use isolated test databases and do not use the live
database.

## Database Backup

Stop the backend before restoring a database. Create a backup while the backend
is running or stopped:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup-database.ps1
```

Backups are written to `backups\lakdot-YYYYMMDD-HHMMSS.sqlite`.

To restore:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\restore-database.ps1 -BackupFile ".\backups\lakdot-YYYYMMDD-HHMMSS.sqlite"
```

The restore script refuses to replace an existing database unless `-Confirm`
is explicitly supplied.

### Downloading a production backup

For the deployed Render API, sign in to the Vercel website with a Director
account, open **Executive Command → System Configuration**, and select
**Download SQLite Backup**. The website sends its authenticated bearer token
to the Director-protected backup endpoint; opening the Render backup URL
directly is unauthenticated and should return HTTP 401.

In the Render service environment, set `CORS_ORIGIN` to the exact website
origin, without a trailing slash:

```text
https://lakeview-dot-sage.vercel.app
```

Do not use a wildcard origin. After saving the Render environment change and
waiting for the service to restart, reload the website and sign in again if
needed. A 401 means the website session is missing or expired; a 403 means the
signed-in account does not have Director authorization. Keep the downloaded
database file private.

## Troubleshooting

- `Configuration error: set the same strong INTERNAL_API_KEY` — make the values
  identical and at least 32 characters.
- Discord OAuth callback mismatch — compare `DISCORD_REDIRECT_URI`,
  `VITE_DISCORD_REDIRECT_URI`, and the Developer Portal redirect URL exactly.
- First Director setup returns 503 — set a private random
  `INITIAL_DIRECTOR_SETUP_KEY` in the backend environment and provide it only
  to the trusted Director during initial account creation.
- The bot cannot reach the backend — verify `API_URL` and
  `INTERNAL_API_KEY`.
- A Discord role or channel is not found — verify the live snowflake ID and
  bot permissions.
- Database is locked — stop duplicate backend/bot instances and run only one
  backend process against the SQLite file.
  Current production website: https://lakeview-dot.netlify.app/
