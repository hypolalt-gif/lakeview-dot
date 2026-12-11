const axios = require('axios');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const API_URL = process.env.API_URL || process.env.BOT_API_URL || 'http://localhost:3001';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY;
const BOT_API_SECRET = process.env.BOT_API_SECRET;

function isConfiguredInternalApiKey(key = INTERNAL_KEY || BOT_API_SECRET) {
  if (typeof key !== 'string') return false;
  const value = key.trim();
  return value.length >= 32 && !/^(CHANGE_ME|REPLACE_ME|YOUR_)/i.test(value);
}

function internalApiKeyMatches(provided, expected = INTERNAL_KEY) {
  if (!isConfiguredInternalApiKey(expected) || typeof provided !== 'string') return false;
  const expectedBuffer = Buffer.from(expected.trim(), 'utf8');
  const providedBuffer = Buffer.from(provided.trim(), 'utf8');
  return expectedBuffer.length === providedBuffer.length &&
    require('crypto').timingSafeEqual(expectedBuffer, providedBuffer);
}

function apiFor(actorDiscordId = null) {
  const activeKey = isConfiguredInternalApiKey(INTERNAL_KEY) ? INTERNAL_KEY : null;
  const activeSecret = isConfiguredInternalApiKey(BOT_API_SECRET) ? BOT_API_SECRET : null;

  if (!activeKey && !activeSecret) {
    throw new Error('A strong BOT_API_SECRET or INTERNAL_API_KEY (32+ chars) must be configured in bot/.env and backend/.env.');
  }

  const headers = {};
  if (activeKey) headers['x-internal-key'] = activeKey;
  if (activeSecret) headers.Authorization = `Bearer ${activeSecret}`;
  if (actorDiscordId) {
    headers['x-actor-discord-id'] = String(actorDiscordId);
  }
  return axios.create({
    baseURL: API_URL,
    headers,
    timeout: 10000
  });
}

module.exports = {
  API_URL,
  INTERNAL_KEY,
  BOT_API_SECRET,
  apiFor,
  isConfiguredInternalApiKey,
  internalApiKeyMatches
};
