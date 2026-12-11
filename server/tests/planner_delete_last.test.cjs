const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../static/planner.js'),'utf8');
const handler=source.match(/function deleteLastWaypoint\(\)\{[\s\S]*?\n\}/)[0];
function setup(shot,activeWaypoint=0){
 const calls=[];
 const context={shot,activeWaypoint,getShot:()=>shot,cones:s=>{while(s.waypointCones.length<s.route.length)s.waypointCones.push({});},render:()=>calls.push('render'),renderMap:()=>calls.push('map'),scheduleSave:()=>calls.push('save')};
 vm.createContext(context);vm.runInContext(handler,context);
 return {context,calls,remove:()=>context.deleteLastWaypoint()};
}
test('removes only final waypoint and its camera settings regardless of active waypoint',()=>{
 const shot={route:[[1,2],[3,4],[5,6]],waypointCones:[{height:10},{height:20},{height:30}],target:[7,8],sketches:[[[1,2],[3,4]]],textBoxes:[{text:'Keep'}],marshals:[{name:'Guard'}],simSpeed:4};
 const expected=structuredClone(shot);expected.route.pop();expected.waypointCones.pop();
 const x=setup(shot,0);x.remove();assert.deepEqual(shot,expected);assert.equal(x.context.activeWaypoint,0);assert.deepEqual(x.calls,['render','map','save']);
});
test('last point clamps active selection and repeated delete on empty route does nothing',()=>{
 const shot={route:[[1,2]],waypointCones:[{}],target:[7,8]};const x=setup(shot,0);
 x.remove();x.remove();assert.equal(shot.route.length,0);assert.equal(shot.waypointCones.length,0);assert.deepEqual(shot.target,[7,8]);assert.equal(x.context.activeWaypoint,0);assert.equal(x.calls.length,3);
});
test('both pages use updated shared delete handler and accurate labels',()=>{
 for(const name of ['planner.html','planner-studio.html']){
  const html=fs.readFileSync(path.join(__dirname,'../static',name),'utf8');
  assert.match(html,/planner.js\?v=20261211-delete-last-waypoint/);
  assert.match(html,/title="Delete last waypoint"/);
 }
 assert.match(source,/\$\('erase-drawing'\)\.onclick=deleteLastWaypoint/);
});
