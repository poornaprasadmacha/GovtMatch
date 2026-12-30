import fs from 'node:fs';
import path from 'node:path';

const cssDir = path.resolve('public/assets/css');
const order = [
  'variables.css',
  'reset.css',
  'components.css',
  'layout.css',
  'dashboard.css',
  'loading.css',
  'exam-analyzer.css',
  'admin.css',
  'responsive.css',
  'links.css',
  'jobs.css',
  'reminder.css',
  'static-job.css',
];

const combined = order
  .map((f) => fs.readFileSync(path.join(cssDir, f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s{2,}/g, ' ')
  // A space before :is(), :not() or :has() can be a descendant combinator.
  .replace(/\s*([{};,])\s*/g, '$1')
  .replace(/:\s+/g, ':')
  .replace(/;}/g, '}')
  .trim();

fs.writeFileSync(path.join(cssDir, 'app.min.css'), combined);
console.log(`Built public/assets/css/app.min.css (${combined.length} bytes)`);
