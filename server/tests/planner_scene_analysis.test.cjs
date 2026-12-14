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
function captureHarness(){
 const scope={window:{},document:{getElementById:()=>null},setTimeout,clearTimeout};
 vm.runInNewContext(source,scope);
 let listener,ends=0,position;
 const scene={
  postRender:{addEventListener(fn){listener=fn;return ()=>{listener=null}}},
  requestRender(){queueMicrotask(()=>listener?.())}
 };
 const capture={current:{scene},move(v){position=v},ready:()=>true,end(){ends++}};
 const controller=new AbortController(),shots=[];
 return {controller,shots,run:()=>scope.window.OFFSETSceneAnalysis.googleFrames({},controller.signal,
  ()=>capture,(_,t)=>t,()=>shots.push(position),()=>{}),released:()=>!listener&&ends===1};
}
test('Google test captures six flight poses including both endpoints and restores the camera',async()=>{
 const h=captureHarness();await h.run();
 assert.deepEqual(h.shots,[0,.2,.4,.6,.8,1]);assert.ok(h.released());
});
test('Google test removes frame callbacks and restores camera on cancel',async()=>{
 const h=captureHarness(),pending=h.run();h.controller.abort();
 await assert.rejects(pending,/stopped/);assert.ok(h.released());assert.equal(h.shots.length,0);
});
test('sheet sharing works without canShare and offers a fallback on unsupported devices',async()=>{
 const {shareSheet}=window.OFFSETSceneAnalysis;
 const file={name:'test.jpg'};
 let shared,failures=0;
 const fallback=()=>failures++;
 await shareSheet({share:async data=>{shared=data.files[0]}},file,fallback);
 assert.equal(shared,file);
 await shareSheet({share:async()=>{throw {name:'AbortError'}}},file,fallback);
 assert.equal(failures,0);
 await shareSheet({},file,fallback);
 await shareSheet({share:async()=>{throw {name:'NotAllowedError'}}},file,fallback);
 assert.equal(failures,2);
});

test('Google snapshot flips framebuffer rows and restores the read framebuffer',()=>{
 const previous={},bindings=[];
 let saved;
 const gl={drawingBufferWidth:1,drawingBufferHeight:2,READ_FRAMEBUFFER:1,READ_FRAMEBUFFER_BINDING:2,
  RGBA:3,UNSIGNED_BYTE:4,isContextLost:()=>false,getParameter:()=>previous,
  bindFramebuffer:(target,value)=>bindings.push([target,value]),
  readPixels:(x,y,w,h,format,type,pixels)=>pixels.set([10,20,30,255,40,50,60,255])};
 const ctx={createImageData:()=>({data:new Uint8ClampedArray(8)}),putImageData:image=>{saved=image.data}};
 const scope={window:{},document:{getElementById:()=>null,createElement:()=>({getContext:()=>ctx})}};
 vm.runInNewContext(source,scope);
 scope.window.OFFSETSceneAnalysis.googleSnapshot({getContext:()=>gl});
 assert.deepEqual([...saved],[40,50,60,255,10,20,30,255]);
 assert.deepEqual(bindings,[[1,null],[1,previous]]);
 gl.readPixels=()=>{throw Error('read failed')};
 assert.throws(()=>scope.window.OFFSETSceneAnalysis.googleSnapshot({getContext:()=>gl}),/read failed/);
 assert.equal(bindings.at(-1)[1],previous);
});
