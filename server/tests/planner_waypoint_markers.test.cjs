const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');
const planner = read('planner.js');
const styles = read('planner.css');

test('waypoint symbols sit above route and measurement geometry while tooltips stay on top', () => {
  const pane = planner.match(/createPane\('waypoints'\)\.style\.zIndex='(\d+)'/);
  const measurement = planner.match(/getPane\('measurement'\)\.style\.zIndex='(\d+)'/);
  assert.ok(pane && measurement);
  assert.ok(Number(pane[1]) > Number(measurement[1]));
  assert.ok(Number(pane[1]) > 400 && Number(pane[1]) < 650);
  assert.match(planner, /L\.marker\(p,\{pane:'waypoints',[^\n]+icon:pointIcon\(i\)/);
  assert.match(styles, /map-sketching \.leaflet-waypoints-pane/);
});

test('waypoint colors repeat by waypoint number while active and multiple selection are independent', () => {
  const start = planner.indexOf('function pointIcon(');
  const end = planner.indexOf('\n}', start) + 2;
  const context = {
    ensureWaypointSelection() {},
    selectedWaypoints: new Set([1]),
    activeWaypoint: 2,
    L: { divIcon: options => options }
  };
  vm.createContext(context);
  vm.runInContext(planner.slice(start, end), context);
  const icons = Array.from({ length: 9 }, (_, i) => context.pointIcon(i).html);
  for (let i = 0; i < icons.length; i++) {
    assert.match(icons[i], new RegExp('data-color="' + (i % 8) + '"'));
    assert.match(icons[i], new RegExp('>' + (i + 1) + '</div>'));
    if (i > 0 && i < 8) assert.match(styles, new RegExp('data-color="' + i + '"'));
  }
  assert.match(icons[1], /data-selected="true" data-active="false"/);
  assert.match(icons[2], /data-selected="false" data-active="true"/);
});
