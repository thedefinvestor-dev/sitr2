import { execSync } from 'child_process';
import fs from 'fs';
const r = (c,o={}) => { console.log('$ '+c); console.log(execSync(c,{cwd:'D:\\portf',encoding:'utf8',...o}))};

// Fix JS path
let html = fs.readFileSync('D:\\portf\\index.html', 'utf8');
html = html.replace('src="/news-feed.js"', 'src="/js/news-feed.js"');
fs.writeFileSync('D:\\portf\\index.html', html, 'utf8');

// Git push
r('git add -A');
r('git commit -m "fix: dashEsc syntax error + JS path"');
r('git push origin main');
console.log('DONE');