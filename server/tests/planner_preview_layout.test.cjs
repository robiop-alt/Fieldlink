const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../static/planner-ipad-preview.js'), 'utf8');

function setup(width, height, pointer) {
  let moved = 0;
  let restored = 0;
  let layouts = 0;
  let listener;
  const preview = {};
  const original = {};
  const editor = { insertBefore(node) { if (node === preview) restored++; } };
  const mapPanel = { insertAdjacentElement(position, node) { assert.equal(node, preview); moved++; } };
  const workspace = { querySelector: () => mapPanel };
  const classes = new Set();
  const query = expression => expression.split(',').some(part => {
    const min = Number(part.match(/min-width:(\d+)px/)?.[1] || 0);
    const max = Number(part.match(/max-width:(\d+)px/)?.[1] || Infinity);
    return width >= min && width <= max &&
      (!part.includes('orientation:landscape') || width > height) &&
      (!part.includes('pointer:fine') || pointer === 'fine') &&
      (!part.includes('pointer:coarse') || pointer === 'coarse');
  });
  const media = { matches: false, addEventListener(event, fn) { listener = fn; } };
  const document = {
    querySelector(selector) {
      if (selector === '.planner-workspace') return workspace;
      if (selector === '.planner-sidebar .shot-editor') return editor;
      return preview;
    },
    createComment: () => original,
    body: { classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } } },
    dispatchEvent() { layouts++; }
  };
  vm.runInNewContext(source, {
    document, Event: class {}, requestAnimationFrame(fn) { fn(); return 1; }, cancelAnimationFrame() {},
    window: { matchMedia(expression) { media.matches = query(expression); return media; }, addEventListener() {} }
  });
  return { counts: () => ({ moved, restored, layouts }), classes, narrow() { media.matches = false; listener(); } };
}

test('Mac desktop preview occupies a full-width row and returns to the sidebar on narrow screens', () => {
  const app = setup(1440, 900, 'fine');
  assert.equal(app.counts().moved, 1);
  assert.ok(app.classes.has('planner-preview-below'));
  app.narrow();
  assert.equal(app.counts().restored, 1);
  assert.equal(app.counts().layouts, 2);
});

test('iPad landscape keeps the full-width preview and phone portrait keeps its original placement', () => {
  assert.equal(setup(1024, 768, 'coarse').counts().moved, 1);
  assert.equal(setup(390, 844, 'coarse').counts().moved, 0);
});
