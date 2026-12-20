import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDraft } from './job-collector/validate.mjs';

const arg = process.argv[2];
try {
  if (!arg || arg === '--help') {
    console.log('npm run collectjobs:validate -- <draft.json | --all>');
    if (!arg) process.exitCode = 1;
  } else {
    const folder = fileURLToPath(new URL('../.local/job-collector/drafts/', import.meta.url));
    const files = arg === '--all' ? (await readdir(folder)).filter(f => /^[a-f0-9]{24}\.json$/.test(f)).map(f => join(folder, f)) : [arg];
    let invalid = 0, incomplete = 0;
    for (const file of files) {
      if ((await stat(file)).size > 5 * 1024 * 1024) throw new Error('Draft exceeds 5 MB');
      const result = validateDraft(JSON.parse(await readFile(file, 'utf8')));
      if (result.errors.length || result.warnings.length) {
        console.log(file + '\n' + [...result.errors.map(e => '  ERROR ' + e), ...result.warnings.map(e => '  REVIEW ' + e)].join('\n'));
      }
      if (result.errors.length) invalid++;
      else if (result.warnings.length) incomplete++;
    }
    console.log('Drafts checked: ' + files.length + ' | Invalid: ' + invalid + ' | Needs review: ' + incomplete);
    if (invalid) process.exitCode = 1;
    else if (incomplete) process.exitCode = 2;
  }
} catch (error) {
  console.error('Draft validation: ' + error.message);
  process.exitCode = 1;
}
