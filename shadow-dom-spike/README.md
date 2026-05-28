# Shadow DOM Phase 0 spike

Standalone hypothesis-verification harness for the Lexical Shadow DOM
re-architecture (PR-tracker: facebook/lexical#7790).

The findings are in [`COMPAT.md`](./COMPAT.md). This README is just the
"how to reproduce" guide.

## What this is

A single HTML file with one `<div>` host, an open shadow root attached to it,
and a `contenteditable` inside. Six numbered hypotheses (H1–H6) probe the
behaviour of:

- `window.getSelection()` from light-tree script
- `Selection.getComposedRanges({shadowRoots:[…]})`
- `Selection.setBaseAndExtent(shadowNode, …)`
- `Selection.modify(alter, direction, granularity)` across the 12-way
  combination matrix
- `beforeinput` + `event.getTargetRanges()`
- `Range.getBoundingClientRect()` for shadow-tree nodes

Each hypothesis records `pass` / `partial` / `fail` plus a one-line detail
into `window.__SPIKE_RESULTS__` for harness scraping.

## Reproduce

```bash
# Serve the spike
cd shadow-dom-spike
python3 -m http.server 8765 &

# Install Playwright + browsers (first run only)
cd runner
npm install
npx playwright install chromium firefox webkit

# Run synthetic-setup variant (what the HTML page does on its own)
node run.mjs

# Run real-user-gesture variant (clicks + keyboard via Playwright)
node run-keyboard.mjs
```

Both runners print a JSON object keyed by `chromium` / `firefox` / `webkit`.

## Why two runners

`run.mjs` exercises the in-page test (`selection.addRange()` synthetic
setup). `run-keyboard.mjs` drives the page with real mouse clicks and
keyboard presses. The two together separate "is the API broken?" from
"is light-tree synthetic selection setup gated by user-gesture filters?"
This split is what surfaced the WebKit-specific behaviour described in
`COMPAT.md`.

## Open in a real browser

Visit `http://127.0.0.1:8765/index.html` and click ▶ Run all. The
compat summary renders at the bottom of the page. Useful for spot-checking
shipping Safari (the bundled Playwright WebKit is close to Safari STP but
not identical).
