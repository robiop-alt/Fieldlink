const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');
const terrain = read('planner-terrain3d.js');
const modeCode = terrain.slice(terrain.indexOf('const previewToggle='), terrain.indexOf('function syncShotSpeed()'));

function setup(previewToggle = null) {
  const nodes = { 'preview-3d-toggle': previewToggle };
  const starts = [], closes = [];
  const context = {
    enabled: false, epoch: 0,
    shot: {route: []},
    clearSplitMap() {},
    setExpanded: on => closes.push(on),
    destroy() {},
    overlay() {},
    status() {},
    initialise: async epoch => { starts.push(epoch); },
    document: {dispatchEvent() {}},
    Event
  };
  context.$ = id => {
    if (!(id in nodes)) nodes[id] = {classList: {toggle() {}}};
    return nodes[id];
  };
  context.core = () => ({getShot: () => context.shot});
  context.route = shot => shot.route.filter(Boolean);
  vm.createContext(context);
  vm.runInContext(modeCode, context);
  return {context, nodes, starts, closes};
}

test('Studio automatically starts, stops on an empty route and reopens for a new waypoint', () => {
  const { context, nodes, starts, closes } = setup();
  context.syncAutomaticPreview();
  assert.deepEqual(starts, []);
  context.shot.route.push([59, 10]);
  context.syncAutomaticPreview();
  context.syncAutomaticPreview();
  assert.deepEqual(starts, [1]);
  assert.equal(nodes['shot-preview-view'].hidden, false);

  context.shot.route.pop();
  context.syncAutomaticPreview();
  assert.equal(nodes['shot-preview-view'].hidden, true);
  assert.deepEqual(closes, [false]);

  context.shot.route.push([60, 11]);
  context.syncAutomaticPreview();
  assert.deepEqual(starts, [1, 3]);
});

test('Classic keeps its manual preview toggle and Studio keeps the Expand control', () => {
  assert.match(read('planner.html'), /id="preview-3d-toggle"/);
  const studio = read('planner-studio.html');
  assert.doesNotMatch(studio, /id="preview-3d-toggle"/);
  assert.match(studio, /id="sim-expand"/);

  const toggle = { setAttribute(name, value) { this[name] = value; } };
  const { context, starts } = setup(toggle);
  context.shot.route.push([59, 10]);
  context.syncAutomaticPreview();
  assert.deepEqual(starts, []);
  context.setMode(true);
  assert.equal(toggle['aria-pressed'], 'true');
  assert.deepEqual(starts, [1]);
});
