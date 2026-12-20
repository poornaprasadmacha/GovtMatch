import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
import { createAppServer } from './dev-server.mjs';
import { ANSWER_KEY_EXAMS, calculatorPath } from '../public/assets/js/answer-key-catalog.js';

// Run with Node 22+ and Chrome or Edge. Set BROWSER_PATH to override discovery.
const browser = [
  process.env.BROWSER_PATH,
  join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  join(process.env['ProgramFiles'] || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
].find((path) => path && existsSync(path));
if (!browser) throw new Error('Set BROWSER_PATH to a Chrome or Edge executable.');

const profile = mkdtempSync(join(tmpdir(), 'govtmatch-browser-'));
const server = createAppServer({ DATABASE_URL: '', APP_URL: 'https://govtmatch.ceeras.in' });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port;
const firstPage = origin + calculatorPath(ANSWER_KEY_EXAMS[0]);
const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--no-default-browser-check', '--disable-background-networking', '--disable-extensions',
  '--no-proxy-server', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, firstPage], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let socket;
const errors = [];
try {
  const endpoint = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error('Browser startup timed out.')), 15000);
    let startupLog = '';
    child.on('error', fail);
    child.on('exit', (code) => {
      clearTimeout(timer);
      fail(new Error('Browser exited with code ' + code + ': ' + startupLog.slice(-1000)));
    });
    child.stderr.on('data', (chunk) => {
      startupLog += chunk.toString();
      const match = chunk.toString().match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); done(match[1]); }
    });
  });
  const debugOrigin = endpoint.replace(/^ws:/, 'http:').split('/devtools/')[0];
  let target;
  for (let attempt = 0; attempt < 150 && !target; attempt++) {
    const pages = await (await fetch(debugOrigin + '/json/list')).json();
    target = pages.find((page) => page.type === 'page' && page.url === firstPage && page.webSocketDebuggerUrl);
    if (!target) await new Promise((done) => setTimeout(done, 100));
  }
  if (!target) throw new Error('The browser did not open the local calculator.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((done, fail) => {
    const number = ++id;
    const timer = setTimeout(() => {
      pending.delete(number);
      fail(new Error('Browser command timed out: ' + method));
    }, 30000);
    pending.set(number, { done: (value) => { clearTimeout(timer); done(value); }, fail: (error) => { clearTimeout(timer); fail(error); } });
    socket.send(JSON.stringify({ id: number, method, params }));
  });
  const question = (number, chosen, status = 'Answered') =>
    '<div class="question-pnl"><table class="questionRowTbl"><tr><td>Q.' + number + '</td><td>Sample question</td></tr>' +
    '<tr><td class="rightAns">A. First</td><td class="wrngAns">B. Second</td></tr></table>' +
    '<table class="menu-tbl"><tr><td>Question ID: q-' + number + '</td></tr><tr><td>Status: ' + status + '</td></tr>' +
    '<tr><td>Chosen Option: ' + chosen + '</td></tr><tr><td>Option 1 ID: A</td></tr><tr><td>Option 2 ID: B</td></tr></table></div>';
  let sheet = '';
  let headerUnavailable = false;
  const headerPng = readFileSync(new URL('../public/assets/images/answer-key-social.png', import.meta.url)).toString('base64');
  const makeSheet = (exam) => '<html><body><img src="https://cdn.digialm.com/per/g01/pub/123/banner.png" alt="Exam header" width="400" height="80">' +
    '<table><tr><td>Participant Name</td><td>Test Candidate</td></tr><tr><td>Roll No.</td><td>0012345</td></tr>' +
    '<tr><td>Participant ID</td><td>987654</td></tr><tr><td>Exam Center Name</td><td>Sample Centre</td></tr>' +
    '<tr><td>Test Date</td><td>12/10/2026</td></tr><tr><td>Test Time</td><td>09:00 - 11:00</td></tr>' +
    '<tr><td>Subject</td><td>Information Technology</td></tr><tr><td>Gender</td><td>Female</td></tr>' +
    '<tr><td>State / UT</td><td>Karnataka</td></tr><tr><td>Exam Name</td><td>' + exam.name + ' ' + exam.year + '</td></tr></table>' +
    question(1, 1) + question(2, 1) + question(3, 2) + question(4, '', 'Not Answered') + '</body></html>';
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const job = pending.get(message.id);
      if (job) {
        pending.delete(message.id);
        if (message.error) job.fail(new Error(message.error.message));
        else job.done(message.result);
      }
    } else if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails;
      const description = detail.exception?.description || detail.text;
      // Chromium can reject a cross-page transition when a navigation is interrupted.
      if (!description.includes('ViewTransition opt-in disabled')) errors.push(description);
    } else if (message.method === 'Fetch.requestPaused') {
      const { requestId, request } = message.params;
      if (process.env.DEBUG_BROWSER_CHECK) console.log('Request ' + new URL(request.url).origin + new URL(request.url).pathname);
      try {
        if (request.url === origin + '/api/exam-analysis/sheet-preview') {
          await send('Fetch.fulfillRequest', { requestId, responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'text/plain' }],
            body: Buffer.from(sheet).toString('base64') });
        } else if (request.url === origin + '/api/exam-analysis/header-image') {
          await send('Fetch.fulfillRequest', { requestId, responseCode: headerUnavailable ? 502 : 200,
            responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: headerPng });
        } else if (request.url.startsWith(origin + '/')) {
          await send('Fetch.continueRequest', { requestId });
        } else {
          await send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
        }
      } catch (error) { errors.push(error.message); }
    }
  };
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 150; i++) {
      try { if (await evaluate(expression)) return; }
      catch (error) { if (error.message.includes('timed out')) throw error; }
      await new Promise((done) => setTimeout(done, 100));
    }
    const state = await evaluate('({url:location.href, ready:document.readyState, title:document.title})').catch(() => null);
    throw new Error('Timed out waiting for ' + expression + ': ' + JSON.stringify(state));
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['https://*'] });
  await send('Fetch.enable', { patterns: [
    { urlPattern: '*/api/exam-analysis/sheet-preview' }, { urlPattern: '*/api/exam-analysis/header-image' },
  ] });
  await until("location.href === " + JSON.stringify(firstPage) + " && document.readyState === 'complete'");
  for (const width of process.env.CHECK_NAV_ONLY ? [] : [390, 1280, 320]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 500 });
    const exams = width < 500 ? ANSWER_KEY_EXAMS.slice(0, 1) : ANSWER_KEY_EXAMS;
    for (const exam of exams) {
    console.log('Checking ' + exam.path + ' at ' + width + 'px');
    sheet = makeSheet(exam);
    if (exam !== ANSWER_KEY_EXAMS[0]) await send('Page.navigate', { url: origin + calculatorPath(exam) });
    else if (await evaluate('location.href') !== firstPage) {
      await send('Page.navigate', { url: firstPage });
    }
    if (process.env.DEBUG_BROWSER_CHECK) console.log('Navigation requested');
    await until("location.pathname === " + JSON.stringify(calculatorPath(exam)) + " && document.readyState === 'complete' && !!document.querySelector('#site-header .site-header__inner')");
    if (process.env.DEBUG_BROWSER_CHECK) console.log('Page ready');
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'horizontal overflow at ' + width);
    const fieldSurfaces = await evaluate("Array.from(document.querySelectorAll('.cbt-calculator__card:not([hidden]), .cbt-url-field, #cbt-url, #cbt-paste, #cbt-category')).map(el => getComputedStyle(el).backgroundColor)");
    assert.ok(fieldSurfaces.length >= 5);
    assert.ok(fieldSurfaces.every(color => color === 'rgba(0, 0, 0, 0)'), 'field backgrounds at ' + width + ': ' + fieldSurfaces);
    const pageStyle = await evaluate("({gradient:getComputedStyle(document.body).backgroundImage, guide:getComputedStyle(document.querySelector('.answer-key-guide')).borderTopWidth, card:getComputedStyle(document.querySelector('.cbt-calculator__card')).borderTopWidth, input:getComputedStyle(document.querySelector('#cbt-category')).borderTopWidth})");
    assert.ok(pageStyle.gradient.includes('linear-gradient'));
    assert.deepEqual([pageStyle.guide, pageStyle.card, pageStyle.input], ['0px', '0px', '1px']);
    const inputCorners = await evaluate("['.cbt-url-field','#cbt-category'].map(selector=>getComputedStyle(document.querySelector(selector)).borderTopLeftRadius)");
    assert.ok(inputCorners.every(radius => parseFloat(radius) >= 10), 'rounded inputs at ' + width);
    await evaluate("document.querySelector('#cbt-url').focus(); true");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.cbt-url-field')).outlineStyle"), 'solid');
    await evaluate("document.querySelector('#cbt-url').value='https://cdn.digialm.com//per/g01/pub/123/touchstone/AssessmentQPHTMLMode1/test.html'; document.querySelector('#cbt-category').value='OBC-NCL'; document.querySelector('#cbt-form').requestSubmit(); true");
    if (process.env.DEBUG_BROWSER_CHECK) console.log('Calculation requested');
    await until("!document.querySelector('#cbt-result').hidden || (!!document.querySelector('#cbt-status').textContent && !document.querySelector('#cbt-status').textContent.includes('Calculating'))");
    const result = await evaluate("({ score: document.querySelector('.cbt-score-heading__score')?.textContent, status: document.querySelector('#cbt-status').textContent })");
    const expected = Number((2 * exam.positive - exam.negative).toFixed(2)) + ' / ' + (4 * exam.positive);
    assert.equal(result.score, expected, JSON.stringify(result));
    const markingSurfaces = await evaluate("Array.from(document.querySelectorAll('.cbt-marking, .cbt-marking input, .cbt-score-details__item')).map(el => getComputedStyle(el).backgroundColor)");
    assert.ok(markingSurfaces.length >= 3);
    assert.ok(markingSurfaces.every(color => color === 'rgba(0, 0, 0, 0)'), 'score field backgrounds at ' + width + ': ' + markingSurfaces);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.cbt-score-table')).display"), 'table');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.cbt-score-table thead')).display"), 'table-header-group');
    assert.equal(await evaluate("document.querySelector('.cbt-score-actions button:last-child').textContent"), 'Download Scorecard');
    assert.equal(await evaluate("parseFloat(getComputedStyle(document.querySelector('.cbt-marking input')).borderTopLeftRadius) >= 10"), true);
    assert.notEqual(await evaluate("getComputedStyle(document.querySelector('#cbt-result')).backgroundColor"), 'rgb(255, 255, 255)');
    assert.equal(await evaluate("document.querySelector('.cbt-score-table-wrap').scrollWidth <= document.querySelector('.cbt-score-table-wrap').clientWidth"), true);
    if (width < 500) {
      const details = await evaluate("Object.fromEntries(Array.from(document.querySelectorAll('.cbt-score-details__item')).map(el => [el.querySelector('dt').textContent, el.querySelector('dd').textContent]))");
      assert.equal(details['Candidate name'], 'Test Candidate');
      assert.equal(details['Roll number'], '0012345');
      assert.equal(details['Participant ID'], '987654');
      assert.equal(details['Exam center'], 'Sample Centre');
      assert.equal(details['Exam time'], '09:00 - 11:00');
      assert.equal(details.Category, 'OBC-NCL');
      assert.equal(details['State / UT'], 'Karnataka');
      await until("!!document.querySelector('.cbt-score-banner__image')?.naturalWidth");
      await evaluate("const marks=document.querySelectorAll('.cbt-marking input'); marks[0].value=''; marks[0].dispatchEvent(new Event('input',{bubbles:true})); true");
      assert.equal(await evaluate("document.querySelector('.cbt-score-actions button:last-child').disabled"), true);
      await evaluate("marks[0].value='2'; marks[0].dispatchEvent(new Event('input',{bubbles:true})); marks[1].value='-0.5'; marks[1].dispatchEvent(new Event('input',{bubbles:true})); true");
      assert.equal(await evaluate("document.querySelector('.cbt-score-heading__score').textContent"), '3.5 / 8');
      assert.equal(await evaluate("document.querySelector('.cbt-score-table__total td:last-child').textContent"), '3.5');
      await evaluate("window.__canvasText=[]; const fill=CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText=function(text,...args){window.__canvasText.push(text); return fill.call(this,text,...args)}; window.__scorePng=null; const original=URL.createObjectURL.bind(URL); URL.createObjectURL=(blob)=>{if(blob.type==='image/png') window.__scorePng=blob; return original(blob)}; document.addEventListener('click', e=>{if(e.target instanceof HTMLAnchorElement && e.target.download){window.__downloadName=e.target.download; e.preventDefault()}}, true); document.querySelector('.cbt-score-actions button:last-child').click(); true");
      await until('!!window.__scorePng');
      const png = await evaluate("(async()=>{const b=window.__scorePng; const bytes=Array.from(new Uint8Array(await b.slice(0,8).arrayBuffer())); const image=await createImageBitmap(b); const result={type:b.type, bytes, width:image.width, height:image.height, name:window.__downloadName}; image.close(); return result})()");
      assert.equal(png.type, 'image/png');
      assert.deepEqual(png.bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(png.name, 'govtmatch-scorecard.png');
      assert.ok(png.width >= 1000 && png.height > 1000);
      await until("document.querySelector('.cbt-score-download-status').textContent === 'PNG downloaded.'");
      assert.equal(await evaluate("window.__canvasText.includes('Marking: +2 correct, -0.5 wrong')"), true);
      assert.equal(await evaluate("window.__canvasText.includes('govtmatch.ceeras.in/answer-key-calculator') && window.__canvasText.includes('GovtMatch')"), true);
      await evaluate("document.querySelector('.cbt-marking__reset').click(); true");
      assert.equal(await evaluate("document.querySelector('.cbt-score-heading__score').textContent"), expected);
      headerUnavailable = true;
      await evaluate("document.querySelector('#cbt-form').requestSubmit(); true");
      await until("!document.querySelector('#cbt-result').hidden");
      await evaluate("window.__scorePng=null; document.querySelector('.cbt-score-actions button:last-child').click(); true");
      await until("!!window.__scorePng && document.querySelector('.cbt-score-download-status').textContent.includes('could not be included')");
      headerUnavailable = false;
    }
    await evaluate("document.querySelector('.cbt-score-actions button').click(); true");
    assert.equal(await evaluate("!!document.querySelector('.cbt-review__detail h3')"), true);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'scorecard overflow at ' + width);
    }
    console.log('Browser check passed at ' + width + 'px');
  }
  for (const width of process.env.CHECK_NAV_ONLY ? [] : [390, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 500 });
    for (const page of ['about', 'terms', 'privacy', 'refund', 'disclaimer', 'contact', 'help']) {
      await send('Page.navigate', { url: origin + '/' + page });
      await until("location.pathname === '/" + page + "' && document.readyState === 'complete' && !!document.querySelector('main.prose-page')");
      const appearance = await evaluate("({body:getComputedStyle(document.body).backgroundColor, card:getComputedStyle(document.querySelector('main.prose-page')).backgroundColor, header:getComputedStyle(document.querySelector('#site-header')).backgroundColor, fits:document.documentElement.scrollWidth <= window.innerWidth})");
      assert.equal(appearance.body, 'rgb(220, 233, 234)', page);
      assert.equal(appearance.card, 'rgb(229, 240, 240)', page);
      assert.equal(appearance.header, 'rgb(229, 240, 240)', page);
      assert.equal(appearance.fits, true, page + ' overflow at ' + width);
    }
    console.log('Information page backgrounds passed at ' + width + 'px');
  }
  for (const width of [390, 1280]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 500 });
    for (const path of ['/', '/jobs', '/tools', '/updates', '/organisations/ssc', '/answer-key-calculator', '/about']) {
      await send('Page.navigate', { url: origin + path });
      await until("location.pathname === " + JSON.stringify(path) + " && document.readyState === 'complete' && !!document.querySelector('#mobile-bottom-nav .mobile-bottom-nav__item')");
      const styles = await evaluate("({fits:document.documentElement.scrollWidth<=innerWidth, underlines:Array.from(document.querySelectorAll('a')).filter(a=>getComputedStyle(a).textDecorationLine.includes('underline')).length, navCalculator:document.querySelectorAll('#site-header a[href^=\"/answer-key-calculator\"], .hero a[href^=\"/answer-key-calculator\"]').length})");
      assert.equal(styles.fits, true, path + ' overflow at ' + width);
      assert.equal(styles.underlines, 0, path + ' underlined links at ' + width);
      assert.equal(styles.navCalculator, 0, path + ' calculator in main navigation');
      assert.equal(await evaluate("getComputedStyle(document.documentElement).scrollbarWidth"), 'none', path + ' viewport scrollbar');
      if (path === '/jobs') {
        const scrolling = await evaluate(`(()=>{
          const panel = document.querySelector('.filter-panel');
          const original = panel.getAttribute('style');
          panel.style.maxHeight = '160px';
          panel.style.position = 'static';
          panel.scrollTop = 80;
          const result = { panelWidth: getComputedStyle(panel).scrollbarWidth,
            webkitDisplay: getComputedStyle(panel, '::-webkit-scrollbar').display,
            panelScroll: panel.scrollTop };
          if (original === null) panel.removeAttribute('style'); else panel.setAttribute('style', original);
          const box = document.createElement('div');
          box.style.cssText = 'position:fixed;visibility:hidden;width:100px;height:40px;overflow:auto';
          const content = document.createElement('div');
          content.style.cssText = 'width:500px;height:200px';
          box.append(content); document.body.append(box);
          box.scrollLeft = 80; box.scrollTop = 50;
          Object.assign(result, { nestedWidth: getComputedStyle(box).scrollbarWidth,
            horizontal: box.scrollLeft, vertical: box.scrollTop });
          box.remove();
          return result;
        })()`);
        assert.equal(scrolling.panelWidth, 'none', 'filter scrollbar');
        assert.equal(scrolling.webkitDisplay, 'none', 'WebKit filter scrollbar');
        if (width >= 1000) assert.ok(scrolling.panelScroll > 0, 'filter remains scrollable');
        assert.equal(scrolling.nestedWidth, 'none', 'nested scrollbar');
        assert.ok(scrolling.horizontal > 0 && scrolling.vertical > 0, 'nested content remains scrollable');
      }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
      const focus = await evaluate("(()=>{const a=document.querySelector('.site-footer__list a');a.focus();return {visible:a.matches(':focus-visible'),outline:getComputedStyle(a).outlineStyle}})()");
      assert.equal(focus.visible, true, path + ' keyboard focus');
      assert.equal(focus.outline, 'solid', path + ' focus outline');
      if (width >= 1000) {
        const point = await evaluate("(()=>{const a=document.querySelector('.site-footer__list a');a.scrollIntoView({block:'center'});const r=a.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.site-footer__list a')).textDecorationLine"), 'none', path + ' hover');
      }
    }
    console.log('Navigation, link styles and focus passed at ' + width + 'px');
  }
  if (process.env.LIVE_RESPONSE_SHEET_URL) {
    const liveUrl = process.env.LIVE_RESPONSE_SHEET_URL;
    const response = await fetch(origin + '/api/exam-analysis/sheet-preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_sheet_url: liveUrl }),
    });
    if (!response.ok) throw new Error('Live sheet preview returned HTTP ' + response.status);
    sheet = await response.text();
    const live = await evaluate("(async()=>{ const response=await fetch('/api/exam-analysis/sheet-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}); const file=new File([await response.text()],'response.html',{type:'text/html'}); const {analyzeLocalResponseSheet}=await import('/assets/js/offline-response-sheet.js?v=20261230c'); const result=await analyzeLocalResponseSheet(file,{sourceUrl:" + JSON.stringify(liveUrl) + "}); return {total:result.score.total_questions, correct:result.score.correct_count, wrong:result.score.incorrect_count, skipped:result.score.unattempted_count, unverified:result.score.unresolved_count, sections:result.score.sections.length, fields:Object.keys(result.header).filter(key=>result.header[key] && key!=='image_url'), imageUrl:result.header.image_url}; })()");
    assert.ok(live.total > 0, 'Live sheet must contain questions');
    assert.equal(live.correct + live.wrong + live.skipped + live.unverified, live.total);
    let imageStatus = 'not found in sheet';
    if (live.imageUrl) {
      const image = await fetch(origin + '/api/exam-analysis/header-image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_url: live.imageUrl }),
      });
      imageStatus = image.ok ? 'available' : 'HTTP ' + image.status;
    }
    delete live.imageUrl;
    console.log('Live sheet summary ' + JSON.stringify({ ...live, imageStatus }));
  }
  assert.deepEqual(errors, []);
  await send('Browser.close').catch(() => {});
} finally {
  socket?.close();
  if (child.exitCode === null) child.kill();
  server.closeAllConnections();
  server.close();
  const target = resolve(profile);
  if (target.startsWith(resolve(tmpdir()) + sep + 'govtmatch-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}
