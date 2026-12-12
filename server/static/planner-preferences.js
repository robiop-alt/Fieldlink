(() => {
 'use strict';
 // One set of display defaults for Classic planner and Drone Studio.
 // Shot settings, credentials and editing modes have their own owners.
 const key = 'offset-planner-display-preferences-v1';
 const settings = {
  'sim-3d-source': {default: 'google', values: ['google', 'reearth']},
  'sim-imagery': {default: 'street', values: ['street']},
  'sim-building-style': {default: 'original', values: ['original', 'natural', 'contrast']},
  'sim-quality': {default: 'auto', values: ['auto', 'performance', 'quality']},
  'sim-hud-toggle': {default: true},
  'sim-sun-toggle': {default: false},
  'sim-auto-dusk': {default: false}
 };
 let preferences = {};
 try {
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) preferences = saved;
 } catch {}
 const night = document.getElementById('sim-auto-dusk');
 // Follow sunlight until the user explicitly chooses Auto night on or off.
 function followSunlight(enabled) {
  if (night && typeof preferences['sim-auto-dusk'] !== 'boolean') night.checked = enabled;
 }
 for (const [id, setting] of Object.entries(settings)) {
  const node = document.getElementById(id);
  if (!node) continue;
  const valid = value => setting.values ? setting.values.includes(value) : typeof value === 'boolean';
  const value = valid(preferences[id]) ? preferences[id] : setting.default;
  if (setting.values) node.value = value;
  else node.checked = value;
  node.addEventListener('change', () => {
   const next = setting.values ? node.value : node.checked;
   if (!valid(next)) return;
   // Persist only the changed setting, never an automatic source fallback.
   try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    preferences = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
   } catch {}
   preferences[id] = next;
   if (id === 'sim-sun-toggle') followSunlight(next);
   try { localStorage.setItem(key, JSON.stringify(preferences)); } catch {}
  });
 }
 followSunlight(document.getElementById('sim-sun-toggle')?.checked ?? false);
})();
