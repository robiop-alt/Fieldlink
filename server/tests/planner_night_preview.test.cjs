const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');
const source = read('planner-terrain3d.js');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const appearance = [
  between('function applySun(', 'let lastCameraHorizontalFov='),
  between('function configureBuildings()', 'function satelliteLayer('),
  between('function twilightColor(', 'function buildingStatus(')
].join('\n');

function setup(google) {
  const nodes = {
    'sim-sun-toggle': { checked: true },
    'sim-night-preview': { checked: false },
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
    shotSunDate: () => new Date('2026-07-10T14:00:00Z'),
    solarAngles: () => ({ azimuth: .9, elevation: ctx.elevation }),
    elevation: .6, duskAmount: 0, deg: 180 / Math.PI
  });
  vm.runInContext(appearance, ctx);
  return { ctx, nodes, scene, viewer, buildingTileset, currentImageryLayer, nightLight, dayLight };
}

test('night preview tints Google imagery without changing entities, and restores dated sunlight on exit', () => {
  const { ctx, nodes, scene, viewer, buildingTileset, nightLight } = setup(true);
  nodes['sim-night-preview'].checked = true;
  ctx.applySun();
  assert.equal(scene.backgroundColor.toCssHexString(), '#172841');
  assert.equal(scene.light, nightLight);
  assert.equal(viewer.shadows, false);
  assert.equal(viewer.entities.show, true);
  assert.match(buildingTileset.style.color, /#6d88b2/);
  assert.match(nodes['sim-sun-status'].textContent, /Night preview/);

  nodes['sim-night-preview'].checked = false;
  ctx.applySun();
  assert.equal(scene.backgroundColor.toCssHexString(), '#a8cfe5');
  assert.equal(buildingTileset.style, undefined);
  assert.equal(viewer.shadows, true);
  assert.equal(scene.light.intensity, 1.3);
  assert.match(nodes['sim-sun-status'].textContent, /preview shadows/);
});

test('night preview restores the Re:Earth building palette, imagery and studio light', () => {
  const { ctx, nodes, scene, buildingTileset, currentImageryLayer, dayLight } = setup(false);
  nodes['sim-sun-toggle'].checked = false;
  nodes['sim-night-preview'].checked = true;
  ctx.applySun();
  assert.equal(scene.skyAtmosphere.show, false);
  assert.ok(currentImageryLayer.brightness < 1);
  assert.match(buildingTileset.style.color, /#8793ae/);

  nodes['sim-night-preview'].checked = false;
  ctx.applySun();
  assert.equal(scene.skyAtmosphere.show, true);
  assert.equal(currentImageryLayer.brightness, 1);
  assert.equal(currentImageryLayer.saturation, 1);
  assert.equal(scene.light, dayLight);
  assert.match(buildingTileset.style.color, /#d4c8b7/);
});

test('both previews expose unchecked Night preview and Auto dusk toggles next to Sun & shadows', () => {
  for (const page of ['planner-studio.html', 'planner.html']) {
    assert.match(read(page), /Sun &amp; shadows<\/label><label[^>]+><input id="sim-night-preview" type="checkbox"> Night preview<\/label><label[^>]+><input id="sim-auto-dusk" type="checkbox"> Auto dusk/);
  }
});


test('Auto dusk fades after sunset, is independent of solar shadows, and can be switched off', () => {
  const { ctx, nodes, scene, currentImageryLayer, nightLight, dayLight } = setup(false);
  nodes['sim-sun-toggle'].checked = false;
  nodes['sim-auto-dusk'].checked = true;
  ctx.elevation = Math.PI / 180;
  ctx.applySun(true);
  assert.equal(ctx.duskAmount, 0);
  assert.equal(currentImageryLayer.brightness, 1);
  assert.equal(scene.light, dayLight);

  ctx.elevation = -6 * Math.PI / 180;
  ctx.applySun();
  assert.ok(Math.abs(ctx.duskAmount - .5) < 1e-10);
  assert.ok(Math.abs(currentImageryLayer.brightness - .71) < 1e-10);
  assert.match(nodes['sim-sun-status'].textContent, /fading to night/);

  ctx.elevation = -15 * Math.PI / 180;
  ctx.applySun();
  assert.equal(ctx.duskAmount, 1);
  assert.equal(scene.light, nightLight);
  assert.match(nodes['sim-sun-status'].textContent, /Auto dusk · night/);

  nodes['sim-auto-dusk'].checked = false;
  ctx.applySun();
  assert.equal(ctx.duskAmount, 0);
  assert.equal(scene.light, dayLight);
  assert.equal(currentImageryLayer.brightness, 1);
});

test('Auto dusk requires shot date and manual Night preview takes precedence', () => {
  const { ctx, nodes, scene, nightLight } = setup(true);
  nodes['sim-auto-dusk'].checked = true;
  ctx.shotSunDate = () => null;
  ctx.applySun(true);
  assert.equal(ctx.duskAmount, 0);
  assert.match(nodes['sim-sun-status'].textContent, /Set Shot date/);

  nodes['sim-night-preview'].checked = true;
  ctx.applySun();
  assert.equal(ctx.duskAmount, 1);
  assert.equal(scene.light, nightLight);
  assert.match(nodes['sim-sun-status'].textContent, /Night preview/);
});
