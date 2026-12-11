const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../static/planner-satellite.js'), 'utf8');

function setup(key = '', fetcher = async () => ({ ok: true, json: async () => ({ attribution: 'Provider credits' }) })) {
  const created = [];
  class Element {
    constructor(tag) { this.tag = tag; this.listeners = {}; this.value = ''; this.hidden = false; created.push(this); }
    append() {}
    closest() { return { append() {} }; }
    setAttribute() {}
    addEventListener(name, callback) { (this.listeners[name] ??= []).push(callback); }
    dispatchEvent(event) { for (const fn of this.listeners[event.type] || []) fn(event); }
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    setCustomValidity() {}
  }
  const select = new Element('select'); select.value = 'minimal';
  const status = new Element('status');
  const map = {};
  const layers = [];
  let calls = 0;
  class Event { constructor(type, options) { this.type = type; this.detail = options?.detail; } }
  vm.runInNewContext(source, {
    document: {
      getElementById: id => id === 'basemap-style' ? select : status,
      createElement: tag => new Element(tag), body: { append() {} }, addEventListener() {}, dispatchEvent() {}
    },
    localStorage: { getItem: () => key, setItem() {} }, Event, CustomEvent: Event,
    fetch: async url => { calls++; return fetcher(url); },
    window: { OFFSETPlanner: { getMap: () => map }, L: { tileLayer(url, options) {
      const layer = { url, options, on() {}, addTo(target) { assert.equal(target, map); layers.push(this); }, remove() { this.removed = true; } };
      return layer;
    } } }
  });
  return { select, status, layers, created, calls: () => calls, change(value) { select.value = value; select.dispatchEvent(new Event('change')); } };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('satellite without a key opens configuration and preserves the previous map choice', async () => {
  const app = setup(); app.change('satellite'); await flush();
  assert.equal(app.select.value, 'minimal');
  assert.equal(app.calls(), 0);
  assert.equal(app.created.find(node => node.tag === 'dialog').open, true);
});

test('satellite adds a basemap to the existing editable map with provider attribution', async () => {
  const app = setup('test-key'); app.change('satellite'); await flush();
  assert.equal(app.layers.length, 1);
  assert.equal(app.layers[0].options.attribution, 'Provider credits');
  assert.equal(app.layers[0].options.zoomOffset, -1);
  app.change('standard');
  assert.equal(app.layers[0].removed, true);
});

test('failed key validation restores the previous map and shows an error', async () => {
  const app = setup('test-key', async () => ({ ok: false, status: 403 }));
  app.change('satellite'); await flush();
  assert.equal(app.select.value, 'minimal');
  assert.equal(app.layers.length, 0);
  assert.match(app.status.textContent, /HTTP 403/);
});

test('a late satellite response cannot override a newer standard map selection', async () => {
  let complete;
  const app = setup('test-key', () => new Promise(resolve => { complete = resolve; }));
  app.change('satellite');
  app.change('standard');
  complete({ ok: true, json: async () => ({ attribution: 'Provider' }) });
  await flush();
  assert.equal(app.layers.length, 0);
  assert.equal(app.select.value, 'standard');
});
