// Variant of the spike that uses REAL Playwright keyboard input instead of
// synthetic seedSelection(). This isolates "does the API work?" from "does
// our synthetic setup pass the browser's gesture/security filters?"
import { chromium, firefox, webkit } from 'playwright';

const URL = 'http://127.0.0.1:8765/index.html?v=4';
const ENGINES = { chromium, firefox, webkit };
const results = {};

for (const [name, browserType] of Object.entries(ENGINES)) {
  const browser = await browserType.launch({ headless: true });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto(URL, { waitUntil: 'networkidle' });

  // Click into the shadow editor and select text with real keyboard
  // (no addRange — let the browser install the selection naturally)
  const editorBox = await page.evaluate(() => {
    const host = document.getElementById('host');
    const ed = host.shadowRoot.getElementById('editor');
    const r = ed.getBoundingClientRect();
    return {x: r.x + 20, y: r.y + 10};
  });
  await page.mouse.click(editorBox.x, editorBox.y);

  // Use keyboard to extend selection (Shift+Right ×5)
  await page.keyboard.down('Shift');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Shift');

  // Now inspect via window.getSelection() and getComposedRanges
  const probe = await page.evaluate(() => {
    const host = document.getElementById('host');
    const shadow = host.shadowRoot;
    const sel = window.getSelection();
    function describe(n) {
      if (!n) return 'null';
      if (n.nodeType === 3) return `#text("${n.data.slice(0,20)}")`;
      if (n === document.body) return '<body>';
      if (n === host) return '<host>';
      if (n === shadow) return 'ShadowRoot';
      return n.nodeName;
    }
    function isInsideShadow(n) {
      let p = n;
      while (p) { if (p === shadow) return true; p = p.parentNode || p.host; }
      return false;
    }
    const light = {
      anchorNode: describe(sel.anchorNode),
      anchorOffset: sel.anchorOffset,
      focusNode: describe(sel.focusNode),
      focusOffset: sel.focusOffset,
      isCollapsed: sel.isCollapsed,
      rangeCount: sel.rangeCount,
      type: sel.type,
      anchorInsideShadow: isInsideShadow(sel.anchorNode),
    };
    let composed = null;
    if ('getComposedRanges' in Selection.prototype) {
      const cr = sel.getComposedRanges({shadowRoots: [shadow]});
      composed = {
        length: cr.length,
        first: cr[0] ? {
          startContainer: describe(cr[0].startContainer),
          startOffset: cr[0].startOffset,
          endContainer: describe(cr[0].endContainer),
          endOffset: cr[0].endOffset,
          startInsideShadow: isInsideShadow(cr[0].startContainer),
        } : null,
      };
    }
    // Now try modify() after this REAL-USER-GESTURE-installed selection
    const before = {anchor: describe(sel.anchorNode), focusOff: sel.focusOffset};
    let modifyResult = 'untested';
    try {
      sel.modify('extend', 'backward', 'word');
      modifyResult = 'no-throw';
    } catch (e) {
      modifyResult = 'threw:' + e.message;
    }
    const after = {anchor: describe(sel.anchorNode), focusOff: sel.focusOffset};
    let afterComposed = null;
    if ('getComposedRanges' in Selection.prototype) {
      const cr = sel.getComposedRanges({shadowRoots: [shadow]});
      afterComposed = cr[0] ? {
        startOffset: cr[0].startOffset,
        endOffset: cr[0].endOffset,
        startContainer: describe(cr[0].startContainer),
      } : null;
    }
    return { light, composed, modify: {before, modifyResult, after, afterComposed} };
  });

  // Also test typing through beforeinput
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  const afterType = await page.evaluate(() => {
    const host = document.getElementById('host');
    const ed = host.shadowRoot.getElementById('editor');
    return ed.textContent;
  });

  results[name] = { probe, afterType, pageErrors };
  await browser.close();
}

console.log(JSON.stringify(results, null, 2));
