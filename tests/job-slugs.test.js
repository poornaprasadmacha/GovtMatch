import test from 'node:test';
import assert from 'node:assert/strict';
import {buildJobSlug, CATEGORY_LANDINGS} from '../functions/_shared/seoCatalog.js';
import {chooseJobSlug} from '../functions/_shared/jobSlugs.js';

test('readable job URLs keep existing slugs, avoid repeating the year and never append internal IDs',()=>{
  const job={organisation_name:'Mazagon Dock',job_title:'Graduate and Diploma Apprentices',recruitment_year:2026,job_id:'JOB_COL_77761cfe'};
  const base='mazagon-dock-graduate-and-diploma-apprentices-2026';
  assert.equal(buildJobSlug(job),base);
  assert.equal(buildJobSlug({...job,job_title:'Mazagon Dock Graduate and Diploma Apprentices 2026'}),base);
  assert.equal(buildJobSlug({...job,slug:'already-published'}),'already-published');
});
test('occupied job paths, redirects and category routes stay reserved',()=>{
  const taken=new Set(['cil-mt-2026','cil-mt-2026-advt-03-2026']);
  assert.equal(chooseJobSlug('cil-mt-2026','04/2026',taken),'cil-mt-2026-advt-04-2026');
  assert.equal(chooseJobSlug('cil-mt-2026','03/2026',taken),'cil-mt-2026-advt-03-2026-post-2');
  assert.equal(chooseJobSlug('cil-mt-2026','',taken),'cil-mt-2026-post-2');
  for(const key of Object.keys(CATEGORY_LANDINGS)) assert.notEqual(chooseJobSlug(key,'',taken),key);
});
