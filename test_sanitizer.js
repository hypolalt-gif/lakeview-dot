const { sanitizeHtml } = require('./backend/utils/security.js');

const tests = [
  '<p>Welcome to <a href="https://lakeview.example.com">Lakeview DOT</a></p><ul><li>Item 1</li><li>Item 2</li></ul>',
  '<p>Hello</p><script>alert("xss")</script><p>World</p>',
  '<svg onload="alert(1)"><circle cx="50" cy="50" r="40"/></svg>',
  '<a href="jav&#x61;script:alert(1)">Click</a>',
  '<p style="background:url(javascript:alert(1))">Test</p>',
];

for (const input of tests) {
  const result = sanitizeHtml(input);
  console.log('Input: ', input);
  console.log('Output:', result);
  console.log('---');
}