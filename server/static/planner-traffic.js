(() => {
  'use strict';
  const master = document.getElementById('traffic-master');
  const controls = document.getElementById('traffic-layers');
  const storageKey = 'offset.studio.traffic.v1';
  // Poll only selected layers. The cadence also sets their playback buffer.
  const layers = [
    ['bus', 'Buses', '#55bdf5', 15000], ['tram', 'Trams', '#f398d1', 15000],
    ['ship', 'Ships', '#4bd3cf', 30000], ['aircraft', 'Aircraft', '#ffbc55', 30000],
    ['scooter', 'Available scooters', '#b1dc67', 60000], ['drone', 'Reported drones', '#bf98ff', 30000]
  ];
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
  master.checked = preferences.enabled === true;
  let map, center, timer, generation = 0, lastShot;
  const feeds = layers.map(([id, name, color, interval]) => {
    const label = document.createElement('label');
    label.style.cssText = 'display:flex;align-items:center;gap:.5em;margin:.35em 0';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = (Array.isArray(preferences.layers) ? preferences.layers : ['tram']).includes(id);
    const status = document.createElement('small');
    const swatch = document.createElement('span');
    swatch.textContent = '●';
    swatch.style.color = color;
    swatch.setAttribute('aria-hidden','true');
    label.append(check, swatch, name, status);
    controls.append(label);
    return {id, name, color, interval, check, status, tracks:new Map()};
  });

  function anchor() {
    const route = window.OFFSETPlanner?.getShot()?.route;
    if (route?.length) return L.latLngBounds(route).getCenter();
    return map?.getCenter();
  }
  function remove(track) {
    track.marker.remove();
    if (track.viewer && !track.viewer.isDestroyed()) track.viewer.entities.remove(track.entity);
  }
  function clear(feed) {
    feed.tracks.forEach(remove);
    feed.tracks.clear();
  }
  function position(track, time) {
    const a = track.previous, b = track.latest;
    const t = track.duration ? Math.max(0, Math.min(1, (time-track.start)/track.duration)) : 1;
    return [a.lat+(b.lat-a.lat)*t, a.lon+(b.lon-a.lon)*t, (a.alt||0)+((b.alt||0)-(a.alt||0))*t];
  }
  function draw(feed, now) {
    const viewer = window.OFFSETPlannerPresentation?.viewer();
    for (const [id, track] of feed.tracks) {
      if (now-track.latest.ts > (feed.id==='ship'?300000:120000)) {
        remove(track); feed.tracks.delete(id); continue;
      }
      const [lat, lon, alt] = position(track, now);
      const moved = lat!==track.lat || lon!==track.lon || alt!==track.alt;
      if (moved) track.marker.setLatLng([lat,lon]);
      if (viewer && (moved || track.viewer!==viewer || !viewer.entities.contains(track.entity))) {
        const C = window.Cesium;
        const point = C.Cartesian3.fromDegrees(lon,lat,alt);
        if (track.viewer!==viewer || !viewer.entities.contains(track.entity)) {
          track.viewer = viewer;
          track.entity = viewer.entities.add({name:track.title,position:point,
            point:{pixelSize:9,color:C.Color.fromCssColorString(feed.color),outlineColor:C.Color.BLACK,
              outlineWidth:1,heightReference:track.latest.alt==null?C.HeightReference.CLAMP_TO_GROUND:C.HeightReference.NONE}});
        } else track.entity.position = point;
      }
      track.lat=lat; track.lon=lon; track.alt=alt;
    }
  }
  function accept(feed, rows) {
    const seen = new Set();
    for (const row of rows) {
      seen.add(row.id);
      const track = feed.tracks.get(row.id);
      if (track) {
        if (row.ts > track.latest.ts) {
          const now=Date.now(), gap=row.ts-track.latest.ts;
          const [lat,lon,alt]=position(track,now);
          track.previous={lat,lon,alt};
          track.start=now;
          track.duration=(feed.id==='scooter' || gap>2.5*feed.interval) ? 0 : Math.min(gap,feed.interval);
          track.latest = row;
        }
        continue;
      }
      const title = feed.name+' · '+row.label;
      const tip = document.createElement('span');
      tip.textContent = title;
      const marker = L.circleMarker([row.lat,row.lon],{radius:5,color:'#19212a',weight:1,
        fillColor:feed.color,fillOpacity:1,bubblingMouseEvents:false}).bindTooltip(tip).addTo(map);
      feed.tracks.set(row.id,{previous:row,latest:row,marker,title});
    }
    for (const [id,track] of feed.tracks) if (!seen.has(id)) {
      remove(track); feed.tracks.delete(id);
    }
  }
  async function poll(feed) {
    const version = generation;
    const controller = new AbortController();
    feed.controller = controller;
    feed.status.textContent = 'Updating…';
    const start = Date.now();
    let delay = feed.interval;
    try {
      const params = new URLSearchParams({lat:center.lat.toFixed(4),lon:center.lng.toFixed(4)});
      const response = await fetch('/api/studio/traffic/'+feed.id+'?'+params,{signal:controller.signal});
      if (version!==generation) return;
      if (!response.ok) {
        delay = response.status===429 ? 300000 : 60000;
        throw new Error(response.status===429?'Rate limited':'Source unavailable');
      }
      const {rows,source} = await response.json();
      if (version!==generation) return;
      accept(feed,rows);
      feed.status.textContent = rows.length+' · '+source;
    } catch(error) {
      if (version===generation) feed.status.textContent = error.message==='Rate limited'?'Rate limited':'Source unavailable';
    } finally {
      if (version===generation) {
        feed.controller=null;
        feed.next=Math.max(Date.now()+1000,start+delay);
      }
    }
  }
  function tick() {
    const now=Date.now();
    for (const feed of feeds) if (feed.check.checked) {
      if (!feed.controller && now>=feed.next) poll(feed);
      draw(feed,now);
    }
  }
  function restart() {
    generation++;
    clearInterval(timer);
    center=anchor();
    for (const feed of feeds) {
      feed.controller?.abort();
      feed.controller=null; feed.next=0;
      clear(feed);
      feed.status.textContent='';
    }
    if (map && center && master.checked && !document.hidden && feeds.some(f=>f.check.checked)) {
      tick(); timer=setInterval(tick,80);
    }
  }
  function changed() {
    try { localStorage.setItem(storageKey,JSON.stringify({enabled:master.checked,
      layers:feeds.filter(f=>f.check.checked).map(f=>f.id)})); } catch {}
    restart();
  }
  master.onchange=changed;
  feeds.forEach(f=>f.check.onchange=changed);
  function regionChanged() {
    const shot=window.OFFSETPlanner?.getShot(), next=anchor();
    if (lastShot!==shot || (next && (!center || center.distanceTo(next)>800))) {
      lastShot=shot;
      restart();
    }
  }
  function attach() {
    const next=window.OFFSETPlanner?.getMap();
    if (!next || next===map) return;
    map=next; map.on('moveend',regionChanged); restart();
  }
  document.addEventListener('offset:planner-map-ready',attach);
  document.addEventListener('offset:map-rendered',()=>{attach();regionChanged();});
  document.addEventListener('visibilitychange',restart);
  window.addEventListener('pagehide',()=>{clearInterval(timer);generation++;feeds.forEach(f=>f.controller?.abort());});
  window.addEventListener('pageshow',restart);
  attach();
})();
