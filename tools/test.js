/* npm test: the engine's own checks, then every game played in a real browser with a mouse and with the keyboard alone.
   The browser parts need Playwright and axe-core (npm i -g playwright axe-core) and are skipped, with a note, without them. */
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
execFileSync(process.execPath, [path.join(root, 'engine', 'verify.js')], { stdio: 'inherit' });
const jobs = [];
for (const f of fs.readdirSync(path.join(root, 'games')).filter((x) => x.endsWith('-spec.json'))) {
  const spec = path.join(root, 'games', f), html = path.join(root, 'games', JSON.parse(fs.readFileSync(spec, 'utf8')).meta.id + '.html');
  for (const t of ['play.test.js', 'a11y.test.js']) jobs.push([path.join(root, 'engine', t), spec, html]);
}
let failed = 0, skipped = 0;
const run = (args) => new Promise((done) => {
  const p = spawn(process.execPath, args); let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => { process.stdout.write(out); if (code === 3) skipped++; else if (code) failed++; done(); });
});
(async () => { // three browsers at a time
  await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await run(jobs.shift()); }));
  console.log(failed ? failed + ' failed' : skipped ? 'engine checks passed, ' + skipped + ' browser checks skipped' : 'all passed');
  process.exit(failed ? 1 : 0);
})();
