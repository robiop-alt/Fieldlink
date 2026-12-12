const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'../static',name),'utf8');
const source=read('planner-reference-overlay.js');

test('green and blue keys preserve the other screen color and feather edge pixels',()=>{
 const code=source.slice(source.indexOf(' function keyPixels('),source.indexOf(' function sameSource('));
 const ctx=vm.createContext({});
 vm.runInContext(code,ctx);
 for(const [mode,screen,other,edge] of [
  ['green',[0,255,0,255],[0,0,255,255],[65,110,65,255]],
  ['blue',[0,0,255,255],[0,255,0,255],[65,65,110,255]]
 ]){
  const pixels=new Uint8ClampedArray([...screen,...other,...edge,45,45,45,200]);
  ctx.keyPixels(pixels,mode,.65,.25);
  assert.equal(pixels[3],0);
  assert.deepEqual([...pixels.slice(4,8)],other);
  assert.ok(pixels[11]>0&&pixels[11]<255);
  assert.deepEqual([...pixels.slice(12,16)],[45,45,45,200]);
 }
});

function setup(){
 const output={clearRect(){},save(){},restore(){},drawImage(){}};
 const nodes=new Map(),events=new Map(),revoked=[];
 const windowEvents=new Map();
 let shot={id:'A',referenceImage:'data:image/jpeg;base64,shot-a'};
 let lastVideo;
 const node=id=>{
  if(!nodes.has(id)){
   const element={id,tagName:id.toUpperCase(),style:{},value:'',paused:true,attrs:{},handlers:{},
    type:['sim-ref-enabled','sim-ref-record'].includes(id)?'checkbox':
     ['sim-ref-opacity','sim-ref-strength','sim-ref-softness','sim-ref-seek'].includes(id)?'range':'',
    addEventListener(event,handler){this.handlers[event]=handler},
    setAttribute(key,value){this.attrs[key]=value},
    getContext:()=>output,
    pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()},
    removeAttribute(){},load(){},closest:()=>({classList:{contains:()=>false}})
   };
   nodes.set(id,element);
  }
  return nodes.get(id);
 };
 const framing={
  settings:()=>({format:'ff-17:9'}),sensorGate:box=>box,
  fit:(box,ratio)=>({x:box.x,y:box.y,width:box.height*ratio,height:box.height})
 };
 const window={OFFSETPlanner:{getShot:()=>shot},OFFSETPlannerFraming:framing,
  addEventListener:(name,handler)=>windowEvents.set(name,handler)};
 vm.runInNewContext(source,{
  document:{
   getElementById:node,addEventListener:(name,handler)=>events.set(name,handler),
   createElement:tag=>{
    if(tag!=='video')return node(tag);
    lastVideo=node('video');
    Object.assign(lastVideo,{duration:12,currentTime:3,readyState:2,videoWidth:1920,videoHeight:1080});
    return lastVideo;
   }
  },
  window,URL:{createObjectURL:file=>'blob:'+file.name,revokeObjectURL:url=>revoked.push(url)},
  requestAnimationFrame:()=>1,ResizeObserver:class{observe(){}},MutationObserver:class{observe(){}},
  performance:{now:()=>100}
 });
 return {api:window.OFFSETPlannerReference,node,events,revoked,
  video:()=>lastVideo,changeShot:next=>{shot=next;events.get('offset:shot-rendered')()}};
}

test('local clip inclusion is independent of monitor visibility and returns to its selected position',()=>{
 const {api,node,video}=setup();
 assert.equal(node('img').src,'data:image/jpeg;base64,shot-a');
 const local=node('sim-ref-file');
 local.files=[{name:'plate.mov',type:'video/quicktime'}];
 local.handlers.change();
 assert.equal(video().src,'blob:plate.mov');
 assert.equal(node('sim-ref-enabled').checked,true);
 assert.equal(api.beginRecording(),null);

 node('sim-ref-enabled').checked=false;
 node('sim-ref-enabled').handlers.change();
 node('sim-ref-record').checked=true;
 node('sim-ref-record').handlers.change();
 const capture=api.beginRecording();
 assert.ok(capture);
 capture.start();
 assert.equal(video().paused,false);
 const calls=[];
 const ctx={save(){},restore(){},drawImage:(...args)=>calls.push(args)};
 capture.draw(ctx,{x:0,y:0,width:1920,height:1080});
 assert.equal(calls[0][0],video());
 video().currentTime=6;
 capture.stop();
 assert.equal(video().paused,true);
 assert.equal(video().currentTime,3);
});

test('switching shots revokes the previous blob and restores the selected file only for its own shot',()=>{
 const {node,changeShot,revoked,video}=setup();
 node('sim-ref-file').files=[{name:'shot-a.mp4',type:'video/mp4'}];
 node('sim-ref-file').handlers.change();
 changeShot({id:'B',referenceImage:'data:image/jpeg;base64,shot-b'});
 assert.deepEqual(revoked,['blob:shot-a.mp4']);
 assert.equal(node('img').src,'data:image/jpeg;base64,shot-b');
 assert.equal(node('sim-ref-enabled').checked,false);
 changeShot({id:'A',referenceImage:'data:image/jpeg;base64,shot-a'});
 assert.equal(video().src,'blob:shot-a.mp4');
 assert.equal(node('sim-ref-enabled').checked,true);
});

test('both planner screens expose separate monitor and recording controls',()=>{
 for(const name of ['planner.html','planner-studio.html']){
  const html=read(name);
  assert.match(html,/<canvas id="sim-reference-overlay".*<canvas id="sim-frame-overlay"/);
  assert.match(html,/<input id="sim-ref-enabled" type="checkbox"> Show overlay/);
  assert.match(html,/<input id="sim-ref-record" type="checkbox"> Include overlay in recording/);
  assert.ok(html.indexOf('/static/planner-reference-overlay.js')<html.indexOf('/static/planner-preview-capture.js'));
 }
});

test('linked video follows shot time, pause, offset and end of clip',()=>{
 const {api,node,video}=setup();
 const file=node('sim-ref-file');
 file.files=[{name:'clip.mp4',type:'video/mp4'}];
 file.handlers.change();
 node('ref-sync').checked=true;
 node('ref-sync').handlers.change();
 api.timeline(4,true);
 assert.equal(video().currentTime,4);
 assert.equal(video().paused,false);
 api.timeline(5,false);
 assert.equal(video().paused,true);
 node('ref-offset').valueAsNumber=-2;
 node('ref-offset').handlers.input();
 assert.equal(video().currentTime,3);
 api.timeline(1,true);
 assert.equal(video().currentTime,0);
 assert.equal(video().paused,true);
 api.timeline(15,true);
 assert.equal(video().currentTime,12);
 assert.equal(video().paused,true);
 node('ref-sync').checked=false;
 node('ref-sync').handlers.change();
 api.timeline(2,false);
 assert.equal(video().currentTime,12);
});

test('recorded reference uses the selected scale and rotation around the gate center',()=>{
 const {api,node}=setup();
 Object.assign(node('img'),{naturalWidth:1600,naturalHeight:900});
 node('sim-ref-record').checked=true;
 node('sim-ref-record').handlers.change();
 node('ref-scale').value='1.5';
 node('ref-scale').handlers.input();
 node('ref-angle').value='90';
 node('ref-angle').handlers.input();
 const changes=[];
 api.beginRecording().draw({
  save(){},restore(){},beginPath(){},rect(){},clip(){},drawImage(){},
  translate:(x,y)=>changes.push([x,y]),rotate:a=>changes.push(a),scale:(x,y)=>changes.push([x,y])
 },{x:10,y:20,width:1600,height:900});
 assert.deepEqual(changes,[[810,470],Math.PI/2,[1.5,1.5]]);
});
