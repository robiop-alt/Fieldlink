const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const terrain=fs.readFileSync(path.join(__dirname,'../static/planner-terrain3d.js'),'utf8');
const planner=fs.readFileSync(path.join(__dirname,'../static/planner.js'),'utf8');
function extract(source,name){
 const start=source.indexOf('function '+name+'(');assert.ok(start>=0,name);
 return source.slice(start,source.indexOf('\n}',start)+2);
}
function context(names,values={},source=terrain){
 const ctx=vm.createContext(values);
 vm.runInContext(names.map(name=>extract(source,name)).join('\n'),ctx);return ctx;
}
function nodes(){const all={};return id=>all[id]??=( {value:'',hidden:false,textContent:'',attrs:{},classList:{toggle(){}},setAttribute(k,v){this.attrs[k]=v}} )}

test('waypoint selection uses the exact camera pose and matching eased timeline position',()=>{
 const $=nodes(),points=[[59,10],[60,11],[61,12]],plan={points,legs:[100,300],total:400};
 const poses=[];
 const ctx=context(['motionDistance','timeForDistance','syncQuickWaypointControls','showCamera'],{
  $,core:()=>({getShot:()=>({}),getActiveWaypoint:()=>1}),route:()=>points,viewer:{},playing:false,overview:false,
  flightData:()=>plan,flightSmoothing:()=>1,playElapsed:0,syncTimeline:()=>{},
  heightAboveEllipsoid:()=>120,cameraDirection:()=>75,pitch:()=>-20,cameraFov:()=>60,
  cameraAt:(...args)=>poses.push(args),setHud:()=>{},lensLabel:()=>'',fpsLabel:()=>'',altitude:()=>30,
  fov:()=>60,altitude:()=>30,updateFlightMarker:()=>{},groundAt:()=>90
 });
 ctx.showCamera();assert.equal(poses[0][0],points[1]);assert.equal(poses[0][2],75);
 assert.equal($('sim-active-waypoint').textContent,'WP 2 / 3');assert.equal($('sim-height-quick').value,30);
 assert.ok(Math.abs(ctx.motionDistance(ctx.playElapsed,400)-100)<.002);
 assert.equal(ctx.timeForDistance(0,400),0);assert.equal(ctx.timeForDistance(400,400),400);
});

test('camera focus keeps the same map, divider and playback position',()=>{
 const $=nodes();let resized=0,invalidated=0,drawn;
 const map={invalidateSize:()=>invalidated++};
 const ctx=context(['syncCameraFocus','toggleCameraFocus','restorePreviewFrame'],{
  $,splitIsActive:()=>true,cameraFocus:false,requestAnimationFrame:fn=>fn(),splitMap:map,
  viewer:{isDestroyed:()=>false,resize:()=>resized++},updateCameraFrustum:()=>{},playing:false,
  flightData:()=>({total:100}),overview:false,playElapsed:37,motionDistance:n=>n,drawFlight:n=>drawn=n
 });
 ctx.toggleCameraFocus();assert.equal(ctx.cameraFocus,true);assert.equal($('sim-camera-focus').textContent,'Show map');
 ctx.toggleCameraFocus();assert.equal(ctx.cameraFocus,false);assert.equal(ctx.splitMap,map);
 assert.equal(ctx.playElapsed,37);assert.equal(drawn,37);assert.equal(invalidated,1);assert.equal(resized,2);
});

test('moving field of view follows camera heading and widens with the lens angle',()=>{
 let fan;const ctx=context(['syncSplitMap','mapDestination'],{
  splitMap:{},splitIsActive:()=>true,splitDrone:{setLatLng(){}},splitArrow:{setLatLngs(){}},
  splitFov:{setLatLngs:p=>fan=p},rad:Math.PI/180,deg:180/Math.PI
 });
 ctx.syncSplitMap(59,10,30,0,60);
 assert.equal(fan.length,27);assert.equal(fan[0][0],59);assert.ok(fan[1][1]<10);assert.ok(fan[25][1]>10);
 const narrowWidth=fan[25][1]-fan[1][1];
 ctx.syncSplitMap(59,10,30,0,100);assert.ok(fan[25][1]-fan[1][1]>narrowWidth);
 ctx.syncSplitMap(59,10,30,90,60);assert.ok(fan[13][1]>10);assert.ok(Math.abs(fan[13][0]-59)<.00001);
});

test('dragging target-following aim switches to manual and updates preview before release',()=>{
 const handlers={},cone={visible:true,mode:'target',bearing:0,fov:60,range:100};
 let updated=0,saved=0,rendered=0;const events=[];
 const marker={addTo(){return this},bindTooltip(){},on(n,fn){handlers[n]=fn;return this},getLatLng:()=>({lat:60,lng:11})};
 const shape={addTo(){return this},setLatLngs(){updated++}};
 const ctx=context(['renderCones'],{
  coneLayers:[],coneHeadingMarker:null,waypointColor:()=>({fill:'#234777'}),cones:()=>[cone],coneOrigin:()=>[59,10],activeWaypoint:0,
  effectiveBearing:()=>45,destination:(o,b,r)=>[b,r],coordsOk:()=>true,selectingWaypoints:false,
  L:{polygon:()=>shape,marker:()=>marker,divIcon:x=>x},map:{distance:()=>150},
  document:{querySelector:()=>null,dispatchEvent:e=>events.push(e.type)},Event:class{constructor(type){this.type=type}},
  headingBetween:()=>90,updateConeControls:()=>{},renderWaypointEditor:()=>{},renderMap:()=>rendered++,scheduleSave:()=>saved++
 },planner);
 ctx.renderCones({target:[60,11]});handlers.dragstart();handlers.drag();
 assert.equal(cone.mode,'manual');assert.equal(cone.bearing,90);assert.equal(cone.range,150);
 assert.equal(updated,1);assert.equal(rendered,0);assert.ok(events.includes('offset:waypoint-aimed'));
 handlers.dragend();assert.equal(saved,1);assert.equal(rendered,1);
});

test('Orbit overview frames the entire route on wide and narrow screens while staying active on waypoint selection',()=>{
 const points=[[59,10],[60,11]],identity=Symbol('identity'),calls=[];
 const center={x:1,y:2,z:3},orbitBounds={center,radius:230};
 const controller={enableCollisionDetection:true};
 const canvas={clientWidth:900,clientHeight:600};
 const camera={lookAt:(target,offset)=>calls.push([target,offset]),lookAtTransform:transform=>calls.push(transform)};
 const $=nodes();
 $('sim-view').value='overview';
 const ctx=context(['showCamera','frameOrbitOverview'],{
  $,rad:Math.PI/180,core:()=>({getShot:()=>({}),getActiveWaypoint:()=>1}),
  window:{Cesium:{
   PerspectiveFrustum:class{constructor(options){Object.assign(this,options)}},
   HeadingPitchRange:class{constructor(heading,pitch,range){Object.assign(this,{heading,pitch,range})}},
   Matrix4:{IDENTITY:identity}
  }},
  route:()=>points,viewer:{camera,scene:{canvas,screenSpaceCameraController:controller}},enabled:true,orbitBounds,
  playing:false,overview:true,playElapsed:0,stop(){},status(){},
  syncQuickWaypointControls(){},flightData:()=>({legs:[100],total:100}),timeForDistance:()=>100,syncTimeline(){},
  heightAboveEllipsoid:(_shot,_point,index)=>index===1?75:30,
  cameraDirection:(_shot,index)=>index===0?25:80,pitch:()=>-10,altitude:()=>25,fov:()=>60,groundAt:()=>50,
  setHud(){},lensLabel(){},fpsLabel(){},updateFlightMarker(){}
 });
 ctx.document={addEventListener:(_,handler)=>handler()};
 const start=terrain.indexOf("document.addEventListener('offset:waypoint-selected'");
 const end=terrain.indexOf("document.addEventListener('offset:waypoint-aimed'",start);
 vm.runInContext(terrain.slice(start,end),ctx);
 assert.equal(ctx.overview,true);
 assert.equal($('sim-view').value,'overview');
 assert.equal($('sim-reset').attrs['aria-label'],'Frame all waypoints');
 assert.equal(calls[0][0],center);
 const wide=calls[0][1];
 assert.equal(wide.heading,25*Math.PI/180);
 assert.equal(wide.pitch,-58*Math.PI/180);
 const wideHalfAngle=Math.atan(Math.tan(camera.frustum.fov/2)/camera.frustum.aspectRatio);
 assert.ok(Math.asin(orbitBounds.radius/wide.range)<wideHalfAngle);
 assert.equal(calls[1],identity);
 assert.equal(controller.enableCollisionDetection,false);

 canvas.clientWidth=300;
 ctx.frameOrbitOverview();
 const narrow=calls[2][1];
 const narrowHalfAngle=Math.atan(Math.tan(camera.frustum.fov/2)*camera.frustum.aspectRatio);
 assert.ok(narrow.range>wide.range);
 assert.ok(Math.asin(orbitBounds.radius/narrow.range)<narrowHalfAngle);

 orbitBounds.radius=0;
 ctx.frameOrbitOverview();
 const single=calls[4][1];
 assert.ok(Math.abs(single.range*Math.sin(-single.pitch)-115)<1e-10);
});

test('adding a preview waypoint preserves target links and uses the free camera bearing',()=>{
 const shot={target:[59,10],route:[[59,11]],waypointCones:[{mode:'target'}]};
 let saves=0;
 const ctx=context(['appendPreviewWaypoint'],{
  getShot:()=>shot,coordsOk:()=>true,cones:s=>s.waypointCones,lensFov:()=>60,
  defaultCone:bearing=>({mode:'manual',bearing}),activeWaypoint:0,selectedMapObject:null,
  selectedWaypoints:new Set([0]),selectingWaypoints:true,render(){},renderMap(){},scheduleSave(){saves++}
 },planner);
 ctx.appendPreviewWaypoint([59,12],45,-12,207,60);
 assert.deepEqual(shot.route,[[59,11],[59,12]]);
 assert.deepEqual(shot.waypointCones,[{mode:'target'},{mode:'manual',bearing:207,altitudeAGL:45,tilt:-12,fov:60,lensAuto:true}]);
 assert.equal(ctx.activeWaypoint,1);assert.equal(saves,1);
});

test('free camera only recenters on motion and leaves orbit alone',()=>{
 let frame,moves=0;
 const scene={preRender:{addEventListener(fn){frame=fn}},screenSpaceCameraController:{enableCollisionDetection:true},
  camera:{positionCartographic:{latitude:1,longitude:.2,height:1659},heading:0,pitch:0}};
 const ctx=context(['watchCamera','cameraPose'],{
  deg:180/Math.PI,lastCameraHorizontalFov:60,enabled:true,overview:false,playing:false,activeDrag:null,
  capturingPoint:false,manualMapPan:false,addCameraPoint:{},cameraGround:()=>null,updateFlightMarker(){},setHud(info){ctx.hud=info},lensLabel(){},fpsLabel(){},
  core:()=>({getShot:()=>({}),followCamera(){moves++}})
 });
 ctx.watchCamera(scene);frame();ctx.manualMapPan=true;frame();
 assert.equal(moves,1);assert.equal(ctx.manualMapPan,true);
 assert.ok(Number.isNaN(ctx.hud.height));
 ctx.cameraGround=()=>sample;
 const sample={lat:180/Math.PI,lng:.2*(180/Math.PI),height:1547};frame();assert.equal(ctx.hud.height,112);assert.equal(moves,1);
 ctx.lastCameraHorizontalFov=35;frame();assert.equal(ctx.hud.fov,35);assert.equal(moves,1);
 scene.camera.heading=1;frame();assert.equal(moves,2);assert.equal(ctx.manualMapPan,false);
 ctx.overview=true;scene.camera.heading=2;frame();assert.equal(moves,2);assert.equal(ctx.addCameraPoint.hidden,true);
});

test('free camera refreshes terrain at rest and reuses the exact sample',async()=>{
 let requests=0;
 const ctx=context(['cameraGround'],{async sampleCameraGround(){requests++;return 1547}});
 const scene={},point=[59,10];
 assert.equal(ctx.cameraGround(scene,point),null);
 assert.equal(ctx.cameraGround(scene,point),null);
 await new Promise(resolve=>setImmediate(resolve));
 const sample=ctx.cameraGround(scene,point);
 assert.equal(1659-sample.height,112);
 assert.equal(ctx.cameraGround(scene,[60,11]),null);
 assert.equal(requests,1);
});

test('free lens changes never restore a waypoint or a paused timeline pose',()=>{
 const projections=[];
 const ctx=context(['onShotLensChanged','restorePreviewFrame'],{
  viewer:{isDestroyed:()=>false,scene:{screenSpaceCameraController:{enableCollisionDetection:true}}},
  enabled:true,overview:false,playing:false,activeFlightPlan:null,playElapsed:0,
  core:()=>({getShot:()=>({lens:'50 mm'})}),fov:()=>39,updateCameraFrustum:n=>projections.push(n),
  showCamera:()=>assert.fail('returned to waypoint'),flightData:()=>assert.fail('returned to timeline')
 });
 ctx.onShotLensChanged();
 ctx.playElapsed=32;ctx.onShotLensChanged();ctx.restorePreviewFrame();
 assert.deepEqual(projections,[39,39]);
});

test('waypoint camera height changes just the selected point and clamps to 0–200 m',()=>{
 const shot={waypointCones:[{altitudeAGL:7},{altitudeAGL:112}]};
 let change,saves=0;
 const start=planner.indexOf("$('cone-height').addEventListener");
 const end=planner.indexOf("$('cone-tilt').addEventListener",start);
 vm.runInNewContext(planner.slice(start,end),{
  $:()=>({addEventListener:(_,fn)=>change=fn}),getShot:()=>shot,coneData:s=>s.waypointCones[1],
  renderMap(){},scheduleSave(){saves++},updateConeControls(){}
 });
 for(const [value,expected] of [[104,104],[205,200],[-1,0],[NaN,0]]){
  change({target:{valueAsNumber:value}});
  assert.equal(shot.waypointCones[1].altitudeAGL,expected);
  assert.equal(shot.waypointCones[0].altitudeAGL,7);
 }
 assert.equal(saves,3);
});
