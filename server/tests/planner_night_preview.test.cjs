const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');
const source = read('planner-terrain3d.js');
const between = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const appearance = [
  between('function applySun()', 'let lastCameraHorizontalFov='),
  between('function configureBuildings()', 'function satelliteLayer('),
  between('function isNightPreview()', 'function buildingStatus(')
].join('\n');

function setup(google) {
  const nodes = {
    'sim-sun-toggle': { checked: true },
    'sim-night-preview': { checked: false },
    'sim-sun-status': {},
    'sim-building-style': { value: 'natural' },
    'sim-quality': { value: 'auto' }
  };
  const dayLight = {}, nightLight = {}, entities = { show: true };
  const scene = { globe: { show: !google }, shadowMap: {}, skyAtmosphere: {} };
  const viewer = { scene, entities, isDestroyed: () => false };
  const buildingTileset = { imageBasedLighting: {} }, currentImageryLayer = {};
  const C = {
    Color: { fromCssColorString: color => color },
    Cartesian2: class { constructor(x, y) { Object.assign(this, { x, y }); } },
    Cartesian3: class {
      static fromDegrees() {}
      static normalize() {}
      static negate() {}
    },
    DirectionalLight: class { constructor(options) { Object.assign(this, options); } },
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
    solarAngles: () => ({ azimuth: .9, elevation: .6 }),
    deg: 180 / Math.PI
  });
  vm.runInContext(appearance, ctx);
  return { ctx, nodes, scene, viewer, buildingTileset, currentImageryLayer, nightLight, dayLight };
}

test('night preview tints Google imagery without changing entities, and restores dated sunlight on exit', () => {
  const { ctx, nodes, scene, viewer, buildingTileset, nightLight } = setup(true);
  nodes['sim-night-preview'].checked = true;
  ctx.applyPreviewAppearance();
  assert.equal(scene.backgroundColor, '#172841');
  assert.equal(scene.light, nightLight);
  assert.equal(viewer.shadows, false);
  assert.equal(viewer.entities.show, true);
  assert.match(buildingTileset.style.color, /#6d88b2/);
  assert.match(nodes['sim-sun-status'].textContent, /Night preview/);

  nodes['sim-night-preview'].checked = false;
  ctx.applyPreviewAppearance();
  assert.equal(scene.backgroundColor, '#a8cfe5');
  assert.equal(buildingTileset.style, undefined);
  assert.equal(viewer.shadows, true);
  assert.equal(scene.light.intensity, 1.3);
  assert.match(nodes['sim-sun-status'].textContent, /preview shadows/);
});

test('night preview restores the Re:Earth building palette, imagery and studio light', () => {
  const { ctx, nodes, scene, buildingTileset, currentImageryLayer, dayLight } = setup(false);
  nodes['sim-sun-toggle'].checked = false;
  nodes['sim-night-preview'].checked = true;
  ctx.applyPreviewAppearance();
  assert.equal(scene.skyAtmosphere.show, false);
  assert.ok(currentImageryLayer.brightness < 1);
  assert.match(buildingTileset.style.color, /#8793ae/);

  nodes['sim-night-preview'].checked = false;
  ctx.applyPreviewAppearance();
  assert.equal(scene.skyAtmosphere.show, true);
  assert.equal(currentImageryLayer.brightness, 1);
  assert.equal(currentImageryLayer.saturation, 1);
  assert.equal(scene.light, dayLight);
  assert.match(buildingTileset.style.color, /#d4c8b7/);
});

test('both previews expose an unchecked Night preview toggle next to Sun & shadows', () => {
  for (const page of ['planner-studio.html', 'planner.html']) {
    assert.match(read(page), /Sun &amp; shadows<\/label><label[^>]+><input id="sim-night-preview" type="checkbox"> Night preview/);
  }
});
