import fs from 'fs';
const f = 'D:\\sitr2\\js\\app.js';
let c = fs.readFileSync(f, 'utf8');

// Find the start of the terminalPriceByContract function
const marker = 'async function terminalFetchPriceByContract(address, chain) {';
const start = c.indexOf(marker);
if (start === -1) { console.log('START NOT FOUND'); process.exit(1); }

// Find the DAILY BRIEF heading that marks the end of terminal code
// It appears twice - find the one AFTER terminalFetchPriceByContract
let end = c.indexOf('// DAILY BRIEF', start + 500);
if (end === -1) { console.log('END NOT FOUND at first pass'); process.exit(1); }

// Go back to find the start of the DAILY BRIEF section boundary
const boundaryStart = c.lastIndexOf('// =============================================================================', end);
// Remove from 'async function terminalFetchPriceByContract' through the blank line before DAILY BRIEF
const removeEnd = boundaryStart;

c = c.substring(0, start) + '// terminal code removed\n\n\n' + c.substring(removeEnd);
fs.writeFileSync(f, c, 'utf8');
console.log('OK removed from ' + start + ' to ' + removeEnd + ' (' + (removeEnd - start) + ' chars)');