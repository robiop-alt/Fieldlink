const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../static/planner.js'),'utf8');
const functions=['ensureWaypointSelection','deleteSelectedWaypoints','syncDeleteButtons','trackMapObject','deleteMarked','headingBetween','deleteCameraTarget','renderCameraTarget'].map(name=>source.match(new RegExp('function '+name+'\\([^)]*\\)\\{[\\s\\S]*?\\n\\}'))[0]).join('\n');
function setup({active=0,selected=[],selecting=false}={}){
 const shot={id:'one',route:[[1,2],[3,4],[5,6]],waypointCones:[{height:10},{height:20},{height:30}],target:[7,8],sketches:[[[1,2],[3,4]]],textBoxes:[{text:'Keep'}],marshals:[{name:'Guard'}],simSpeed:4};
 const calls=[],nodes={};
 const context={Event,document:{dispatchEvent(){}},getShot:()=>shot,selectionShot:shot.id,selectedWaypoints:new Set(selected),selectingWaypoints:selecting,selectedMapObject:null,activeWaypoint:active,
  cones:s=>s.waypointCones,coneOrigin:(s,i)=>s.route[i],coordsOk:p=>Array.isArray(p)&&p.length===2,$:id=>nodes[id]??={},render:()=>calls.push('render'),renderMap:()=>calls.push('map'),scheduleSave:()=>calls.push('save')};
 vm.createContext(context);vm.runInContext(functions,context);
 return {shot,context,calls,nodes};
}
test('Delete removes the active marked waypoint, preserving unrelated shot content',()=>{
 const x=setup({active:1}),expected=structuredClone(x.shot);expected.route.splice(1,1);expected.waypointCones.splice(1,1);
 x.context.deleteMarked();assert.deepEqual(x.shot,expected);assert.deepEqual(x.calls,['render','map','save']);
});
test('multiple selection deletes only selected waypoints with matching camera settings',()=>{
 const x=setup({active:1,selected:[0,2],selecting:true});x.context.deleteMarked();
 assert.deepEqual(x.shot.route,[[3,4]]);assert.deepEqual(x.shot.waypointCones,[{height:20}]);assert.equal(x.context.activeWaypoint,0);assert.equal(x.context.selectedWaypoints.size,0);
});
test('empty multiple selection is disabled and never falls back to deleting a waypoint',()=>{
 const x=setup({selecting:true});x.context.syncDeleteButtons();assert.equal(x.nodes['erase-drawing'].disabled,true);
 x.context.deleteMarked();assert.equal(x.shot.route.length,3);assert.equal(x.calls.length,0);
});
test('current selected annotation is removed without deleting waypoints or another shot object',()=>{
 const x=setup();let removed=0;x.context.selectedMapObject={shot:x.shot,remove:()=>removed++};x.context.deleteMarked();
 assert.equal(removed,1);assert.equal(x.shot.route.length,3);assert.equal(x.context.selectedMapObject,null);
 x.context.selectedMapObject={shot:{id:'other'},remove:()=>removed++};x.context.deleteMarked();assert.equal(removed,1);
});
test('both pages label and bind the toolbar Delete to selection',()=>{
 for(const name of ['planner.html','planner-studio.html']){
  const html=fs.readFileSync(path.join(__dirname,'../static',name),'utf8');assert.match(html,/title="Delete selected"/);
 }
 assert.match(source,/\$\('erase-drawing'\)\.onclick=deleteMarked/);
});

test('closing an older object popup does not clear the current object selection',()=>{
 const x=setup(),a={events:{},on(name,fn){this.events[name]=fn}},b={events:{},on(name,fn){this.events[name]=fn}};
 let removedA=0,removedB=0;
 x.context.trackMapObject(x.shot,a,()=>removedA++);x.context.trackMapObject(x.shot,b,()=>removedB++);
 a.events.popupopen();b.events.popupopen();a.events.popupclose();x.context.deleteMarked();
 assert.equal(removedA,0);assert.equal(removedB,1);assert.equal(x.shot.route.length,3);
});

test('marking a camera target and pressing Delete preserves each linked waypoint heading',()=>{
 const x=setup({active:1,selected:[1],selecting:true});
 x.shot.waypointCones=[
  {mode:'target',bearing:123,altitudeAGL:50,tilt:-10},
  {mode:'manual',bearing:140,altitudeAGL:75,tilt:0},
  {mode:'target',bearing:200,altitudeAGL:100,tilt:25}
 ];
 const expected=structuredClone(x.shot);
 for(const i of [0,2]){
  expected.waypointCones[i].bearing=x.context.headingBetween(x.shot.route[i],x.shot.target);
  expected.waypointCones[i].mode='manual';
 }
 expected.target=null;
 const classes=new Set(),events={};
 const marker={
  addTo(){return this},bindTooltip(){},bindPopup(popup){this.popup=popup},
  on(event,handler){(events[event]??=[]).push(handler)},
  getElement(){return {classList:{add:cls=>classes.add(cls),remove:cls=>classes.delete(cls)}}}
 };
 Object.assign(x.context,{
  map:{},targetMarker:null,aimLine:null,
  L:{marker:()=>marker,divIcon:options=>options,polyline:()=>({addTo(){return this}})}
 });
 x.context.document.createElement=()=>({append(...children){this.children=children}});
 x.context.renderCameraTarget(x.shot);
 events.popupopen.forEach(handler=>handler());
 assert.equal(classes.has('is-selected'),true);
 assert.equal(marker.popup.children[1].textContent,'Delete target');
 x.context.deleteMarked();
 assert.deepEqual(x.shot,expected);
 assert.deepEqual([...x.context.selectedWaypoints],[1]);
 assert.deepEqual(x.calls,['map','save']);
});
