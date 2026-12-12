/* OFFSET Planner · advisory Norwegian drone-zone layer.
 * Source: Luftfartstilsynet / dronesoner.no, NLOD 2.0.
 * This is never a flight-authorization indicator.
 */
(()=>{
'use strict';
const toggle=document.getElementById('airspace-toggle');
const status=document.getElementById('airspace-status');
if(!toggle||!status)return;
// Always start OFF, including browsers that restore checkbox values.
toggle.checked=false;
status.textContent='Drone zone layer off.';
let map=null,layer=null,abort=null,timer=null,requestNumber=0;
let lastBounds='';
const setStatus=(message,kind='info')=>{status.textContent=message;status.dataset.state=kind};
const category=properties=>{
  const code=String(properties.restriction||'').toUpperCase();
  const reasons=Array.isArray(properties.reason)?properties.reason.map(x=>String(x).toUpperCase()):[];
  if(code==='PROHIBITED'||code==='REQ_AUTHORISATION'||code==='NO_FLY'||code==='RESTRICTED')return 'red';
  if(code==='CONDITIONAL'||code==='REQ_NOTIFICATION'||code==='OTHER_RESTRICTION'||reasons.some(x=>/DANGER|ENVIRONMENT|NATURE|WARNING/.test(x)))return 'yellow';
  return 'blue';
};
const style=feature=>{
  const c=category(feature.properties||{});
  const palette={red:'#e45e63',yellow:'#e5bc53',blue:'#5a9dde'};
  return {color:palette[c],weight:1.6,fillColor:palette[c],fillOpacity:c==='red'?.18:.12,opacity:.88};
};
const hiddenZones=new Set();
const picker=document.createElement('details');
picker.className='zone-picker';
picker.hidden=true;
const summary=document.createElement('summary');
const restore=document.createElement('button');
restore.type='button';
restore.className='secondary';
restore.textContent='Show all zones';
const list=document.createElement('div');
list.className='zone-list';
picker.append(summary,restore,list);
toggle.closest('.airspace-controls').append(picker);
let entries=[],popup=null,filterControl=null;
function updateFilterControl(){
  if(!hiddenZones.size){
    filterControl?.remove();
    filterControl=null;
    return;
  }
  if(!filterControl){
    filterControl=L.control({position:'bottomleft'});
    filterControl.onAdd=()=>{
      const button=L.DomUtil.create('button','zone-restore');
      button.type='button';
      L.DomEvent.disableClickPropagation(button);
      button.addEventListener('click',showAll);
      return button;
    };
    filterControl.addTo(map);
  }
  filterControl.getContainer().textContent=hiddenZones.size+' hidden · Show all zones';
}
function zoneKey(feature){
  const props=feature.properties;
  return props.identifier||props.name;
}
function closePopup(){
  if(popup)popup.remove();
  popup=null;
}
function applyVisibility(){
  updateFilterControl();
  for(const entry of entries){
    const hidden=hiddenZones.has(entry.key);
    if(hidden)layer.removeLayer(entry.zone);
    else if(!layer.hasLayer(entry.zone))layer.addLayer(entry.zone);
  }
  layer.bringToBack();
  summary.textContent=hiddenZones.size?'Layers · '+hiddenZones.size+' hidden':'Layers';
  restore.hidden=!hiddenZones.size;
  for(const input of list.querySelectorAll('input'))input.checked=!hiddenZones.has(input.value);
}
function showAll(){
  closePopup();
  hiddenZones.clear();
  applyVisibility();
}
restore.addEventListener('click',showAll);
function buildPicker(){
  list.replaceChildren();
  const unique=new Map(entries.map(entry=>[entry.key,entry.feature.properties]));
  const sorted=[...unique].sort((a,b)=>a[1].name.localeCompare(b[1].name,'nb'));
  for(const [key,props] of sorted){
    const label=document.createElement('label');
    const input=document.createElement('input');
    input.type='checkbox';
    input.value=key;
    input.addEventListener('change',()=>{
      closePopup();
      if(input.checked)hiddenZones.delete(key);
      else hiddenZones.add(key);
      applyVisibility();
    });
    const dot=document.createElement('i');
    dot.className='airspace-dot '+category(props);
    label.append(input,dot,document.createTextNode(props.name));
    list.append(label);
  }
  picker.hidden=!entries.length&&!hiddenZones.size;
  applyVisibility();
}
function zonesAt(point,clicked){
  const coords=[point.lng,point.lat];
  return entries.filter(entry=>!hiddenZones.has(entry.key)&&(
    entry.zone===clicked||entry.bounds.contains(point)&&window.OffsetPopulation.contains(coords,entry.feature)
  )).sort((a,b)=>a.size-b.size);
}
function inspect(point,clicked){
  const hits=zonesAt(point,clicked);
  if(!hits.length)return;
  const content=document.createElement('div');
  content.className='airspace-popup';
  const details=document.createElement('div');
  if(hits.length>1){
    const label=document.createElement('label');
    label.textContent=hits.length+' zones here';
    const select=document.createElement('select');
    for(const [index,entry] of hits.entries()){
      select.add(new Option(entry.feature.properties.name,String(index)));
    }
    select.addEventListener('change',()=>{
      details.replaceChildren(zoneDetails(hits[select.selectedIndex].feature));
      popup?.update();
    });
    label.append(select);
    content.append(label);
  }
  details.append(zoneDetails(hits[0].feature));
  content.append(details);
  if(hiddenZones.size){
    const note=document.createElement('small');
    note.textContent='Zone filters active · '+hiddenZones.size+' hidden';
    content.append(note);
  }
  popup=L.popup({maxWidth:280,maxHeight:260}).setLatLng(point).setContent(content).openOn(map);
}
function zoneDetails(feature){
  const props=feature.properties||{};
  const div=document.createElement('div');
  const title=document.createElement('strong');title.textContent=props.name||'Drone zone';div.append(title);
  for(const [label,value] of [
    ['Restriction',props.restriction],
    ['Reason',Array.isArray(props.reason)?props.reason.join(', '):''],
    ['Altitude',(props.lowerLimit??'?')+'–'+(props.upperLimit??'?')+' '+(props.upperVerticalReference||'')],
    ['Details',props.message],
  ]){
    if(!value)continue;
    const p=document.createElement('p');
    const key=document.createElement('b');key.textContent=label+': ';
    p.append(key,document.createTextNode(String(value)));div.append(p);
  }
  const note=document.createElement('small');note.textContent='Advisory map only · verify NOTAM, AIP and permissions';div.append(note);
  return div;
}
function remove(){
  requestNumber++;
  lastBounds='';
  closePopup();
  entries=[];
  filterControl?.remove();
  filterControl=null;
  picker.hidden=true;
  if(abort){abort.abort();abort=null}
  if(timer){clearTimeout(timer);timer=null}
  if(layer&&map){map.removeLayer(layer);layer=null}
}
async function refresh(force=false){
  if(!map||!toggle.checked)return;
  if(map.getZoom()<7){
    remove();
    setStatus('Zoom in to load drone zones. Verify official sources before flying.','notice');
    return;
  }
  const bounds=map.getBounds();
  const south=bounds.getSouth(),west=bounds.getWest(),north=bounds.getNorth(),east=bounds.getEast();
  if(north-south>8||east-west>12||west < -180||east > 180){
    remove();
    setStatus('Zoom closer to see detailed Norwegian drone zones.','notice');return;
  }
  const params=new URLSearchParams({
    south:south.toFixed(5),west:west.toFixed(5),
    north:north.toFixed(5),east:east.toFixed(5),
  });
  const id=params.toString();
  if(!force&&id===lastBounds)return;
  lastBounds=id;
  if(abort)abort.abort();
  abort=new AbortController();
  const thisRequest=++requestNumber;
  setStatus('Loading official drone zone data…');
  try{
    const result=await fetch('/api/admin/planner/zones?'+id,{credentials:'same-origin',signal:abort.signal,headers:{Accept:'application/json'}});
    if(!result.ok)throw new Error(result.status===422?'Zoom in closer to view zones.':'Official drone-zone data is unavailable.');
    const data=await result.json();
    if(!map||!toggle.checked||thisRequest!==requestNumber)return;
    if(!data||data.type!=='FeatureCollection'||!Array.isArray(data.features))throw Error('Unexpected zone data');
    const next=L.geoJSON(data,{style,interactive:true});
    const nextEntries=next.getLayers().map(zone=>{
      const feature=zone.feature;
      const bounds=zone.getBounds();
      const size=(bounds.getEast()-bounds.getWest())*(bounds.getNorth()-bounds.getSouth());
      zone.on('click',event=>inspect(event.latlng,zone));
      return {zone,feature,bounds,size,key:zoneKey(feature)};
    });
    if(layer)map.removeLayer(layer);
    layer=next.addTo(map);
    entries=nextEntries;
    buildPicker();
    const count=data.features.length;
    const stale=data.stale?' · cached (may be outdated)':'';
    const clipped=data.truncated?' · incomplete at this zoom — zoom in':'';
    setStatus(count+' zone'+(count===1?'':'s')+' in view · source '+(data.source_date||'date unknown')+stale+clipped+' · advisory only. Check active NOTAM.',data.stale||data.truncated?'notice':'ready');
    if(data.stale||data.truncated)status.dataset.state='notice';
  }catch(error){
    if(error.name==='AbortError')return;
    if(thisRequest!==requestNumber)return;
    remove();
    setStatus((error.message||'Could not load drone zones')+' No clearance can be inferred from this map.','error');
  }
}
function schedule(){
  if(timer)clearTimeout(timer);
  timer=setTimeout(()=>refresh(),350);
}
toggle.addEventListener('change',()=>{
  if(!toggle.checked){hiddenZones.clear();picker.open=false;remove();lastBounds='';setStatus('Drone zone layer off.','notice')}
  else{lastBounds='';refresh(true)}
});
document.addEventListener('offset:planner-map-ready',event=>{
  map=event.detail?.map;
  if(!map)return;
  map.on('moveend',schedule);
  if(toggle.checked)refresh(true);
});
window.addEventListener('pageshow',event=>{if(event.persisted){toggle.checked=false;hiddenZones.clear();picker.open=false;remove();lastBounds='';setStatus('Drone zone layer off.','notice')}});
})();
