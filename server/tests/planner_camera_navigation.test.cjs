const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../static/planner-terrain3d.js'), 'utf8');
const navigation = source.slice(source.indexOf('function installCameraNavigation('), source.indexOf('function cameraAt('));

function setup(ground) {
  const events = {}, views = [];
  const controller = { enableInputs: true };
  const camera = {
    positionCartographic: { longitude: .2, latitude: 1, height: -5 },
    heading: .1, pitch: -.2, roll: 0,
    setView(view) {
      views.push(view);
      const [longitude, latitude, height] = view.destination;
      this.positionCartographic = { longitude, latitude, height };
    }
  };
  const scene = {
    camera,
    screenSpaceCameraController: controller,
    globe: { getHeight: () => ground },
    canvas: { addEventListener: (name, fn) => { events[name] = fn; } },
    preRender: { addEventListener: fn => { events.render = fn; } }
  };
  const context = {
    playing: false, viewer: { scene, camera },
    window: { Cesium: { Cartesian3: { fromRadians: (...args) => args } } }
  };
  vm.createContext(context);
  vm.runInContext(navigation, context);
  context.installCameraNavigation(scene);
  return { camera, controller, context, events, views };
}

test('manual touch and trackpad navigation limit zoom and stop gliding after input', () => {
  const { controller, events } = setup(42);
  assert.equal(controller.inertiaSpin, 0);
  assert.equal(controller.inertiaZoom, 0);
  assert.ok(controller.maximumMovementRatio < .1);
  assert.ok(controller.zoomFactor < 5);
  events.pointermove({ buttons: 0, pointerType: 'mouse' });
  assert.equal(controller.enableCollisionDetection, false);
  events.wheel();
  assert.equal(controller.enableCollisionDetection, true);
});

test('only free navigation clamps the camera above loaded ground and preserves orientation', () => {
  const { camera, context, controller, events, views } = setup(42);
  events.render();
  assert.equal(views.length, 0);

  events.touchmove();
  events.render();
  assert.deepEqual(views[0].destination, [.2, 1, 43]);
  assert.equal(views[0].orientation.heading, camera.heading);
  assert.equal(views[0].orientation.pitch, camera.pitch);

  assert.equal(camera.positionCartographic.height, 43);
  events.render();
  assert.equal(views.length, 1);

  const planned = { destination: [.2, 1, 42] };
  context.setPlannedCameraView(planned);
  assert.equal(controller.enableCollisionDetection, false);
  assert.equal(views.at(-1), planned);
});

test('manual drag uses the ellipsoid floor when terrain tiles are unavailable', () => {
  const { events, views } = setup(undefined);
  events.pointermove({ buttons: 1, pointerType: 'mouse' });
  events.render();
  assert.deepEqual(views[0].destination, [.2, 1, 1]);
});

test('horizon drag and rotation stay bounded even after a stalled frame', () => {
  const { camera, controller, events, views } = setup(10);
  camera.positionCartographic.height = 40;
  events.touchmove();
  controller._offsetPose.time -= 2000;
  camera.positionCartographic.longitude += .02;
  camera.positionCartographic.height = 8000;
  camera.heading += 2;
  events.render();
  const {destination:[lon,,height],orientation} = views[0];
  assert.ok(Math.hypot((lon-.2)*6378137*Math.cos(1),height-40) <= 1.801);
  assert.ok(orientation.heading > .1 && orientation.heading <= .181);
});

test('small drags and heading changes across north keep the native pose', () => {
  const { camera, events, views } = setup(0);
  camera.positionCartographic.height = 20;
  camera.heading = 2*Math.PI-.001;
  events.wheel();
  camera.heading = .001;
  camera.positionCartographic.height += .03;
  events.render();
  assert.equal(views.length,0);
});
