# LGS: Learning Game Generator

Turns study material into a playable, adaptive game: one HTML file with live simulations. A game is described by a JSON spec; the engine checks it and builds the page. No libraries, no server, no internet connection needed to play.

![Sliders change a sine wave until it matches a dashed target, both goals turn green, and a question about it is answered correctly](docs/lgs.gif)

Each level runs **explore → predict → apply → transfer**. Finishing a level is not mastery: that needs a high score and a clean answer to a harder problem in an unfamiliar setting, and it is re-tested after 7 days.

## Play

**[Play them online](https://morningstarlv99.github.io/LGS/)**, or download one of these and open it in a browser:

- `games/lgs-starter.html`: taxi fares, average speed, coin flips and a two-switch light. A good first look.
- `games/lgs-engine-demo.html`: probability, sinusoids, matrices.
- `games/lgs-circuits-demo.html`: circuits and logic gates.

## Make your own

You need Node.js 18 or newer. Nothing to install after that.

1. Read [`games/starter-notes.md`](games/starter-notes.md), one page of notes, next to [`games/starter-spec.json`](games/starter-spec.json), the game made from it.
2. Copy the spec to `games/my-game-spec.json`. Change `meta.id` first: progress is saved under that name.
3. Replace the concepts, levels and questions with yours. [SPEC-FORMAT.md](SPEC-FORMAT.md) lists every field and all six simulation types.
4. Build it:

   ```
   node engine/build.js games/my-game-spec.json games
   ```

The build stops if the engine's own tests fail, the spec is invalid, or a worked answer from the source does not match what the simulation computes. `npm run build` builds every spec in `games`.

Writing the spec from a document is done by hand or with an AI assistant: give it your notes, `SPEC-FORMAT.md` and the starter spec. The engine does not read documents itself, so check what the assistant writes against your notes.

## Tests

```
npm test
```

This checks the maths (including 300 random circuits), then plays every level of every game in a real browser: once getting everything right, once getting everything wrong, and once with the keyboard alone, with an accessibility scan of every page. The browser parts need `npm i -g playwright axe-core` and use Playwright's Chromium, or the Edge or Chrome already installed. GitHub runs all of it on every push.

## Put the games online

`npm run site` writes a small website with every game to `_site`. The **Website** workflow publishes it at [morningstarlv99.github.io/LGS](https://morningstarlv99.github.io/LGS/) on every push. In your own copy, set **Settings → Pages → Source** to **GitHub Actions** first.

## Limits

- Progress stays in the browser it was played in, unless you back it up from the Progress page.
- Explanations are plain text, with no typeset maths.
- Six simulation types. Missing ones are listed in [SPEC-FORMAT.md](SPEC-FORMAT.md#known-limits).

## Licence

MIT, see [LICENSE](LICENSE). The fonts in `engine/fonts` are Inter and Space Grotesk, under the SIL Open Font License included beside them.
