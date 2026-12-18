import { apiRequest } from './api.js?v=20261217h';
import { esc, safeJson, showToast } from './utils.js?v=20261217h';

let examRows = [];
let analyticsRows = [];
let editingId = '';

const jsonText = (value, fallback) => JSON.stringify(safeJson(value, fallback), null, 2);

export async function renderExamAnalytics(root) {
  root.innerHTML = '<div class="skeleton-card"><div class="skeleton"></div></div>';
  try {
    const [examResult, statsResult] = await Promise.all([
      apiRequest('/api/admin/exams'),
      apiRequest('/api/admin/exams/analytics'),
    ]);
    examRows = examResult.data || [];
    analyticsRows = statsResult.data || [];
    render(root);
  } catch (err) {
    root.innerHTML = `<div class="alert alert--error">${esc(err.message || 'Exam management is unavailable. Check the Neon schema setup.')}</div><p class="analyzer-disclaimer">This section requires a configured Neon database.</p>`;
  }
}

function render(root) {
  const stats = analyticsRows.reduce((sum,row)=>({
    exams:sum.exams+1, analyses:sum.analyses+Number(row.total_analyses||0), participants:sum.participants+Number(row.ranking_participants||0), failures:sum.failures+Number(row.parser_failures||0),
  }),{exams:0,analyses:0,participants:0,failures:0});
  root.innerHTML = `<div class="admin-highlight-bar"><div><strong>Exam Analytics</strong><p class="analyzer-disclaimer">Manage supported exams, versioned schemes and keys, approved response-sheet hosts, and rank-pool health.</p></div><button class="btn btn--primary btn--sm" id="exam-new-btn" type="button">Add Examination</button></div>
    <div class="admin-kpi-grid"><div class="stat-tile"><div class="stat-tile__label">Configured exams</div><div class="stat-tile__value">${stats.exams}</div></div><div class="stat-tile"><div class="stat-tile__label">Total analyses</div><div class="stat-tile__value">${stats.analyses}</div></div><div class="stat-tile"><div class="stat-tile__label">Eligible rank entries</div><div class="stat-tile__value">${stats.participants}</div></div><div class="stat-tile"><div class="stat-tile__label">Parser failures</div><div class="stat-tile__value">${stats.failures}</div></div></div>
    <section class="card" style="padding:14px;margin:12px 0"><h2 style="font-size:1rem;color:var(--navy);margin-bottom:8px">Configured examinations</h2>${analyticsRows.length?`<div class="analyzer-table-wrap"><table class="analyzer-table"><thead><tr><th>Exam</th><th>Status</th><th>Disciplines</th><th>Shifts</th><th>Key versions</th><th>Analyses</th><th>Verified</th><th>Rank pool</th><th>Parser failures</th><th></th></tr></thead><tbody>${analyticsRows.map((item)=>`<tr><td><strong>${esc(item.exam_name)}</strong><div class="analyzer-disclaimer">${esc(item.slug)} · ${esc(item.parser_key||'No parser')}</div></td><td>${esc(item.publication_status)}</td><td>${esc(item.disciplines)}</td><td>${esc(item.shifts)}</td><td>${esc(item.key_versions)}</td><td>${esc(item.total_analyses)}</td><td>${esc(item.verified_analyses)}</td><td>${esc(item.ranking_participants)}</td><td>${esc(item.parser_failures)}</td><td><button type="button" class="btn btn--secondary btn--sm" data-edit-exam="${esc(item.exam_id)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`:'<p class="analyzer-disclaimer">No exams configured. Add an examination to begin setting up a supported cycle.</p>'}</section>
    <section id="exam-editor" class="card" style="padding:14px"><h2 id="exam-editor-title" style="font-size:1rem;color:var(--navy);margin-bottom:8px">Add an examination</h2><p class="analyzer-disclaimer" style="margin-bottom:10px">Answer keys and marking schemes are immutable by version. Create a new version when the authority revises a key. Parser code cannot be entered here; only installed formats can be enabled after the provider usage review.</p>
      <form id="exam-editor-form" class="analyzer-form">
        <div class="form-row"><div class="form-group"><label class="form-label" for="ea-name">Exam name</label><input class="form-control" id="ea-name" maxlength="180" required placeholder="Coal India Management Trainee"></div><div class="form-group"><label class="form-label" for="ea-slug">Permanent slug</label><input class="form-control" id="ea-slug" maxlength="100" required placeholder="coal-india-mt"></div></div>
        <div class="form-row"><div class="form-group"><label class="form-label" for="ea-org">Organisation</label><input class="form-control" id="ea-org" maxlength="180" placeholder="Coal India Limited"></div><div class="form-group"><label class="form-label" for="ea-year">Recruitment year</label><input class="form-control" id="ea-year" type="number" min="2000" max="2200" required></div></div>
        <div class="form-row"><div class="form-group"><label class="form-label" for="ea-stage">Stage / tier</label><input class="form-control" id="ea-stage" maxlength="80" placeholder="CBT"></div><div class="form-group"><label class="form-label" for="ea-instance">Exam cycle ID (leave blank for a new cycle)</label><input class="form-control" id="ea-instance" maxlength="100" placeholder="Generated when saved"></div></div>
        <div class="form-row"><div class="form-group"><label class="form-label" for="ea-question-count">Question count</label><input class="form-control" id="ea-question-count" type="number" min="1" max="10000"></div><div class="form-group"><label class="form-label" for="ea-maximum-marks">Maximum marks</label><input class="form-control" id="ea-maximum-marks" type="number" min="0" step="0.000001"></div></div>
        <div class="form-group"><label class="form-label" for="ea-official-url">Official exam page</label><input class="form-control" id="ea-official-url" type="url" placeholder="https://official.example/notice"></div>
        <div class="form-group"><label class="form-label" for="ea-description">Unique exam page description</label><textarea class="form-control" id="ea-description" rows="2" maxlength="1200"></textarea></div>
        <details class="accordion" open><summary>Exam dates, shifts, disciplines and sections</summary><div class="accordion__body"><div class="form-group"><label class="form-label" for="ea-disciplines">Disciplines / branches JSON</label><textarea class="form-control exam-admin-json" id="ea-disciplines" rows="5" spellcheck="false">[{"discipline_name":"General","expected_question_count":100}]</textarea></div><div class="form-group"><label class="form-label" for="ea-shifts">Exam shifts JSON</label><textarea class="form-control exam-admin-json" id="ea-shifts" rows="4" spellcheck="false">[]</textarea></div><div class="form-group"><label class="form-label" for="ea-sections">Section names and counts JSON</label><textarea class="form-control exam-admin-json" id="ea-sections" rows="4" spellcheck="false">[]</textarea></div></div></details>
        <details class="accordion" open><summary>Marking schemes and versioned answer keys</summary><div class="accordion__body"><p class="analyzer-disclaimer">Use exact fractions such as <code>1/3</code>. A key answer may be a string, accepted-answer array, or an object with <code>accepted_answers</code>, <code>bonus_marks</code>, and <code>dropped</code>. Use per-discipline arrays for exams with multiple posts.</p><div class="form-group"><label class="form-label" for="ea-schemes">Marking schemes JSON</label><textarea class="form-control exam-admin-json" id="ea-schemes" rows="8" spellcheck="false">[{"discipline_name":"General","version_label":"v1","scheme":{"marks_per_correct":1,"negative_marking":"1/3","display_decimals":2,"sections":{}}}]</textarea></div><div class="form-group"><label class="form-label" for="ea-keys">Answer key versions JSON</label><textarea class="form-control exam-admin-json" id="ea-keys" rows="8" spellcheck="false">[{"discipline_name":"General","version_label":"v1","status":"PROVISIONAL","release_date":"","source_url":"","answers":{"answers":{}}}]</textarea></div><div class="form-group"><label class="form-label" for="ea-normalisation">Official normalisation method JSON (saved only; no estimate is calculated)</label><textarea class="form-control exam-admin-json" id="ea-normalisation" rows="3" spellcheck="false">{}</textarea></div></div></details>
        <details class="accordion" open><summary>Provider, ranking and publication</summary><div class="accordion__body"><div class="form-row"><div class="form-group"><label class="form-label" for="ea-parser">Installed parser</label><select id="ea-parser" class="form-control"><option value="">No automatic parser</option><option value="digialm-html-v1">DigiAlm HTML v1</option></select></div><div class="form-group"><label class="form-label" for="ea-parser-review">Provider usage review</label><select id="ea-parser-review" class="form-control"><option value="PENDING">Pending (disabled)</option><option value="APPROVED">Approved by administrator</option></select></div></div><label class="checkbox-label"><input id="ea-parser-enabled" type="checkbox"><span>Enable automatic fetching for this exam</span></label><div class="form-row" style="margin-top:8px"><div class="form-group"><label class="form-label" for="ea-hosts">Approved hostnames JSON</label><textarea class="form-control exam-admin-json" id="ea-hosts" rows="3" spellcheck="false">[]</textarea></div><div class="form-group"><label class="form-label" for="ea-prefixes">Approved path prefixes JSON</label><textarea class="form-control exam-admin-json" id="ea-prefixes" rows="3" spellcheck="false">[]</textarea></div></div><div class="form-row"><div class="form-group"><label class="form-label" for="ea-minimum">Minimum comparison group size</label><input id="ea-minimum" class="form-control" type="number" min="10" max="100000" value="10"></div><label class="checkbox-label" style="align-self:end"><input id="ea-ranking" type="checkbox"><span>Enable participant ranking</span></label></div><div class="form-row"><div class="form-group"><label class="form-label" for="ea-seo-title">SEO title</label><input id="ea-seo-title" class="form-control" maxlength="180"></div><div class="form-group"><label class="form-label" for="ea-meta">SEO description</label><textarea id="ea-meta" class="form-control" rows="2" maxlength="320"></textarea></div></div><div class="form-group"><label class="form-label" for="ea-publication">Publication</label><select id="ea-publication" class="form-control"><option value="DRAFT">Draft</option><option value="PUBLISHED">Published (requires an approved parser, scheme and key for calculator pages)</option></select></div><p class="analyzer-disclaimer">Only approved HTTPS provider hosts and paths can be fetched. Do not enable access that requires login, CAPTCHA, passwords, OTPs or session cookies.</p></div></details>
        <div class="analyzer-actions"><button id="ea-save" type="submit" class="btn btn--primary">Save configuration</button><button id="ea-reset" type="button" class="btn btn--secondary">Clear form</button></div><p id="ea-status" class="analyzer-form-status" role="status"></p>
      </form>
    </section>`;
  bindEditor(root);
}

function bindEditor(root) {
  root.querySelector('#exam-new-btn')?.addEventListener('click',()=>resetEditor(root));
  root.querySelector('#ea-reset')?.addEventListener('click',()=>resetEditor(root));
  root.querySelectorAll('[data-edit-exam]').forEach((button)=>button.addEventListener('click',()=>loadExam(root,button.dataset.editExam)));
  root.querySelector('#exam-editor-form')?.addEventListener('submit',async(event)=>{
    event.preventDefault();
    const button=root.querySelector('#ea-save'); button.disabled=true; button.textContent='Saving…';
    try {
      const parseField=(id,expected)=>{
        const value=JSON.parse(root.querySelector(`#${id}`).value||'null');
        if ((expected==='array'&&!Array.isArray(value))||(expected==='object'&&(!value||typeof value!=='object'||Array.isArray(value)))) throw new Error(`${root.querySelector(`label[for="${id}"]`)?.textContent||id} must be valid JSON ${expected==='array'?'array':'object'}.`);
        return value;
      };
      const payload={
        exam_name:root.querySelector('#ea-name').value,slug:root.querySelector('#ea-slug').value,
        organisation_name:root.querySelector('#ea-org').value,recruitment_year:Number(root.querySelector('#ea-year').value),
        stage:root.querySelector('#ea-stage').value,exam_instance_id:root.querySelector('#ea-instance').value||undefined,
        expected_question_count:Number(root.querySelector('#ea-question-count').value)||null,maximum_marks:Number(root.querySelector('#ea-maximum-marks').value)||null,
        official_page_url:root.querySelector('#ea-official-url').value,description:root.querySelector('#ea-description').value,
        disciplines:parseField('ea-disciplines','array'),shifts:parseField('ea-shifts','array'),sections:parseField('ea-sections','array'),
        marking_schemes:parseField('ea-schemes','array'),answer_keys:parseField('ea-keys','array'),normalisation_method:parseField('ea-normalisation','object'),
        parser_key:root.querySelector('#ea-parser').value,parser_usage_review_status:root.querySelector('#ea-parser-review').value,
        parser_enabled:root.querySelector('#ea-parser-enabled').checked,allowed_hostnames:parseField('ea-hosts','array'),allowed_url_prefixes:parseField('ea-prefixes','array'),
        ranking_enabled:root.querySelector('#ea-ranking').checked,minimum_sample_size:Number(root.querySelector('#ea-minimum').value)||10,
        seo_title:root.querySelector('#ea-seo-title').value,meta_description:root.querySelector('#ea-meta').value,publication_status:root.querySelector('#ea-publication').value,
      };
      const path=editingId?`/api/admin/exams/${encodeURIComponent(editingId)}`:'/api/admin/exams';
      await apiRequest(path,{method:editingId?'PUT':'POST',body:JSON.stringify(payload)});
      showToast('Exam configuration saved. New key versions will be sent to opted-in candidates through the email queue.','success');
      const currentRoot=root; await renderExamAnalytics(currentRoot);
      currentRoot.querySelector('#exam-editor')?.scrollIntoView({behavior:'smooth',block:'start'});
    } catch(err) { root.querySelector('#ea-status').textContent=err.message||'Could not save this exam.'; showToast(err.message||'Could not save this exam.','error'); }
    finally { const save=root.querySelector('#ea-save'); if(save){save.disabled=false;save.textContent='Save configuration';} }
  });
}

function resetEditor(root) {
  editingId=''; root.querySelector('#exam-editor-title').textContent='Add an examination';
  root.querySelector('#exam-editor-form').reset();
  root.querySelector('#ea-year').value=new Date().getFullYear();
  root.querySelector('#ea-instance').value='';
  root.querySelector('#ea-minimum').value='10';
  root.querySelector('#ea-disciplines').value='[{"discipline_name":"General","expected_question_count":100}]';
  root.querySelector('#ea-shifts').value='[]'; root.querySelector('#ea-sections').value='[]';
  root.querySelector('#ea-schemes').value='[{"discipline_name":"General","version_label":"v1","scheme":{"marks_per_correct":1,"negative_marking":"1/3","display_decimals":2,"sections":{}}}]';
  root.querySelector('#ea-keys').value='[{"discipline_name":"General","version_label":"v1","status":"PROVISIONAL","release_date":"","source_url":"","answers":{"answers":{}}}]';
  root.querySelector('#ea-hosts').value='[]';root.querySelector('#ea-prefixes').value='[]';root.querySelector('#ea-normalisation').value='{}';
  root.querySelector('#ea-status').textContent='';root.querySelector('#exam-editor').scrollIntoView({behavior:'smooth',block:'start'});
}

function loadExam(root,id) {
  const exam=examRows.find((item)=>item.exam_id===id); if(!exam) return;
  editingId=id; root.querySelector('#exam-editor-title').textContent=`Edit ${exam.exam_name}`;
  const latestInstance=(exam.instances||[]).sort((a,b)=>Number(b.recruitment_year)-Number(a.recruitment_year))[0]||{};
  const parser=(exam.parser_configs||[])[0]||{};
  const latestScheme=(exam.marking_schemes||[]).filter((item)=>item.exam_instance_id===latestInstance.exam_instance_id).map((item)=>({
    discipline_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.discipline_name||'',branch_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.branch_name||'',paper_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.paper_name||'',version_label:item.version_label,scheme:safeJson(item.scheme_json,{})
  }));
  const keys=(exam.answer_keys||[]).filter((item)=>item.exam_instance_id===latestInstance.exam_instance_id).map((item)=>({
    discipline_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.discipline_name||'',branch_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.branch_name||'',paper_name:(exam.disciplines||[]).find((d)=>d.discipline_id===item.discipline_id)?.paper_name||'',version_label:item.version_label,status:item.status,release_date:item.release_date||'',source_url:item.source_url||'',answers:safeJson(item.answers_json,{})
  }));
  const fill=(id,value)=>{const el=root.querySelector(`#${id}`);if(el)el.value=value??'';};
  fill('ea-name',exam.exam_name);fill('ea-slug',exam.slug);fill('ea-org',exam.organisation_name);fill('ea-year',latestInstance.recruitment_year||exam.recruitment_year);
  fill('ea-stage',latestInstance.stage||exam.stage);fill('ea-instance',latestInstance.exam_instance_id);fill('ea-question-count',latestInstance.expected_question_count);fill('ea-maximum-marks',latestInstance.maximum_marks);
  fill('ea-official-url',exam.official_page_url);fill('ea-description',exam.description);fill('ea-seo-title',exam.seo_title);fill('ea-meta',exam.meta_description);
  fill('ea-disciplines',jsonText((exam.disciplines||[]).filter((d)=>d.exam_instance_id===latestInstance.exam_instance_id).map((d)=>({discipline_name:d.discipline_name,branch_name:d.branch_name,paper_name:d.paper_name,expected_question_count:d.expected_question_count})),[]));
  fill('ea-shifts',jsonText((exam.shifts||[]).filter((d)=>d.exam_instance_id===latestInstance.exam_instance_id).map((d)=>({shift_name:d.shift_name,exam_date:d.exam_date,start_time:d.start_time,end_time:d.end_time})),[]));
  fill('ea-sections',jsonText((exam.sections||[]).filter((d)=>d.exam_instance_id===latestInstance.exam_instance_id).map((d)=>({discipline_name:(exam.disciplines||[]).find((discipline)=>discipline.discipline_id===d.discipline_id)?.discipline_name||'',branch_name:(exam.disciplines||[]).find((discipline)=>discipline.discipline_id===d.discipline_id)?.branch_name||'',paper_name:(exam.disciplines||[]).find((discipline)=>discipline.discipline_id===d.discipline_id)?.paper_name||'',section_name:d.section_name,section_order:d.section_order,question_count:d.question_count})),[]));
  fill('ea-schemes',JSON.stringify(latestScheme,null,2));fill('ea-keys',JSON.stringify(keys,null,2));
  fill('ea-normalisation',jsonText(exam.normalisation_method_json,{}));fill('ea-parser',exam.parser_key);fill('ea-parser-review',parser.usage_review_status||'PENDING');
  fill('ea-hosts',jsonText(parser.allowed_hostnames_json||exam.allowed_hostnames_json,[]));fill('ea-prefixes',jsonText(parser.allowed_url_prefixes_json||exam.allowed_url_prefixes_json,[]));
  fill('ea-minimum',exam.minimum_sample_size||10);fill('ea-publication',exam.publication_status);
  root.querySelector('#ea-parser-enabled').checked=Boolean(parser.enabled);root.querySelector('#ea-ranking').checked=Boolean(exam.ranking_enabled);root.querySelector('#ea-status').textContent='';
  root.querySelector('#exam-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
