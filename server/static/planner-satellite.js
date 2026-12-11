(() => {
  'use strict';
  const select = document.getElementById('basemap-style');
  const keyStore = 'offset-planner-maptiler-key-v1';
  const status = document.getElementById('map-location-status');
  let satellite = null;
  let requestVersion = 0;
  let previousStyle = select.value;

  function savedKey() {
    try { return localStorage.getItem(keyStore) || ''; }
    catch { return ''; }
  }
  function report(message) {
    status.textContent = message;
    status.hidden = !message;
  }
  function restoreStyle() {
    select.value = previousStyle;
    select.dispatchEvent(new Event('change'));
  }

  const settings = document.createElement('button');
  settings.type = 'button';
  settings.className = 'secondary satellite-settings';
  settings.textContent = '⚙';
  settings.title = 'Satellite imagery settings';
  settings.setAttribute('aria-label', settings.title);
  settings.hidden = true;
  select.closest('label').append(settings);

  const dialog = document.createElement('dialog');
  dialog.className = 'satellite-key-dialog';
  const form = document.createElement('form');
  const heading = document.createElement('h2');
  heading.textContent = 'Satellite imagery';
  const label = document.createElement('label');
  label.textContent = 'MapTiler API key';
  const input = document.createElement('input');
  input.type = 'password';
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.required = true;
  input.maxLength = 200;
  label.append(input);
  const help = document.createElement('p');
  help.textContent = 'Uses the same key as the satellite option in 3D settings.';
  const link = document.createElement('a');
  link.href = 'https://cloud.maptiler.com/account/keys/';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Get a MapTiler key ↗';
  const actions = document.createElement('div');
  actions.className = 'satellite-key-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'secondary';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => dialog.close());
  const apply = document.createElement('button');
  apply.type = 'submit';
  apply.textContent = 'Apply';
  actions.append(cancel, apply);
  form.append(heading, label, help, link, actions);
  dialog.append(form);
  document.body.append(dialog);

  function openSettings() {
    input.value = savedKey();
    input.setCustomValidity('');
    dialog.showModal();
    input.focus();
  }
  settings.addEventListener('click', openSettings);
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const key = input.value.trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) {
      input.setCustomValidity('Paste the API key only.');
      input.reportValidity();
      return;
    }
    try { localStorage.setItem(keyStore, key); }
    catch { report('The key could not be saved on this device.'); return; }
    dialog.close();
    document.dispatchEvent(new CustomEvent('offset:maptiler-key-changed', { detail: { source: 'main-map' } }));
    select.value = 'satellite';
    select.dispatchEvent(new Event('change'));
  });

  async function change() {
    const version = ++requestVersion;
    if (select.value !== 'satellite') {
      satellite?.remove();
      satellite = null;
      previousStyle = select.value;
      settings.hidden = true;
      return;
    }
    const key = savedKey();
    if (!key) { restoreStyle(); openSettings(); return; }
    const map = window.OFFSETPlanner?.getMap();
    if (!map) { restoreStyle(); return; }
    settings.hidden = false;
    report('Loading satellite imagery…');
    try {
      const response = await fetch('https://api.maptiler.com/maps/satellite-v4/tiles.json?key=' + encodeURIComponent(key));
      if (!response.ok) throw new Error('Satellite service returned HTTP ' + response.status);
      const metadata = await response.json();
      if (version !== requestVersion || select.value !== 'satellite') return;
      const next = window.L.tileLayer(
        'https://api.maptiler.com/maps/satellite-v4/{z}/{x}/{y}.jpg?key=' + encodeURIComponent(key),
        { tileSize: 512, zoomOffset: -1, maxZoom: 22, maxNativeZoom: 20,
          attribution: metadata.attribution || '© MapTiler · Satellite imagery providers' }
      );
      next.on('tileerror', () => {
        if (satellite === next) report('Some satellite images could not load. Check the connection or MapTiler key.');
      });
      next.addTo(map);
      satellite?.remove();
      satellite = next;
      report('Satellite imagery · MapTiler');
    } catch (error) {
      if (version !== requestVersion) return;
      restoreStyle();
      settings.hidden = false;
      report(error.message + '. Check the satellite key in ⚙.');
    }
  }
  select.addEventListener('change', change);
  document.addEventListener('offset:maptiler-key-changed', event => {
    if (event.detail?.source !== 'main-map' && select.value === 'satellite') change();
  });
})();
