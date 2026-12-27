/* Checks that a built game can be used without a mouse and without seeing it.
   Run: node a11y.test.js <spec.json> <built.html>
   1. axe-core scans every view, light and dark. 2. Every level is played with the keyboard alone, and the
   screen-reader region must say what happened. Needs Playwright and axe-core (npm i -g playwright axe-core). Exit 3 without them. */
const fs = require('fs'), path = require('path'), cp = require('child_process'), url = require('url');
const [specPath, htmlPath] = process.argv.slice(2);
if (!specPath || !htmlPath) { console.error('Usage: node a11y.test.js <spec.json> <built.html>'); process.exit(2); }
let root = null;
function load(name) {
  try { return require(name); } catch (e) { /* try the global folder */ }
  try { root = root || cp.execSync('npm root -g', { encoding: 'utf8' }).trim(); return require(path.join(root, name)); } catch (e) { console.log('SKIPPED: ' + name + ' not found (npm i -g playwright axe-core)'); process.exit(3); }
}
const pw = load('playwright'), axe = load('axe-core');
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')), home = url.pathToFileURL(path.resolve(htmlPath)).href;
const order = spec.chapters.flatMap((c) => c.levels);
let pass = 0, fail = 0;
const check = (name, ok, extra) => { ok ? pass++ : (fail++, console.log('FAIL ' + name + (extra ? ': ' + extra : ''))); };

(async () => {
  let browser = null;
  for (const o of [{}, { channel: 'msedge' }, { channel: 'chrome' }]) { try { browser = await pw.chromium.launch(o); break; } catch (e) { /* next */ } }
  if (!browser) { console.log('SKIPPED: no Chromium, Edge or Chrome'); process.exit(3); }
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion: 'reduce' });
  await ctx.route(/^https?:/, (r) => { check('contacts no server', false, r.request().url()); return r.abort(); });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(home);
  const has = async (sel) => (await page.locator(sel).count()) > 0;
  const press = (k) => page.keyboard.press(k);
  const focused = () => page.evaluate(() => { const a = document.activeElement; return { id: a.id, tag: a.tagName, cls: a.className, text: (a.textContent || '').slice(0, 60) }; });
  async function scan(where) {
    if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe.source);
    const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
    check('axe: ' + where, !r.violations.length, r.violations.map((v) => v.id + ' ×' + v.nodes.length + ' ' + v.nodes[0].target + ' ' + (v.nodes[0].any[0] || v.nodes[0].all[0] || { message: '' }).message).join(' | '));
  }
  /* Tab until the element that matches has focus; false when it can't be reached */
  async function tabTo(sel, back) {
    for (let i = 0; i < 90; i++) { if (await page.evaluate((s) => document.activeElement.matches(s), sel)) return true; await press(back ? 'Shift+Tab' : 'Tab'); }
    return false;
  }
  const said = async (re, ms) => page.waitForFunction((r) => new RegExp(r, 'i').test(document.getElementById('say').textContent), re, { timeout: ms || 2000 }).then(() => true, () => false);

  /* ---- fonts: inside the page, and really used ---- */
  const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, '')); });
  check('both fonts load from inside the page', fonts.includes('Inter') && fonts.includes('Space Grotesk'), fonts.join());

  /* ---- every view, both themes ---- */
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const h of ['map', 'progress', 'coverage'].concat(order.map((o) => 'level/' + o))) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(120);
      await scan(scheme + ' ' + h);
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });

  /* ---- moving between views ---- */
  await page.goto('about:blank'); await page.goto(home);
  await press('Tab');
  check('the first Tab stop skips to the content', (await focused()).cls === 'skip');
  await press('Enter');
  check('the skip link lands on the heading', (await focused()).tag === 'H1');
  await tabTo('#level-' + order[0]); await press('Enter');
  check('opening a level moves focus to its heading', (await focused()).tag === 'H1' && (await focused()).text === spec.concepts.find((c) => c.id === order[0]).name.slice(0, 60), JSON.stringify(await focused()));
  check('the page title names the level', (await page.title()).startsWith(spec.concepts.find((c) => c.id === order[0]).name));

  /* ---- each level, keyboard only ---- */
  for (const id of order) {
    await page.evaluate((x) => { location.hash = 'map'; location.hash = 'level/' + x; }, id); await page.waitForTimeout(100);
    if (spec.levels[id].sim) {
      const want = await page.evaluate(() => [...document.querySelectorAll('.sim input, .sim select, .sim button')].map((e) => '#' + e.id));
      for (const sel of want) if (!(await tabTo(sel))) check(id + ': Tab reaches ' + sel, false);
      const last = want.filter((s) => !s.endsWith('reset')).pop(); await tabTo(last, true); const tag = (await focused()).tag; // Reset does nothing yet
      const before = await page.locator('.sim canvas').getAttribute('aria-label');
      if (tag === 'BUTTON') await press('Space'); else { await press('ArrowRight'); await press('ArrowRight'); if (before === await page.locator('.sim canvas').getAttribute('aria-label')) { await press('ArrowLeft'); await press('ArrowLeft'); await press('ArrowLeft'); } }
      const after = await page.locator('.sim canvas').getAttribute('aria-label');
      check(id + ': the picture has a description, and it follows the controls', before.length > 40 && after !== before, last + ' ' + before.slice(0, 90));
      check(id + ': a change is announced', await page.waitForFunction(() => document.getElementById('say').textContent.length > 3, null, { timeout: 2000 }).then(() => true, () => false));
    }
    /* the explore step needs a search, which is not what is being tested: solve it as play.test.js does */
    let announced = null;
    for (let step = 0; step < 40 && !(await has('#replay')); step++) {
      if (await has('#continue-btn')) {
        const wasLocked = await page.locator('#continue-btn').isDisabled();
        await page.evaluate(async () => {
          const done = () => !document.getElementById('continue-btn').disabled, sim = document.querySelector('.sim'), pick = (a) => a[Math.floor(Math.random() * a.length)];
          for (let n = 0; n < 6000 && !done(); n++) {
            const c = pick([...sim.querySelectorAll('input[type=range], select, button:not([id$=reset])')]);
            if (c.type === 'range') { const k = Math.round((c.max - c.min) / c.step); c.value = +c.min + Math.round(Math.random() * k) * c.step; c.dispatchEvent(new Event('input')); }
            else if (c.tagName === 'SELECT') { c.selectedIndex = Math.floor(Math.random() * c.options.length); c.dispatchEvent(new Event('change')); } else c.click();
            if (n % 200 === 199) await new Promise((r) => setTimeout(r));
          }
        });
        if (wasLocked && announced === null) { announced = await said('Goal met.*continue'); check(id + ': meeting the goals is announced', announced); }
        if (!(await tabTo('#continue-btn'))) { check(id + ': Tab reaches Continue', false); break; }
        await press('Enter');
        check(id + ': the next step starts at its heading', (await focused()).tag === 'H2');
        continue;
      }
      const prompt = await page.locator('.prompt').evaluate((d) => [...d.children].map((p) => p.textContent).join('\n\n'));
      const it = spec.levels[id].items.find((x) => x.prompt.split(/\n\n+/).join('\n\n') === prompt), name = id + '/' + it.id;
      if (it.type === 'choice') {
        const at = (await page.locator('.option').allTextContents()).indexOf(it.options.find((o) => o.correct).text);
        await tabTo('.option'); for (let k = 0; k < at; k++) await press('ArrowDown');
        if (at === 0) await press('Space');
        check(name + ': arrow keys choose an answer', await page.locator('.option').nth(at).getAttribute('aria-checked') === 'true');
        await press('Tab'); check(name + ': one Tab leaves the options', !(await page.evaluate(() => document.activeElement.classList.contains('option'))));
      } else if (it.type === 'numeric') { await tabTo('#answer-input'); await page.keyboard.type(String(it.answer)); await press('Enter'); }
      for (let k = 0; k < 4 && !(await has('#next-btn')); k++) { await tabTo('#check-btn'); await press('Enter'); }
      check(name + ': focus is on Next afterwards', (await focused()).id === 'next-btn', JSON.stringify(await focused()));
      await press('Enter');
      check(name + ': the next step starts at its heading', (await focused()).tag === 'H2', JSON.stringify(await focused()));
    }
    check(id + ' can be finished with the keyboard', await has('#replay'));
    await scan('finished ' + id);
  }

  /* ---- a wrong answer: marks are readable without colour, and focus is not lost ---- */
  const withChoice = order.find((id) => spec.levels[id].items.some((i) => i.type === 'choice' && i.phase === 'predict') && !(spec.levels[id].explore || []).length);
  if (withChoice) {
    await page.evaluate((x) => { localStorage.clear(); location.hash = 'map'; }, 0); await page.reload();
    await page.evaluate((x) => { location.hash = 'level/' + x; }, withChoice); await page.waitForTimeout(100);
    const texts = await page.locator('.option').allTextContents(), all = spec.levels[withChoice].items.flatMap((i) => i.options || []);
    const wrong = texts.findIndex((t) => !all.find((o) => o.text === t).correct);
    await page.locator('.option').nth(wrong).focus(); await press('Space'); await tabTo('#check-btn'); await press('Enter');
    check('a wrong option says so in words', /not correct/.test(await page.locator('.option').nth(wrong).getAttribute('aria-label')));
    check('after a wrong answer focus stays on Check', (await focused()).id === 'check-btn', JSON.stringify(await focused()));
    check('the options can still be reached', await tabTo('.option:not(:disabled)', true));
    await scan('after a wrong answer');
    if (await has('#hint-btn')) { await tabTo('#hint-btn'); await press('Enter'); check('opening a hint moves focus to it', (await focused()).cls === 'hint'); }
  }
  check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(spec.meta.id + ' accessibility: ' + pass + ' passed, ' + fail + ' failed');
  await browser.close().catch(() => {});
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
