const fs = require('fs');
const text = fs.readFileSync('./routes/oos.js', 'utf8');
const backticks = (text.match(/\`/g) || []).length;
const singleQuotes = (text.match(/'/g) || []).length;
const doubleQuotes = (text.match(/"/g) || []).length;
console.log('Backticks:', backticks);
console.log('Single quotes:', singleQuotes);
console.log('Double quotes:', doubleQuotes);
console.log('Backtick parity:', backticks % 2 === 0 ? 'EVEN' : 'ODD (PROBLEM)');
console.log('File length:', text.length, 'chars');
console.log('Null bytes:', (text.match(/\0/g) || []).length);
console.log('BOM:', text.charCodeAt(0));

// Find lines with odd backtick counts (potential unclosed template literals)
const lines = text.split('\n');
let runningCount = 0;
for (let i = 0; i < lines.length; i++) {
  const lineBackticks = (lines[i].match(/\`/g) || []).length;
  runningCount += lineBackticks;
  if (runningCount % 2 !== 0) {
    // Line ends with odd running count - potential unclosed template literal
    console.log('Line ' + (i+1) + ' ends with odd backtick count (running: ' + runningCount + '): ' + lines[i].substring(0, 80));
  }
}
