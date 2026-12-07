const test = require('node:test');
const assert = require('node:assert/strict');

// Configure test environment before importing modules
process.env.INTERNAL_API_KEY = 'test-internal-api-key-12345678901234567890123456789012';
process.env.API_URL = 'http://localhost:19997';

// Module-level state
let backendCalls = [];
let backendShouldFail = false;
let backendUploadResult = { success: true, evidenceId: 'EVD-TEST123', fileName: 'test-image.png', fileSize: 1024 };

// Mock axios.create (for apiFor -> api.post backend calls) and axios.get (for CDN download)
const axios = require('axios');
const realAxiosCreate = axios.create;
axios.create = (config) => {
  return {
    post: async (url, data, cfg) => {
      backendCalls.push({ url, method: 'POST', body: String(data || '') });
      if (backendShouldFail) {
        const err = new Error('Backend error');
        err.response = { status: 500, data: { error: 'Internal server error' } };
        throw err;
      }
      return backendUploadResult;
    },
    defaults: config || {},
    interceptors: { request: { use: () => {} }, response: { use: () => {} } }
  };
};
const realAxiosGet = axios.get;
axios.get = async (url, config) => {
  if (!config || !config.responseType || config.responseType !== 'arraybuffer') {
    return realAxiosGet(url, config);
  }
  return {
    status: 200,
    data: Buffer.from('fake file contents'),
    headers: { 'content-type': 'image/png' }
  };
};

const { dispatchCommand } = require('./commandDispatcher');

function makeAttachment(overrides = {}) {
  return {
    id: 'attachment-123',
    name: 'test-image.png',
    contentType: 'image/png',
    size: 1024,
    url: 'https://cdn.discordapp.com/attachments/123/456/test-image.png',
    ...overrides
  };
}

function makeCtx(overrides = {}) {
  const replies = [];
  return {
    commandName: 'oos',
    subcommand: 'evidence-upload',
    actor: { id: '123456789012345678', username: 'testuser' },
    guild: { id: 'guild-1' },
    channel: { id: 'channel-1' },
    args: [], restText: '',
    getOptionUser: () => null,
    getOptionString: (n) => (n === 'case_id' ? overrides.caseId : n === 'description' ? overrides.description : null),
    getOptionInt: () => null,
    getOptionAttachment: () => overrides.attachment || null,
    replies,
    reply: async (payload) => {
      if (typeof payload === 'string') { replies.push({ content: payload }); return; }
      replies.push(payload);
    },
    ...overrides
  };
}

// ===== Command Structure Tests =====

test('native attachment option is registered in /oos evidence-upload subcommand', () => {
  const { buildOosCommand } = require('../commands/registry');
  const cmd = buildOosCommand();
  const subcommands = cmd.options.filter(o => o.name === 'evidence-upload');
  assert.equal(subcommands.length, 1, 'evidence-upload subcommand should exist');
  const uploadSub = subcommands[0];
  const attachmentOpt = uploadSub.options.find(o => o.name === 'attachment');
  assert.ok(attachmentOpt, 'attachment option should exist');
  assert.equal(attachmentOpt.type, 11, 'attachment option should be type 11 (ATTACHMENT)');
  assert.equal(attachmentOpt.required, true, 'attachment option should be required');
  const caseOpt = uploadSub.options.find(o => o.name === 'case_id');
  assert.ok(caseOpt, 'case_id option should exist');
  assert.equal(caseOpt.required, true, 'case_id should be required');
  const urlOpt = uploadSub.options.find(o => o.name === 'attachment_url');
  assert.equal(urlOpt, undefined, 'attachment_url string option should be removed');
});

// ===== Handler Tests =====

test('missing attachment returns rejection', async () => {
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment: null });
  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  assert.ok(lastReply.content.includes('attach a file'), 'should ask for attachment');
});

test('invalid attachment source rejected', async () => {
  const attachment = makeAttachment({ url: 'https://evil.example.com/steal.png' });
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment });
  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  assert.ok(lastReply.content.includes('Invalid attachment source'), 'should reject non-Discord CDN');
});

test('unsupported file type rejected', async () => {
  const attachment = makeAttachment({ contentType: 'application/x-executable', size: 100 });
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment });
  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  assert.ok(lastReply.content.includes('Unsupported file type'), 'should reject unsupported type');
});

test('oversized attachment rejected', async () => {
  const attachment = makeAttachment({ size: 60 * 1024 * 1024, contentType: 'image/png' });
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment });
  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  assert.ok(lastReply.content.includes('File too large'), 'should reject oversized file');
});

test('backend upload failure handled safely', async () => {
  backendCalls = [];
  backendShouldFail = true;
  const attachment = makeAttachment();
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment });

  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  assert.ok(lastReply.content.includes('Failed to upload evidence'), 'should handle backend failure');
  assert.ok(!lastReply.content.includes('INTERNAL_API_KEY'), 'should not leak secrets');
  assert.ok(!lastReply.content.includes('x-internal-key'), 'should not leak auth header');

  backendShouldFail = false;
});

test('no sensitive info in error responses', async () => {
  backendCalls = [];
  backendShouldFail = true;
  const attachment = makeAttachment();
  const ctx = makeCtx({ caseId: 'OOS-0001', attachment });

  await dispatchCommand(ctx);
  const lastReply = ctx.replies[ctx.replies.length - 1];
  const sensitive = ['INTERNAL_API_KEY', 'API_URL', 'localhost', '19997', 'x-internal-key'];
  for (const s of sensitive) {
    assert.ok(!lastReply.content.includes(s), `should not leak ${s}`);
  }

  backendShouldFail = false;
});
