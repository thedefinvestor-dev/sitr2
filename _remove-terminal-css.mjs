import fs from 'fs';
const f = 'D:\\sitr2\\public\\styles.css';
let c = fs.readFileSync(f, 'utf8');

// Find the terminal CSS block start
const marker = 'ALERT TERMINAL';
const start = c.indexOf(marker);
if (start === -1) { console.log('MARKER NOT FOUND'); process.exit(1); }

// Go back to find the beginning of the comment block
const blockStart = c.lastIndexOf('/*', start);
// Find the end - the next SMALL MOBILE section
const blockEnd = c.indexOf('SMALL MOBILE', start);
if (blockEnd === -1) { console.log('END NOT FOUND'); process.exit(1); }
// Go back to find the closing */
const closingComment = c.lastIndexOf('*/', blockEnd) + 2;

const before = c.substring(0, blockStart);
const after = c.substring(closingComment);
c = before + '/* ALERT TERMINAL CSS — removed */\n\n' + after;
fs.writeFileSync(f, c, 'utf8');

// Now also find #terminalTab references
const t1 = c.indexOf('#terminalTab');
if (t1 >= 0) console.log('WARNING: still has #terminalTab at ' + t1);

console.log('OK removed ' + (closingComment - blockStart) + ' chars');