const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');
const source = read('planner-terrain3d.js');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const solarCode = between('function solarAngles(', "let sunShotSignature=");
const appearance = [
  solarCode,
  between('function applySun(', 'let lastCameraHorizontalFov='),
  between('function configureBuildings()', 'function satelliteLayer('),
  between('function twilightColor(', 'function buildingStatus(')
].join('\n');

function setup(google) {
  const nodes = {
    'sim-sun-toggle': { checked: true },
    'sim-auto-dusk': { checked: false },
    'sim-sun-status': {},
    'sim-building-style': { value: 'natural' },
    'sim-quality': { value: 'auto' }
  };
  class Color {
    constructor(channels) { this.channels = channels; }
    static fromCssColorString(hex) {
      return new Color(hex.slice(1).match(/../g).map(value => Number.parseInt(value, 16)));
    }
    static lerp(day, night, amount) {
      return new Color(day.channels.map((value, i) => value+(night.channels[i]-value)*amount));
    }
    toCssHexString() {
      return '#'+this.channels.map(value => Math.round(value).toString(16).padStart(2, '0')).join('');
    }
  }
  const dayLight = { color: Color.fromCssColorString('#ffffff'), intensity: 1.25 };
  const nightLight = { color: Color.fromCssColorString('#aac2ee'), intensity: .7 };
  const entities = { show: true };
  const scene = { globe: { show: !google }, shadowMap: {}, skyAtmosphere: {} };
  const viewer = { scene, entities, isDestroyed: () => false };
  const buildingTileset = { imageBasedLighting: {} }, currentImageryLayer = {};
  const C = {
    Color,
    Cartesian2: class { constructor(x, y) { Object.assign(this, { x, y }); } },
    Cartesian3: class {
      static fromDegrees() {}
      static normalize() {}
      static negate() {}
      static lerp() {}
    },
    DirectionalLight: class { constructor(options) { Object.assign(this, { color: Color.fromCssColorString('#ffffff') }, options); } },
    Transforms: { eastNorthUpToFixedFrame() {} },
    Matrix4: { multiplyByPointAsVector() {} },
    Cesium3DTileStyle: class { constructor(options) { Object.assign(this, options); } },
    ShadowMode: { ENABLED: 1, DISABLED: 0 }
  };
  const ctx = vm.createContext({
    $: id => nodes[id],
    window: { Cesium: C },
    viewer, buildingTileset, currentImageryLayer,
    sunSnapshot: { light: dayLight, nightLight },
    defaultSunControls() {},
    core: () => ({ getShot: () => ({}), getActiveWaypoint: () => 0 }),
    route: () => [[60, 11]],
    elevation: -19 * Math.PI / 180, duskAmount: 0, rad: Math.PI / 180, deg: 180 / Math.PI
  });
  vm.runInContext(appearance, ctx);
  ctx.shotSunDate = () => new Date('2026-07-10T14:00:00Z');
  ctx.solarAngles = () => ({ azimuth: .9, elevation: ctx.elevation });
  return { ctx, nodes, scene, viewer, buildingTileset, currentImageryLayer, nightLight, dayLight };
}

test('Auto night tints Google imagery without changing entities and restores regular sunlight on exit', () => {
  const { ctx, nodes, scene, viewer, buildingTileset, nightLight } = setup(true);
  nodes['sim-auto-dusk'].checked = true;
  ctx.applySun();
  assert.equal(scene.backgroundColor.toCssHexString(), '#172841');
  assert.equal(scene.light, nightLight);
  assert.equal(viewer.shadows, false);
  assert.equal(viewer.entities.show, true);
  assert.match(buildingTileset.style.color, /#6d88b2/);
  assert.match(nodes['sim-sun-status'].textContent, /Auto night · night/);

  nodes['sim-auto-dusk'].checked = false;
  ctx.applySun();
  assert.equal(scene.backgroundColor.toCssHexString(), '#a8cfe5');
  assert.equal(buildingTileset.style, undefined);
  assert.equal(viewer.shadows, false);
  assert.equal(scene.light.intensity, .65);
  assert.match(nodes['sim-sun-status'].textContent, /below horizon/);
});

test('night preview restores the Re:Earth building palette, imagery and studio light', () => {
  const { ctx, nodes, scene, buildingTileset, currentImageryLayer, dayLight } = setup(false);
  nodes['sim-sun-toggle'].checked = false;
  nodes['sim-auto-dusk'].checked = true;
  ctx.applySun();
  assert.equal(scene.skyAtmosphere.show, false);
  assert.ok(currentImageryLayer.brightness < 1);
  assert.match(buildingTileset.style.color, /#8793ae/);

  nodes['sim-auto-dusk'].checked = false;
  ctx.applySun();
  assert.equal(scene.skyAtmosphere.show, true);
  assert.equal(currentImageryLayer.brightness, 1);
  assert.equal(currentImageryLayer.saturation, 1);
  assert.equal(scene.light, dayLight);
  assert.match(buildingTileset.style.color, /#d4c8b7/);
});

test('both previews expose only an unchecked Auto night toggle next to Sun & shadows', () => {
  for (const page of ['planner-studio.html', 'planner.html']) {
    assert.match(read(page), /Sun &amp; shadows<\/label><label[^>]+><input id="sim-auto-dusk" type="checkbox"> Auto night/);
    assert.doesNotMatch(read(page), /id="sim-night-preview"/);
  }
});


test('Auto night stays bright until sunset and darkens through blue hour to night', () => {
  const { ctx, nodes, scene, currentImageryLayer, nightLight, dayLight } = setup(false);
  nodes['sim-sun-toggle'].checked = false;
  nodes['sim-auto-dusk'].checked = true;
  ctx.elevation = 6 * Math.PI / 180;
  ctx.applySun(true);
  assert.equal(ctx.duskAmount, 0);
  assert.equal(currentImageryLayer.brightness, 1);
  assert.equal(scene.light, dayLight);

  const brightness = [3, 0, -.8, -1, -4, -5, -6].map(elevation => {
    ctx.elevation = elevation * Math.PI / 180;
    ctx.applySun();
    return currentImageryLayer.brightness;
  });
  assert.deepEqual(brightness.slice(0,3), [1,1,1]);
  assert.ok(brightness[3] < 1);
  for (let i = 4; i < brightness.length; i++) {
    assert.ok(brightness[i - 1] - brightness[i] > .02);
  }
  ctx.elevation = -9 * Math.PI / 180;
  ctx.applySun();
  assert.ok(currentImageryLayer.brightness < brightness.at(-1));
  assert.match(nodes['sim-sun-status'].textContent, /nautical twilight/);

  ctx.elevation = -15 * Math.PI / 180;
  ctx.applySun();
  assert.ok(ctx.duskAmount < 1);
  assert.match(nodes['sim-sun-status'].textContent, /astronomical twilight/);
  ctx.elevation = -19 * Math.PI / 180;
  ctx.applySun();
  assert.equal(ctx.duskAmount, 1);
  assert.equal(scene.light, nightLight);
  assert.match(nodes['sim-sun-status'].textContent, /Auto night · night/);

  nodes['sim-auto-dusk'].checked = false;
  ctx.applySun();
  assert.equal(ctx.duskAmount, 0);
  assert.equal(scene.light, dayLight);
  assert.equal(currentImageryLayer.brightness, 1);
});

test('Auto night requires a shot date', () => {
  const { ctx, nodes } = setup(true);
  nodes['sim-auto-dusk'].checked = true;
  ctx.shotSunDate = () => null;
  ctx.applySun(true);
  assert.equal(ctx.duskAmount, 0);
  assert.match(nodes['sim-sun-status'].textContent, /Set Shot date/);
});

function solarDay(date, offset, latitude, longitude) {
  const nodes = {
    'sim-sun-time-label': { textContent: '00:00' },
    'sim-sun-utc': { value: String(offset) }
  };
  const ctx = vm.createContext({ rad: Math.PI / 180, $: id => nodes[id], core: () => ({ getShot: () => ({ date }) }) });
  vm.runInContext(solarCode, ctx);
  return Array.from({ length: 1440 }, (_, minute) => {
    nodes['sim-sun-time-label'].textContent = [Math.floor(minute / 60), minute % 60]
      .map(part => String(part).padStart(2, '0')).join(':');
    const elevation = ctx.solarAngles(ctx.shotSunDate(), latitude, longitude).elevation * 180 / Math.PI;
    return { elevation, phase: ctx.solarPhase(elevation) };
  });
}

function eveningCrossing(day, threshold) {
  const i = day.findIndex(({ elevation }, minute) => minute > 0 && elevation <= threshold &&
    day[minute - 1].elevation > threshold);
  if (i < 0) return null;
  const before = day[i - 1].elevation;
  return Math.round(i - 1 + (before - threshold) / (before - day[i].elevation));
}

test('Oslo sunset and twilight match winter and summer reference tables to within one minute', () => {
  const winter = solarDay('2026-12-12', 1, 59.9139, 10.7522);
  // timeanddate.com Oslo, Dec 12: 15:11, 16:08, 17:04, 17:55 CET.
  for (const [threshold, expected] of [[-50 / 60, 911], [-6, 968], [-12, 1024], [-18, 1075]]) {
    const actual = eveningCrossing(winter, threshold);
    assert.notEqual(actual, null);
    assert.ok(Math.abs(actual - expected) <= 1, `Elevation ${threshold}: ${actual} vs ${expected}`);
  }
  const summer = solarDay('2026-06-21', 2, 59.9139, 10.7522);
  // timeanddate.com Oslo, Jun 21: 22:43 CEST and no astronomical night.
  assert.ok(Math.abs(eveningCrossing(summer, -50 / 60) - 1363) <= 1);
  assert.equal(eveningCrossing(summer, -18), null);
  assert.equal(summer.some(({ phase }) => phase === 'night'), false);
});

test('Tromsø keeps daylight during midnight sun and can have twilight during polar night', () => {
  const summer = solarDay('2026-06-21', 2, 69.6492, 18.9553);
  assert.ok(summer.every(({ phase }) => phase === 'daylight'));
  const winter = solarDay('2026-12-21', 1, 69.6492, 18.9553);
  assert.equal(winter.some(({ phase }) => phase === 'daylight'), false);
  assert.equal(winter[12 * 60].phase, 'civil twilight');
  assert.equal(winter[0].phase, 'night');
});
