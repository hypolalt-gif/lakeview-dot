# LKDOT Discord bot

Run `start.bat` from the repository root to restart the local backend, Discord bot, and website in separate black terminal windows, then open both the local site and https://lakeview-dot-sage.vercel.app/. It only stops Node listeners on the three LKDOT default ports after confirming their scripts; unrelated Node processes are left alone.

The root launcher is for local development. Set the Windows environment variable `MAIN_WEBSITE_URL` to change the production URL it opens. Render and Vercel run independently; do not launch a second bot locally if the same Discord bot is already running on Render.

If running the bot separately, use `npm start` from this folder. `bot/.env` must include the bot's normal Discord/API settings, the same strong `INTERNAL_API_KEY` configured in `backend/.env`, and the Management/Executive role IDs. Recruitment channel IDs are optional when the matching text channels exist in the bot's guild:

- `CHANNEL_DIVISIONAL_INFORMATION`
- `CHANNEL_APPLY_HERE`
- `CHANNEL_CADET_NOTICES`
- `CHANNEL_ROBLOX_GROUP`
- `CHANNEL_PROBATIONARY_REQUEST`
- `ROLE_MANAGEMENT`
- `ROLE_EXECUTIVE`

When a channel ID isn't configured, the bot resolves the actual ID by matching the channel's exact name in Discord; it never fabricates an ID. `.divisions` is available to all members. `.infotraining` responds only to Management and Executive role holders.

Run `npm test` to test the automatic command behavior.
