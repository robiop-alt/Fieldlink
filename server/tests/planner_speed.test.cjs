const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../static/planner-terrain3d.js'), 'utf8');
function extract(name) {
  const start = source.indexOf('function ' + name + '(');
  return source.slice(start, source.indexOf('\n}', start) + 2);
}

test('timeline duration supports half a metre per second', () => {
  const nodes = {};
  const $ = id => nodes[id] ??= { value: id === 'sim-speed' ? '.5' : '', style: { setProperty() {} }, setAttribute() {} };
  const positions = [];
  const window = { OFFSETPlannerReference: { timeline: (seconds, playing) => positions.push([seconds, playing]) } };
  const context = vm.createContext({ $, playElapsed: 50, playing: true, window });
  vm.runInContext(extract('clock') + '\n' + extract('syncTimeline'), context);
  context.syncTimeline(100);
  assert.deepEqual(positions, [[100, true]]);
  assert.equal($('sim-time-current').textContent, '1:40');
  assert.equal($('sim-time-total').textContent, '3:20');
});

test('flight advances at the selected half-metre speed', () => {
  const callbacks = [];
  const context = vm.createContext({
    viewer: {}, playing: false, enabled: true, overview: false, playElapsed: 0,
    flightData: () => ({ points: [[0, 0], [0, 1]], total: 100 }),
    $: () => ({ value: '.5' }), status() {}, clearTimeout() {}, stillQualityTimer: null,
    applyQuality() {}, updatePlayButton() {}, adaptiveQuality() {}, syncTimeline() {},
    motionDistance: value => value, drawFlight() { return 30; },
    requestAnimationFrame: callback => { callbacks.push(callback); return callbacks.length; }
  });
  vm.runInContext(extract('play'), context);
  context.play();
  callbacks.shift()(1000);
  callbacks.shift()(1100);
  assert.equal(context.playElapsed, .05);
});

test('changing shots restores each speed and keeps the default for a shot with no saved speed', () => {
  const first = {};
  const second = {};
  let active = first;
  let saves = 0;
  const nodes = {};
  const $ = id => nodes[id] ??= {};
  const context = vm.createContext({
    $, core: () => ({ getShot: () => active, save() { saves++; } }),
    syncTimeline() {}, flightData: () => ({ total: 100 })
  });
  vm.runInContext(extract('syncShotSpeed') + '\n' + extract('changeShotSpeed'), context);
  context.syncShotSpeed();
  assert.equal($('sim-speed').value, '3');
  context.changeShotSpeed({ target: { value: '.5' } });
  assert.equal(first.simSpeed, .5);
  active = second;
  context.syncShotSpeed();
  assert.equal($('sim-speed').value, '3');
  context.changeShotSpeed({ target: { value: '6' } });
  active = first;
  context.syncShotSpeed();
  assert.equal($('sim-speed').value, '0.5');
  assert.equal(second.simSpeed, 6);
  assert.equal(saves, 2);
});

test('invalid saved speeds fall back to the default', () => {
  const nodes = {};
  const context = vm.createContext({ $: id => nodes[id] ??= {}, core: () => ({ getShot: () => ({ simSpeed: -2 }) }) });
  vm.runInContext(extract('syncShotSpeed'), context);
  context.syncShotSpeed();
  assert.equal(nodes['sim-speed'].value, '3');
});

test('Orbit Play and scrub move the drone without moving the overview camera', () => {
  const markers = [], callbacks = [], cameras = [];
  const ctx = vm.createContext({
    viewer: {}, playing: false, enabled: true, overview: true, playElapsed: 0,
    flightData: () => ({ shot: {}, points: [[0, 0], [0, 1]], legs: [100], total: 100 }),
    $: () => ({ value: '5' }), status() {}, clearTimeout() {}, stillQualityTimer: null,
    applyQuality() {}, updatePlayButton() {}, adaptiveQuality() {}, syncTimeline() {},
    motionDistance: distance => distance, flightSmoothing: () => 0,
    prepareFlight: () => ({ lats:[0,0], lons:[0,1], heights:[30,30], groundHeights:[0,0],
      fovs:[50,50], headings:[90,90], tilts:[0,0] }),
    smoothSegment: (values, legs, index, t) => values[0]+(values[1]-values[0])*t,
    cameraAt: point => cameras.push(point), updateFlightMarker: point => markers.push(point),
    lensLabel() {}, fpsLabel() {}, setHud() {}, queueStillQuality() {}, clock() {},
    requestAnimationFrame: callback => callbacks.push(callback)
  });
  vm.runInContext(['play','scrubFlight','drawFlight'].map(extract).join('\n'),ctx);
  ctx.play();
  callbacks.shift()(1000);
  callbacks.shift()(1100);
  assert.equal(markers.at(-1)[1], .005);
  ctx.playing=false;
  ctx.scrubFlight(750);
  assert.equal(markers.at(-1)[1], .75);
  assert.equal(ctx.overview,true);
  assert.equal(cameras.length,0);
  ctx.overview=false;
  ctx.scrubFlight(500);
  assert.equal(cameras.at(-1)[1], .5);
});
