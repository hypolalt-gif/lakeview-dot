# LKDOT Discord bot

Run `start.bat` from the repository root to launch the local backend, Discord bot, and website in separate black terminal windows, then open the local website in your browser. Keep those windows open; close each one to stop only its service. The launcher checks required dependencies and default ports and does not kill unrelated Node processes.

The root launcher is for local development. Render and Vercel run independently; do not launch a second bot locally if the same Discord bot is already running on Render.

If running the bot separately, use `npm start` from this folder. `bot/.env` must include the bot's normal Discord/API settings, the same strong `INTERNAL_API_KEY` configured in `backend/.env`, plus these IDs for the automatic prefix commands:

- `CHANNEL_DIVISIONAL_INFORMATION`
- `CHANNEL_APPLY_HERE`
- `CHANNEL_CADET_NOTICES`
- `CHANNEL_ROBLOX_GROUP`
- `CHANNEL_PROBATIONARY_REQUEST`
- `ROLE_MANAGEMENT`
- `ROLE_EXECUTIVE`

The channel and role IDs must be configured from the Discord server; the bot does not guess IDs. `.divisions` is available to all members. `.infotraining` responds only to Management and Executive role holders.

Run `npm test` to test the automatic command behavior.
