const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../static/planner-terrain3d.js'), 'utf8');
const controls = source.slice(source.indexOf('let sunShotSignature='), source.indexOf('function applySun('));

test('sun preview uses the local offset before a date is set and follows the dated shot time', t => {
  const original = process.env.TZ;
  process.env.TZ = 'Europe/Oslo';
  t.after(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  const shot = { id: 'A', date: '', time: '12:00' };
  const timezone = {
    options: [],
    append(option) {
      if (!this.options.length) this.value = option.value;
      this.options.push(option);
    }
  };
  const nodes = {
    'sim-sun-utc': timezone,
    'sim-sun-time': { setAttribute() {} },
    'sim-sun-time-label': {},
    'sim-sun-date': {}
  };
  const context = vm.createContext({
    $: id => nodes[id],
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : ['2026-12-12T12:00:00Z'])); }
    },
    core: () => ({ getShot: () => shot, shotTime: () => shot.time }),
    document: { createElement: () => ({}) }
  });
  vm.runInContext(controls, context);

  context.defaultSunControls();
  assert.equal(timezone.value, '1');
  assert.equal(nodes['sim-sun-time'].disabled, true);
  shot.date = '2026-07-15';
  context.defaultSunControls();
  assert.equal(timezone.value, '2');
  assert.equal(nodes['sim-sun-time'].disabled, false);

  shot.date = '2026-03-29';
  shot.time = '01:30';
  context.defaultSunControls();
  assert.equal(timezone.value, '1');
  shot.time = '03:30';
  context.defaultSunControls();
  assert.equal(timezone.value, '2');

  vm.runInContext('sunManualTimezone=true', context);
  timezone.value = '3';
  shot.date = '2026-12-12';
  context.defaultSunControls();
  assert.equal(timezone.value, '3');
});
