const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../static/planner-scene-analysis.js'),'utf8');
const data=new Map();
let shot='one';
const window={OFFSETPlanner:{getShot:()=>({id:shot})}};
vm.runInNewContext(source,{window,document:{getElementById:()=>null},localStorage:{getItem:k=>data.get(k)}});
const {parse,code,active}=window.OFFSETSceneAnalysis;
const valid={schema:'offset.scene.1',shot:code('one'),facade:'#aa9977',foliage:'#3C544B',floorM:3,bayM:2.5,crown:1,lit:0,warmth:-.1,contrast:1};
test('accepts fenced JSON, strips unrecognized fields and preserves zeros',()=>{
 const profile=parse('```json\n'+JSON.stringify({...valid,script:'invalid'})+'\n```',valid.shot);
 assert.deepEqual({...profile},valid);
});
test('rejects wrong shot, schema, malformed and out of range values',()=>{
 for(const patch of [{shot:code('two')},{schema:'2'},{facade:'white'},{floorM:'3'},{lit:1.1},{warmth:null},{crown:0},{bayM:20},{contrast:3}]){
  assert.throws(()=>parse(JSON.stringify({...valid,...patch}),valid.shot));
 }
 assert.throws(()=>parse(' '.repeat(8193),valid.shot));
 assert.throws(()=>parse('{',valid.shot));
});
test('stored analyses stay with one shot and honor the enabled flag',()=>{
 data.set('offset.scene.1.one',JSON.stringify({enabled:true,profile:valid}));
 data.set('offset.scene.1.two',JSON.stringify({enabled:false,profile:{...valid,shot:code('two')}}));
 assert.equal(active().lit,0);
 shot='two';assert.equal(active(),null);
 shot='three';assert.equal(active(),null);
 shot='one';assert.equal(active().bayM,2.5);
});
test('automatic reference search samples the whole flight and rounds the search centres',()=>{
 const {targets,centres,rank}=window.OFFSETSceneAnalysis;
 const poses=targets({},(_,t)=>({here:[59.91+t*.01,10.755],heading:0,agl:30,tilt:-45}));
 assert.equal(poses.length,6);
 assert.equal(poses[0].here[0],59.91);
 assert.ok(Math.abs(poses[5].here[0]-59.92)<1e-8);
 assert.equal(centres(poses).length,3);
 assert.equal(centres(poses)[0],'59.910|10.755');
 assert.equal(centres(poses.map(()=>poses[0])).length,1);
 assert.ok(rank(poses[0],{...poses[0],title:'Aerial'})<rank(poses[0],{...poses[0],title:'Street'}));
});
