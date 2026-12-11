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

test('camera cones use their matching waypoint color across the palette and keep selection styling', () => {
  const paletteStart = planner.indexOf('const waypointColors=');
  const coneEnd = planner.indexOf('function roadMarshals(', paletteStart);
  const iconStart = planner.indexOf('function pointIcon(');
  const iconEnd = planner.indexOf('function updateStats(', iconStart);
  const coneOptions = [];
  const marker = { addTo() { return this; }, bindTooltip() {}, on() {} };
  const context = {
    ensureWaypointSelection() {},
    selectedWaypoints: new Set([1]),
    activeWaypoint: 2,
    coneLayers: [],
    coneHeadingMarker: null,
    map: {},
    document: { querySelector: () => null },
    cones: () => Array.from({ length: 9 }, () => ({ visible: true, mode: 'manual', fov: 50, range: 30 })),
    coneOrigin: () => [60, 11],
    effectiveBearing: () => 0,
    destination: origin => origin,
    selectingWaypoints: false,
    L: {
      divIcon: options => options,
      polygon: (_, options) => ({ addTo() { coneOptions.push(options); return this; } }),
      marker: () => marker
    }
  };
  vm.createContext(context);
  vm.runInContext(planner.slice(paletteStart, coneEnd) + planner.slice(iconStart, iconEnd), context);
  context.renderCones({});
  const icons = Array.from({ length: 9 }, (_, i) => context.pointIcon(i).html);
  assert.equal(coneOptions.length, icons.length);
  const fills = icons.map((icon, i) => {
    assert.match(icon, new RegExp('>' + (i + 1) + '</div>'));
    const fill = icon.match(/--waypoint-fill:(#[0-9a-f]{6})/)[1];
    assert.equal(coneOptions[i].color, fill);
    return fill;
  });
  assert.equal(new Set(fills.slice(0, 8)).size, 8);
  assert.equal(fills[0], fills[8]);
  assert.match(icons[1], /data-selected="true" data-active="false"/);
  assert.match(icons[2], /data-selected="false" data-active="true"/);
  assert.ok(coneOptions[2].fillOpacity > coneOptions[1].fillOpacity);
});
