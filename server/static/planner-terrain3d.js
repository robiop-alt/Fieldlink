(()=>{'use strict';
/* OFFSET Shot Simulator v1 — Cesium camera path previsualisation.
   Building volumes come from voluntary OSM tags, not clearance-grade survey.
   Ground is the WGS84 ellipsoid until a licensed terrain source is configured.
   No token or Google Earth scraping. */
const $=id=>document.getElementById(id),core=()=>window.OFFSETPlanner;
const VERSION='1.135.0',BASE='https://cdn.jsdelivr.net/npm/cesium@'+VERSION+'/Build/Cesium/';
let viewer=null,buildingTileset=null,enabled=false,loadingSdk=null,epoch=0;
let terrainProvider=null,terrainHeights=[],terrainSignature='',terrainEpoch=0,terrainReady=false;
let playing=false,raf=0,lastTime=0,playElapsed=0,selectionHandler=null;
let activeFlightPlan=null;
let overview=false,orbitBounds=null,buildingEpoch=0,visibleBuildingTiles=0;
let currentImageryLayer=null,flightMarker=null,flightRadiusCircle=null;
let splitMap=null,splitDrone=null,splitArrow=null,splitFov=null,splitMounts=[];
let sunSnapshot=null,duskAmount=0,cameraFocus=false,aimPreviewFrame=0;
function heightRadiusVisible(){
 try{return localStorage.getItem('offset-planner-drone-radius-visible-v1')!=='off'}
 catch{return true}
}
let lastQualityChange=0,frameInterval=16;
const imageryKeyStore='offset-planner-maptiler-key-v1';
let maptilerKey='';
const ionKeyStore='offset-planner-cesium-ion-read-token-v1';
const GOOGLE_ASSET_ID=2275207;
let ionReadToken='';
try{ionReadToken=localStorage.getItem(ionKeyStore)||''}catch{}
try{maptilerKey=localStorage.getItem(imageryKeyStore)||''}catch{}
let sharedIonTokenPromise=null;
async function loadSharedIonToken(){
 if(sharedIonTokenPromise)return sharedIonTokenPromise;
 sharedIonTokenPromise=(async()=>{
  try{
   const res=await fetch('/api/admin/planner/cesium-token',{
    credentials:'same-origin',cache:'no-store'
   });
   if(!res.ok)throw Error('Shared token not available');
   const data=await res.json();
   if(data.token){
    ionReadToken=data.token;
    $('sim-cesium-hint').textContent='Cesium token available on all your signed-in devices.';
   }else if(ionReadToken){
    // First private device already has a token: securely migrate it once.
    await saveSharedIonToken(ionReadToken);
   }
   $('sim-cesium-key').value=ionReadToken;
  }catch(error){
   console.warn('OFFSET private Cesium key sync unavailable:',error?.message);
   $('sim-cesium-hint').textContent=ionReadToken
    ?'Using local token · shared sync unavailable.'
    :'Enter an ion assets:read token and press Apply to share across devices.';
  }
  return ionReadToken;
 })();
 return sharedIonTokenPromise;
}
async function saveSharedIonToken(token){
 const res=await fetch('/api/admin/planner/cesium-token',{
  method:'PUT',credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({token})
 });
 if(!res.ok)throw Error('Could not save token on OFFSET server ('+res.status+')');
 try{localStorage.removeItem(ionKeyStore)}catch{}
 $('sim-cesium-hint').textContent='Saved for all your signed-in devices · private preview only.';
 return true;
}

const $status=$('sim-status'),$overlay=$('shot-preview-terrain-loading'),$play=$('sim-play');
const rad=Math.PI/180,deg=180/Math.PI;
const valid=p=>core()?.coordsOk(p);
function status(message){$status.textContent=message}
function overlay(message){$overlay.hidden=!message;$overlay.textContent=message||''}
function loadSDK(){
 if(window.Cesium)return Promise.resolve(window.Cesium);
 if(loadingSdk)return loadingSdk;
 loadingSdk=new Promise((resolve,reject)=>{
  window.CESIUM_BASE_URL=BASE;
  if(!document.querySelector('link[data-cesium-offset]')){
   const css=document.createElement('link');css.rel='stylesheet';css.href=BASE+'Widgets/widgets.css';
   css.dataset.cesiumOffset='true';document.head.append(css);
  }
  const script=document.createElement('script');script.async=true;script.src=BASE+'Cesium.js';
  script.onload=()=>window.Cesium?resolve(window.Cesium):reject(Error('Cesium did not initialise'));
  script.onerror=()=>reject(Error('Unable to load the Cesium engine'));
  document.head.append(script);
 }).catch(e=>{loadingSdk=null;throw e});
 return loadingSdk;
}
function bearing(a,b){
 const p1=a[0]*rad,p2=b[0]*rad,d=(b[1]-a[1])*rad;
 return (Math.atan2(Math.sin(d)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(d))*deg+360)%360;
}
function distance(a,b){
 const dlat=(b[0]-a[0])*rad,dlon=(b[1]-a[1])*rad;
 const h=Math.sin(dlat/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(dlon/2)**2;
 return 6371008.8*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function altitude(s,i){
 const n=Number(s?.waypointCones?.[i]?.altitudeAGL??30);
 return Number.isFinite(n)&&n>=0?Math.max(0,Math.min(200,n)):30;
}
function pitch(s,i=core()?.getActiveWaypoint()){
 const wp=s?.waypointCones?.[i]?.tilt;
 const raw=wp===undefined||wp===null||wp===''?s?.simPitch:wp;
 const n=Number(raw);
 return Number.isFinite(n)?Math.max(-85,Math.min(35,n)):-10;
}
function fov(s,index=core()?.getActiveWaypoint()){
 const cone=s?.waypointCones?.[index];
 const lens=Number(core()?.lensFov(s));
 const selected=cone?.lensAuto&&Number.isFinite(lens)&&lens>0?lens:Number(cone?.fov);
 const n=Number.isFinite(selected)&&selected>0?selected:(lens||50);
 return Math.max(5,Math.min(150,n));
}
function route(s){return (s?.route||[]).filter(valid)}
function groundAt(point,index){
 if(Number.isInteger(index)&&Number.isFinite(terrainHeights[index]))return terrainHeights[index];
 if(terrainReady&&viewer&&point){
  const C=window.Cesium;
  const ground=viewer.scene.globe.getHeight(C.Cartographic.fromDegrees(point[1],point[0]));
  if(Number.isFinite(ground))return ground;
 }
 return 0;
}
function heightAboveEllipsoid(s,point,index){return groundAt(point,index)+altitude(s,index)}
async function sampleRouteTerrain(run){
 if(!terrainProvider||!viewer||!enabled)return;
 const s=core()?.getShot(),points=route(s),signature=JSON.stringify(points);
 if(!points.length||terrainSignature===signature)return;
 const request=++terrainEpoch;
 terrainSignature=signature;
 const C=window.Cesium;
 try{
  const positions=points.map(p=>C.Cartographic.fromDegrees(p[1],p[0]));
  await C.sampleTerrainMostDetailed(terrainProvider,positions);
  if(!enabled||!viewer||run!==epoch||request!==terrainEpoch)return;
  terrainHeights=positions.map(p=>Number.isFinite(p.height)?p.height:0);
  renderRoute();
  if(!playing&&!viewer.scene.screenSpaceCameraController.enableCollisionDetection)showCamera();
 }catch(error){
  if(run!==epoch||request!==terrainEpoch||!enabled)return;
  console.warn('OFFSET terrain height sample:',error);
  status('Terrain heights unavailable. Drone altitude is approximate.');
 }
}
function coneBearing(s,index,position=null){
 const points=route(s),p=position||points[index],cone=s?.waypointCones?.[index];
 if(cone?.mode==='target'&&valid(s?.target)&&valid(p))return bearing(p,s.target);
 const manual=Number(cone?.bearing);
 if(Number.isFinite(manual))return ((manual%360)+360)%360;
 return valid(p)&&valid(points[index+1])?bearing(p,points[index+1]):0;
}
function interpolateBearing(a,b,t){
 const delta=((b-a+540)%360)-180;
 return (a+delta*t+360)%360;
}
function cameraDirection(s,index,t=0,position=null){
 const points=route(s),a=coneBearing(s,index,position||points[index]);
 if(index>=points.length-1)return a;
 // A target-following cone should keep looking at the target as the drone moves.
 const next=s?.waypointCones?.[index+1];
 const current=s?.waypointCones?.[index];
 if(current?.mode==='target'&&next?.mode==='target'&&valid(s.target)&&valid(position))
  return bearing(position,s.target);
 return interpolateBearing(a,coneBearing(s,index+1),t);
}
function cameraFov(s,index,t=0){
 if(index>=route(s).length-1)return fov(s,index);
 return fov(s,index)+(fov(s,index+1)-fov(s,index))*t;
}
// Distance-parameterized cubic Hermite curves keep both the position and
// first derivative continuous at waypoints. Every saved waypoint remains fixed.
function smoothSegment(values,legs,index,t,amount){
 const a=Number(values[index]),b=Number(values[index+1]);
 if(amount<=0||!Number.isFinite(a)||!Number.isFinite(b))return a+(b-a)*t;
 const length=Math.max(.001,legs[index]||0);
 const previous=index>0?Math.max(.001,legs[index-1]):length;
 const next=index+1<legs.length?Math.max(.001,legs[index+1]):length;
 const incoming=index>0?(b-values[index-1])/(previous+length):(b-a)/length;
 const outgoing=index+2<values.length?(values[index+2]-a)/(length+next):(b-a)/length;
 const m0=incoming*length*amount,m1=outgoing*length*amount;
 const t2=t*t,t3=t2*t;
 return (2*t3-3*t2+1)*a+(t3-2*t2+t)*m0+
  (-2*t3+3*t2)*b+(t3-t2)*m1;
}
function smoothHeadings(s,points){
 const headings=points.map((p,i)=>coneBearing(s,i,p));
 for(let i=1;i<headings.length;i++){
  const delta=((headings[i]-headings[i-1]+540)%360)-180;
  headings[i]=headings[i-1]+delta;
 }
 return headings;
}
function flightSmoothing(){
 return $('sim-smoothing')?.value==='direct'?0:
  $('sim-smoothing')?.value==='smooth'?.7:1;
}
function motionDistance(timeDistance,total){
 if(total<=0)return 0;
 const u=Math.max(0,Math.min(1,timeDistance/total));
 return total*(u-flightSmoothing()*.11*Math.sin(2*Math.PI*u));
}
function timeForDistance(distance,total){
 if(total<=0||distance<=0)return 0;
 if(distance>=total)return total;
 let lo=0,hi=1;
 for(let i=0;i<18;i++){
  const mid=(lo+hi)/2;
  if(motionDistance(mid*total,total)<distance)lo=mid;else hi=mid;
 }
 return (lo+hi)*.5*total;
}
function prepareFlight(plan){
 if(plan.prepared)return plan.prepared;
 const {shot:s,points}=plan;
 plan.prepared={
  headings:smoothHeadings(s,points),
  lats:points.map(p=>p[0]),lons:points.map(p=>p[1]),
  heights:points.map((p,i)=>altitude(s,i)),
  groundHeights:points.map((p,i)=>groundAt(p,i)),
  fovs:points.map((p,i)=>fov(s,i)),
  tilts:points.map((p,i)=>pitch(s,i))
 };
 return plan.prepared;
}
function flightPathPoint(plan,index,t){
 const {legs}=plan,smooth=flightSmoothing();
 const {lats,lons,heights,groundHeights}=prepareFlight(plan);
 return [
  smoothSegment(lats,legs,index,t,smooth),
  smoothSegment(lons,legs,index,t,smooth),
  smoothSegment(heights,legs,index,t,smooth)+
   smoothSegment(groundHeights,legs,index,t,smooth)
 ];
}
function setHud(info){
 const node=$('sim-camera-hud');
 if(!node)return;
 node.hidden=!enabled||!$('sim-hud-toggle').checked||overview;
 if(node.hidden||!info)return;
 $('sim-hud-waypoint').textContent=info.waypoint;
 $('sim-hud-lens').textContent=info.lens||'Lens —';
 $('sim-hud-fps').textContent=info.fps||'FPS —';
 $('sim-hud-altitude').textContent=Number.isFinite(info.height)?(info.approximate?'≈':'')+Math.round(info.height)+' m AGL':'— m AGL';
 $('sim-hud-heading').textContent='HDG '+String(Math.round((info.heading%360+360)%360)).padStart(3,'0')+'°';
 $('sim-hud-tilt').textContent='Tilt '+Math.round(info.tilt)+'°';
 $('sim-hud-fov').textContent='FOV '+Math.round(info.fov)+'°';
}
function lensLabel(s){return String(s?.lens||'Lens —').slice(0,28)}
function fpsLabel(s){const fps=Number(s?.fps);return Number.isFinite(fps)&&fps>0?'FPS '+fps:'FPS —'}
function updateFlightMarker(position,aglHeight,terrainHeight,cameraHeading=viewer?.camera?.heading*deg,horizontalFov=fov(core()?.getShot())){
 if(!window.Cesium||!position)return;
 if(Number.isFinite(aglHeight)&&aglHeight>=0){
  document.dispatchEvent(new CustomEvent('offset:flight-position',{
   detail:{lat:position[0],lng:position[1],radius:aglHeight}
  }));
 }
 const C=window.Cesium;
 syncSplitMap(position[0],position[1],aglHeight,cameraHeading,horizontalFov);
 if(playing&&!overview&&!manualMapPan&&performance.now()-lastFollowTime>=50){
  lastFollowTime=performance.now();
  core().followCamera(position.slice(0,2));
 }
 if(flightMarker){
  flightMarker.position=C.Cartesian3.fromDegrees(position[1],position[0],position[2]);
  flightMarker.show=overview;
 }
 // One real-world metre horizontally per metre of height above local ground.
 // The ellipse dimensions are radii in metres, never pixel sizes or diameters.
 if(flightRadiusCircle){
  const radius=Number(aglHeight);
  if(!Number.isFinite(radius)||radius<0){flightRadiusCircle.show=false;return}
  const ground=Number.isFinite(terrainHeight)?terrainHeight:position[2]-radius;
  flightRadiusCircle.position=C.Cartesian3.fromDegrees(position[1],position[0],ground);
  flightRadiusCircle.ellipse.semiMajorAxis=Math.max(.1,radius);
  flightRadiusCircle.ellipse.semiMinorAxis=Math.max(.1,radius);
  flightRadiusCircle.ellipse.height=ground+.35;
  flightRadiusCircle.show=overview&&heightRadiusVisible();
 }
}
function renderWaypointTicks(plan=flightData()){
 const layer=$('sim-timeline-waypoints');
 if(!layer)return;
 layer.replaceChildren();
 if(!plan?.total||plan.points.length<2)return;
 let distance=0;
 for(let i=0;i<plan.points.length;i++){
  if(i>0)distance+=plan.legs[i-1]||0;
  const percent=100*timeForDistance(distance,plan.total)/plan.total;
  const mark=document.createElement('button');
  mark.type='button';mark.className='sim-waypoint-tick';
  mark.style.left=percent.toFixed(3)+'%';
  mark.title='Waypoint '+(i+1);
  mark.setAttribute('aria-label','Jump to waypoint '+(i+1));
  mark.addEventListener('click',event=>{
   event.preventDefault();event.stopPropagation();
   core()?.setActiveWaypoint(i);
  });
  layer.append(mark);
 }
}
let stillQualityTimer=null,cameraMoving=false,adaptivePenalty=0;
function deviceQualityProfile(){
 const touch=window.matchMedia('(any-pointer:coarse)').matches||(window.navigator?.maxTouchPoints||0)>1;
 const shortSide=Math.min(window.screen?.width||window.innerWidth,window.screen?.height||window.innerHeight);
 if(touch&&shortSide>=700)return {name:'iPad / tablet',moving:.98,still:1.2,movingError:14,stillError:9,cache:192,pixels:4000000};
 if(touch||window.innerWidth<700)return {name:'Phone',moving:.82,still:1,movingError:20,stillError:14,cache:96,pixels:2300000};
 return {name:'Desktop',moving:1.1,still:1.3,movingError:12,stillError:8,cache:256,pixels:6000000};
}
function applyQuality(){
 if(!viewer||viewer.isDestroyed())return;
 if(viewer.offsetFilm){
  viewer.resolutionScale=1920/Math.max(1,viewer.scene.canvas.clientWidth);
  if(buildingTileset){
   buildingTileset.maximumScreenSpaceError=4;
   buildingTileset.foveatedScreenSpaceError=false;
   buildingTileset.cullRequestsWhileMoving=false;
  }
  return;
 }
 const setting=$('sim-quality')?.value||'auto',profile=deviceQualityProfile();
 const moving=playing||cameraMoving,performanceMode=setting==='performance';
 const navigating=cameraMoving&&!playing&&setting==='auto';
 const base=performanceMode?.68:setting==='quality'?(moving?1.1:1.3):(moving?profile.moving:profile.still);
 const penalty=setting==='auto'&&moving?adaptivePenalty:0;
 const canvas=viewer.scene.canvas;
 const pixelCap=Math.sqrt(profile.pixels/Math.max(1,canvas.clientWidth*canvas.clientHeight));
 viewer.useBrowserRecommendedResolution=true;
 viewer.resolutionScale=Math.min(pixelCap,Math.max(.64,base-penalty-(navigating ? .12 : 0)));
 const error=performanceMode?27:setting==='quality'?(moving?10:7):(moving?profile.movingError+Math.round(penalty*35):profile.stillError);
 if(buildingTileset){
  // Ask for finer source geometry while inspecting a shot. Protect free navigation.
  const refine=cinematicStage&&$('cine-detail').checked&&!performanceMode&&!navigating;
  buildingTileset.maximumScreenSpaceError=refine?Math.max(4,error*(playing ? .8 : .55)):error;
  buildingTileset.cacheBytes=profile.cache*1024*1024;
  buildingTileset.maximumCacheOverflowBytes=Math.min(64,profile.cache/4)*1024*1024;
  buildingTileset.foveatedScreenSpaceError=true;
  buildingTileset.foveatedConeSize=.35;
  buildingTileset.foveatedTimeDelay=.15;
  buildingTileset.cullRequestsWhileMoving=true;
 }
 const scene=viewer.scene;
 const samples=(performanceMode||navigating)?1:moving?2:4;
 if(scene.msaaSupported)scene.msaaSamples=samples;
 const fxaa=scene.postProcessStages?.fxaa;
 if(fxaa)fxaa.enabled=!scene.msaaSupported||samples===1;
 const option=$('sim-quality')?.querySelector('option[value="auto"]');
 if(option)option.textContent='Auto · '+profile.name;
 lastQualityChange=performance.now();
}
function queueStillQuality(){
 clearTimeout(stillQualityTimer);
 stillQualityTimer=setTimeout(()=>{
  stillQualityTimer=null;if(playing)return;
  cameraMoving=false;applyQuality();
 },500);
}
function adaptiveQuality(now,dt){
 frameInterval=frameInterval*.92+dt*.08;
 if($('sim-quality').value!=='auto'||!viewer||now-lastQualityChange<3200)return;
 if(frameInterval>38&&adaptivePenalty<.32){
  adaptivePenalty=Math.min(.32,adaptivePenalty+.08);applyQuality();lastQualityChange=now;
 }else if(frameInterval<24&&adaptivePenalty>0&&now-lastQualityChange>10000){
  adaptivePenalty=Math.max(0,adaptivePenalty-.04);applyQuality();lastQualityChange=now;
 }
}
// Dock the real planner map and its existing controls, preserving Leaflet's
// editable waypoint markers, targets, cones, guards and all event bindings.
const addCameraPoint=$('sim-add-camera-point');
let capturingPoint=false,manualMapPan=false,lastFollowTime=0;
function setupCameraMap(){
 const main=core()?.getMap();
 if(!main||!window.L)return;
 const color='#329bff';
 splitFov=L.polygon([],{color,weight:1.4,fillColor:color,fillOpacity:.17,interactive:false}).addTo(main);
 splitArrow=L.polyline([],{color,weight:2,interactive:false}).addTo(main);
 splitDrone=L.circleMarker([0,0],{radius:6,color:'#fff',weight:2,fillColor:color,fillOpacity:1,interactive:false}).addTo(main);
 main.on('dragstart zoomstart',pauseMapFollow);
}
function pauseMapFollow(){manualMapPan=true}
function clearCameraMap(){
 core()?.getMap()?.off('dragstart zoomstart',pauseMapFollow);
 splitDrone?.remove();
 splitArrow?.remove();
 splitFov?.remove();
 splitDrone=splitArrow=splitFov=null;
 addCameraPoint.hidden=true;
}
function cameraPose(camera){
 const position=camera.positionCartographic;
 return {
  point:[position.latitude*deg,position.longitude*deg],
  height:position.height,heading:(camera.heading*deg+360)%360,
  tilt:camera.pitch*deg,horizontalFov:lastCameraHorizontalFov??fov(core()?.getShot())
 };
}
async function sampleCameraGround(point){
 const C=window.Cesium;
 const position=C.Cartographic.fromDegrees(point[1],point[0],NaN);
 await C.sampleTerrainMostDetailed(terrainProvider,[position]);
 if(!Number.isFinite(position.height))throw Error('Missing terrain height');
 return position.height;
}
function cameraGround(scene,point){
 // The hidden globe can retain very coarse tiles. Use the waypoint terrain provider.
 const sample=scene._offsetGround;
 const exact=sample&&sample.lat===point[0]&&sample.lng===point[1];
 if(!exact&&!scene._offsetSampling&&Date.now()>=(scene._offsetNextSample||0)){
  scene._offsetSampling=true;
  scene._offsetNextSample=Date.now()+150;
  sampleCameraGround(point).then(height=>{
   scene._offsetGround={lat:point[0],lng:point[1],height};
  }).catch(()=>{scene._offsetNextSample=Date.now()+1500})
    .finally(()=>{scene._offsetSampling=false});
 }
 if(!sample||Math.hypot(sample.lat-point[0],sample.lng-point[1])>.0005)return null;
 return sample;
}
function watchCamera(scene){
 let previous=null,lastMapUpdate=0;
 scene.preRender.addEventListener(()=>{
  if(addCameraPoint.hidden!==(overview||!enabled))addCameraPoint.hidden=overview||!enabled;
  if(addCameraPoint.disabled!==(capturingPoint||playing))addCameraPoint.disabled=capturingPoint||playing;
  if(!enabled||overview||playing||!scene.screenSpaceCameraController.enableCollisionDetection){
   previous=null;
   return;
  }
  const pose=cameraPose(scene.camera);
  const [lat,lng]=pose.point;
  // Only throttle the Leaflet overlays and HUD. Cesium still renders every frame.
  const now=Date.now();
  if(previous&&(previous.point[0]!==lat||previous.point[1]!==lng)&&now-lastMapUpdate<45)return;
  const sample=cameraGround(scene,pose.point);
  const lens=core().getShot()?.lens;
  if(previous&&previous.lens===lens&&previous.horizontalFov===pose.horizontalFov&&previous.sample===sample&&previous.point[0]===lat&&previous.point[1]===lng&&previous.height===pose.height&&
     previous.heading===pose.heading&&previous.tilt===pose.tilt)return;
  const moved=!previous||previous.point[0]!==lat||previous.point[1]!==lng||
   previous.heading!==pose.heading||previous.tilt!==pose.tilt||previous.height!==pose.height;
  lastMapUpdate=now;
  previous={...pose,sample,lens};
  const ground=sample?.height;
  const agl=sample?Math.max(0,Math.round((pose.height-ground)*100)/100):NaN;
  updateFlightMarker([lat,lng,pose.height],agl,ground,pose.heading,pose.horizontalFov);
  if(moved){manualMapPan=false;core().followCamera(pose.point)}
  const shot=core().getShot();
  setHud({waypoint:'Free camera',lens:lensLabel(shot),fps:fpsLabel(shot),
   approximate:sample&&(sample.lat!==lat||sample.lng!==lng),height:agl,heading:pose.heading,tilt:pose.tilt,fov:pose.horizontalFov});
 });
}
async function captureCameraPoint(){
 if(!viewer||overview||playing||capturingPoint||!terrainProvider)return;
 const shot=core().getShot(),run=epoch,pose=cameraPose(viewer.camera);
 const {point,heading,horizontalFov}=pose;
 const tilt=Math.round(pose.tilt*1000)/1000;
 if(tilt < -85||tilt>35){
  window.alert('Set camera tilt between −85° and 35° to add a waypoint.');
  return;
 }
 capturingPoint=true;
 addCameraPoint.disabled=true;
 addCameraPoint.textContent='Saving…';
 let sampledHeight;
 try{
  sampledHeight=await sampleCameraGround(point);
 }catch{
  if(run===epoch&&shot===core().getShot())window.alert('Could not read terrain height. Try adding the waypoint again.');
  return;
 }finally{
  capturingPoint=false;
  addCameraPoint.textContent='+ WP';
  addCameraPoint.disabled=playing;
 }
 if(run!==epoch||shot!==core().getShot()||!enabled||playing||overview)return;
 const height=Math.round((pose.height-sampledHeight)*100)/100;
 if(height<0||height>200){
  window.alert('Camera height is '+height+' m above terrain. Move within 0–200 m to add a waypoint.');
  return;
 }
 const points=route(shot);
 if(terrainSignature===JSON.stringify(points)&&terrainHeights.length===points.length){
  terrainHeights.push(sampledHeight);
  terrainSignature=JSON.stringify([...points,point]);
 }
 core().appendPreviewWaypoint(point,height,tilt,heading,horizontalFov);
 core().followCamera(point);
 status('Added WP '+shot.route.length+' · '+height+' m AGL');
}
addCameraPoint.addEventListener('click',captureCameraPoint);
function splitIsActive(){return enabled&&$('sim-layout').value==='split'}
function syncSplitMap(lat,lng,agl,heading,horizontalFov=fov(core()?.getShot())){
 if(!Number.isFinite(lat)||!Number.isFinite(lng))return;
 const at=[lat,lng];
 if(splitDrone)splitDrone.setLatLng(at);
 if(splitArrow){
  const target=[lat+Math.cos((heading||0)*rad)*.00025,
    lng+Math.sin((heading||0)*rad)*.00025/Math.max(.1,Math.cos(lat*rad))];
  splitArrow.setLatLngs([at,target]);
 }
 if(splitFov){
  // Horizontal viewing angle only; the fan's display range is schematic.
  const range=Math.max(30,Math.min(500,(Number(agl)||30)*3));
  const angle=Math.max(5,Math.min(150,Number(horizontalFov)||50)),edge=[];
  for(let k=0;k<=24;k++)edge.push(mapDestination(at,(heading||0)-angle/2+angle*k/24,range));
  splitFov.setLatLngs([at,...edge,at]);
 }

}
function mapDestination(start,heading,metres){
 const d=metres/6371008.8,p=start[0]*rad,l=start[1]*rad,a=heading*rad;
 const lat=Math.asin(Math.sin(p)*Math.cos(d)+Math.cos(p)*Math.sin(d)*Math.cos(a));
 return [lat*deg,(l+Math.atan2(Math.sin(a)*Math.sin(d)*Math.cos(p),Math.cos(d)-Math.sin(p)*Math.sin(lat)))*deg];
}
function restorePreviewFrame(){
 if(!playing&&!overview&&viewer.scene?.screenSpaceCameraController.enableCollisionDetection)return;
 const plan=flightData();
 if(!overview&&plan.total>0)drawFlight(motionDistance(playElapsed,plan.total),plan);
 else showCamera();
}
function syncCameraFocus(){
 const active=splitIsActive();
 $('shot-preview-view').classList.toggle('sim-camera-focus',active&&cameraFocus);
 const button=$('sim-camera-focus');button.hidden=!active;
 button.textContent=cameraFocus?'Show map':'Larger preview';
 button.setAttribute('aria-pressed',String(active&&cameraFocus));
}
function toggleCameraFocus(){
 if(!splitIsActive())return;
 cameraFocus=!cameraFocus;syncCameraFocus();
 requestAnimationFrame(()=>{
  if(splitMap&&!cameraFocus)splitMap.invalidateSize({pan:false});
  if(viewer&&!viewer.isDestroyed()){viewer.resize();updateCameraFrustum();if(!playing)restorePreviewFrame()}
 });
}
function redrawSplitMap(){
 if(!splitMap)return;
 const s=core()?.getShot(),points=route(s);
 if(!points.length)return;
 const i=Math.min(core()?.getActiveWaypoint()||0,points.length-1);
 syncSplitMap(points[i][0],points[i][1],altitude(s,i),cameraDirection(s,i));
}
function setupSplitMap(){
 if(splitMap)return;
 const main=core()?.getMap(),host=$('sim-split-map');
 if(!main)return;
 for(const selector of ['.map-panel .map-top-controls','.map-panel .map-toolbar','#waypoint-editor','#planner-map']){
  const node=document.querySelector(selector);if(!node)continue;
  if(selector==='#waypoint-editor'&&$('planner-map').contains(node))continue;
  const placeholder=document.createComment('OFFSET main map original position');
  node.parentNode.insertBefore(placeholder,node);
  splitMounts.push({node,placeholder});host.append(node);
 }
 splitMap=main;
 redrawSplitMap();
}
function applySplitLayout(){
 const active=splitIsActive();
 syncCameraFocus();
 $('shot-preview-view').classList.toggle('sim-split',active);
 $('sim-split-map').hidden=!active;
 $('sim-split-divider').hidden=!active;
 if(active)setSplitShare(splitShare);
 if(active){
  setupSplitMap();
  requestAnimationFrame(()=>{
   if(!splitMap)return;
   splitMap.invalidateSize({pan:false});
   if(!overview)core().followCamera(cameraPose(viewer.camera).point);
  });
 }else clearSplitMap();
 if(viewer&&!viewer.isDestroyed())requestAnimationFrame(()=>{
  viewer.resize();updateCameraFrustum();
  if(!playing&&!overview)restorePreviewFrame();
 });
}
function clearSplitMap(){
 const main=splitMap;
 cameraFocus=false;syncCameraFocus();
 splitMap=null;
 for(const {node,placeholder} of splitMounts)placeholder.replaceWith(node);
 splitMounts=[];
 $('sim-split-map').hidden=true;
 $('sim-split-divider').hidden=true;
 $('shot-preview-view').classList.remove('sim-split');
 if(main)requestAnimationFrame(()=>main.invalidateSize({pan:false}));
}
// Geometric solar position using the NOAA solar calculator equations (UTC input).
function solarAngles(date,latitude,longitude){
 const day=date.getTime()/86400000;
 const centuries=(day+2440587.5-2451545)/36525;
 const meanLongitude=(280.46646+centuries*(36000.76983+.0003032*centuries))*rad;
 const anomaly=(357.52911+centuries*(35999.05029-.0001537*centuries))*rad;
 const eccentricity=.016708634-centuries*(.000042037+.0000001267*centuries);
 const center=Math.sin(anomaly)*(1.914602-centuries*(.004817+.000014*centuries))+
  Math.sin(2*anomaly)*(.019993-.000101*centuries)+.000289*Math.sin(3*anomaly);
 const node=(125.04-1934.136*centuries)*rad;
 const apparentLongitude=meanLongitude+(center-.00569-.00478*Math.sin(node))*rad;
 const obliquitySeconds=21.448-centuries*(46.815+centuries*(.00059-.001813*centuries));
 const tilt=(23+26/60+obliquitySeconds/3600+.00256*Math.cos(node))*rad;
 const declination=Math.asin(Math.sin(tilt)*Math.sin(apparentLongitude));
 const tiltFactor=Math.tan(tilt/2)**2;
 const equationOfTime=tiltFactor*Math.sin(2*meanLongitude)-2*eccentricity*Math.sin(anomaly)+
  4*eccentricity*tiltFactor*Math.sin(anomaly)*Math.cos(2*meanLongitude)-
  .5*tiltFactor**2*Math.sin(4*meanLongitude)-1.25*eccentricity**2*Math.sin(2*anomaly);
 const phi=latitude*rad,hourAngle=((day-Math.floor(day))*360+longitude-180)*rad+equationOfTime;
 const sineElevation=Math.sin(phi)*Math.sin(declination)+Math.cos(phi)*Math.cos(declination)*Math.cos(hourAngle);
 const elevation=Math.asin(Math.max(-1,Math.min(1,sineElevation)));
 const azimuth=Math.atan2(Math.sin(hourAngle),Math.cos(hourAngle)*Math.sin(phi)-Math.tan(declination)*Math.cos(phi))+Math.PI;
 return {azimuth:azimuth%(2*Math.PI),elevation};
}
// USNO thresholds for a level, unobstructed horizon, in degrees.
const sunsetElevation=-50/60,nightElevation=-18;
function solarPhase(elevation){
 if(elevation>sunsetElevation)return 'daylight';
 if(elevation>-6)return 'civil twilight';
 if(elevation>-12)return 'nautical twilight';
 if(elevation>nightElevation)return 'astronomical twilight';
 return 'night';
}
function shotSunDate(){
 const shot=core()?.getShot();
 const value=shot?.date?shot.date+'T'+$('sim-sun-time-label').textContent:'';
 if(!value)return null;
 const millis=Date.parse(value.length===16?value+':00Z':value+'Z');
 const hours=Number($('sim-sun-utc').value);
 return Number.isFinite(millis)&&Number.isFinite(hours)?new Date(millis-hours*3600000):null;
}
let sunShotSignature='',sunManualTimezone=false;
function defaultSunControls(){
 const timezone=$('sim-sun-utc');
 if(!timezone.options.length){
  for(let half=-24;half<=28;half++){
   const h=half/2,opt=document.createElement('option');
   opt.value=String(h);
   opt.textContent='UTC'+(h>=0?'+':'')+h;
   timezone.append(opt);
  }
 }
 const shot=core()?.getShot();
 const signature=[shot?.id||'',shot?.date||'',shot?.time||''].join('|');
 if(sunShotSignature===signature)return;
 sunShotSignature=signature;
 const date=/^\d{4}-\d{2}-\d{2}$/.test(shot?.date||'')?shot.date:'';
 const time=core()?.shotTime(shot)||'12:00';
 const slider=$('sim-sun-time');
 slider.value=Number(time.slice(0,2))*60+Number(time.slice(3));
 slider.disabled=!shot||!date;
 slider.setAttribute('aria-valuetext',time);
 $('sim-sun-time-label').textContent=time;
 $('sim-sun-date').textContent=date?'Shot date · '+date.split('-').reverse().join('.'):'Set Shot date';
 if(!sunManualTimezone){
  const localDate=date?new Date(date+'T'+time):new Date();
  const offset=Math.round(-localDate.getTimezoneOffset()/30)/2;
  timezone.value=String(offset);
 }
}
function applySun(forceAppearance=false){
 defaultSunControls();
 if(!viewer||viewer.isDestroyed()||!window.Cesium)return;
 const film=viewer.offsetFilm;
 const C=window.Cesium,active=!!film||$('sim-sun-toggle').checked;
 const autoDusk=!!film||$('sim-auto-dusk').checked;
 const points=route(core()?.getShot()),p=points[core()?.getActiveWaypoint()||0]||points[0];
 const date=p?shotSunDate():null;
 window.OFFSETMatch?.update(date,p,solarAngles,sunsetElevation);
 const solar=date&&Number.isFinite(date.getTime())?solarAngles(date,p[0],p[1]):null;
 const elevation=solar?.elevation*deg;
 const daylight=elevation>sunsetElevation;
 // Keep full exposure until sunset, then fade through twilight.
 const daylightRemaining=Math.min(1,Math.max(0,(elevation-nightElevation)/(sunsetElevation-nightElevation)));
 const amount=autoDusk&&solar?1-daylightRemaining**2.2:0;
 if(amount!==duskAmount||forceAppearance===true){
  duskAmount=amount;
  applyPreviewAppearance();
 }
 let light=sunSnapshot?.light;
 let shadows=false,description='Off · studio lighting';
 if(active&&solar){
  const az=solar.azimuth,elev=solar.elevation;
  const h=Math.round(elev*deg),bearing=Math.round(az*deg);
  description='Sun '+h+'° high · '+bearing+'° bearing'+(daylight?' · preview shadows':' · below horizon');
  const enu=C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(p[1],p[0]));
  const sunLocal=new C.Cartesian3(Math.sin(az)*Math.cos(elev),
   Math.cos(az)*Math.cos(elev),Math.sin(elev));
  const fromSun=C.Matrix4.multiplyByPointAsVector(enu,sunLocal,new C.Cartesian3());
  const direction=C.Cartesian3.negate(C.Cartesian3.normalize(fromSun,fromSun),new C.Cartesian3());
  light=new C.DirectionalLight({direction,intensity:daylight?1.3:.65});
  shadows=daylight&&(film?film.weather<2:$('sim-quality').value!=='performance');
 }else if(active&&p){
  description='Set Shot date to preview sunlight';
 }
 if(autoDusk){
  if(!p)description='Add a waypoint for Auto night';
  else if(!solar)description='Set Shot date to preview Auto night';
  else if(!daylight||!active)description='Auto night · '+solarPhase(elevation);
 }
 const nightLight=sunSnapshot?.nightLight;
 if(amount===1)light=nightLight;
 else if(amount>0&&light&&nightLight){
  const direction=C.Cartesian3.lerp(light.direction,nightLight.direction,amount,new C.Cartesian3());
  light=new C.DirectionalLight({
   direction:C.Cartesian3.normalize(direction,direction),
   color:C.Color.lerp(light.color,nightLight.color,amount,new C.Color()),
   intensity:light.intensity+(nightLight.intensity-light.intensity)*amount
  });
 }
 if(light)viewer.scene.light=light;
 $('sim-sun-status').textContent=description;
 viewer.shadows=shadows;
 viewer.scene.shadowMap.enabled=shadows;
 viewer.scene.globe.enableLighting=shadows;
 if(buildingTileset)buildingTileset.shadows=shadows?C.ShadowMode.ENABLED:C.ShadowMode.DISABLED;
}
let lastCameraHorizontalFov=null;
function updateCameraFrustum(horizontalFov=lastCameraHorizontalFov){
 if(!viewer||viewer.isDestroyed()||!window.Cesium||overview)return;
 const C=window.Cesium,canvas=viewer.scene.canvas;
 const width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight);
 const aspect=width/height;
 const horizontal=Number.isFinite(horizontalFov)?horizontalFov:fov(core()?.getShot());
 lastCameraHorizontalFov=horizontal;
 const framing=window.OFFSETPlannerFraming;
 const format=framing.settings(core()?.getShot()).format;
 const chosen=framing.projectionFov(horizontal*rad,{width,height},format);
 viewer.camera.frustum=new C.PerspectiveFrustum({
  fov:chosen,aspectRatio:aspect,near:.2,far:200000
 });
 framing.render();
}
// Cinematic Preview: a single display pass, shared by the monitor and canvas recorder.
const cinematicPanel=document.querySelector('#tool-light .sim-sun-controls');
let cinematicStage=null;
if(cinematicPanel){
 cinematicPanel.insertAdjacentHTML('afterbegin',`
  <label style="gap:7px"><input type="checkbox" id="cine-on" aria-controls="cine-settings"> Cinematic Preview
   <span style="font:600 10px monospace;letter-spacing:1px;color:#9dd9ff;background:#15232e;border:1px solid #41647a;border-radius:4px;padding:2px 5px">ALPHA</span>
  </label>
  <div id="cine-settings" hidden style="flex:1 1 100%;min-width:0">
   <div style="display:flex;gap:8px 14px;flex-wrap:wrap;align-items:center">
    <select id="cine-look" aria-label="Film look" style="width:auto;margin:0"><option value="0">Natural</option><option value="1">Warm</option><option value="-1">Cool</option></select>
    <label style="flex:1;display:flex;align-items:center;gap:8px;min-width:175px">Mix
     <input type="range" id="cine-mix" min="0" max="100" value="85" style="flex:1;min-width:70px;accent-color:#9dd9ff;margin:0">
     <output for="cine-mix" id="cine-percent">85%</output>
    </label>
    <label><input type="checkbox" id="cine-clouds" checked> Clouds</label>
    <label style="display:flex;align-items:center;gap:6px;min-height:34px;white-space:nowrap" title="Local neural sharpening and finer 3D detail where available">
     <input type="checkbox" id="cine-detail"> AI Detail
    </label>
    <label>Reconstruction · Alpha
     <select id="cine-rebuild" style="width:auto;margin:0"><option value="0">Off</option><option value=".35">Low</option><option value=".67">Medium</option><option value="1">High</option></select>
    </label>
    <label><input type="checkbox" id="cine-compare" disabled> Before / After</label>
   </div>
  </div>`);
 $('cine-rebuild').addEventListener('change',()=>{
  $('cine-compare').disabled=!Number($('cine-rebuild').value);
  if($('cine-compare').disabled)$('cine-compare').checked=false;
 });
 $('cine-on').addEventListener('change',()=>{syncCinematic();applyQuality()});
 $('cine-detail').addEventListener('change',applyQuality);
 $('cine-mix').addEventListener('input',()=>{$('cine-percent').textContent=$('cine-mix').value+'%'});
}
const cinematicShader=`
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform float strength;
uniform float lookBias;
uniform float night;
uniform float clouds;
uniform float detailAmount;
uniform float weather;
uniform float filmSeconds;
uniform float cityLights;
uniform vec3 cameraOffset;
uniform vec3 anchorUp;
uniform float rebuild;
uniform float compareMode;
uniform vec3 sceneFacade;
uniform vec3 sceneFoliage;
uniform vec3 sceneScale;
uniform vec3 sceneGrade;
uniform float autumn;
uniform float winter;
uniform vec3 lightRay;
in vec2 v_textureCoordinates;

// 3x3 luminance residual network, 8 ReLU units trained on synthetic
// facade patterns with blur and noise. Center subtraction preserves flat colors.
float cineLuma(vec2 uv){
 return dot(texture(colorTexture,uv).rgb,vec3(.2126,.7152,.0722));
}
float cineDetail(vec2 uv,vec3 center){
 vec2 d=1./vec2(textureSize(colorTexture,0));
 float c=dot(center,vec3(.2126,.7152,.0722));
 vec4 a=vec4(cineLuma(uv-d),cineLuma(uv-vec2(0.,d.y)),
             cineLuma(uv+d*vec2(1.,-1.)),cineLuma(uv-vec2(d.x,0.)))-c;
 vec4 b=vec4(cineLuma(uv+vec2(d.x,0.)),cineLuma(uv+d*vec2(-1.,1.)),
             cineLuma(uv+vec2(0.,d.y)),cineLuma(uv+d))-c;
 float h0=max(0.,dot(a,vec4(-0.098665,0.309979,-0.473600,-0.337609))+dot(b,vec4(0.317112,0.352282,-0.586838,0.058793))+(-0.169368))-(0.000000);
 float h1=max(0.,dot(a,vec4(-0.181987,-0.423918,-0.531068,-0.327356))+dot(b,vec4(-0.011561,-0.488353,0.181143,-0.647351))+(0.069442))-(0.069442);
 float h2=max(0.,dot(a,vec4(-0.613039,0.045399,-0.682443,-0.150985))+dot(b,vec4(0.098813,-0.382762,0.156819,-0.787250))+(0.062701))-(0.062701);
 float h3=max(0.,dot(a,vec4(-0.236764,-1.236175,-1.026961,-0.392785))+dot(b,vec4(-1.251164,-0.439663,-0.946794,0.129451))+(0.094608))-(0.094608);
 float h4=max(0.,dot(a,vec4(-0.556994,-0.130021,-0.800849,0.987990))+dot(b,vec4(-0.151123,-1.021519,-0.191446,0.117264))+(0.083159))-(0.083159);
 float h5=max(0.,dot(a,vec4(0.680661,-0.232163,0.622259,-0.157436))+dot(b,vec4(-0.255695,0.423799,-0.024673,0.646259))+(0.073183))-(0.073183);
 float h6=max(0.,dot(a,vec4(-0.523047,0.232903,0.423696,0.209956))+dot(b,vec4(-0.269982,0.313772,-0.065240,-0.289850))+(-0.217274))-(0.000000);
 float h7=max(0.,dot(a,vec4(0.197943,0.224863,0.140673,-0.126886))+dot(b,vec4(-0.348597,0.507488,-0.109013,0.253108))+(-0.260963))-(0.000000);
 return dot(vec4(h0,h1,h2,h3),vec4(0.035415,0.167435,0.280019,-0.237917))+dot(vec4(h4,h5,h6,h7),vec4(0.274648,-0.342072,0.340037,-0.106011));
}
float cineHash(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float cineNoise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 f=f*f*(3.0-2.0*f);
 return mix(mix(cineHash(i),cineHash(i+vec2(1,0)),f.x),
            mix(cineHash(i+vec2(0,1)),cineHash(i+vec2(1)),f.x),f.y);
}
// Local coordinates measured in metres. Keep all random seeds independent of time.
float vegetation(vec3 c){
 float green=(c.g-max(c.r*.93,c.b*1.04))/max(.09,c.g);
 return smoothstep(.045,.21,green)*smoothstep(.036,.13,c.g);
}
vec3 material(vec3 base,vec3 p,vec3 n,float metres,float green,float pixel){
 float coverage=rebuild*(1.-smoothstep(280.,850.,metres));
 float vertical=1.-smoothstep(.23,.56,abs(n.z));
 float trees=green*(1.-.85*smoothstep(.84,.995,abs(n.z)));
 vec3 rgb=base;
 if(vertical>.001 && green<.96){
  // Two perpendicular projections avoid stretching across corners.
  vec2 facade=vec2(abs(n.x)>abs(n.y)?p.y:p.x,p.z);
  vec2 cell=facade/sceneScale.xy;
  vec2 id=floor(cell),q=fract(cell)-.5;
  float seed=cineHash(id);
  float a=clamp(pixel*.34,.008,.19);
  float bay=cineHash(vec2(id.x,13.));
  float edge=max(abs(q.x)-mix(.19,.31,smoothstep(.1,.8,bay)),abs(q.y)-.306);
  float opening=1.-smoothstep(-a,a,edge);
  float pane=1.-smoothstep(-a,a,edge+.039);
  float bar=1.-smoothstep(.009,.009+a,abs(q.x));
  float curtain=smoothstep(.32,.34,seed)*smoothstep(.22,.26,q.y+seed*.42);
  vec3 glass=mix(base*.20+vec3(.045,.075,.10)*(1.-night),base*.78,seed*.38+curtain*.29);
  glass+=vec3(.07,.10,.13)*smoothstep(-.3,.3,q.y)*(1.-night);
  if(cityLights>.5)glass+=night*step(1.-sceneGrade.x,seed)*mix(vec3(1.,.66,.34),vec3(.88,.89,1.),step(.94,seed))*.94;
  vec2 brick=facade/vec2(.42,.17);
  brick.x+=.5*mod(floor(brick.y),2.);
  float grain=(cineHash(floor(brick))-.5)*(1.-smoothstep(.045,.19,pixel));
  float pier=smoothstep(.39,.46,abs(q.x));
  vec3 masonry=base*(1.+grain*.18-.16*smoothstep(.43,.49,abs(q.y))+.08*pier+.08*(bay-.5));
  if(sceneFacade.x>=0.)masonry=mix(masonry,sceneFacade*(.17+dot(masonry,vec3(.42,.82,.16))),.52);
  vec3 finish=mix(masonry,base*.51,opening);
  finish=mix(finish,glass,pane*(1.-.73*bar));
  float sill=(1.-smoothstep(.012,.012+a,abs(q.y+.33)))*(1.-smoothstep(.26,.29,abs(q.x)));
  finish+=base*.26*sill;
  rgb=mix(base,finish,vertical*(1.-green)*coverage);
 }
 if(trees>.005){
  // Layered crown, branch and leaf scales in a fixed oblique projection.
  vec2 b=vec2(p.x+.43*p.y,p.z+.69*p.y);
  float crown=cineNoise(b*.41/sceneScale.z);
  float branch=cineNoise(b*1.61+crown*1.9);
  float leaf=cineNoise(b*6.7+branch*2.);
  float fleck=cineNoise(b*17.+leaf);
  float light=.46*crown+.31*branch+.23*mix(.5,leaf,1.-smoothstep(.09,.29,pixel));
  float shade=smoothstep(.19,.81,light);
  vec3 tint=mix(vec3(.22,.32,.19),vec3(.83,.95,.48),shade);
  if(sceneFoliage.x>=0.)tint=mix(tint,sceneFoliage*(.58+1.86*shade),.65);
  tint=mix(tint,vec3(.98,.54,.18)*(.36+shade),autumn*smoothstep(.34,.73,crown));
  tint=mix(tint,vec3(.55,.52,.45)*(.5+shade),winter*.68);
  if(weather==4.)tint=mix(tint,vec3(1.32,1.36,1.41),smoothstep(.47,.74,light)*.8);
  float value=clamp(dot(base,vec3(.28,.57,.15)),.05,.66);
  vec3 foliage=tint*(value*1.65+.05)*(1.+(fleck-.5)*.52*(1.-smoothstep(.04,.14,pixel)));
  foliage*=.85+.36*branch;
  rgb=mix(rgb,foliage,coverage*trees);
 }
 return rgb;
}
// Locate the nearest visible strip of foliage, then extend its silhouette
// by a varying physical distance. Sample depth only on the leafy side.
vec3 crownEdge(vec2 uv,vec3 color,vec3 ray,float range,mat3 basis){
 vec2 size=vec2(textureSize(depthTexture,0));
 vec3 origin=basis*cameraOffset;
 vec3 direction=basis*ray;
 float nearest=range;
 for(int i=0;i<4;i++){
  vec2 side=i==0?vec2(0,-1):i==1?vec2(-1,0):i==2?vec2(1,0):vec2(0,1);
  vec2 stepUV=side*size.y*(i==0?.052:.032)/size;
  vec2 st=uv+stepUV;
  vec3 c=texture(colorTexture,st).rgb;
  if(vegetation(c)<.35)continue;
  float z=texture(depthTexture,st).r;
  if(z>=1.)continue;
  vec4 e=czm_windowToEyeCoordinates(st*size,z);
  float dist=length(e.xyz)/max(abs(e.w),.000001);
  if(dist>270.||dist+1.>nearest)continue;
  float lo=0.,hi=1.;
  for(int j=0;j<5;j++){
   float mid=(lo+hi)*.5;
   if(vegetation(texture(colorTexture,uv+stepUV*mid).rgb)>.35)hi=mid;
   else lo=mid;
  }
  st=uv+stepUV*hi;
  z=texture(depthTexture,st).r;
  if(z>=1.)continue;
  e=czm_windowToEyeCoordinates(st*size,z);
  vec3 v=basis*(czm_inverseViewRotation*(e.xyz/max(abs(e.w),.000001)));
  dist=length(v);
  if(dist+1.>nearest)continue;
  vec3 edge=origin+v;
  vec3 pos=origin+direction*dist;
  vec2 b=edge.xz+edge.y*vec2(.43,.69);
  vec2 coord=pos.xz+pos.y*vec2(.43,.69);
  float bulge=pow(cineNoise(b*.31),1.5);
  float radius=(.12+(i==0?4.1:2.1)*bulge+.53*cineNoise(b*1.6))*sceneScale.z;
  float rim=cineNoise(coord*5.)*.54+cineNoise(coord*13.)*.28;
  float alpha=smoothstep(-.12,.16,radius+rim-.46-length(pos-edge));
  if(alpha<.01)continue;
  float height=clamp((pos.z-edge.z)/radius,-1.,1.);
  vec3 leaves=material(c,pos,vec3(0.,1.,0.),dist,1.,dist/size.y);
  color=mix(color,leaves*(.87+.27*height),alpha*(1.-smoothstep(.81,1.,hi))*(1.-smoothstep(150.,270.,dist)));
  nearest=dist;
 }
 return color;
}
// Precipitation is driven by the file timestamp, independent of render speed.
float precipitation(vec2 uv,float layer,bool snow){
 vec2 p=uv*vec2(1.778,1.)*(snow?38.:76.)/layer;
 p.x-=p.y*(snow?.12:.2);
 p.y+=filmSeconds*(snow?4.:54.)*layer;
 if(snow)p.x+=.28*sin(p.y*.15+filmSeconds*1.8);
 vec2 id=floor(p);
 vec2 d=fract(p)-.22-.56*vec2(cineHash(id),cineHash(id+13.));
 d*=snow?vec2(1.):vec2(1.,.12);
 return (1.-smoothstep(.012,snow?.082:.043,length(d)))*step(.68,cineHash(id+7.));
}
void main(){
 vec2 uv=v_textureCoordinates;
 vec4 src=texture(colorTexture,uv);
 float depth=texture(depthTexture,uv).r;
 vec4 eye=czm_windowToEyeCoordinates(gl_FragCoord.xy,depth);
 vec3 ray=normalize(czm_inverseViewRotation*eye.xyz);
 vec3 up=normalize(czm_viewerPositionWC);
 float altitude=dot(ray,up);
 float facing=max(dot(ray,lightRay),0.0);
 float lowSun=1.0-smoothstep(.0,.48,dot(up,lightRay));
 float warm=lowSun*pow(facing,4.0);
 vec3 horizon=mix(vec3(.84,.88,.91),vec3(1.,.69,.44),warm);
 horizon=mix(horizon,vec3(.12,.18,.28),night);
 vec3 rgb=src.rgb;
 vec3 eastAxis=normalize(cross(vec3(0.,0.,1.),anchorUp));
 mat3 basis=transpose(mat3(eastAxis,cross(anchorUp,eastAxis),anchorUp));
 float metres=depth>=1.?1.e6:length(eye.xyz)/max(abs(eye.w),.000001);
 vec3 local=basis*(cameraOffset+ray*metres);
 vec3 dx=dFdx(local),dy=dFdy(local);
 vec3 normal=cross(dx,dy);
 normal/=max(length(normal),.000001);
 float pixel=min(length(dx),length(dy));
 bool reconstruct=rebuild>.001 && (compareMode<.5||uv.x>.5);
 bool grey=weather>=2.;
 vec3 mist=mix(vec3(.72,.76,.80),vec3(.085,.115,.17),night);
 if(depth>=1.0){
  float t=1.-exp(-max(altitude,0.)*3.4);
  rgb=mix(horizon,mix(vec3(.18,.43,.71),vec3(.018,.04,.10),night),t);
  if(clouds>.5 && altitude>.005){
   // World-space directions keep cloud features fixed as the camera rotates.
   vec3 east=normalize(cross(vec3(0.,0.,1.),up));
   vec2 p=vec2(dot(ray,east),dot(ray,cross(up,east)))*2.4/(altitude+.09);
   float n=.54*cineNoise(p)+.27*cineNoise(p*2.13)+.13*cineNoise(p*4.35)+.06*cineNoise(p*9.1);
   float cover=smoothstep(.49,.78,n)*smoothstep(.005,.16,altitude);
   vec3 cloud=mix(vec3(.72,.76,.82),vec3(1.,.99,.96),smoothstep(.45,.75,n));
   rgb=mix(rgb,mix(cloud,vec3(.08,.115,.18),night),cover*.88);
  }
  rgb+=vec3(1.,.85,.65)*(.15*pow(facing,12.)+.36*pow(facing,240.))*(1.-night);
  if(grey)rgb=mix(mist,rgb,weather==5.?.02:.19);
  rgb=mix(src.rgb,rgb,smoothstep(-.16,-.01,altitude));
 }else{
  if(detailAmount>0.){
   float correction=clamp(cineDetail(uv,src.rgb),-.095,.095);
   rgb=clamp(rgb+correction*detailAmount,0.,1.);
  }
  if(reconstruct && metres<850.)
   rgb=material(rgb,local,normal,metres,vegetation(src.rgb),pixel);
  float haze=min(.58,1.-exp(-max(metres-50.,0.)*.00025));
  if(grey){
   rgb=mix(rgb,vec3(dot(rgb,vec3(.3,.59,.11))),.32);
   rgb*=weather==3.?vec3(.69,.75,.83):vec3(.86,.9,.95);
   haze=1.-exp(-metres*(weather==5.?.006:weather==4.?.002:.001));
  }
  if(!reconstruct && cityLights>.5 && night>.001){
   vec2 grid=vec2(abs(normal.x)>abs(normal.y)?local.y:local.x,local.z)/vec2(3.,3.3);
   float seed=cineHash(floor(grid));
   vec2 cell=abs(fract(grid)-.5);
   float glow=1.-smoothstep(.15,.3,max(cell.x,cell.y));
   float wall=1.-smoothstep(.28,.55,abs(normal.z));
   rgb+=mix(vec3(1.,.64,.29),vec3(.83,.88,1.),step(.94,seed))
    *night*wall*step(.72,seed)*glow*(1.-smoothstep(180.,850.,metres))*.86;
  }
  rgb=mix(rgb,grey?mist:horizon,haze);
 }
 if(reconstruct && rebuild>.5 && vegetation(src.rgb)<.5)
  rgb=crownEdge(uv,rgb,ray,metres,basis);
 float luma=dot(rgb,vec3(.2126,.7152,.0722));
 rgb=mix(vec3(luma),rgb,.92);
 rgb=mix(rgb,rgb*rgb*(3.-2.*rgb),.19)+.014;
 rgb+=vec3(.07,.012,-.068)*lookBias*(.25+.75*luma);
 if(reconstruct){
  rgb=(rgb-.38)*sceneGrade.z+.38;
  rgb+=sceneGrade.y*vec3(.095,.016,-.085)*(.24+.76*luma);
 }
 rgb*=1.-.16*dot(uv-.5,uv-.5);
 if(weather==3.||weather==4.){
  bool snow=weather==4.;
  float drops=precipitation(uv,1.,snow)+precipitation(uv,1.85,snow);
  rgb=mix(rgb,vec3(.88,.92,1.),drops*(snow?.74:.34)*(1.-night*.52));
 }
 out_FragColor=vec4(mix(src.rgb,clamp(rgb,0.,1.),strength),src.a);
 if(compareMode>.5 && abs(uv.x-.5)<1./float(textureSize(colorTexture,0).x))
  out_FragColor=vec4(.95,.97,1.,1.);
}`;
function syncCinematic(){
 if(!cinematicPanel)return;
 const toggle=$('cine-on');
 $('cine-settings').hidden=!toggle.checked;
 if(!viewer||viewer.isDestroyed())return;
 const scene=viewer.scene,C=window.Cesium;
 if(!toggle.checked){
  if(cinematicStage)scene.postProcessStages.remove(cinematicStage);
  cinematicStage=null;
  return;
 }
 if(cinematicStage)return;
 try{
  if(!scene.context.depthTexture)throw Error('Depth texture unavailable');
  const direction=new C.Cartesian3(),delta=new C.Cartesian3(),up=new C.Cartesian3();
  let anchor=scene.camera.positionWC.clone(),lastPoint='';
  function origin(){
   const p=window.OFFSETPlanner?.getShot()?.route?.[0];
   if(p&&lastPoint!==String(p)){
    anchor=C.Cartesian3.fromDegrees(p[1],p[0]);
    lastPoint=String(p);
   }
   return anchor;
  }
  const palette={},fallback=new C.Cartesian3(-1,-1,-1);
  let lastProfile;
  function paletteValue(name){
   const profile=window.OFFSETSceneAnalysis?.active();
   if(profile!==lastProfile||!palette.scale){
    lastProfile=profile;
    const color=hex=>hex?new C.Cartesian3(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)):fallback;
    palette.facade=color(profile?.facade);palette.foliage=color(profile?.foliage);
    palette.scale=new C.Cartesian3(profile?.bayM??2.85,profile?.floorM??3.3,profile?.crown??1);
    palette.grade=new C.Cartesian3(profile?.lit??.28,profile?.warmth??0,profile?.contrast??1);
   }
   return palette[name];
  }
  cinematicStage=scene.postProcessStages.add(new C.PostProcessStage({
   name:'offset_cinematic_alpha',fragmentShader:cinematicShader,
   uniforms:{
    sceneFacade:()=>paletteValue('facade'),
    sceneFoliage:()=>paletteValue('foliage'),
    sceneScale:()=>paletteValue('scale'),
    sceneGrade:()=>paletteValue('grade'),
    strength:()=>viewer.offsetFilm?1:Number($('cine-mix').value)/100,
    weather:()=>viewer.offsetFilm?.weather??-1,
    cityLights:()=>viewer.offsetFilm?.lights?1:0,
    filmSeconds:()=>viewer.offsetFilm?.seconds||0,
    cameraOffset:()=>C.Cartesian3.subtract(scene.camera.positionWC,origin(),delta),
    anchorUp:()=>C.Cartesian3.normalize(origin(),up),
    rebuild:()=>viewer.offsetFilm?.rebuild??Number($('cine-rebuild').value),
    compareMode:()=>!viewer.offsetFilm&&$('cine-compare').checked&&!document.querySelector('.sim-recording')?1:0,
    winter:()=>{
     const month=Number(window.OFFSETPlanner?.getShot()?.date?.slice(5,7));
     return month===12||month===1||month===2?1:0;
    },
    autumn:()=>{
     const month=Number(window.OFFSETPlanner?.getShot()?.date?.slice(5,7));
     return month===10?.85:month===9||month===11?.45:0;
    },
    lookBias:()=>Number($('cine-look').value),
    detailAmount:()=>viewer.offsetFilm||$('cine-detail').checked?1:0,
    clouds:()=>viewer.offsetFilm?(viewer.offsetFilm.weather?1:0):$('cine-clouds').checked?1:0,
    night:()=>duskAmount,
    lightRay:()=>C.Cartesian3.negate(scene.light.direction,direction)
   }
  }));
 }catch(error){
  toggle.checked=false;
  $('cine-settings').hidden=true;
  status('Cinematic Preview unavailable on this device.');
  console.warn(error);
 }
}

function installCameraNavigation(scene){
 const controller=scene.screenSpaceCameraController;
 controller.inertiaSpin=0;
 controller.inertiaTranslate=0;
 controller.inertiaZoom=0;
 controller.maximumMovementRatio=.0605;
 controller.zoomFactor=3.75;
 controller.minimumZoomDistance=1;
 controller.enableCollisionDetection=false;
 const startNavigation=event=>{
  if(playing||!controller.enableInputs)return;
  controller._offsetInput=true;
  if(event?.type==='wheel'||event?.touches?.length>1||event?.buttons===2)controller._offsetZoom=true;
  if(!controller.enableCollisionDetection)controller._offsetPose=navigationPose(scene.camera);
  controller.enableCollisionDetection=true;
 };
 scene.canvas.addEventListener('wheel',startNavigation,{passive:true,capture:true});
 scene.canvas.addEventListener('touchmove',startNavigation,{passive:true,capture:true});
 scene.canvas.addEventListener('pointermove',event=>{
  if(event.buttons||event.pointerType==='touch')startNavigation(event);
 },{passive:true,capture:true});
 scene.preRender.addEventListener(()=>{
  if(controller.enableCollisionDetection&&controller.enableInputs&&!playing){
   limitNavigation(scene,controller._offsetPose,controller._offsetInput);
   keepCameraAboveGround(scene);
   controller._offsetPose=navigationPose(scene.camera);
  }else controller._offsetPose=null;
  controller._offsetInput=false;
  controller._offsetZoom=false;
  window.OFFSETMatch?.draw(scene);
 });
}
function navigationPose(camera){
 const {longitude,latitude,height}=camera.positionCartographic;
 return {longitude,latitude,height,heading:camera.heading,pitch:camera.pitch,roll:camera.roll,time:Date.now()};
}
function limitNavigation(scene,previous,input){
 if(!previous)return;
 // A distant horizon pick can turn a tiny drag into a kilometre-scale orbit.
 // Bound the actual camera displacement before rendering, including after a stalled frame.
 const camera=scene.camera,next=navigationPose(camera);
 const dt=Math.max(.008,Math.min(.05,(next.time-previous.time)/1000));
 const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
 const dx=wrap(next.longitude-previous.longitude),dy=next.latitude-previous.latitude;
 const dz=next.height-previous.height;
 const distance=Math.hypot(dx*Math.cos(previous.latitude)*6378137,dy*6378137,dz);
 const dh=wrap(next.heading-previous.heading),dp=next.pitch-previous.pitch,dr=wrap(next.roll-previous.roll);
 const angle=Math.hypot(dh,dp,dr);
 if(!distance&&!angle)return;
 const ground=scene.globe.getHeight(previous);
 const agl=previous.height-(Number.isFinite(ground)?ground:0);
 // Only accelerate deliberate free-camera gestures. Keep the original
 // limit for distant picks, orbit navigation and collision corrections.
 const free=input&&typeof overview!=='undefined'&&!overview&&distance<100&&angle<.7;
 const baseSpeed=Math.min(240,Math.max(20,agl*2.4));
 const speed=free?(baseSpeed+Math.min(540,Math.max(75,agl*6)))/2:baseSpeed;
 const horizontal=Math.hypot(dx*Math.cos(previous.latitude)*6378137,dy*6378137);
 // Cesium keeps the picked ground point under the finger. Increasing the
 // resulting displacement makes it reverse direction on the next frame.
 // Raise only the pan ceiling and never move beyond the native camera pose.
 const pan=free&&!scene.screenSpaceCameraController._offsetZoom&&horizontal>Math.abs(dz)&&angle<.01;
 const vertical=distance>0?Math.min(1,speed*dt/distance):1;
 const move=pan?Math.min(1,1.4*speed*dt/distance):vertical;
 const turn=angle>0?Math.min(1,(free?4.1:3.2)*dt/angle):1;
 if(move===1&&vertical===1&&turn===1)return;
 camera.setView({
  destination:window.Cesium.Cartesian3.fromRadians(previous.longitude+dx*move,
   previous.latitude+dy*move,previous.height+dz*vertical),
  orientation:{heading:previous.heading+dh*turn,pitch:previous.pitch+dp*turn,roll:previous.roll+dr*turn}
 });
}
function keepCameraAboveGround(scene){
 const camera=scene.camera,position=camera.positionCartographic;
 if(!position)return;
 // Cesium handles loaded photogrammetry. Keep a terrain or ellipsoid floor
 // even if the visible tileset has a gap or is still streaming.
 const terrainHeight=scene.globe.getHeight(position);
 const floor=(Number.isFinite(terrainHeight)?terrainHeight:0)+scene.screenSpaceCameraController.minimumZoomDistance;
 if(position.height>=floor)return;
 camera.setView({
  destination:window.Cesium.Cartesian3.fromRadians(position.longitude,position.latitude,floor),
  orientation:{heading:camera.heading,pitch:camera.pitch,roll:camera.roll}
 });
}
function setPlannedCameraView(options){
 // Free navigation uses collision detection, while planned poses use their saved altitudes.
 viewer.scene.screenSpaceCameraController.enableCollisionDetection=false;
 viewer.camera.setView(options);
}
function cameraAt(position,height,heading,tilt,horizontalFov){
 if(!viewer||!position)return;
 const C=window.Cesium;
 updateCameraFrustum(horizontalFov);
 setPlannedCameraView({
  destination:C.Cartesian3.fromDegrees(position[1],position[0],height),
  orientation:{heading:heading*rad,pitch:tilt*rad,roll:0}
 });
}
function frameOrbitOverview(){
 if(!orbitBounds)return;
 const C=window.Cesium,{camera,scene}=viewer;
 const {clientWidth,clientHeight}=scene.canvas;
 if(!clientWidth||!clientHeight)return;
 const aspect=clientWidth/clientHeight,fieldOfView=60*rad,pitch=-58*rad;
 const shortHalfFov=Math.atan(.8*Math.tan(fieldOfView/2)*Math.min(aspect,1/aspect));
 const range=Math.max(115/Math.sin(-pitch),orbitBounds.radius/Math.sin(shortHalfFov));
 scene.screenSpaceCameraController.enableCollisionDetection=false;
 camera.frustum=new C.PerspectiveFrustum({
  fov:fieldOfView,aspectRatio:aspect,near:.5,far:Math.max(200000,range+orbitBounds.radius+10000)
 });
 camera.lookAt(orbitBounds.center,new C.HeadingPitchRange(cameraDirection(core()?.getShot(),0)*rad,pitch,range));
 // Keep the framed pose and return to normal, terrain-aware navigation.
 camera.lookAtTransform(C.Matrix4.IDENTITY);
 window.OFFSETPlannerFraming?.render();
 window.OFFSETPlannerReference?.refresh();
}
function showCamera(){
 const s=core()?.getShot(),points=route(s);if(!viewer||!points.length)return;
 const i=Math.min(core().getActiveWaypoint(),points.length-1),point=points[i];
 syncQuickWaypointControls();
 if(!playing){const plan=flightData(),at=plan.legs.slice(0,i).reduce((sum,n)=>sum+n,0);playElapsed=timeForDistance(at,plan.total);syncTimeline(plan.total)}
 $('sim-reset').setAttribute('aria-label',overview?'Frame all waypoints':'Return to selected waypoint');
 if(overview)frameOrbitOverview();
 else cameraAt(point,heightAboveEllipsoid(s,point,i),cameraDirection(s,i),pitch(s,i),cameraFov(s,i));
 setHud({waypoint:'WP '+(i+1)+' / '+points.length,lens:lensLabel(s),fps:fpsLabel(s),
  height:altitude(s,i),heading:cameraDirection(s,i),tilt:pitch(s,i),fov:fov(s,i)});
 updateFlightMarker([point[0],point[1],heightAboveEllipsoid(s,point,i)],altitude(s,i),groundAt(point,i),cameraDirection(s,i),fov(s,i));
 $('preview-pitch-value').textContent='Tilt '+Math.round(pitch(s,i))+'°';
 if($('sim-waypoint-tilt')){
  $('sim-waypoint-tilt').value=String(Math.round(pitch(s,i)));
  $('sim-waypoint-tilt-label').textContent=Math.round(pitch(s,i))+'°';
 }
}
function resetCamera(){stop();showCamera();status(overview?'Orbit overview · framing the whole route':'Drone camera at selected waypoint.')}
function markerLabel(index){return 'WP '+(index+1)}
function renderRoute(){
 if(!viewer)return;
 const C=window.Cesium,s=core()?.getShot(),points=route(s);
 viewer.entities.removeAll();flightMarker=null;flightRadiusCircle=null;orbitBounds=null;
 if(!points.length)return;
 const positions=points.map((p,i)=>C.Cartesian3.fromDegrees(p[1],p[0],heightAboveEllipsoid(s,p,i)));
 const samples=[];
 if(points.length>1){
  const plan=flightData();
  const perLeg=Math.max(3,Math.min(14,Math.floor(400/plan.legs.length)));
  for(let i=0;i<plan.legs.length;i++){
   for(let k=0;k<perLeg;k++){
    const p=flightPathPoint(plan,i,k/perLeg);
    samples.push(C.Cartesian3.fromDegrees(p[1],p[0],p[2]));
   }
  }
  samples.push(positions[positions.length-1]);
  viewer.entities.add({polyline:{positions:samples,width:3,
   material:C.Color.fromCssColorString('#58eb99').withAlpha(.78),clampToGround:false}});
  const first=points[0];
  // Footprint ring stays on the approximate ground plane beneath the drone.
  // Radius = current AGL altitude (10 m -> 10 m, 100 m -> 100 m).
  flightRadiusCircle=viewer.entities.add({
   name:'Drone height footprint · radius equals height AGL',
   position:C.Cartesian3.fromDegrees(first[1],first[0],groundAt(first,0)),
   ellipse:{
    semiMajorAxis:Math.max(.1,altitude(s,0)),
    semiMinorAxis:Math.max(.1,altitude(s,0)),
    height:groundAt(first,0)+.35,
    material:C.Color.fromCssColorString('#ff922f').withAlpha(.17),
    outline:true,outlineColor:C.Color.fromCssColorString('#ffad51'),
    outlineWidth:2
   },
   show:overview&&heightRadiusVisible()
  });
  flightMarker=viewer.entities.add({
   name:'Drone position',
   position:C.Cartesian3.fromDegrees(first[1],first[0],heightAboveEllipsoid(s,first,0)),
   point:{pixelSize:13,color:C.Color.fromCssColorString('#f5e5a4'),
    outlineColor:C.Color.fromCssColorString('#183d30'),outlineWidth:3,
    disableDepthTestDistance:Number.POSITIVE_INFINITY},
   label:{text:'DRONE',font:'bold 10px sans-serif',
    pixelOffset:new C.Cartesian2(0,-24),fillColor:C.Color.WHITE,
    disableDepthTestDistance:Number.POSITIVE_INFINITY},
   show:overview
  });
 }
 orbitBounds=C.BoundingSphere.fromPoints([...positions,...samples]);
 if(points.length===1){
  const p=points[0],height=altitude(s,0),ground=groundAt(p,0);
  flightRadiusCircle=viewer.entities.add({
   name:'Drone height footprint · radius equals height AGL',
   position:C.Cartesian3.fromDegrees(p[1],p[0],ground),
   ellipse:{
    semiMajorAxis:Math.max(.1,height),semiMinorAxis:Math.max(.1,height),
    height:ground+.35,
    material:C.Color.fromCssColorString('#ff922f').withAlpha(.17),
    outline:true,outlineColor:C.Color.fromCssColorString('#ffad51'),
    outlineWidth:2
   },show:overview&&heightRadiusVisible()
  });
 }
 positions.forEach((position,i)=>{
  const entry=viewer.entities.add({
   name:markerLabel(i),
   position,
   point:{pixelSize:i===core().getActiveWaypoint()?15:12,
    color:C.Color.fromCssColorString(i===core().getActiveWaypoint()?'#b2ff94':'#47d695'),
    outlineColor:C.Color.BLACK,outlineWidth:2,
    disableDepthTestDistance:Number.POSITIVE_INFINITY},
   label:{text:String(i+1),font:'bold 12px sans-serif',pixelOffset:new C.Cartesian2(0,-25),
    fillColor:C.Color.WHITE,style:C.LabelStyle.FILL_AND_OUTLINE,
    outlineWidth:3,disableDepthTestDistance:Number.POSITIVE_INFINITY}
  });
  entry._offsetWaypoint=i;
 });
 if(valid(s.target))viewer.entities.add({
  position:C.Cartesian3.fromDegrees(s.target[1],s.target[0],groundAt(s.target,null)+3),
  point:{pixelSize:13,color:C.Color.fromCssColorString('#f3a978'),
    outlineColor:C.Color.BLACK,outlineWidth:2,disableDepthTestDistance:Number.POSITIVE_INFINITY},
  label:{text:'TARGET',font:'11px sans-serif',pixelOffset:new C.Cartesian2(0,-22),
    fillColor:C.Color.WHITE,disableDepthTestDistance:Number.POSITIVE_INFINITY}
 })._offsetTarget=true;
 renderWaypointTicks(flightData());
 redrawSplitMap();
}

/* Re:Earth Buildings streams open Overture/OSM 3D Tiles directly into
   Cesium. The former Overpass proxy failed because Render lacked outbound
   network access and browsers encountered CORS failures. */
const BUILDING_TILESET_URL='https://buildings.reearth.land/tileset.json';
function configureBuildings(){
 if(!buildingTileset||!window.Cesium||!viewer?.scene.globe.show)return;
 const C=window.Cesium,choice=$('sim-building-style').value;
 // Add ambient sky illumination to dark façades. This is diffuse fill,
 // separate from the main directional source; do not flatten all shading.
 if(buildingTileset.imageBasedLighting){
  buildingTileset.imageBasedLighting.imageBasedLightingFactor=new C.Cartesian2(2.5-1.3*duskAmount,.8-.35*duskAmount);
  buildingTileset.imageBasedLighting.luminanceAtZenith=.65-.25*duskAmount;
 }
 // Many Re:Earth / Overture tiles do not expose per-feature `height`.
 // Height-dependent style conditions previously crashed Cesium rendering.
 // Use safe, consistent colors that preserve surface normal shading.
 const day={original:'#ffffff',natural:'#d4c8b7',contrast:'#a9b7ba'};
 const night={original:'#8fa5c5',natural:'#8793ae',contrast:'#748ba9'};
 const color=twilightColor(day[choice]||day.original,night[choice]||night.original).toCssHexString();
 buildingTileset.style=new C.Cesium3DTileStyle({color:"color('"+color+"')"});
}
function satelliteLayer(C){
 return new C.ImageryLayer(new C.UrlTemplateImageryProvider({
  url:'https://api.maptiler.com/maps/satellite-v4/{z}/{x}/{y}.jpg?key='+encodeURIComponent(maptilerKey),
  minimumLevel:0,maximumLevel:20,tileWidth:512,tileHeight:512,
  credit:new C.Credit('Satellite imagery © MapTiler; imagery providers')
 }));
}
function streetLayer(C){
 return new C.ImageryLayer(new C.OpenStreetMapImageryProvider({
  url:'https://tile.openstreetmap.org/',
  credit:'© OpenStreetMap contributors'
 }));
}
function setImageryMode(){
 const keyrow=$('sim-imagery-key-row');
 const satellite=$('sim-imagery').value==='satellite';
 keyrow.hidden=!satellite||$('sim-3d-source').value==='google';
 if(!viewer||$('sim-3d-source').value==='google')return;
 if(satellite&&!maptilerKey.trim()){
  buildingStatus('Satellite requires your MapTiler API key');
  return;
 }
 const C=window.Cesium;
 try{
  const next=satellite?satelliteLayer(C):streetLayer(C);
  const layers=viewer.imageryLayers;
  layers.add(next,0);
  if(currentImageryLayer&&layers.contains(currentImageryLayer))layers.remove(currentImageryLayer,true);
  currentImageryLayer=next;
  applySun(true);
  $('sim-imagery-hint').textContent=satellite?'Satellite images provided by MapTiler.':'Street map selected.';
 }catch(error){
  console.warn('OFFSET imagery:',error);
  $('sim-imagery-hint').textContent='Could not switch imagery: '+(error?.message||'error');
 }
}
function showGoogleControls(){
 const google=$('sim-3d-source').value==='google';
 $('sim-cesium-key-row').hidden=!google;
 $('sim-imagery').disabled=google;
 $('sim-building-style').disabled=google;
 $('sim-imagery-key-row').hidden=google||$('sim-imagery').value!=='satellite';
}
async function switch3dSource(){
 showGoogleControls();
 if($('sim-3d-source').value==='google')await loadSharedIonToken();
 if(!viewer||!enabled)return;
 const points=route(core()?.getShot()),at=points[core()?.getActiveWaypoint()]||points[0];
 if(!at)return;
 if($('sim-3d-source').value==='google'&&!ionReadToken.trim()){
  buildingStatus('Enter your Cesium ion token and press Apply');return;
 }
 loadBuildings(at,epoch,true);
}
function twilightColor(day,night){
 const {Color}=window.Cesium;
 return Color.lerp(Color.fromCssColorString(day),Color.fromCssColorString(night),duskAmount,new Color());
}
function applyPreviewAppearance(){
 const C=window.Cesium,scene=viewer.scene;
 // Tint the terrain and buildings independently of the waypoint entities.
 const google=!scene.globe.show;
 scene.backgroundColor=twilightColor('#a8cfe5','#172841');
 if(scene.skyBox)scene.skyBox.show=false;
 if(scene.skyAtmosphere){
  scene.skyAtmosphere.show=!google&&duskAmount<1;
  scene.skyAtmosphere.brightnessShift=-duskAmount;
  scene.skyAtmosphere.saturationShift=-.4*duskAmount;
 }
 if(scene.sun)scene.sun.show=false;
 if(scene.moon)scene.moon.show=false;
 if(currentImageryLayer){
  currentImageryLayer.brightness=1-.58*duskAmount;
  currentImageryLayer.saturation=1-.4*duskAmount;
 }
 if(buildingTileset){
  if(!google)configureBuildings();
  else if(duskAmount>0){
   const tint=twilightColor('#ffffff','#6d88b2').toCssHexString();
   buildingTileset.style=new C.Cesium3DTileStyle({color:"color('"+tint+"')"});
  }else buildingTileset.style=undefined;
 }
}
function buildingStatus(message){
 const node=$('sim-building-status');if(node)node.textContent=message;
}
function discardBuildingTileset(){
 buildingEpoch++;
 visibleBuildingTiles=0;
 if(buildingTileset){
  try{
   if(viewer&&!viewer.isDestroyed())viewer.scene.primitives.remove(buildingTileset);
   else if(!buildingTileset.isDestroyed())buildingTileset.destroy();
  }catch(error){console.warn('OFFSET building cleanup:',error)}
  buildingTileset=null;
 }
}
async function loadBuildings(point,run,force=false){
 if(!point||!viewer||!enabled)return;
 const google=$('sim-3d-source').value==='google';
 if(google&&!ionReadToken.trim()){
  buildingStatus('Paste a Cesium ion assets:read token, then Apply');return;
 }
 if(buildingTileset&&!force)return;
 if(force)discardBuildingTileset();
 const request=++buildingEpoch;
 viewer.scene.globe.show=true;
 applySun(true);
 buildingStatus(google?'Connecting Google Photorealistic 3D Tiles…':'Connecting Re:Earth buildings…');
 try{
  const C=window.Cesium;
  const tileset=google
   ?await C.Cesium3DTileset.fromUrl(
     await C.IonResource.fromAssetId(GOOGLE_ASSET_ID,{accessToken:ionReadToken}),
     {maximumScreenSpaceError:16,cacheBytes:96*1024*1024,
      maximumCacheOverflowBytes:32*1024*1024,showCreditsOnScreen:true,enableCollision:true}
    )
   :await C.Cesium3DTileset.fromUrl(BUILDING_TILESET_URL,{
     maximumScreenSpaceError:12,cacheBytes:96*1024*1024,
     maximumCacheOverflowBytes:32*1024*1024
    });
  if(!enabled||!viewer||run!==epoch||request!==buildingEpoch){
   if(!tileset.isDestroyed())tileset.destroy();return;
  }
  buildingTileset=tileset;
  viewer.scene.primitives.add(tileset);
  applyQuality();
  // The Google mesh contains its own terrain and textures.
  viewer.scene.globe.show=!google;
  applySun(true);
  buildingStatus(google?'Google 3D connected · streaming photo tiles…':'Re:Earth connected · loading buildings…');
  tileset.tileVisible.addEventListener(()=>{
   if(request!==buildingEpoch||!enabled)return;
   if(visibleBuildingTiles++===0)
    buildingStatus(google?'Google photorealistic tiles visible':'Re:Earth building tiles visible');
  });
  tileset.tileFailed.addEventListener(error=>{
   if(!enabled||request!==buildingEpoch)return;
   console.warn('OFFSET 3D tile:',error);
   if(visibleBuildingTiles===0)
    buildingStatus(google?'Google 3D tile denied/unavailable · check ion access':'3D tile download failed · Reload buildings');
  });
 }catch(error){
  if(!enabled||run!==epoch||request!==buildingEpoch)return;
  const message=String(error?.message||'');
  console.warn('OFFSET 3D source failed',google?'Google':'Re:Earth',message.slice(0,100).replaceAll(ionReadToken||'__never__','[token]'));
  buildingStatus(google?'Google 3D unavailable · check token and asset':'Re:Earth buildings unavailable · Reload');
  if(google){
   viewer.scene.globe.show=true;
   applySun(true);
   $('sim-3d-source').value='reearth';
   showGoogleControls();
   loadBuildings(point,run,true);
  }
 }
}

const PLAY_ICON='<svg class="sim-play-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5L18 12 8 18.5Z" fill="currentColor"/></svg>';
const PAUSE_ICON='<svg class="sim-play-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
function updatePlayButton(){
 $play.innerHTML=(playing?PAUSE_ICON:PLAY_ICON)+'<span class="sim-play-label">'+(playing?'Pause':'Play')+'</span>';
 $play.setAttribute('aria-label',playing?'Pause flight':'Play flight');
 $play.title=playing?'Pause flight':'Play flight';
}
function flightData(){
 const shot=core()?.getShot(),points=route(shot);
 const legs=points.slice(1).map((p,i)=>distance(points[i],p));
 const total=legs.reduce((sum,l)=>sum+l,0);
 return {shot,points,legs,total};
}
function clock(seconds){
 const n=Math.max(0,Math.floor(Number(seconds)||0));
 return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
function syncTimeline(total){
 const speed=Math.max(.5,Number($('sim-speed').value)||3);
 const distance=Math.min(Math.max(0,playElapsed),total);
 const current=total>0?distance/speed:0,full=total/speed;
 window.OFFSETPlannerReference?.timeline(current,playing);
 const seek=$('sim-seek');
 seek.value=total>0?String(Math.round(distance/total*1000)):'0';
 seek.disabled=total<=0;
 seek.style.setProperty('--seek-progress',seek.value/10+'%');
 $('sim-time-current').textContent=clock(current);
 $('sim-time-total').textContent=clock(full);
 seek.setAttribute('aria-valuetext',clock(current)+' of '+clock(full));
}
function drawFlight(distance,plan=flightData(),poseOnly=false){
 const {shot:s,points,legs,total}=plan;
 if(!viewer||points.length<2||total<=0)return;
 let remaining=Math.min(Math.max(0,distance),total),index=0;
 while(index<legs.length-1&&remaining>legs[index])remaining-=legs[index++];
 const t=legs[index]>0?Math.max(0,Math.min(1,remaining/legs[index])):1;
 const smooth=flightSmoothing();
 const {headings,lats,lons,heights,groundHeights,fovs,tilts}=prepareFlight(plan);
 const here=[
  smoothSegment(lats,legs,index,t,smooth),
  smoothSegment(lons,legs,index,t,smooth)
 ];
 const h=smoothSegment(heights,legs,index,t,smooth);
 const ground=smoothSegment(groundHeights,legs,index,t,smooth);
 const current=s?.waypointCones?.[index],next=s?.waypointCones?.[index+1];
 const heading=current?.mode==='target'&&next?.mode==='target'&&valid(s.target)
  ?bearing(here,s.target):smoothSegment(headings,legs,index,t,smooth);
 const horizontalFov=Math.max(5,Math.min(150,smoothSegment(fovs,legs,index,t,smooth)));
 const tilt=smoothSegment(tilts,legs,index,t,smooth);
 if(poseOnly)return {here,height:ground+h,heading,tilt,horizontalFov};
 if(!overview)cameraAt(here,ground+h,heading,tilt,horizontalFov);
 updateFlightMarker([here[0],here[1],ground+h],h,ground,heading,horizontalFov);
 setHud({waypoint:'WP '+(index+1)+' → '+(index+2),lens:lensLabel(s),fps:fpsLabel(s),
  height:h,heading,tilt,fov:horizontalFov});
 return Math.round(h);
}
function stop(reset=true){
 const wasPlaying=playing;
 playing=false;cancelAnimationFrame(raf);raf=0;lastTime=0;
 activeFlightPlan=null;
 if(reset)playElapsed=0;
 updatePlayButton();syncTimeline(flightData().total);
 queueStillQuality();
 if(wasPlaying)document.dispatchEvent(new Event('offset:sim-stopped'));
}
function play(){
 if(!viewer)return;
 if(playing){stop(false);status('Playback paused · drag the timeline to scrub');return}
 const plan=flightData();
 if(plan.points.length<2||plan.total<=0){status('Add two different waypoints to play a camera flight.');return}
 if(playElapsed>=plan.total)playElapsed=0;
 manualMapPan=false;
 activeFlightPlan=plan;
 playing=true;lastTime=0;frameInterval=16;clearTimeout(stillQualityTimer);cameraMoving=true;applyQuality();updatePlayButton();
 function frame(now){
  if(!playing||!enabled)return;
  const speed=Math.max(.5,Number($('sim-speed').value)||3);
  if(lastTime){
   const dt=Math.min((now-lastTime),100);
   playElapsed+=dt/1000*speed;
   adaptiveQuality(now,dt);
  }
  lastTime=now;
  playElapsed=Math.min(playElapsed,plan.total);
  const h=drawFlight(motionDistance(playElapsed,plan.total),plan);
  syncTimeline(plan.total);
  const pct=Math.min(100,Math.round(playElapsed/plan.total*100));
  status('Playing shot · '+pct+'% · '+Math.round(h||0)+' m AGL');
  if(playElapsed>=plan.total){
   stop(false);status('Shot playback complete · drag timeline or press Play to replay');return;
  }
  raf=requestAnimationFrame(frame);
 }
 raf=requestAnimationFrame(frame);
}
function scrubFlight(value){
 const plan=flightData();
 if(!viewer||plan.total<=0)return;
 if(!playing){if(!cameraMoving){cameraMoving=true;applyQuality()}queueStillQuality()}
 playElapsed=plan.total*Math.max(0,Math.min(1000,Number(value)||0))/1000;
 lastTime=0;
 drawFlight(motionDistance(playElapsed,plan.total),plan);
 syncTimeline(plan.total);
 if(!playing)status('Preview at '+clock(playElapsed/(Number($('sim-speed').value)||3))+' · press Play to continue');
}

function syncQuickWaypointControls(){
 const s=core()?.getShot(),points=route(s),i=core()?.getActiveWaypoint()||0;
 $('sim-active-waypoint').textContent=points.length?'WP '+(i+1)+' / '+points.length:'WP —';
 $('sim-wp-previous').disabled=!points.length||i===0;
 $('sim-wp-next').disabled=!points.length||i>=points.length-1;
 $('sim-height-quick').disabled=!points.length;
 const h=altitude(s,i);$('sim-height-quick').value=h;$('sim-height-quick-value').textContent=h+' m AGL';
}
document.querySelectorAll('[data-sim-step]').forEach(button=>button.addEventListener('click',()=>{
 const input=$(button.dataset.simStep);if(input.disabled)return;
 if(playing)stop(false);
 input.value=Number(input.value)+Number(button.dataset.step);
 input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'));
}));
$('sim-wp-previous').addEventListener('click',()=>core()?.setActiveWaypoint((core()?.getActiveWaypoint()||0)-1));
$('sim-wp-next').addEventListener('click',()=>core()?.setActiveWaypoint((core()?.getActiveWaypoint()||0)+1));
let quickHeightFrame=0;
$('sim-height-quick').addEventListener('input',event=>{
 const s=core()?.getShot(),i=core()?.getActiveWaypoint(),n=Number(event.target.value);
 if(!s?.route?.[i]||!Number.isFinite(n))return;
 if(playing)stop(false);
 if(!s.waypointCones)s.waypointCones=[];
 if(!s.waypointCones[i])s.waypointCones[i]={};
 s.waypointCones[i].altitudeAGL=Math.max(0,Math.min(200,Math.round(n)));
 $('cone-height').value=s.waypointCones[i].altitudeAGL;
 syncQuickWaypointControls();core().save();
 if(viewer&&!quickHeightFrame)quickHeightFrame=requestAnimationFrame(()=>{quickHeightFrame=0;if(enabled&&viewer)showCamera()})
});
$('sim-height-quick').addEventListener('change',()=>{if(enabled&&viewer){renderRoute();showCamera()}});
document.addEventListener('offset:map-rendered',syncQuickWaypointControls);
document.addEventListener('offset:shot-rendered',syncQuickWaypointControls);
function setWaypointPitch(value){
 const s=core()?.getShot();if(!s)return;
 const i=core()?.getActiveWaypoint(),n=Number(value);
 if(!Number.isInteger(i)||!Number.isFinite(n))return;
 if(!Array.isArray(s.waypointCones))s.waypointCones=[];
 if(!s.waypointCones[i])s.waypointCones[i]={};
 s.waypointCones[i].tilt=Math.max(-85,Math.min(35,Math.round(n)));
 const v=s.waypointCones[i].tilt;
 $('preview-pitch-value').textContent='Tilt '+v+'°';
 $('sim-waypoint-tilt-label').textContent=v+'°';
 $('sim-waypoint-tilt').value=String(v);
 if($('cone-tilt'))$('cone-tilt').value=String(v);
 core().save();
 if(viewer&&!playing&&!overview)showCamera();
}
function movePitch(delta){
 if(playing)stop(false);
 setWaypointPitch(pitch(core()?.getShot())+delta);
}
function installSelection(){
 if(!viewer)return;
 const C=window.Cesium,scene=viewer.scene,handler=new C.ScreenSpaceEventHandler(scene.canvas);
 selectionHandler=handler;
 function markerAt(position){
  const hits=scene.drillPick(position,12);
  for(const hit of hits){
   const entity=hit?.id;
   if(entity?._offsetTarget)return {target:true,entity};
   if(Number.isInteger(entity?._offsetWaypoint))
    return {index:entity._offsetWaypoint,entity};
  }
  // Finger taps need a wider target than the tiny rendered 12px waypoint dot.
  // Screen-space nearest-marker fallback also works when a 3D tile occludes a dot.
  const points=route(core()?.getShot());
  let best=null,bestDistance=28;
  for(let i=0;i<points.length;i++){
   const p=points[i],screen=C.SceneTransforms.worldToWindowCoordinates(
    scene,C.Cartesian3.fromDegrees(p[1],p[0],heightAboveEllipsoid(core()?.getShot(),p,i))
   );
   if(!screen)continue;
   const d=Math.hypot(screen.x-position.x,screen.y-position.y);
   if(d<bestDistance){bestDistance=d;best={index:i}}
  }
  const target=core()?.getShot()?.target;
  if(valid(target)){
   const screen=C.SceneTransforms.worldToWindowCoordinates(
    scene,C.Cartesian3.fromDegrees(target[1],target[0],groundAt(target,null)+3)
   );
   if(screen&&Math.hypot(screen.x-position.x,screen.y-position.y)<bestDistance)
    best={target:true};
  }
  return best;
 }
 handler.setInputAction(event=>{
  const hit=markerAt(event.position);
  if(Number.isInteger(hit?.index))core().setActiveWaypoint(hit.index);
 },C.ScreenSpaceEventType.LEFT_CLICK);
}

async function initialise(run){
 await loadSharedIonToken();
 if(!enabled||run!==epoch)return;
 const C=await loadSDK();
 if(!enabled||run!==epoch)return;
 if(typeof C.FeatureDetection?.supportsWebgl==='function'&&!C.FeatureDetection.supportsWebgl())throw Error('3D WebGL is unavailable in this browser');
 C.Ion.defaultAccessToken='';
 overlay('Loading matching terrain and buildings…');
 terrainProvider=await C.CesiumTerrainProvider.fromUrl(
  'https://terrain.reearth.land/cesium-mesh/ellipsoid',
  {requestVertexNormals:true}
 );
 if(!enabled||run!==epoch)return;
 terrainReady=true;
 const layer=$('sim-imagery').value==='satellite'&&maptilerKey?satelliteLayer(C):streetLayer(C);
 viewer=new C.Viewer('shot-preview-terrain',{
  baseLayerPicker:false,baseLayer:layer,terrainProvider:terrainProvider,
  animation:false,timeline:false,homeButton:false,fullscreenButton:false,
  sceneModePicker:false,geocoder:false,infoBox:false,selectionIndicator:false,
  navigationHelpButton:false,vrButton:false,shouldAnimate:false,
  scene3DOnly:true,requestRenderMode:false
 });
 installCameraNavigation(viewer.scene);
 setupCameraMap();
 watchCamera(viewer.scene);
 currentImageryLayer=layer;
 adaptivePenalty=0;cameraMoving=false;
 viewer.camera.moveStart.addEventListener(()=>{
  if(playing||viewer.offsetFilm)return;
  clearTimeout(stillQualityTimer);
  if(cameraMoving)return;
  cameraMoving=true;applyQuality();
 });
 viewer.camera.moveEnd.addEventListener(()=>{if(!playing&&!viewer.offsetFilm)queueStillQuality()});
 applyQuality();
 showGoogleControls();
 viewer.scene.globe.depthTestAgainstTerrain=false;
 // This is a shot-planning preview, not an astronomical lighting simulation.
 // Prevent night-time globe darkness and harsh sun-dependent building shadows.
 viewer.scene.globe.enableLighting=false;
 viewer.shadows=false;
 viewer.scene.shadowMap.enabled=false;
 // Place the key light relative to the selected location, not fixed Earth
 // coordinates (which can point underground in Norway).
 const lightAt=route(core()?.getShot())[0]||[59.91,10.75];
 const globeUp=C.Cartesian3.normalize(
  C.Cartesian3.fromDegrees(lightAt[1],lightAt[0],0),new C.Cartesian3()
 );
 const east=new C.Cartesian3(
  -Math.sin(lightAt[1]*rad),Math.cos(lightAt[1]*rad),0
 );
 const lightDirection=C.Cartesian3.normalize(
  C.Cartesian3.add(
   C.Cartesian3.multiplyByScalar(globeUp,-.9,new C.Cartesian3()),
   C.Cartesian3.multiplyByScalar(east,-.35,new C.Cartesian3()),
   new C.Cartesian3()
  ),new C.Cartesian3()
 );
 viewer.scene.light=new C.DirectionalLight({
  direction:lightDirection,intensity:1.25
 });
 sunSnapshot={
  light:viewer.scene.light,
  nightLight:new C.DirectionalLight({direction:lightDirection,color:C.Color.fromCssColorString('#aac2ee'),intensity:.7})
 };
 viewer.scene.fog.enabled=false;
 if(!enabled||run!==epoch)return;
 installSelection();
 overlay('');
 renderRoute();showCamera();
 document.dispatchEvent(new Event('offset:sim-ready'));
 applySplitLayout();applySun(true);syncCinematic();
 sampleRouteTerrain(run);
 status('3D camera follows each waypoint camera cone · sampling terrain heights.');
 loadBuildings(route(core()?.getShot())[core()?.getActiveWaypoint()]||route(core()?.getShot())[0],run);
}
function destroy(){
 document.dispatchEvent(new Event('offset:sim-destroying'));
 stop();
 clearTimeout(stillQualityTimer);stillQualityTimer=null;cameraMoving=false;adaptivePenalty=0;
 discardBuildingTileset();
 terrainEpoch++;terrainHeights=[];terrainSignature='';terrainProvider=null;terrainReady=false;
 if(selectionHandler){selectionHandler.destroy();selectionHandler=null}
 cinematicStage=null;
 if(viewer){viewer.destroy();viewer=null}
 lastCameraHorizontalFov=null;orbitBounds=null;
 clearCameraMap();clearSplitMap();sunSnapshot=null;duskAmount=0;
 currentImageryLayer=null;flightMarker=null;flightRadiusCircle=null;
}
let expandedPlaceholder=null,expandedScrollY=0,viewportLayoutFrame=0;
function mountExpandedPanel(panel,on){
 if(on&&!expandedPlaceholder){
  expandedScrollY=window.scrollY;
  expandedPlaceholder=document.createComment('OFFSET preview return position');
  panel.parentNode.insertBefore(expandedPlaceholder,panel);
  document.body.append(panel);
 }else if(!on&&expandedPlaceholder){
  expandedPlaceholder.replaceWith(panel);expandedPlaceholder=null;
  window.scrollTo({top:expandedScrollY,behavior:'instant'});
 }
}
function syncExpandedViewport(){
 const panel=document.querySelector('.shot-preview-panel');
 if(!panel?.classList.contains('sim-expanded'))return;
 const viewport=window.visualViewport;
 panel.style.setProperty('--sim-viewport-width',(viewport?.width||window.innerWidth)+'px');
 panel.style.setProperty('--sim-viewport-height',(viewport?.height||window.innerHeight)+'px');
 syncExpandedChrome();
 if(splitMap)splitMap.invalidateSize({pan:false});
 if(viewer&&!viewer.isDestroyed()){viewer.resize();updateCameraFrustum()}
}
function scheduleExpandedViewport(){
 if(viewportLayoutFrame)cancelAnimationFrame(viewportLayoutFrame);
 viewportLayoutFrame=requestAnimationFrame(()=>{viewportLayoutFrame=0;syncExpandedViewport()});
}
window.visualViewport?.addEventListener('resize',scheduleExpandedViewport,{passive:true});
window.visualViewport?.addEventListener('scroll',scheduleExpandedViewport,{passive:true});
window.addEventListener('orientationchange',scheduleExpandedViewport,{passive:true});
function setExpanded(on){
 const panel=document.querySelector('.shot-preview-panel');
 if(!panel)return;
 mountExpandedPanel(panel,on);
 panel.classList.toggle('sim-expanded',on);
 panel.classList.remove('sim-expanded-settings');
 if(!on){$('sim-layout').value='camera';clearSplitMap()}
 document.body.classList.toggle('simulator-expanded',on);
 $('sim-expand').textContent=on?'Close':'Expand';
 $('sim-landscape-settings').hidden=!enabled;
 $('sim-landscape-settings').textContent='Settings';
 $('sim-landscape-settings').setAttribute('aria-expanded','false');
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  syncExpandedViewport();syncExpandedChrome();if(enabled&&viewer){viewer.resize();applySplitLayout();if(!playing&&!overview)restorePreviewFrame()}
 }));
}
$('sim-landscape-settings').addEventListener('click',()=>{
 const panel=document.querySelector('.shot-preview-panel');
 if(!panel)return;
 const open=panel.classList.toggle('sim-expanded-settings');
 $('sim-landscape-settings').textContent=open?'Hide settings':'Settings';
 $('sim-landscape-settings').setAttribute('aria-expanded',String(open));
 requestAnimationFrame(()=>{if(viewer&&!viewer.isDestroyed())viewer.resize()});
});
$('sim-expand').addEventListener('click',()=>{
 const panel=document.querySelector('.shot-preview-panel');
 setExpanded(!panel?.classList.contains('sim-expanded'));
});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!document.querySelector('dialog[open]')&&document.querySelector('.shot-preview-panel.sim-expanded'))setExpanded(false);
});
const previewToggle=$('preview-3d-toggle');
function syncAutomaticPreview(){
 if(previewToggle)return;
 const hasWaypoint=route(core()?.getShot()).length>0;
 if(hasWaypoint!==enabled)setMode(hasWaypoint);
}
function setMode(on){
 const s=core()?.getShot();
 if(on&&!route(s).length){status('Add a waypoint to start the 3D Simulator.');return}
 enabled=on;
 const run=++epoch;
 $('shot-preview-view').classList.toggle('terrain-enabled',on);
 $('shot-preview-terrain').hidden=!on;
 $('shot-preview-view').hidden=!on;
 $('preview-pitch-controls').hidden=!on;
 $('shot-simulator-controls').hidden=!on;
 $('preview-terrain-credit').hidden=!on;
 $('sim-expand').hidden=!on;
 $('sim-landscape-settings').hidden=!on;
 if(!on)clearSplitMap();
 if(!on)setExpanded(false);
 if(previewToggle){
  previewToggle.setAttribute('aria-pressed',String(on));
  previewToggle.textContent=on?'Close preview':'Open 3D preview';
 }
 document.dispatchEvent(new Event('offset:preview-mode-changed'));
 if(!on){
  overlay('');destroy();
  document.dispatchEvent(new Event('offset:map-rendered'));
  return;
 }
 overlay('Loading 3D Simulator…');
 initialise(run).catch(error=>{
  if(!enabled||run!==epoch)return;
  console.warn('OFFSET simulator:',error);
  overlay(error?.message||'3D preview unavailable.');
  status(previewToggle?'Could not initialise 3D. Close preview to continue on the main map.':'Could not initialise 3D. Reload Drone Studio to try again.');
 });
}
function syncShotSpeed(){
 const value=Number(core()?.getShot()?.simSpeed);
 const speed=Number.isFinite(value)&&value>=.5&&value<=15?value:3;
 $('sim-speed').value=String(speed);
 $('sim-speed-value').textContent=speed+' m/s';
}
function changeShotSpeed(event){
 const shot=core()?.getShot();
 if(!shot)return;
 const value=Number(event.target.value);
 if(!Number.isFinite(value)||value<.5||value>15)return;
 shot.simSpeed=value;
 $('sim-speed-value').textContent=value+' m/s';
 syncTimeline(flightData().total);
 core().save();
}
function refresh(){
 syncAutomaticPreview();
 syncShotSpeed();
 const mode=core()?.getShot()?.simSmoothing;
 $('sim-smoothing').value=['direct','smooth','cinematic'].includes(mode)?mode:'cinematic';
 if(!enabled||!viewer)return;
 stop();
 const points=route(core()?.getShot()),run=epoch;
 const signature=JSON.stringify(points);
 if(signature!==terrainSignature){terrainHeights=[];terrainSignature='';}
 renderRoute();showCamera();
 document.dispatchEvent(new Event('offset:sim-ready'));
 applySplitLayout();applySun();
 sampleRouteTerrain(run);
 loadBuildings(points[core().getActiveWaypoint()]||points[0],run);
}
syncTimeline(flightData().total);
previewToggle?.addEventListener('click',()=>setMode(!enabled));
$('preview-pitch-up').addEventListener('click',()=>movePitch(1));
$('preview-pitch-down').addEventListener('click',()=>movePitch(-1));
$('sim-waypoint-tilt').addEventListener('input',event=>setWaypointPitch(event.target.value));
$play.addEventListener('click',play);
$('sim-seek').addEventListener('input',event=>scrubFlight(event.target.value));

$('sim-reset').addEventListener('click',resetCamera);
$('sim-view').addEventListener('change',event=>{
 stop();overview=event.target.value==='overview';showCamera();
 const points=route(core().getShot());
 core().followCamera(points[core().getActiveWaypoint()]||points[0],overview?points:null);
 status(overview?'Orbit overview · framing the whole route':'Drone camera: view from the selected waypoint.');
 window.OFFSETPlannerReference?.refresh();
});
$('sim-reload-buildings').addEventListener('click',()=>{
 const points=route(core()?.getShot()),at=points[core()?.getActiveWaypoint()]||points[0];
 if(!at){buildingStatus('Add a waypoint first');return}
 loadBuildings(at,epoch,true);
});
$('sim-3d-source').addEventListener('change',switch3dSource);
$('sim-cesium-key').value=ionReadToken;
loadSharedIonToken();
$('sim-cesium-apply').addEventListener('click',async()=>{
 const token=$('sim-cesium-key').value.trim();
 if(!token){
  $('sim-cesium-hint').textContent='Enter an assets:read token from ion.cesium.com';return;
 }
 const btn=$('sim-cesium-apply');btn.disabled=true;
 ionReadToken=token;
 try{
  await saveSharedIonToken(token);
  sharedIonTokenPromise=Promise.resolve(token);
 }catch(error){
  // Even if the server is unavailable, keep this device functional.
  try{localStorage.setItem(ionKeyStore,token)}catch{}
  $('sim-cesium-hint').textContent='Token saved on this device only · server sync failed.';
 }finally{btn.disabled=false}
 switch3dSource();
});
$('sim-imagery').addEventListener('change',setImageryMode);
$('sim-building-style').addEventListener('change',configureBuildings);
$('sim-maptiler-key').value=maptilerKey;
$('sim-imagery-apply').addEventListener('click',()=>{
 maptilerKey=$('sim-maptiler-key').value.trim();
 try{if(maptilerKey)localStorage.setItem(imageryKeyStore,maptilerKey);else localStorage.removeItem(imageryKeyStore)}catch{}
 if(!maptilerKey){$('sim-imagery-hint').textContent='Enter a MapTiler key to use satellite imagery.';return}
 setImageryMode();
 document.dispatchEvent(new CustomEvent('offset:maptiler-key-changed',{detail:{source:'3d'}}));
});
document.addEventListener('offset:maptiler-key-changed',event=>{
 if(event.detail?.source!=='main-map')return;
 try{maptilerKey=localStorage.getItem(imageryKeyStore)||''}catch{}
 $('sim-maptiler-key').value=maptilerKey;
 setImageryMode();
});
document.addEventListener('offset:radius-toggle',()=>{
 if(flightRadiusCircle)flightRadiusCircle.show=overview&&heightRadiusVisible();
});
$('sim-hud-toggle').addEventListener('change',()=>{
 if(viewer&&!playing)showCamera();
 else if(viewer)setHud(null);
});
$('sim-quality').addEventListener('change',()=>{applyQuality();applySun()});
$('sim-smoothing').addEventListener('change',()=>{
 const shot=core()?.getShot();if(shot){shot.simSmoothing=$('sim-smoothing').value;core().save()}
 if(viewer){
  renderRoute();
  if(!playing&&!overview&&playElapsed>0)drawFlight(motionDistance(playElapsed,flightData().total));
  else if(!playing)showCamera();
 }
});
$('sim-camera-focus').addEventListener('click',toggleCameraFocus);
$('sim-layout').addEventListener('change',()=>{
 cameraFocus=false;
 if($('sim-layout').value==='split')setExpanded(true);
 if($('sim-layout').value==='split'&&overview){
  overview=false;$('sim-view').value='camera';
 }
 applySplitLayout();
});
$('sun-path').addEventListener('change',applySun);
$('sim-sun-toggle').addEventListener('change',applySun);
$('sim-auto-dusk').addEventListener('change',applySun);
$('sim-sun-time').addEventListener('input',()=>{
 const minutes=Number($('sim-sun-time').value);
 const time=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
 core()?.setShotTime(time);
});
document.addEventListener('offset:shot-time-changed',applySun);
$('shot-date').addEventListener('change',applySun);
$('sim-sun-utc').addEventListener('change',()=>{sunManualTimezone=true;applySun()});
$('sim-speed').addEventListener('input',changeShotSpeed);
document.addEventListener('offset:shot-rendered',syncAutomaticPreview);
document.addEventListener('offset:map-rendered',refresh);
document.addEventListener('offset:waypoint-selected',()=>{
 if(!enabled||!viewer)return;
 stop(false);showCamera();
 const point='Waypoint '+(core().getActiveWaypoint()+1);
 status(overview?'Orbit overview · '+point+' selected':point+' · adjust height, tilt or drag the aim handle');
});
document.addEventListener('offset:waypoint-aimed',()=>{
 if(!enabled||!viewer)return;
 if(playing)stop(false);
 overview=false;$('sim-view').value='camera';
 if(aimPreviewFrame)return;
 aimPreviewFrame=requestAnimationFrame(()=>{aimPreviewFrame=0;if(enabled&&viewer)showCamera()});
});
function onShotLensChanged(){
 if(!enabled||!viewer||viewer.isDestroyed())return;
 const plan=activeFlightPlan;
 if(plan)plan.prepared=null;
 // Free camera has no timeline pose. Only change the projection.
 if(!playing&&!overview&&viewer.scene.screenSpaceCameraController.enableCollisionDetection){
  updateCameraFrustum(fov(core().getShot()));
  return;
 }
 if(playing&&plan&&plan.total>0){
  drawFlight(motionDistance(playElapsed,plan.total),plan);
 }else if(playElapsed>0&&!overview){
  const current=flightData();
  if(current.total>0)drawFlight(motionDistance(playElapsed,current.total),current);
  else showCamera();
 }else showCamera();
}
document.addEventListener('offset:shot-lens-changed',onShotLensChanged);
document.addEventListener('offset:shot-rendered',refresh);
document.addEventListener('offset:preview-height-changed',refresh);
document.addEventListener('offset:planner-layout',()=>{if(enabled&&viewer)viewer.resize()});
window.addEventListener('resize',()=>{scheduleExpandedViewport();if(enabled&&viewer){applySplitLayout();viewer.resize()}});
function syncExpandedChrome(){
 const panel=document.querySelector('.shot-preview-panel');
 if(!panel?.classList.contains('sim-expanded')||panel.classList.contains('sim-expanded-settings'))return;
 const controls=$('shot-simulator-controls'),heading=panel.querySelector('.planner-extra-heading');
 panel.style.setProperty('--sim-controls-height',Math.ceil(controls.getBoundingClientRect().height+8)+'px');
 panel.style.setProperty('--sim-heading-height',Math.ceil(heading.getBoundingClientRect().height+6)+'px');
}
const chromeObserver=new ResizeObserver(syncExpandedChrome);
chromeObserver.observe($('shot-simulator-controls'));
chromeObserver.observe(document.querySelector('.shot-preview-panel .planner-extra-heading'));
const splitPreference='offset-planner-split-share-v1';
let splitShare=.43,splitResizeFrame=0;
try{const saved=Number(localStorage.getItem(splitPreference));if(saved>=.3&&saved<=.7)splitShare=saved}catch{}
function setSplitShare(value,persist=false){
 if(!Number.isFinite(value))return;
 splitShare=Math.min(.7,Math.max(.3,value));
 $('shot-preview-view').style.setProperty('--sim-split-share',(splitShare*100)+'%');
 const separator=$('sim-split-divider');separator.setAttribute('aria-valuenow',String(Math.round(splitShare*100)));
 separator.setAttribute('aria-valuetext',Math.round(splitShare*100)+'% map');
 separator.setAttribute('aria-orientation',window.matchMedia('(max-width:849px) and (orientation:portrait)').matches?'horizontal':'vertical');
 if(persist)try{localStorage.setItem(splitPreference,String(splitShare))}catch{}
 if(splitResizeFrame)cancelAnimationFrame(splitResizeFrame);
 splitResizeFrame=requestAnimationFrame(()=>{
  splitResizeFrame=0;if(splitMap)splitMap.invalidateSize({pan:true,animate:false});
  if(enabled&&viewer){viewer.resize();updateCameraFrustum()}
 });
}
$('sim-split-divider').addEventListener('pointerdown',event=>{
 if(event.button!==0)return;event.preventDefault();
 const divider=event.currentTarget;divider.setPointerCapture(event.pointerId);
 const initial=splitShare;
 const move=e=>{
  const box=$('shot-preview-view').getBoundingClientRect();
  const stacked=window.matchMedia('(max-width:849px) and (orientation:portrait)').matches;
  setSplitShare(stacked?(e.clientY-box.top)/box.height:(e.clientX-box.left)/box.width);
 };
 const finish=e=>{
  divider.removeEventListener('pointermove',move);divider.removeEventListener('pointerup',finish);divider.removeEventListener('pointercancel',finish);
  setSplitShare(e.type==='pointercancel'?initial:splitShare,true);
 };
 divider.addEventListener('pointermove',move);divider.addEventListener('pointerup',finish);divider.addEventListener('pointercancel',finish);
});
$('sim-split-divider').addEventListener('keydown',event=>{
 const step={ArrowLeft:-.02,ArrowUp:-.02,ArrowRight:.02,ArrowDown:.02}[event.key];
 if(step!==undefined){event.preventDefault();setSplitShare(splitShare+step,true)}
 if(event.key==='Home'){event.preventDefault();setSplitShare(.43,true)}
});
$('sim-split-divider').addEventListener('dblclick',()=>setSplitShare(.43,true));
setSplitShare(splitShare);

const viewportObserver=new ResizeObserver(()=>{
 if(!enabled||!viewer)return;
 viewer.resize();
 if(overview&&!viewer.scene.screenSpaceCameraController.enableCollisionDetection)frameOrbitOverview();
 else updateCameraFrustum();
});
viewportObserver.observe($('shot-preview-terrain'));

// Small presentation bridge: capture code cannot mutate the saved shot.
window.OFFSETPlannerPresentation={
 viewer:()=>enabled&&viewer&&!viewer.isDestroyed()?viewer:null,
 plan:flightData,status,play,stop,isPlaying:()=>playing,
 scenePose:(plan,fraction)=>drawFlight(motionDistance(plan.total*fraction,plan.total),plan,true),
 telemetry(){
  const shot=core()?.getShot();
  return {camera:'Inspire 3 X9',lens:shot?.lens||'',format:window.OFFSETPlannerFraming.formatLabel(shot),
   speed:Math.max(.5,Number($('sim-speed').value)||3),
   tilt:viewer?viewer.camera.pitch*deg:null,pan:viewer?viewer.camera.heading*deg:null};
 },
 beginFilm(plan,weather,lights,rebuild){
  const current=viewer,previous=playElapsed,wasOn=$('cine-on').checked;
  clearTimeout(stillQualityTimer);
  cameraMoving=false;
  current.offsetFilm={weather,lights,rebuild,seconds:0};
  function end(){
   delete current.offsetFilm;
   $('cine-on').checked=wasOn;
   playElapsed=previous;
   if(current!==viewer||current.isDestroyed())return;
   syncCinematic();applyQuality();applySun(true);syncTimeline(plan.total);
  }
  try{
   $('cine-on').checked=true;
   syncCinematic();
   if(!cinematicStage)throw Error('Cinematic effects require depth textures.');
   applyQuality();current.resize();applySun(true);
   return {end,
    move(seconds,fraction){
     current.offsetFilm.seconds=seconds;
     playElapsed=plan.total*fraction;
     drawFlight(motionDistance(playElapsed,plan.total),plan);
    },
    ready:()=>cinematicStage?.ready,
    loaded:()=>buildingTileset?buildingTileset.tilesLoaded:current.scene.globe.tilesLoaded
   };
  }catch(error){end();throw error}
 },
 prepare(){
  stop();overview=false;$('sim-view').value='camera';
  const plan=flightData();drawFlight(0,plan);syncTimeline(plan.total);
 },
 resize(){if(viewer&&!viewer.isDestroyed()){viewer.resize();updateCameraFrustum()}},
 enter(){
  if(!viewer||viewer.isDestroyed())return null;
  const current=viewer,panel=document.querySelector('.shot-preview-panel');
  const previousFov=lastCameraHorizontalFov;
  const expanded=panel.classList.contains('sim-expanded'),layout=$('sim-layout').value;
  const entities=current.entities.show,inputs=current.scene.screenSpaceCameraController.enableInputs;
  const priorOverview=overview;
  $('sim-layout').value='camera';overview=false;$('sim-view').value='camera';
  current.entities.show=false;current.scene.screenSpaceCameraController.enableInputs=false;
  setExpanded(true);applySplitLayout();
  if(!playing)restorePreviewFrame();
  return ()=>{
   if(current.isDestroyed())return;
   lastCameraHorizontalFov=previousFov;current.entities.show=entities;current.scene.screenSpaceCameraController.enableInputs=inputs;
   if(!expanded)setExpanded(false);
   $('sim-layout').value=layout;overview=priorOverview;$('sim-view').value=overview?'overview':'camera';
   applySplitLayout();current.resize();if(!playing)restorePreviewFrame();
  };
 }
};
syncAutomaticPreview();
})();
