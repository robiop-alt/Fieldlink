(() => {
  'use strict';
  const editor = document.getElementById('waypoint-editor');
  const controls = [...editor.querySelectorAll('button[aria-controls]')];
  const bearing = document.getElementById('map-wp-bearing');
  const headingValue = document.getElementById('studio-heading-value');
  const headingFollow = document.getElementById('studio-heading-follow');
  let openControl = null;
  let shot = null;

  function openAdjustment(control) {
    openControl = control;
    for (const button of controls) {
      const expanded = button === openControl;
      button.setAttribute('aria-expanded', String(expanded));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !expanded;
    }
  }

  for (const button of controls) {
    button.addEventListener('click', () => openAdjustment(openControl === button ? null : button));
  }
  editor.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !openControl) return;
    event.preventDefault();
    openControl.focus();
    openAdjustment(null);
  });

  function sync() {
    const next = window.OFFSETPlanner.getShot();
    editor.hidden = !editor.classList.contains('has-waypoint');
    if (shot !== next || editor.hidden) openAdjustment(null);
    shot = next;
    headingValue.textContent = bearing.value + '°';
    headingFollow.hidden = !bearing.disabled;
  }

  document.addEventListener('offset:map-rendered', sync);
  document.addEventListener('offset:shot-rendered', sync);
  document.addEventListener('offset:map-object-selected', () => openAdjustment(null));
  new ResizeObserver(() => window.OFFSETPlanner.getMap()?.invalidateSize({pan: false})).observe(editor);
  sync();
})();
