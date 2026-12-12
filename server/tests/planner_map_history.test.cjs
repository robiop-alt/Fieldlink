const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../static/planner.js'),'utf8');

test('undo and redo affect only the active shot map and skip sunlight and preview edits',()=>{
 const first={id:'A',route:[],time:'12:00'};
 let shot=first;
 const buttons={};
 const ctx=vm.createContext({
  getShot:()=>shot,clone:structuredClone,activeWaypoint:0,map:null,
  document:{activeElement:null},$:id=>buttons[id]??={},
  render(){},renderMap(){},scheduleSave(){}
 });
 vm.runInContext(source.slice(source.indexOf('const histories='),source.indexOf('function moveShot(')),ctx);
 ctx.historyButtons();
 first.route.push([59,10]);
 first.waypointCones=[{lensAuto:true,fov:50}];
 ctx.recordEdit();
 Object.assign(first,{time:'18:45',date:'2026-12-12',sunHour:18.75,simSpeed:5,lens:'24 mm'});
 first.waypointCones[0].fov=73;
 ctx.recordEdit();
 ctx.travelHistory('undo');
 assert.equal(first.route.length,0);
 assert.equal(first.time,'18:45');
 assert.equal(first.simSpeed,5);
 assert.equal(buttons['undo-point'].disabled,true);
 first.time='19:00';
 ctx.recordEdit();
 shot={id:'B',route:[]};
 ctx.historyButtons();
 assert.equal(buttons['redo-edit'].disabled,true);
 shot=first;
 ctx.travelHistory('redo');
 assert.deepEqual(first.route,[[59,10]]);
 assert.equal(first.time,'19:00');
 assert.equal(first.date,'2026-12-12');
 assert.equal(first.lens,'24 mm');
});
