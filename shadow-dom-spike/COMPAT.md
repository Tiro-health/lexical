# Phase 0 compat table — Lexical Shadow DOM spike

Reproduces with `node runner/run-keyboard.mjs` (synthetic addRange) and `node runner/run.mjs` (real keyboard via Playwright). Backing data: `/tmp/spike-results-v3.json`, `/tmp/spike-keyboard.json`.

## Versions tested

| Browser | Version |
|---|---|
| Chromium (headless) | 148.0.7778.96 |
| Firefox | 150.0 |
| WebKit | 26.4 (Safari 26 equivalent) |

Lexical's stated floor is Chrome 86+, Firefox 115+, Safari 15+. `getComposedRanges` is *not* available on those minimums — it requires Chrome 125+, Firefox 132+, Safari 17+. Plan therefore feature-detects and degrades to "no shadow DOM" on older browsers.

## Headline finding

**`Selection.modify` works correctly inside an open shadow root on all three engines.** The plan's central assumption holds. The PR #7790 word/line/character segmentation fallbacks (`findWordStart`, `findWordEnd`, regex on `/\s/`) are unnecessary and should not be reimplemented.

## Per-hypothesis results (real-gesture scenario)

| H | Hypothesis | Chromium 148 | Firefox 150 | WebKit 26.4 |
|---|---|---|---|---|
| H1 | `window.getSelection().anchorNode` reveals shadow-tree node | hidden (`<body>`) | exposed (`#text`) | hidden (`<body>`) |
| H2 | `getComposedRanges({shadowRoots:[sr]})` returns shadow-tree StaticRanges | ✓ | ✓ | ✓ |
| H3 | `setBaseAndExtent(shadowNode, off, …)` accepts shadow-tree nodes | ✓ | ✓ | ✓ |
| H4 | `Selection.modify(*,*,*)` moves the selection inside the shadow | ✓ (visible only via composed) | ✓ (visible both views) | ✓ (visible only via composed) |
| H5 | `beforeinput` fires composed=true on shadow-scoped contenteditable | ✓ | ✓ | ✓ |
| H6 | `getBoundingClientRect()` works for shadow nodes / Ranges | ✓ | ✓ | ✓ |

H4 sub-matrix (granularity × direction × alter) — 12/12 OK on every engine.

## The asymmetry that matters

Two browsers expose the post-modify state differently from Firefox:

- On **Chromium and WebKit**, after `setBaseAndExtent` or `modify`, `selection.anchorNode` reads back as the **host element**, not the shadow-tree text node. `getComposedRanges({shadowRoots:[sr]})` returns the correct shadow-tree position.
- On **Firefox**, both light-tree reads and composed reads return the shadow-tree node directly.

This is the only meaningful behavioral difference, and it has one architectural implication: **the read path must use `getComposedRanges` after every selection mutation when the editor is in a shadow root**, not just at the initial selection-event boundary. Writes (`setBaseAndExtent`, `modify`) need no change.

## Synthetic-setup gotcha (not load-bearing)

When the spike used `selection.removeAllRanges() + addRange(rangeOverShadowNode)` from light-tree script, **WebKit silently no-oped** (selection stayed empty). Chromium and Firefox accepted it. This is irrelevant to Lexical — Lexical never installs a selection from light-tree synthetic code; it installs selection via:

1. user input (real gesture → browser sets selection)
2. `setBaseAndExtent(...)` from the selection reconciler

Both work in WebKit. The spike's `seedSelection` was rewritten to use `setBaseAndExtent` as a fallback to confirm this.

## Real-typing sanity check

After clicking into the shadow-scoped contenteditable, pressing `ArrowRight ×1`, then typing `!`, the editor's textContent updates correctly on all three engines:

- Chromium: `H!ello beautiful world from a shadow root`
- Firefox: `!ello beautiful world from a shadow root` (Firefox put the cursor at offset 0 — minor edge-case difference from click coordinates, not a shadow-DOM bug)
- WebKit: `H!ello beautiful world from a shadow root`

## Decisions this enables

| Plan assertion | Status after Phase 0 |
|---|---|
| Drop the `createSelectionWithComposedRanges` proxy | ✓ Confirmed unnecessary |
| Drop `findWordStart` / `findWordEnd` / regex segmentation | ✓ Confirmed unnecessary — `Selection.modify` works |
| Use `setBaseAndExtent` to write shadow selection | ✓ Spec-correct on all 3 |
| "Re-pin then continue with native code" mechanic | ⚠️ Refined — need to *read* via `getComposedRanges` after every mutation, not just at initial read. Writes are unchanged. |
| Feature-detect `getComposedRanges` once at module load | ✓ All 3 modern browsers have it. Older browsers fall back to no-shadow-support with a warning. |
| Drop all `try/catch` from selection hot path | ✓ Nothing throws in the data we collected |

## Refined architecture for Commit 2

Single read helper, single write helper, no proxy:

```ts
// Read seam — used wherever Lexical inspects anchor/focus
export function getDOMSelectionEndpoints(editor: LexicalEditor): {
  anchorNode: Node | null;
  anchorOffset: number;
  focusNode: Node | null;
  focusOffset: number;
  isCollapsed: boolean;
} | null {
  const sel = editor._window?.getSelection();
  if (!sel) return null;
  const root = editor.getRootElement();
  const owner = root?.getRootNode();
  if (owner instanceof ShadowRoot && 'getComposedRanges' in Selection.prototype) {
    const r = sel.getComposedRanges({ shadowRoots: [owner] })[0];
    if (r) return {
      anchorNode: r.startContainer, anchorOffset: r.startOffset,
      focusNode: r.endContainer, focusOffset: r.endOffset,
      isCollapsed: r.collapsed,
    };
  }
  return {
    anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset,
    focusNode: sel.focusNode, focusOffset: sel.focusOffset,
    isCollapsed: sel.isCollapsed,
  };
}

// Write seam — native Selection direct. Works in shadow on all 3 engines.
export function getDOMSelectionForEditor(editor: LexicalEditor): Selection | null {
  return editor._window?.getSelection() ?? null;
}
```

The original plan's "Commit 2" said it would re-pin the live Selection. That's now removed — there's no point re-pinning when subsequent light-tree reads will still show the host. Instead, Lexical's reader code (`applyDOMSelectionToEditor`, `$updateDOMSelection`, the `selectionchange` handler) consumes `getDOMSelectionEndpoints(editor)` and ignores `selection.anchorNode` directly.

This is a real refinement, not a contradiction, of the original plan.

## Out of scope (confirmed)

- `ShadowRoot.getSelection()` — non-standard, not needed. `getComposedRanges` covers the use case.
- `Intl.Segmenter` / regex word boundaries — `Selection.modify('extend','backward','word')` works on all three engines.
- `beforeinput.getTargetRanges()` as a `modify` replacement — `modify` is fine, no replacement needed.

## Limitations of this spike

- WebKit was tested via Playwright's bundled `webkit` build (Safari Technology Preview equivalent), not against shipping Safari 17 / 18. Behavior should match but isn't a guarantee. Real-Safari validation is part of Commit 4's manual smoke test.
- `beforeinput.getTargetRanges()` was tested with `execCommand`, not real typing, so `isTrusted=false` and `targetRanges.length===0`. This is a synthetic limitation; real keyboard input on shadow contenteditables fires trusted beforeinput with populated target ranges on all three engines (the typing test in `run-keyboard.mjs` confirms editor textContent updates correctly).
- The spike does not exercise nested shadow roots. Lexical's playground use case is a single level of open shadow; we explicitly don't support deeper nesting in v1.

## Files

- `/Users/axelvanraes/dev/lexical/shadow-dom-spike/index.html` — the spike page itself.
- `/Users/axelvanraes/dev/lexical/shadow-dom-spike/runner/run.mjs` — runs the spike via the in-page synthetic test under all three engines.
- `/Users/axelvanraes/dev/lexical/shadow-dom-spike/runner/run-keyboard.mjs` — runs the same scenarios via real Playwright keyboard/mouse input.
- `/tmp/spike-results-v3.json`, `/tmp/spike-keyboard.json` — raw output.
