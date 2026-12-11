const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');

test('Studio keeps the waypoint strip below the toolbar and uses the original shot speed control by Play', () => {
  const page = read('planner-studio.html');
  assert.match(page, /class="map-toolbar"[\s\S]*id="waypoint-editor"[\s\S]*id="planner-map"/);
  assert.match(page, /id="sim-play"[\s\S]*class="studio-shot-speed"[\s\S]*id="sim-speed"[\s\S]*id="sim-reset"/);
  assert.equal([...page.matchAll(/id="sim-speed"/g)].length, 1);
  assert.match(read('planner-terrain3d.js'), /'\.map-panel \.map-toolbar','#waypoint-editor','#planner-map'/);
});

test('Studio opens one adjustment at a time and closes it when a different shot or map object is selected', () => {
  const handlers = {};
  const nodes = {};
  const tools = ['height', 'tilt', 'heading'].map(field => {
    const id = 'studio-waypoint-' + field;
    nodes[id] = { hidden: true };
    return {
      getAttribute: () => id,
      setAttribute: (name, value) => { assert.equal(name, 'aria-expanded'); nodes[id].expanded = value; },
      addEventListener: (_, onClick) => { nodes[id].click = onClick; },
      focus: () => { nodes[id].focused = true; }
    };
  });
  let shot = { id: 'A' };
  let hasWaypoint = true;
  nodes['waypoint-editor'] = {
    querySelectorAll: () => tools,
    classList: { contains: flag => flag === 'has-waypoint' && hasWaypoint },
    addEventListener: (name, fn) => { handlers[name] = fn; }
  };
  nodes['map-wp-bearing'] = { value: '265', disabled: true };
  nodes['studio-heading-value'] = {};
  nodes['studio-heading-follow'] = {};

  vm.runInNewContext(read('planner-studio-waypoints.js'), {
    document: {
      getElementById: id => nodes[id],
      addEventListener: (name, fn) => { handlers[name] = fn; }
    },
    window: { OFFSETPlanner: { getShot: () => shot } },
    ResizeObserver: class { observe() {} }
  });
  const height = nodes['studio-waypoint-height'];
  const tilt = nodes['studio-waypoint-tilt'];
  const heading = nodes['studio-waypoint-heading'];
  assert.equal(nodes['waypoint-editor'].hidden, false);
  assert.equal(nodes['studio-heading-value'].textContent, '265°');
  assert.equal(nodes['studio-heading-follow'].hidden, false);

  height.click();
  assert.equal(height.hidden, false);
  tilt.click();
  assert.equal(height.hidden, true);
  assert.equal(tilt.expanded, 'true');

  handlers['offset:map-rendered']();
  assert.equal(tilt.hidden, false);
  handlers.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(tilt.hidden, true);
  assert.equal(tilt.focused, true);

  heading.click();
  handlers['offset:map-object-selected']();
  assert.equal(heading.hidden, true);

  height.click();
  shot = { id: 'B' };
  handlers['offset:shot-rendered']();
  assert.equal(height.hidden, true);
  hasWaypoint = false;
  handlers['offset:map-rendered']();
  assert.equal(nodes['waypoint-editor'].hidden, true);
});
