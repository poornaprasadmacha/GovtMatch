import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDatabaseConfigured } from '../functions/_shared/database.js';
import { generatePages } from '../functions/_shared/generatePages.js';
import { renderAnswerKeyPage } from '../functions/_shared/answerKeyPages.js';
import { getCanonicalBase } from '../functions/_shared/seoCatalog.js';
import { ANSWER_KEY_EXAMS,calculatorPath } from '../public/assets/js/answer-key-catalog.js';

const env=process.env;
const out=process.argv.includes('--preview')?'.local/static-preview':'public/_snapshots';
let count=0;
async function save(path,html) {
  if(!/^\/(jobs|updates|answer-key-calculator)(\/[a-z0-9-]+)*$/.test(path)) throw Error('Invalid public path');
  if(!html.includes('rel="canonical" href="'+getCanonicalBase(env)+path+'"') ||
    (html.match(/<h1[ >]/g)||[]).length!==1) throw Error('Check metadata for '+path);
  const directory=join(out,path.slice(1));
  await mkdir(directory,{recursive:true});
  await writeFile(join(directory,'index.html'),html);
  count++;
}

for(const exam of [null,...ANSWER_KEY_EXAMS]) {
  const path=exam?calculatorPath(exam):'/answer-key-calculator';
  await save(path,await renderAnswerKeyPage({env,exam}).text());
}
if(isDatabaseConfigured(env)) {
  await generatePages(env,(path,{html,...meta})=>save(path,
    '<!--gm '+encodeURIComponent(JSON.stringify(meta))+'-->\n'+html));
}
console.log('Generated',count,'public pages in',out);
