/* Plays a built game from start to finish in a real browser: every level, every phase.
   Run: node play.test.js <spec.json> <built.html>
   Needs Playwright (npm i -g playwright); uses its Chromium, or the Edge or Chrome already installed. Exit 3 when there is none. */
const fs = require('fs'), path = require('path'), cp = require('child_process'), url = require('url');
const [specPath, htmlPath] = process.argv.slice(2);
if (!specPath || !htmlPath) { console.error('Usage: node play.test.js <spec.json> <built.html>'); process.exit(2); }
let pw = null;
for (const m of ['playwright', 'playwright-core']) { try { pw = pw || require(m); } catch (e) { /* next */ } }
if (!pw) { try { pw = require(path.join(cp.execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch (e) { console.log('SKIPPED: Playwright not found (npm i -g playwright)'); process.exit(3); } }
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')), home = url.pathToFileURL(path.resolve(htmlPath)).href;
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : (fail++, console.log('FAIL ' + name + (extra ? ': ' + extra : ''))); };

(async () => {
  let browser = null;
  for (const o of [{}, { channel: 'msedge' }, { channel: 'chrome' }]) { try { browser = await pw.chromium.launch(o); break; } catch (e) { /* next */ } }
  if (!browser) { console.log('SKIPPED: no Chromium, Edge or Chrome'); process.exit(3); }
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
  await ctx.route(/^https?:/, (r) => r.abort()); // the game must work offline
  const page = await ctx.newPage(), errors = [], KEY = 'lgs:' + spec.meta.id;
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(home);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  const store = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const has = async (sel) => (await page.locator(sel).count()) > 0;
  const order = spec.chapters.flatMap((c) => c.levels), places = {}, seen = new Set();

  /* move the simulation about until every goal has been met */
  const explore = () => page.evaluate(async () => {
    const done = () => !document.getElementById('continue-btn').disabled, sim = document.querySelector('.sim');
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    for (let n = 0; n < 6000 && !done(); n++) {
      const c = pick([...sim.querySelectorAll('input[type=range], select, button:not([id$=reset])')]);
      if (c.type === 'range') { const k = Math.round((c.max - c.min) / c.step); c.value = +c.min + Math.round(Math.random() * k) * c.step; c.dispatchEvent(new Event('input')); }
      else if (c.tagName === 'SELECT') { c.selectedIndex = Math.floor(Math.random() * c.options.length); c.dispatchEvent(new Event('change')); }
      else c.click();
      if (n % 200 === 199) await new Promise((r) => setTimeout(r));
    }
    return done();
  });

  for (const id of order) {
    await page.click('#nav-map'); await page.click('#level-' + id);
    check(id + ' fits the width', await fits());
    for (let step = 0; step < 40 && !(await has('#replay')); step++) {
      if (await has('#continue-btn')) {
        if (!(await explore())) { check(id + ': explore goals reachable', false, await page.locator('.goals').innerText()); break; }
        await page.click('#continue-btn'); continue;
      }
      const prompt = await page.locator('.prompt').evaluate((d) => [...d.children].map((p) => p.textContent).join('\n\n'));
      const it = spec.levels[id].items.find((x) => x.prompt.split(/\n\n+/).join('\n\n') === prompt);
      if (!it) { check(id + ': question recognised', false, prompt.slice(0, 60)); break; }
      seen.add(id + '/' + it.id);
      if (it.type === 'choice') {
        const at = (await page.locator('.option').allTextContents()).indexOf(it.options.find((o) => o.correct).text);
        places[at] = (places[at] || 0) + 1;
        await page.locator('.option').nth(at).click(); await page.click('#check-btn');
      } else if (it.type === 'numeric') {
        await page.fill('#answer-input', it.answer >= 1000 && Number.isInteger(it.answer) ? it.answer.toLocaleString('en-US') : String(it.answer)); await page.keyboard.press('Enter');
        check(id + '/' + it.id + ': Enter shows the explanation', await has('#next-btn'));
      } else for (let k = 0; k < 3 && !(await has('#next-btn')); k++) await page.click('#check-btn');
      if (it.type !== 'simTarget') check(id + '/' + it.id + ' marked correct', (await page.locator('.feedback').innerText()).startsWith('Correct, first try'));
      await page.keyboard.press('Enter'); // focus is on Next
    }
    check(id + ' finishes', await has('#replay'));
    check(id + ': header shows the new status', await page.locator('#level-status').innerText() === await page.locator('#step .pill').innerText());
  }
  check('every level saved as completed', await store().then((s) => order.every((id) => s.records[id].completed)));
  check('correct options are not all in one place', Object.keys(places).length > 1 || Object.values(places).reduce((a, b) => a + b, 0) < 6, JSON.stringify(places));

  /* again from the start, getting everything wrong: the easier questions, the other explanations and the marking */
  await page.evaluate(() => { localStorage.clear(); location.hash = 'map'; }); await page.reload();
  for (const id of order) {
    await page.click('#nav-map'); await page.click('#level-' + id);
    let missed = 0;
    for (let step = 0; step < 40 && !(await has('#replay')); step++) {
      if (await has('#continue-btn')) { if (!(await explore())) break; await page.click('#continue-btn'); continue; }
      const prompt = await page.locator('.prompt').evaluate((d) => [...d.children].map((p) => p.textContent).join('\n\n'));
      const it = spec.levels[id].items.find((x) => x.prompt.split(/\n\n+/).join('\n\n') === prompt);
      seen.add(id + '/' + it.id);
      for (let k = 0; k < 4 && !(await has('#next-btn')); k++) {
        if (it.type === 'choice') await page.locator('.option:not(:disabled)').evaluateAll((bs, right) => bs.find((b) => b.textContent !== right).click(), it.options.find((o) => o.correct).text);
        else if (it.type === 'numeric') await page.fill('#answer-input', String(it.answer * 3 + 7));
        await page.click('#check-btn');
      }
      const fb = await page.locator('.feedback').innerText();
      if (it.type !== 'simTarget' || !fb.startsWith('Correct')) { // a target can happen to be met already
        missed++;
        check(id + '/' + it.id + ' marked wrong, with its explanation', fb.startsWith('Not this time') && fb.includes(it.explanation.split('\n')[0].trim()), fb.slice(0, 80));
      }
      await page.click('#next-btn');
    }
    check(id + ': can be finished with wrong answers, and is not called mastered', await has('#replay') && missed > 0 && await page.locator('#level-status').innerText() !== 'Mastered');
    if (spec.levels[id].altExplain) check(id + ': a wrong answer opens the other explanation', await page.locator('.alt').isVisible());
  }

  /* links and the Back button */
  await page.click('#nav-map'); await page.click('#level-' + order[0]); await page.goBack();
  check('Back returns to the map', await has('.cards'));
  await page.goto('about:blank'); await page.goto(home + '#level/' + order[order.length - 1]);
  check('a link opens its level', await has('.level-head'));

  /* backup → erase → restore */
  await page.click('#nav-progress');
  const before = JSON.stringify((await store()).records);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-progress')]);
  const backup = fs.readFileSync(await dl.path());
  await page.click('#reset-progress'); await page.click('#reset-progress');
  check('reset erases', Object.keys((await store()).records).length === 0);
  await page.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"lgs":"other"}') });
  await page.waitForFunction(() => /not a progress backup/.test(document.getElementById('backup-note').textContent));
  await page.setInputFiles('#import-file', { name: 'p.json', mimeType: 'application/json', buffer: backup });
  await page.waitForFunction(() => /Restored/.test(document.getElementById('backup-note').textContent));
  check('backup restores everything', JSON.stringify((await store()).records) === before);

  /* damaged storage must not lock the learner out */
  await page.evaluate((k) => localStorage.setItem(k, '{"records":'), KEY);
  await page.reload(); await page.click('#nav-map');
  check('damaged progress: game still opens', await has('.cards') && !(await has('text=not saving progress')));

  await page.setViewportSize({ width: 375, height: 812 });
  for (const h of ['map', 'progress', 'coverage'].concat(order.map((o) => 'level/' + o))) {
    await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(120);
    check('phone width: ' + h, await fits());
  }
  check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  const total = order.reduce((n, id) => n + spec.levels[id].items.length, 0);
  console.log(spec.meta.id + ': ' + pass + ' passed, ' + fail + ' failed; ' + seen.size + ' of ' + total + ' questions came up');
  await browser.close().catch(() => {});
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
