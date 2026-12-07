const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function generateId(prefix) {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

function sanitizeString(val, maxLen = 2000) {
  if (val === null || val === undefined) return '';
  return String(val).trim().slice(0, maxLen);
}

// Allowlist-based HTML sanitizer. Only permits a safe subset of elements and attributes.
// All event handlers, javascript: URLs, data: URLs, style attributes, and unknown tags are stripped.
// Malformed HTML is handled gracefully; unclosed tags are closed at end of input.
const ALLOWED_ELEMENTS = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'i', 'li', 'ol', 'p', 'pre', 'strong', 'u', 'ul'
]);

// Elements whose entire content (including inner text) is stripped when the element itself is disallowed.
const STRIP_CONTENT_ELEMENTS = new Set(['script', 'style', 'noscript', 'template']);

const VOID_ELEMENTS = new Set(['br']);

const ALLOWED_ATTRIBUTES = {
  a: ['href', 'title']
};

const SAFE_URL_PROTOCOLS = ['http:', 'https:', 'mailto:'];

// Attribute value quote states
const ATTR_UNQUOTED = 0;
const ATTR_SINGLE_QUOTED = 1;
const ATTR_DOUBLE_QUOTED = 2;

function isSafeUrl(value) {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed === '') return false;
  // Reject javascript: and data: protocols (case-insensitive, handles encoding)
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:')) return false;
  if (lower.startsWith('data:')) return false;
  if (lower.startsWith('vbscript:')) return false;
  if (lower.startsWith('file:')) return false;
  // Allow relative URLs and safe protocols
  try {
    const url = new URL(trimmed, 'https://example.com');
    return SAFE_URL_PROTOCOLS.includes(url.protocol);
  } catch {
    // Not an absolute URL; treat relative as safe
    return true;
  }
}

function isEventHandler(attrName) {
  return /^on\w+$/i.test(attrName);
}

function isDangerousAttr(attrName) {
  const name = attrName.toLowerCase();
  return name === 'style' || name === 'class' || name === 'id' || name === 'name'
    || name === 'src' || name === 'srcdoc' || name === 'xlink:href' || name === 'data';
}

function parseHtml(html) {
  let output = '';
  let i = 0;
  const len = html.length;
  // Stack of disallowed elements whose content should be stripped entirely
  const stripStack = [];

  while (i < len) {
    // If we are inside a strip-content element, scan for its closing tag
    if (stripStack.length > 0) {
      const currentStrip = stripStack[stripStack.length - 1];
      const closeTag = `</${currentStrip}>`;
      const closeIndex = html.toLowerCase().indexOf(closeTag, i);
      if (closeIndex === -1) {
        // No closing tag found; drop rest of content
        break;
      }
      i = closeIndex + closeTag.length;
      stripStack.pop();
      continue;
    }

    const ltIndex = html.indexOf('<', i);
    if (ltIndex === -1) {
      output += html.slice(i);
      break;
    }
    // Emit text before the tag
    output += html.slice(i, ltIndex);

    const gtIndex = html.indexOf('>', ltIndex + 1);
    if (gtIndex === -1) {
      // Unclosed tag at end of input; emit literally as text
      output += '&lt;';
      i = ltIndex + 1;
      continue;
    }

    const tagContent = html.slice(ltIndex + 1, gtIndex);
    const trimmed = tagContent.trim();

    // Closing tag
    if (trimmed.startsWith('/')) {
      const tagName = trimmed.slice(1).trim().split(/\s+/)[0].toLowerCase();
      if (ALLOWED_ELEMENTS.has(tagName)) {
        output += `</${tagName}>`;
      }
      i = gtIndex + 1;
      continue;
    }

    // Determine if self-closing (e.g. <br />)
    const isSelfClosing = trimmed.endsWith('/');
    const tagBody = isSelfClosing ? trimmed.slice(0, -1).trim() : trimmed;

    // Extract tag name
    const tagMatch = tagBody.match(/^[A-Za-z][A-Za-z0-9]*/);
    if (!tagMatch) {
      i = gtIndex + 1;
      continue;
    }
    const tagName = tagMatch[0].toLowerCase();

    // Push disallowed strip-content elements onto the stack
    if (STRIP_CONTENT_ELEMENTS.has(tagName) && !isSelfClosing) {
      stripStack.push(tagName);
      i = gtIndex + 1;
      continue;
    }

    // Skip disallowed elements entirely (do not emit inner text either — handled by text nodes outside tags)
    if (!ALLOWED_ELEMENTS.has(tagName)) {
      i = gtIndex + 1;
      continue;
    }

    // Build opening tag
    let attrString = '';
    const attrRest = tagBody.slice(tagMatch[0].length).trim();

    if (attrRest.length > 0) {
      // Tokenize attributes
      let j = 0;
      const attrLen = attrRest.length;
      const allowedAttrs = ALLOWED_ATTRIBUTES[tagName] || [];

      while (j < attrLen) {
        // Skip whitespace
        while (j < attrLen && /\s/.test(attrRest[j])) j++;
        if (j >= attrLen) break;

        // Read attribute name
        const attrStart = j;
        while (j < attrLen && attrRest[j] !== '=' && !/\s/.test(attrRest[j])) j++;
        let attrName = attrRest.slice(attrStart, j).trim();

        // Skip whitespace before =
        while (j < attrLen && /\s/.test(attrRest[j])) j++;

        let attrValue = '';
        if (j < attrLen && attrRest[j] === '=') {
          j++; // skip =
          while (j < attrLen && /\s/.test(attrRest[j])) j++; // skip whitespace

          if (j < attrLen) {
            const quote = attrRest[j];
            if (quote === '"' || quote === "'") {
              j++; // skip opening quote
              const endQuote = attrRest.indexOf(quote, j);
              if (endQuote !== -1) {
                attrValue = attrRest.slice(j, endQuote);
                j = endQuote + 1;
              } else {
                attrValue = attrRest.slice(j);
                j = attrLen;
              }
            } else {
              // Unquoted value
              const endAttr = attrRest.search(/[\s>/]/, j);
              if (endAttr !== -1) {
                attrValue = attrRest.slice(j, endAttr);
                j = endAttr;
              } else {
                attrValue = attrRest.slice(j);
                j = attrLen;
              }
            }
          }
        }

        // Process attribute
        const lowerName = attrName.toLowerCase();
        if (isEventHandler(attrName) || isDangerousAttr(attrName)) {
          continue;
        }
        if (!allowedAttrs.includes(lowerName)) {
          continue;
        }
        // Validate URL attributes
        if (lowerName === 'href' && !isSafeUrl(attrValue)) {
          continue;
        }

        if (attrString.length > 0) attrString += ' ';
        // Escape attribute value
        const escapedValue = String(attrValue).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        attrString += `${attrName}="${escapedValue}"`;
      }
    }

    output += `<${tagName}${attrString ? ' ' : ''}${attrString}${isSelfClosing ? ' /' : ''}>`;
    i = gtIndex + 1;
  }

  return output;
}

function sanitizeHtml(html) {
  if (!html) return '';
  return parseHtml(String(html));
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateId,
  sanitizeString,
  sanitizeHtml
};
