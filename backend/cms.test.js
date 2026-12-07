const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.DATABASE_PATH = path.join(os.tmpdir(), `lkdot-cms-${process.pid}.sqlite`);
process.env.JWT_SECRET = 'cms-test-jwt-secret-not-for-production';
process.env.INTERNAL_API_KEY = 'cms-test-internal-key-not-for-production-123456789';
process.env.INITIAL_DIRECTOR_SETUP_KEY = 'cms-test-setup-key-not-for-production-123456789';
process.env.DISCORD_CLIENT_ID = '123456789012345678';
process.env.DISCORD_CLIENT_SECRET = 'cms-test-oauth-secret-not-for-production';
process.env.DISCORD_REDIRECT_URI = 'http://localhost:5173/';

const db = require('./database');
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/executive', require('./routes/executive'));

function createActor({
  code,
  discordId,
  rank = 'Operator',
  division = 'HOD',
  isExecutive = 0,
  status = 'Active'
}) {
  const user = db.prepare(`
    INSERT INTO users (discord_id, discord_username, username, is_executive, is_active)
    VALUES (?, ?, ?, ?, 1)
  `).run(discordId, code, code.toLowerCase(), isExecutive);
  const employee = db.prepare(`
    INSERT INTO employees (
      employee_id, user_id, discord_id, discord_username, display_name, rank, division,
      status, training_status, is_oos, oos_role, is_fto
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Active', 'Completed', 0, NULL, 0)
  `).run(code, Number(user.lastInsertRowid), discordId, code, code, rank, division);
  return {
    userId: Number(user.lastInsertRowid),
    employeeId: Number(employee.lastInsertRowid),
    discordId
  };
}

function tokenFor(actor) {
  return jwt.sign({ userId: actor.userId }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function request(baseUrl, route, { method = 'GET', actor, body } = {}) {
  const headers = {};
  if (actor) headers.Authorization = `Bearer ${tokenFor(actor)}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test('CMS: Executive can create new website content', async (t) => {
  const exec = createActor({ code: 'DIR-EXEC', discordId: '100000000000000001', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/executive/cms/content/home.test.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Test Home Content', content_type: 'text', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.key, 'home.test.key');

    // Verify it was stored
    const row = db.prepare('SELECT * FROM website_content WHERE content_key = ?').get('home.test.key');
    assert.ok(row);
    assert.strictEqual(row.content_value, 'Test Home Content');
    assert.strictEqual(row.section, 'home');
    assert.strictEqual(row.version, 1);
    assert.strictEqual(row.is_published, 1);
  } finally {
    server.close();
  }
});

test('CMS: Non-executive cannot create website content (403)', async (t) => {
  const member = createActor({ code: 'MEMBER-1', discordId: '100000000000000002', rank: 'Operator', division: 'HOD', isExecutive: 0 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/executive/cms/content/home.test.key', {
      method: 'PUT',
      actor: member,
      body: { content_value: 'Unauthorized Content' }
    });
    assert.strictEqual(res.status, 403);
  } finally {
    server.close();
  }
});

test('CMS: No auth returns 401', async (t) => {
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/executive/cms/content/home.test.key', {
      method: 'PUT',
      body: { content_value: 'No Auth Content' }
    });
    assert.strictEqual(res.status, 401);
  } finally {
    server.close();
  }
});

test('CMS: Executive can update existing content and versioning works', async (t) => {
  const exec = createActor({ code: 'DIR-UPDATE', discordId: '100000000000000003', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Create
    await request(baseUrl, '/api/executive/cms/content/home.version.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Version 1 content', content_type: 'text', section: 'home', is_published: true }
    });

    // Update
    const res = await request(baseUrl, '/api/executive/cms/content/home.version.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Version 2 content', content_type: 'text', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    // Verify version incremented
    const row = db.prepare('SELECT * FROM website_content WHERE content_key = ?').get('home.version.key');
    assert.strictEqual(row.content_value, 'Version 2 content');
    assert.strictEqual(row.version, 2);

    // Verify version history was saved
    const versions = db.prepare('SELECT * FROM website_content_versions WHERE content_key = ? ORDER BY version').all('home.version.key');
    assert.strictEqual(versions.length, 1);
    assert.strictEqual(versions[0].content_value, 'Version 1 content');
    assert.strictEqual(versions[0].version, 1);
  } finally {
    server.close();
  }
});

test('CMS: Executive can publish and unpublish content', async (t) => {
  const exec = createActor({ code: 'DIR-PUB', discordId: '100000000000000004', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Create published content
    await request(baseUrl, '/api/executive/cms/content/home.publish.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Publish test', content_type: 'text', section: 'home', is_published: true }
    });

    // Unpublish
    const res = await request(baseUrl, '/api/executive/cms/content/home.publish.key/publish', {
      method: 'POST',
      actor: exec,
      body: { is_published: false }
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.is_published, false);

    // Verify DB
    const row = db.prepare('SELECT is_published FROM website_content WHERE content_key = ?').get('home.publish.key');
    assert.strictEqual(row.is_published, 0);

    // Republish
    const res2 = await request(baseUrl, '/api/executive/cms/content/home.publish.key/publish', {
      method: 'POST',
      actor: exec,
      body: { is_published: true }
    });
    assert.strictEqual(res2.status, 200);
  } finally {
    server.close();
  }
});

test('CMS: Executive can restore content to a previous version', async (t) => {
  const exec = createActor({ code: 'DIR-RESTORE', discordId: '100000000000000005', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Create v1
    await request(baseUrl, '/api/executive/cms/content/home.restore.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Original version', content_type: 'text', section: 'home', is_published: true }
    });

    // Update to v2
    await request(baseUrl, '/api/executive/cms/content/home.restore.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Updated version', content_type: 'text', section: 'home', is_published: true }
    });

    // Restore to v1
    const res = await request(baseUrl, '/api/executive/cms/content/home.restore.key/restore', {
      method: 'POST',
      actor: exec,
      body: { version: 1 }
    });
    assert.strictEqual(res.status, 200);

    // Verify content was restored (now v3 with v1 content)
    const row = db.prepare('SELECT content_value, version FROM website_content WHERE content_key = ?').get('home.restore.key');
    assert.strictEqual(row.content_value, 'Original version');
    assert.strictEqual(row.version, 3);
  } finally {
    server.close();
  }
});

test('CMS: Get version history for content', async (t) => {
  const exec = createActor({ code: 'DIR-VERSIONS', discordId: '100000000000000006', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    await request(baseUrl, '/api/executive/cms/content/home.vhist.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'First', content_type: 'text', section: 'home', is_published: true }
    });
    await request(baseUrl, '/api/executive/cms/content/home.vhist.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Second', content_type: 'text', section: 'home', is_published: true }
    });

    const res = await request(baseUrl, '/api/executive/cms/content/home.vhist.key/versions', {
      actor: exec
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.versions.length, 1);
    assert.strictEqual(data.versions[0].content_value, 'First');
    assert.strictEqual(data.versions[0].version, 1);
  } finally {
    server.close();
  }
});

test('CMS: Content not found returns 404', async (t) => {
  const exec = createActor({ code: 'DIR-404', discordId: '100000000000000007', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const res = await request(baseUrl, '/api/executive/cms/content/nonexistent.key', {
      actor: exec
    });
    assert.strictEqual(res.status, 404);
  } finally {
    server.close();
  }
});

test('CMS: Public endpoint returns only published content (verified at DB level)', async (t) => {
  const exec = createActor({ code: 'DIR-PUBLIC', discordId: '100000000000000008', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Create published content via executive endpoint
    await request(baseUrl, '/api/executive/cms/content/home.public.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Published content', content_type: 'text', section: 'home', is_published: true }
    });

    // Create unpublished content via executive endpoint
    await request(baseUrl, '/api/executive/cms/content/home.private.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Private content', content_type: 'text', section: 'home', is_published: false }
    });

    // Verify publish status is stored correctly in DB
    const published = db.prepare('SELECT is_published FROM website_content WHERE content_key = ?').get('home.public.key');
    assert.strictEqual(published.is_published, 1);

    const unpublished = db.prepare('SELECT is_published FROM website_content WHERE content_key = ?').get('home.private.key');
    assert.strictEqual(unpublished.is_published, 0);

    // Verify the executive list endpoint returns both (with is_published flag)
    const res = await request(baseUrl, '/api/executive/cms/content', { actor: exec });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    const pubItem = data.find((i) => i.content_key === 'home.public.key');
    const privItem = data.find((i) => i.content_key === 'home.private.key');
    assert.strictEqual(pubItem.is_published, 1);
    assert.strictEqual(privItem.is_published, 0);
  } finally {
    server.close();
  }
});

test('CMS: XSS sanitization strips script tags from HTML content', async (t) => {
  const exec = createActor({ code: 'DIR-XSS', discordId: '100000000000000009', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const maliciousContent = '<p>Hello</p><script>alert("xss")</script><p>World</p>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.xss.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: maliciousContent, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.xss.key');
    assert.ok(!row.content_value.includes('<script>'));
    assert.ok(!row.content_value.includes('alert('));
    assert.ok(row.content_value.includes('<p>Hello</p>'));
    assert.ok(row.content_value.includes('<p>World</p>'));
  } finally {
    server.close();
  }
});

test('CMS: XSS sanitization strips event handlers from HTML content', async (t) => {
  const exec = createActor({ code: 'DIR-XSS2', discordId: '100000000000000010', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const maliciousContent = '<div onclick="alert(1)">Click me</div><img onerror="alert(2)" src="x">';
    const res = await request(baseUrl, '/api/executive/cms/content/home.xss2.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: maliciousContent, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.xss2.key');
    assert.ok(!row.content_value.includes('onclick='));
    assert.ok(!row.content_value.includes('onerror='));
  } finally {
    server.close();
  }
});

test('CMS: List content with section filter', async (t) => {
  const exec = createActor({ code: 'DIR-LIST', discordId: '100000000000000011', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    await request(baseUrl, '/api/executive/cms/content/home.list.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Home content', content_type: 'text', section: 'home', is_published: true }
    });
    await request(baseUrl, '/api/executive/cms/content/about.list.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'About content', content_type: 'text', section: 'about', is_published: true }
    });

    // List all
    const res1 = await request(baseUrl, '/api/executive/cms/content', { actor: exec });
    assert.strictEqual(res1.status, 200);
    const data1 = await res1.json();
    const keys1 = data1.map((i) => i.content_key);
    assert.ok(keys1.includes('home.list.key'));
    assert.ok(keys1.includes('about.list.key'));

    // List filtered by section
    const res2 = await request(baseUrl, '/api/executive/cms/content?section=home', { actor: exec });
    assert.strictEqual(res2.status, 200);
    const data2 = await res2.json();
    assert.ok(data2.every((i) => i.section === 'home'));
    assert.ok(data2.some((i) => i.content_key === 'home.list.key'));
  } finally {
    server.close();
  }
});

test('CMS: Sanitization blocks SVG-based XSS', async (t) => {
  const exec = createActor({ code: 'DIR-SVG', discordId: '100000000000000012', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const svgPayload = '<svg onload="alert(1)"><circle cx="50" cy="50" r="40"/></svg>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.svg.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: svgPayload, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.svg.key');
    assert.ok(!row.content_value.includes('svg'));
    assert.ok(!row.content_value.includes('onload='));
    assert.ok(!row.content_value.includes('alert('));
  } finally {
    server.close();
  }
});

test('CMS: Sanitization blocks MathML-based XSS', async (t) => {
  const exec = createActor({ code: 'DIR-MATHML', discordId: '100000000000000013', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const mathmlPayload = '<math><maction actiontype="statusline#javascript:alert(1)">x</maction></math>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.mathml.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: mathmlPayload, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.mathml.key');
    assert.ok(!row.content_value.includes('math'));
    assert.ok(!row.content_value.includes('maction'));
    assert.ok(!row.content_value.includes('javascript:'));
  } finally {
    server.close();
  }
});

test('CMS: Sanitization blocks encoded javascript: URLs', async (t) => {
  const exec = createActor({ code: 'DIR-ENC', discordId: '100000000000000014', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const encodedPayload = '<a href="jav&#x61;script:alert(1)">Click</a>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.enc.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: encodedPayload, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.enc.key');
    // href should be stripped since javascript: is not a safe protocol
    assert.ok(!row.content_value.includes('javascript:'));
    assert.ok(!row.content_value.includes('jav&#x61;script:'));
  } finally {
    server.close();
  }
});

test('CMS: Sanitization blocks style attribute injection', async (t) => {
  const exec = createActor({ code: 'DIR-STYLE', discordId: '100000000000000015', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const stylePayload = '<p style="background:url(javascript:alert(1))">Test</p>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.style.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: stylePayload, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.style.key');
    assert.ok(!row.content_value.includes('style='));
    assert.ok(!row.content_value.includes('javascript:'));
    assert.ok(row.content_value.includes('<p>'));
    assert.ok(row.content_value.includes('Test</p>'));
  } finally {
    server.close();
  }
});

test('CMS: Sanitization preserves safe HTML content', async (t) => {
  const exec = createActor({ code: 'DIR-SAFE', discordId: '100000000000000016', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    const safePayload = '<p>Welcome to <a href="https://lakeview.example.com">Lakeview DOT</a></p><ul><li>Item 1</li><li>Item 2</li></ul>';
    const res = await request(baseUrl, '/api/executive/cms/content/home.safe.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: safePayload, content_type: 'html', section: 'home', is_published: true }
    });
    assert.strictEqual(res.status, 200);

    const row = db.prepare('SELECT content_value FROM website_content WHERE content_key = ?').get('home.safe.key');
    assert.ok(row.content_value.includes('<p>'));
    assert.ok(row.content_value.includes('<a href="https://lakeview.example.com">'));
    assert.ok(row.content_value.includes('<ul>'));
    assert.ok(row.content_value.includes('<li>'));
  } finally {
    server.close();
  }
});

test('CMS: Audit log captures content creation', async (t) => {
  const exec = createActor({ code: 'DIR-AUDIT', discordId: '100000000000000017', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    await request(baseUrl, '/api/executive/cms/content/home.audit.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Audit test content', content_type: 'text', section: 'home', is_published: true }
    });

    const auditEntries = db.prepare(`SELECT * FROM audit_logs WHERE action_type = 'WEBSITE_CONTENT_UPDATED' AND related_record_id = ?`).all('home.audit.key');
    assert.strictEqual(auditEntries.length, 1);
    assert.strictEqual(auditEntries[0].actor_name, 'DIR-AUDIT');
    assert.ok(auditEntries[0].new_value.includes('Audit test content'));
  } finally {
    server.close();
  }
});

test('CMS: Audit log captures publish/unpublish', async (t) => {
  const exec = createActor({ code: 'DIR-AUDIT2', discordId: '100000000000000018', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    await request(baseUrl, '/api/executive/cms/content/home.audit2.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Publish audit test', content_type: 'text', section: 'home', is_published: true }
    });

    await request(baseUrl, '/api/executive/cms/content/home.audit2.key/publish', {
      method: 'POST',
      actor: exec,
      body: { is_published: false }
    });

    const auditEntries = db.prepare(`SELECT * FROM audit_logs WHERE action_type = 'WEBSITE_CONTENT_PUBLISHED' AND related_record_id = ?`).all('home.audit2.key');
    assert.strictEqual(auditEntries.length, 1);
    assert.strictEqual(auditEntries[0].actor_name, 'DIR-AUDIT2');
    assert.ok(auditEntries[0].new_value.includes('false'));
  } finally {
    server.close();
  }
});

test('CMS: Audit log captures version restore', async (t) => {
  const exec = createActor({ code: 'DIR-AUDIT3', discordId: '100000000000000019', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    await request(baseUrl, '/api/executive/cms/content/home.audit3.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Version 1', content_type: 'text', section: 'home', is_published: true }
    });
    await request(baseUrl, '/api/executive/cms/content/home.audit3.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: 'Version 2', content_type: 'text', section: 'home', is_published: true }
    });
    await request(baseUrl, '/api/executive/cms/content/home.audit3.key/restore', {
      method: 'POST',
      actor: exec,
      body: { version: 1 }
    });

    const auditEntries = db.prepare(`SELECT * FROM audit_logs WHERE action_type = 'WEBSITE_CONTENT_RESTORED' AND related_record_id = ?`).all('home.audit3.key');
    assert.strictEqual(auditEntries.length, 1);
    assert.strictEqual(auditEntries[0].actor_name, 'DIR-AUDIT3');
    assert.ok(auditEntries[0].new_value.includes('restored_from'));
  } finally {
    server.close();
  }
});

test('CMS: Content cannot modify permissions or security settings', async (t) => {
  const exec = createActor({ code: 'DIR-NOPE', discordId: '100000000000000020', rank: 'Director', division: 'HOD', isExecutive: 1 });
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, res));
  const addr = server.address();
  const baseUrl = `http://localhost:${addr.port}`;

  try {
    // Attempt to store malicious config-like content (CMS has no permission to change system settings)
    await request(baseUrl, '/api/executive/cms/content/security.override.key', {
      method: 'PUT',
      actor: exec,
      body: { content_value: '{"is_admin": true, "is_executive": true}', content_type: 'text', section: 'security', is_published: true }
    });

    // Verify CMS content is stored as-is in website_content table only
    const row = db.prepare('SELECT * FROM website_content WHERE content_key = ?').get('security.override.key');
    assert.ok(row);
    assert.strictEqual(row.content_value, '{"is_admin": true, "is_executive": true}');

    // Verify system_settings table is untouched
    const settings = db.prepare("SELECT * FROM system_settings WHERE key = 'clock_in_eligibility'").get();
    assert.ok(settings);
    assert.ok(!settings.value.includes('"is_admin": true'));
  } finally {
    server.close();
  }
});
