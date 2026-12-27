/* Builds every games/*-spec.json. With a folder name, also writes a small website there: a front page and the games.
   Run: node tools/build-all.js [_site] */
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.join(__dirname, '..'), games = path.join(root, 'games'), site = process.argv[2];
const specs = fs.readdirSync(games).filter((f) => f.endsWith('-spec.json')).sort();
for (const f of specs) cp.execFileSync(process.execPath, [path.join(root, 'engine', 'build.js'), path.join(games, f), games], { stdio: 'inherit' });
if (site) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), out = path.resolve(root, site);
  fs.mkdirSync(out, { recursive: true });
  const cards = specs.map((f) => JSON.parse(fs.readFileSync(path.join(games, f), 'utf8'))).sort((a, b) => (b.meta.id === 'lgs-starter') - (a.meta.id === 'lgs-starter')).map((s) => {
    fs.copyFileSync(path.join(games, s.meta.id + '.html'), path.join(out, s.meta.id + '.html'));
    return '<li><a href="' + esc(s.meta.id) + '.html">' + esc(s.meta.title) + '</a><p>' + esc(s.chapters.map((c) => c.title).join(', ')) + '. ' + Object.keys(s.levels).length + ' levels.</p></li>';
  });
  fs.writeFileSync(path.join(out, 'index.html'), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>LGS: learning games in one file</title>
<style>
:root { color-scheme: light dark; --bg: #f1f3f0; --ink: #16201c; --muted: #5a6862; --card: #fff; --line: #d6dcd7; --accent: #2346c7; }
@media (prefers-color-scheme: dark) { :root { --bg: #0f1418; --ink: #e8edef; --muted: #96a3ab; --card: #182027; --line: #2b3640; --accent: #8ba5ff; } }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.55 system-ui, sans-serif; }
main { max-width: 40rem; margin: 0 auto; padding: 48px 20px; }
h1 { line-height: 1.2; margin: 0 0 8px; } p { margin: 0; color: var(--muted); }
ul { list-style: none; padding: 0; display: grid; gap: 12px; margin: 28px 0 0; }
li { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
a { color: var(--accent); font-weight: 600; font-size: 1.1rem; }
</style>
</head>
<body><main>
<h1>Learning games in one file</h1>
<p>Each game is a single page with live simulations. Progress stays in your browser.</p>
<ul>
${cards.join('\n')}
</ul>
</main></body>
</html>
`);
  console.log('Website written to ' + path.relative(process.cwd(), out));
}
