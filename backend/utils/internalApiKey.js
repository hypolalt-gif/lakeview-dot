const crypto = require('crypto');

function isConfiguredInternalApiKey(key) {
  if (typeof key !== 'string') return false;
  const value = key.trim();
  return value.length >= 32 && !/^(CHANGE_ME|REPLACE_ME|YOUR_)/i.test(value);
}

function internalApiKeyMatches(provided, expected) {
  if (!isConfiguredInternalApiKey(expected) || typeof provided !== 'string') return false;
  const expectedBuffer = Buffer.from(expected.trim(), 'utf8');
  const providedBuffer = Buffer.from(provided.trim(), 'utf8');
  return expectedBuffer.length === providedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

module.exports = {
  isConfiguredInternalApiKey,
  internalApiKeyMatches
};
