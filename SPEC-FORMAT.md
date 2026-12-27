# LGS spec format (engine v0.4)

How a game is described and built. Read this before generating a game from a document.

## Files

| Path | Role |
|---|---|
| `engine/core.js` | Pure maths and logic: formula parser, distributions, 2×2 matrices, linear solver, DC circuit solver, Thévenin/Norton, logic evaluator, Boolean parser, answer checking, mastery model, spec validation |
| `engine/verify.js` | 191 known-answer and invariant tests for `core.js` |
| `engine/play.test.js` | `node engine/play.test.js <spec.json> <built.html>` → plays every level in a real browser |
| `engine/a11y.test.js` | `node engine/a11y.test.js <spec.json> <built.html>` → scans every view with axe-core and plays every level with the keyboard alone |
| `engine/sims.js` | Simulation building blocks (canvas, no libraries) |
| `engine/runtime.js` | Map, level flow, adaptation, Progress, Coverage |
| `engine/style.css` | Light and dark theme |
| `engine/build.js` | `node build.js <spec.json> <out-dir>` → one self-contained HTML game. Refuses to build if tests fail, the spec is invalid, a formula check fails, or a circuit check fails |
| `engine/fonts/` | Inter and Space Grotesk, copied into every built game (SIL Open Font License) |
| `games/starter-notes.md`, `games/starter-spec.json`, `games/lgs-starter.html` | Start here: one page of notes, the spec made from it, and the game |
| `games/demo-spec.json`, `games/lgs-engine-demo.html` | First demo: probability, sinusoids, matrices |
| `games/circuits-demo-spec.json`, `games/lgs-circuits-demo.html` | Circuits demo: KCL/KVL, superposition, Thévenin/Norton, star–delta, logic gates |

## Pipeline per document

1. Read the document; list every concept with page/section anchor.
2. Assign each concept a provenance (`stated`, `inferred`, `external`) and a tier.
3. Write the spec JSON (below). Unreadable items become T5 with a `flagReason`; they are never explained.
4. For circuits, copy the worked answers from the source into `checks`.
5. Build. Fix every build error; never loosen a check to make it pass.
6. Run `play.test.js` and `a11y.test.js` on the build, then play one level per simulation type before handing over.

## Tiers

| Tier | Meaning | Engine rule |
|---|---|---|
| T1 Verified | Standard building block with standard maths | `distribution`, `sampling`, `matrix2d`, `circuit`, `logic`, or `paramPlot` with a textbook formula |
| T2 Checked | Formula or circuit transcribed from the material, confirmed against its own worked examples | `paramPlot` or `circuit` with `checks`; build fails if any check fails or if a T2 level has none |
| T3 Unverified | Formula from the material with nothing to check it against | `paramPlot` without `checks`; warning shown to the learner |
| T4 Source-grounded | No simulation; structured challenges only | no `sim` |
| T5 Flagged | Could not be interpreted | no level; listed in Coverage with `flagReason` |

## Spec shape

```json
{
  "meta": { "id": "kebab-id", "title": "Game title", "sources": [{ "id": "d1", "title": "File name" }], "gaps": ["assumed background"] },
  "chapters": [{ "id": "ch1", "title": "Topic", "levels": ["conceptId"] }],
  "concepts": [{
    "id": "conceptId", "name": "…", "summary": "one line", "tier": "T1",
    "provenance": "stated", "source": { "doc": "File name", "loc": "p. 4, §2.1" },
    "prereqs": ["otherConceptId"], "flagReason": "T5 only"
  }],
  "levels": { "conceptId": {
    "explain": "plain text, blank line between paragraphs",
    "altExplain": "a different angle, shown after a wrong answer",
    "sim": { "type": "…", "title": "…", "config": {} },
    "explore": [{ "prompt": "…", "goals": [{ "output": "name", "min": 0, "max": 1, "target": 0.5, "tol": 0.01, "label": "shown to learner" }] }],
    "items": []
  } }
}
```

Every playable level needs at least one `predict`, one `apply` and one `transfer` item. Mastery needs a transfer item of difficulty 2 or 3, so include one.

Explore goals must not already be met by the starting state of the simulation. The build enforces this for the first explore step (except `sampling`, and `distribution` without an interval).

T5 concepts must not be listed in a chapter: they have no level to open.

### Items

Common fields: `id`, `phase` (`predict` | `apply` | `transfer`), `difficulty` (1–3), `prompt`, `hint`, `explanation` (required). Optional `source` to cite a different page than the concept.

| `type` | Extra fields |
|---|---|
| `choice` | `options: [{ text, correct?, misconception?, feedback? }]`, exactly one correct, written in any order (they are shuffled when shown, so never write "the first option" or "both of the above"). `misconception` is a short label; repeats show up in Progress. Learners get two attempts, or one when there are only two options |
| `numeric` | `answer`, `tol` or `relTol`, optional `unit`. Learner may type expressions such as `pi/2`, thousands or decimal commas, a percent sign, or the unit |
| `simTarget` | `conditions` (same shape as goals). The learner sets the simulation to satisfy them |

Transfer items must use a context the explanation and earlier items did not. Apply items may be answerable with help from the simulation; transfer items must not be.

### Simulations and their outputs

| `type` | Config | Outputs usable in goals and conditions |
|---|---|---|
| `paramPlot` | `expr`, `x: {min,max,label}`, `y: {min,max,label}`, `params: [{name,label,min,max,step,value}]`, `readouts: [{name,label,expr}]`, optional `reference` (dashed target curve), `checks: [{scope, expect, tol, expr?}]` | each param name, each readout name |
| `distribution` | `family` (`normal`, `exponential`, `uniform`, `binomial`, `poisson`), optional `x`, `interval: {a,b}`, `values`, `locked`, `paramRanges` | family params, `a`, `b`, `mean`, `variance`, `sd`, `prob` |
| `sampling` | `family`, `values`, `n: {value,min,max}`, `seed`, `showTheory` | `n`, `reps`, `meanOfMeans`, `sdOfMeans`, `theoreticalSE`, `popMean`, `popSd` |
| `matrix2d` | optional `values`, `paramRanges`, `locked` | `a`, `b`, `c`, `d`, `det`, `trace`, `eig1`, `eig2`, `area`, `complex` |
| `circuit` | see below | `V_<node>`, `I_<id>`, `P_<id>`, `<id>` (element value), `on_<id>`, `Ptotal`, `Pdelivered`, `Vth`, `Rth`, `In`, `Pmax` (with `thevenin`), each `req` name, each readout name |
| `logic` | see below | each input, gate id and output (0 or 1), each target name (1 when the output matches the target in every truth-table row) |

Formula syntax: `+ - * / ^`, parentheses, `pi`, `e`, and `sin cos tan asin acos atan sinh cosh tanh exp ln log log2 sqrt abs min max floor ceil round sign pow erf normcdf normpdf`. No implicit multiplication.

### `circuit` config

```json
{
  "ground": "g",
  "nodes": { "a": { "at": [0, 0], "labelAt": "n" }, "g": { "at": [2, 2], "wires": [[[0, 2], [4, 2]]] } },
  "elements": [
    { "id": "V1", "type": "V", "plus": "a", "minus": "g", "value": 12, "draw": [[0, 0], [0, 2]] },
    { "id": "R1", "type": "R", "a": "a", "b": "b", "value": 4 }
  ],
  "adjust": [{ "id": "R1", "min": 1, "max": 20, "step": 0.5 }],
  "toggles": [{ "id": "V1", "label": "V1" }],
  "thevenin": { "a": "c", "b": "g", "exclude": ["RL"], "show": false },
  "req": [{ "name": "Rab", "a": "a", "b": "b", "label": "resistance a to b" }],
  "readouts": [{ "name": "VR1", "label": "voltage across R1", "expr": "V_a - V_b", "unit": "V", "show": true }],
  "show": { "nodeVoltages": true, "currents": true, "nodeNames": false, "ground": true },
  "checks": [{ "output": "V_b", "expect": 6, "tol": 1e-6, "set": { "R1": 4 }, "off": ["I1"] }]
}
```

| Element | Terminals | Value | Current `I_<id>` |
|---|---|---|---|
| `R` resistor | `a`, `b` | Ω, must be > 0 | flows a → b through the resistor |
| `V` voltage source | `plus`, `minus` | V(plus) − V(minus) | leaving the + terminal (positive when delivering) |
| `I` current source | `from`, `to` | amps pushed from → to through the source | equals the value |
| `W` wire | `a`, `b` | none | a → b (shown only with `showCurrent: true`) |
| `S` switch | `a`, `b`, `closed: true/false` | none | a → b when closed |

- `P_<id>` is power **absorbed** (passive sign convention): sources that deliver power have P < 0. `Pdelivered` is the total delivered by sources; `Ptotal` is always 0.
- Toggling a source off follows superposition: a voltage source becomes a short, a current source becomes an open. Toggling R or W off removes it; toggling S opens or closes it.
- Node and element ids: letters and digits, starting with a letter (they become variable names in readouts).
- Drawing: every terminal node needs `at` in grid units. `draw: [[x1,y1],[x2,y2]]` overrides an element's endpoints (in terminal order). `wires` draws extra lines belonging to a node. `labelFlip: true` moves an element's labels to its other side. Labels avoid each other and size the margins automatically.
- A network not connected to `ground` is solved relative to itself (used for star–delta). Circuits with no unique solution (shorted source, voltage-source loop, current source with no path) show a message instead of numbers.
- `checks` are worked answers from the source; each is evaluated at build time after applying `set` and `off`. Also use them to prove that every `simTarget` is solvable.

### `logic` config

```json
{
  "inputs": [{ "name": "A", "row": 0 }, { "name": "B", "row": 1 }],
  "gates": [{ "id": "g1", "type": "NAND", "in": ["A", "B"], "col": 1, "row": 0.5 }],
  "outputs": [{ "name": "Y", "from": "g1", "row": 0.5 }],
  "editable": [{ "id": "g1", "types": ["AND", "OR", "NAND", "NOR"] }],
  "targets": [{ "name": "isXOR", "output": "Y", "expr": "A ^ B", "label": "A XOR B", "show": false }],
  "values": { "A": 0, "B": 0 }
}
```

- Gate types: AND, OR, XOR, NAND, NOR, XNOR (2+ inputs), NOT, BUF (1 input). Feedback loops are rejected; up to 6 inputs.
- Boolean syntax for targets: NOT `!` `~` `NOT` or postfix `'`; AND `&` `*` `·` `AND`; XOR `^` `XOR`; OR `|` `+` `OR`. Precedence NOT > AND > XOR > OR.
- `show: true` on a target adds its column to the truth table and marks mismatching rows; leave it off when the target is the puzzle.

## Mastery model

- Running score per concept; each answer moves it by a phase weight (predict 0.25, apply 0.35, transfer 0.45).
- Answer value: first try without hint 1; second try or one hint 0.5; later 0.25; wrong 0.
- Mastered = score ≥ 80% **and** one clean answer on a transfer item of difficulty ≥ 2. Completing a level alone gives "Completed".
- Adaptation: item difficulty follows the score; a wrong answer shows the alternate explanation, names weak prerequisites, and queues extra practice (an easier item, or any unused item of that phase if no easier one exists); a clean transfer answer unlocks a harder "Mastery challenge".
- Re-test falls due 7 days after last activity; results are logged as retention.
- Progress view compares first-try accuracy on apply vs. transfer items as the memorising-vs-understanding signal.

## Keyboard and screen readers

The engine handles this; a spec only needs clear words.

- Every control works from the keyboard. Options are one Tab stop, chosen with the arrow keys. Each new view or question starts at its heading.
- Each simulation picture carries a text description that follows the controls, and changes are announced. It is built from the slider labels, readouts and titles in the spec, so give them full names.
- Goal labels are read out when met. Write them as results ("Your line starts where the dashed line starts"), not as instructions.
- Do not refer to position or colour alone in prompts ("the blue one", "on the left").

## Known limits

- Six building blocks. Missing: time-stepping (RC/RL transients, motion), AC phasors, dependent sources, running code, graphs and trees, vector fields, data tables.
- Explanations are plain text; no typeset maths yet.
- Progress is saved in the browser the game is played in, per game id. It does not sync between devices; use Back up and Restore on the Progress page to move it.
