const axios = require('axios');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const API_URL = process.env.API_URL || 'http://localhost:3001';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY;

function apiFor(actorDiscordId = null) {
  if (!INTERNAL_KEY) {
    throw new Error('INTERNAL_API_KEY must be configured in bot/.env for backend communication.');
  }

  const headers = {
    'x-internal-key': INTERNAL_KEY
  };
  if (actorDiscordId) {
    headers['x-actor-discord-id'] = String(actorDiscordId);
  }
  return axios.create({
    baseURL: API_URL,
    headers,
    timeout: 10000
  });
}

module.exports = { API_URL, INTERNAL_KEY, apiFor };
