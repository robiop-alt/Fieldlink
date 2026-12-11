(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const workspace = document.querySelector('.planner-workspace');
  const sidebar = document.querySelector('.planner-sidebar');
  const preview = document.querySelector('.shot-preview-panel');
  const mapPanel = document.querySelector('.map-panel');
  const bar = document.querySelector('.planner-bar');
  if (!workspace || !sidebar || !preview || !mapPanel || !bar) return;

  document.querySelector('.planner-heading strong').firstChild.textContent = 'Drone Studio Premium Pro + 💎 ';
  $('planner-refresh').title = 'Refresh Drone Studio Premium Pro +';
  $('planner-refresh').setAttribute('aria-label', 'Refresh Drone Studio Premium Pro +');
  const classic = document.createElement('a');
  classic.href = '/planner';
  classic.className = 'studio-classic-link';
  classic.textContent = 'Classic planner';
  document.querySelector('.planner-back').before(classic);

  const cameraSlot = document.createElement('section');
  cameraSlot.className = 'studio-camera-slot';
  cameraSlot.setAttribute('aria-label', 'Camera preview');
  cameraSlot.append(preview);
  workspace.append(cameraSlot);
  const empty = document.createElement('p');
  empty.className = 'studio-preview-empty';
  empty.textContent = 'Add waypoints on the map to preview this shot.';
  preview.querySelector('.planner-extra-heading').after(empty);

  // Move the existing editor and controls so their event listeners stay attached.
  const inspector = document.createElement('dialog');
  inspector.className = 'studio-inspector';
  inspector.setAttribute('aria-labelledby', 'studio-inspector-title');
  const inspectorHeader = document.createElement('div');
  inspectorHeader.className = 'studio-inspector-heading';
  const inspectorTitle = document.createElement('h2');
  inspectorTitle.id = 'studio-inspector-title';
  inspectorTitle.textContent = 'Shots & settings';
  const closeInspector = document.createElement('button');
  closeInspector.type = 'button';
  closeInspector.className = 'secondary';
  closeInspector.textContent = 'Close';
  closeInspector.addEventListener('click', () => inspector.close());
  inspectorHeader.append(inspectorTitle, closeInspector);
  inspector.append(inspectorHeader, sidebar);
  document.body.append(inspector);
  const details = document.createElement('button');
  details.type = 'button';
  details.className = 'secondary';
  details.textContent = 'Shots & settings';
  details.addEventListener('click', () => inspector.showModal());
  bar.append(details);
  sidebar.querySelector('.kicker').textContent = 'SHOTS';
  sidebar.querySelector('.sidebar-title h2').textContent = 'Shot list';

  function fold(label, nodes, open = false) {
    const section = document.createElement('details');
    section.className = 'planner-fold';
    section.open = open;
    const summary = document.createElement('summary');
    summary.className = 'planner-fold-label';
    summary.textContent = label;
    section.append(summary, ...nodes.filter(Boolean));
    return section;
  }
  const editor = sidebar.querySelector('.shot-editor');
  for (const [label, selector, open] of [
    ['Shot info', '.shot-info-fields', true],
    ['Waypoint camera', '.cone-settings', false],
    ['Road marshals', '.marshal-panel', false],
    ['Reference image', '.reference-panel', false]
  ]) {
    const content = editor.querySelector(selector);
    if (content) editor.append(fold(label, [content], open));
  }
  const zones = document.querySelector('.airspace-controls');
  editor.append(fold('Drone zones & population', [zones, $('airspace-status'),
    document.querySelector('.population-controls'), $('population-status')]));
  const sun = document.querySelector('.sun-panel');
  if (sun) editor.append(fold('Sun information', [sun]));

  const picker = document.querySelector('.mobile-shot-select');
  picker.className = 'studio-shot-picker';
  picker.querySelector('.mobile-edit-shot')?.remove();
  bar.querySelector('.field').after(picker);
  const options = document.createElement('details');
  options.className = 'studio-plan-options';
  const optionsLabel = document.createElement('summary');
  optionsLabel.textContent = 'Plan options';
  optionsLabel.setAttribute('aria-label', 'Plan options');
  optionsLabel.title = 'Plan options';
  const optionButtons = document.createElement('div');
  optionButtons.className = 'studio-plan-option-buttons';
  optionButtons.append($('new-plan'), $('rename-plan'), $('delete-plan'));
  options.append(optionsLabel, optionButtons);
  const planGroup = document.createElement('div');
  planGroup.className = 'studio-plan-group';
  const planField = bar.querySelector('.field');
  bar.prepend(planGroup);
  planGroup.append(planField, options);
  for (const label of [planField, picker.querySelector('label')]) {
    const caption = document.createElement('span');
    caption.className = 'studio-field-caption';
    caption.textContent = label.firstChild.textContent.trim();
    label.firstChild.replaceWith(caption);
  }
  const actions = document.createElement('div');
  actions.className = 'studio-bar-actions';
  actions.append($('save-state'), $('export-plan'), $('print-plan'), details);
  bar.append(actions);
  const terrain = editor.querySelector('.terrain-panel');
  if (terrain) editor.append(fold('Terrain & elevation', [terrain]));

  function resize() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.OFFSETPlanner?.getMap()?.invalidateSize({ pan: false });
      document.dispatchEvent(new Event('offset:planner-layout'));
    }));
  }
  inspector.addEventListener('close', resize);
  inspector.addEventListener('toggle', resize);
  const opened = new WeakSet();
  function syncPreview() {
    const shot = window.OFFSETPlanner?.getShot();
    const hasWaypoint = shot?.route?.some(point => window.OFFSETPlanner.coordsOk(point));
    empty.hidden = !!hasWaypoint;
    if (!hasWaypoint || opened.has(shot)) return;
    opened.add(shot);
    if ($('preview-3d-toggle').getAttribute('aria-pressed') !== 'true') $('preview-3d-toggle').click();
  }
  document.addEventListener('offset:shot-rendered', syncPreview);
  document.addEventListener('offset:map-rendered', syncPreview);
  document.addEventListener('offset:preview-mode-changed', resize);
  syncPreview();
  resize();
})();
