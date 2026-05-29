/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import {
  moveToEditorEnd,
  redo,
  selectPrevWord,
  undo,
} from '../keyboardShortcuts/index.mjs';
import {
  assertHTML,
  expect,
  focusEditor,
  html,
  initialize,
  test,
} from '../utils/index.mjs';

// These tests force the playground "Shadow DOM" toggle ON via the fixture
// regardless of the E2E_SHADOW_DOM env var. They give us a small, always-on
// regression suite that exercises the shadow-aware reader added in the
// shadow-DOM rearchitecture. The full e2e suite can also be run in shadow
// mode by setting E2E_SHADOW_DOM=true.
test.describe('Shadow DOM mode', () => {
  test.beforeEach(({isCollab, page}) =>
    initialize({isCollab, isShadowDOM: true, page}),
  );

  test('mounts the editor inside an open ShadowRoot', async ({
    page,
    isCollab,
  }) => {
    test.skip(isCollab, 'Shadow DOM toggle is not wired through the iframe.');

    // Sanity-check the wrapper actually attached an open shadow root and
    // the contenteditable lives inside it. Catches regressions where the
    // wrapper silently passthroughs (e.g. setting flag failed).
    const tree = await page.evaluate(() => {
      const host = document.querySelector('.shadow-dom-host');
      if (host === null) {
        return {hasHost: false};
      }
      const shadow = host.shadowRoot;
      const contentEditable = shadow
        ? shadow.querySelector('[data-lexical-editor="true"]')
        : null;
      return {
        contentEditableInsideShadow: contentEditable !== null,
        hasHost: true,
        shadowMode: shadow ? shadow.mode : null,
      };
    });
    expect(tree).toEqual({
      contentEditableInsideShadow: true,
      hasHost: true,
      shadowMode: 'open',
    });
  });

  test('selectionchange in shadow context produces a Lexical selection', async ({
    page,
    isCollab,
  }) => {
    test.skip(isCollab, 'Shadow DOM toggle is not wired through the iframe.');
    await focusEditor(page);
    await page.keyboard.type('hello world');
    // Move caret to the end (some browsers auto-advance during type).
    await moveToEditorEnd(page);
    // If selectionchange + the shadow-aware reader works, Lexical sees the
    // caret at the end of the text and we can read it back through the
    // exposed editor handle.
    const selection = await page.evaluate(() => {
      const editor = window.lexicalEditor;
      const state = editor.getEditorState();
      let result = null;
      state.read(() => {
        const sel = state._selection;
        result = sel
          ? {
              anchorOffset: sel.anchor.offset,
              focusOffset: sel.focus.offset,
              type: sel.constructor.name,
            }
          : null;
      });
      return result;
    });
    expect(selection).not.toBeNull();
    expect(selection.type).toBe('RangeSelection');
    expect(selection.anchorOffset).toBe('hello world'.length);
    expect(selection.focusOffset).toBe('hello world'.length);
  });

  test('typing and rich-text reconciliation works inside the shadow root', async ({
    page,
    isCollab,
    isPlainText,
  }) => {
    test.skip(isCollab, 'Shadow DOM toggle is not wired through the iframe.');
    test.skip(isPlainText, 'This test asserts rich-text HTML structure.');
    await focusEditor(page);
    await page.keyboard.type('hello world');
    await assertHTML(
      page,
      html`
        <p class="PlaygroundEditorTheme__paragraph">
          <span data-lexical-text="true">hello world</span>
        </p>
      `,
      undefined,
      {ignoreDir: true},
    );
  });

  test('Option/Ctrl+Backspace deletes the previous word inside shadow', async ({
    page,
    isCollab,
  }) => {
    // The regression PR #7790 hit at one point: typing "hello world" then
    // pressing Option+Backspace inside shadow context failed to delete the
    // word because Lexical's `RangeSelection.modify` was reading the
    // post-modify anchor from a light-tree selection that had collapsed to
    // <body>. The shadow-aware reader fixes this — assert it.
    test.skip(isCollab, 'Shadow DOM toggle is not wired through the iframe.');
    await focusEditor(page);
    await page.keyboard.type('hello world');
    await selectPrevWord(page);
    await page.keyboard.press('Backspace');
    const text = await page.evaluate(() => {
      const host = document.querySelector('.shadow-dom-host');
      const root = (host && host.shadowRoot) || document;
      return root
        .querySelector('[data-lexical-editor="true"]')
        .textContent.trimEnd();
    });
    expect(text).toBe('hello');
  });

  test('history (undo/redo) is unaffected by shadow context', async ({
    page,
    isCollab,
  }) => {
    test.skip(isCollab, 'Shadow DOM toggle is not wired through the iframe.');
    const readText = () =>
      page.evaluate(() => {
        const host = document.querySelector('.shadow-dom-host');
        const root = (host && host.shadowRoot) || document;
        return root.querySelector('[data-lexical-editor="true"]').textContent;
      });
    await focusEditor(page);
    await page.keyboard.type('hello');
    expect(await readText()).toBe('hello');
    await undo(page);
    // We don't assert "empty" specifically — Lexical's history granularity
    // is internal. What we care about is that undo *does something* (the
    // text is no longer "hello") and that redo restores the original. If
    // shadow-aware selection were broken, undo wouldn't be able to identify
    // a selection to roll back from and the text would still be "hello".
    expect(await readText()).not.toBe('hello');
    await redo(page);
    expect(await readText()).toBe('hello');
  });
});
