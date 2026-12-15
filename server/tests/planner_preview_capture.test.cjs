const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../static/planner-preview-capture.js'),'utf8');
function setup({supported=true,failEncoder=false,failStart=false,recordGuides,recordReference,withMap}={}){
 const nodes=[],events=new Map(),windowEvents=new Map(),timers=new Map();let timerId=0,render=null,recorder,restored=0,plays=0,stops=0,trackStops=0,playing=false;
 const texts=[],guideFrames=[],referenceEvents=[];
 class Element{
  constructor(tag='div'){this.style={setProperty(){}};this.tag=tag;this.hidden=false;this.disabled=false;this.listeners={};this.children=[];this.attributes={};const set=new Set();this.classList={add:(...v)=>v.forEach(x=>set.add(x)),remove:(...v)=>v.forEach(x=>set.delete(x)),contains:x=>set.has(x)};nodes.push(this)}
  getBoundingClientRect(){return {width:1536,height:1000}}
  append(...children){this.children.push(...children)} prepend(...children){this.children.unshift(...children)}
  setAttribute(k,v){this.attributes[k]=v} addEventListener(k,fn){this.listeners[k]=fn}
  click(){return this.listeners.click?.()} showModal(){this.open=true} close(){this.open=false;this.listeners.close?.()} pause(){}
  querySelector(){return actions} querySelectorAll(){return []}
  contains(node){return this.children.includes(node)}
 }
 const actions=new Element(),panel=new Element(),view=new Element(),controls=new Element(),seek=new Element();
 const elements={'shot-preview-view':view,'shot-simulator-controls':controls,'sim-seek':seek};
 controls.append(seek);
 if(withMap){elements['sim-layout']=new Element();elements['sim-layout'].value='camera'}
 const ctx={fillRect(){},drawImage(){},fillText(text){texts.push(text)},measureText(text){return {width:text.length*7}}};
 class Canvas extends Element{
  constructor(){super('canvas');this.width=1536;this.height=1000}
  toDataURL(type){return 'data:'+type+';base64,preview'}
  getContext(){return ctx} captureStream(){return {getTracks:()=>[{stop(){trackStops++}}]}}
 }
 class Recorder{
  static isTypeSupported(type){return supported&&type==='video/mp4'}
  constructor(stream,options){if(failEncoder)throw Error('encoder unavailable');this.state='inactive';this.mimeType=options.mimeType;recorder=this}
  start(){if(failStart)throw Error('encoding start failed');this.state='recording'}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['video'],{type:this.mimeType})});this.onstop?.()}
 }
 const viewer={scene:{canvas:new Canvas(),postRender:{addEventListener(fn){render=fn;return ()=>{render=null}}}},bottomContainer:{innerText:'Google Maps · Google · Airbus',querySelectorAll(){return []}}};
 const bridge={telemetry:()=>({camera:'DJI Inspire 3',lens:'35 mm',speed:3,tilt:-4.5,pan:265}),viewer:()=>viewer,plan:()=>({points:[[1,2],[2,3]],total:20,shot:{title:'Grønne Fingre'}}),prepare(){},isPlaying:()=>playing,
  enter:()=>()=>{restored++},resize(){},play(){playing=true;plays++},stop(){playing=false;stops++;seek.value='100'},status(text){texts.push(text)}};
 if(withMap)bridge.scenePose=(_plan,t)=>({here:[1,2],agl:25+t*15,heading:0});
 const document={hidden:false,createElement:tag=>tag==='canvas'?new Canvas():new Element(tag),getElementById:id=>elements[id],querySelector:()=>panel,body:new Element(),addEventListener(k,fn){events.set(k,fn)}};
 const window={OFFSETPlannerPresentation:bridge,MediaRecorder:Recorder,addEventListener(name,fn){windowEvents.set(name,fn)}};
 if(withMap)window.OFFSETPlanner={getPlanName:()=>'Oslo'};
 if(withMap)window.OFFSETRecordingMap={
  prepare:async(_plan,poseAt)=>{assert.equal(poseAt(0).agl,25);return {
   draw:(_ctx,_x,_y,pose,width)=>{assert.equal(width,768);texts.push('Map pose '+pose.agl)}
  }}
 };
 if(recordGuides!==undefined)window.OFFSETPlannerFraming={
  settings:()=>({format:'ff-17:9',record:recordGuides}),
  draw:(_ctx,box,settings,includeGuides)=>{guideFrames.push({box,settings,includeGuides});referenceEvents.push('guides')}
 };
 if(recordReference!==undefined)window.OFFSETPlannerReference={
  beginRecording:()=>recordReference?{
   draw(){referenceEvents.push('reference')},start(){referenceEvents.push('play')},stop(){referenceEvents.push('stop')}
  }:null
 };
 vm.runInNewContext(source,{window,document,HTMLCanvasElement:Canvas,MediaRecorder:Recorder,Blob,File,navigator:{},URL:{createObjectURL:()=> 'blob:video',revokeObjectURL(){}},
  setTimeout:fn=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>fn()});
 return {helpers:window.OFFSETPreviewRecording,nodes,panel,events,windowEvents,view,controls,seek,
  runTimers:()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}},back:()=>nodes.find(n=>n.className==='secondary sim-clean-return'),
  record:()=>nodes.find(n=>n.id==='sim-record'),clean:()=>nodes.find(n=>n.id==='sim-clean'),render:()=>render?.(),recorder:()=>recorder,texts,guideFrames,referenceEvents,
  counts:()=>({restored,plays,stops,trackStops}),flush:()=>new Promise(resolve=>setImmediate(resolve))};
}
test('MP4 is preferred and unsupported capture is disabled',()=>{
 const app=setup();assert.equal(app.helpers.mimeType(),'video/mp4');assert.equal(app.record().disabled,false);
 assert.equal(setup({supported:false}).record().disabled,true);
});
test('output is exactly 16:9 at 1080p on every display and preserves Norwegian filenames',()=>{
 const {helpers}=setup();const [w,h]=helpers.dimensions(2732,2048);
 assert.ok(w<=1920&&h<=1080);assert.equal(w%2,0);assert.equal(h%2,0);assert.equal(w/h,16/9);for(const [sw,sh] of [[390,844],[1920,1080],[3440,1440],[1536,1000]])assert.deepEqual(Array.from(helpers.dimensions(sw,sh)),[1920,1080]);
 assert.equal(helpers.filename('Liftoff','video/mp4',true,'Døden på Oslo S',new Date(2026,11,15)),'DPOS_Liftoff_2026-12-15.mp4');
 assert.equal(helpers.filename('Grønne/Fingre','video/mp4'),'Grønne-Fingre-preview.mp4');
});
test('clean view starts playback and restores planning controls on return',()=>{
 const app=setup();app.clean().click();assert.ok(app.panel.classList.contains('sim-clean'));assert.equal(app.counts().plays,1);
 app.back().click();assert.equal(app.panel.classList.contains('sim-clean'),false);assert.equal(app.counts().restored,1);
});
test('recording starts only after a rendered frame, includes credits and cleans up on flight completion',async()=>{
 const app=setup();await app.record().click();
 assert.equal(app.recorder().state,'inactive');app.render();assert.equal(app.recorder().state,'recording');
 assert.ok(app.texts.some(text=>text.includes('Google')));
 assert.ok(app.texts.some(text=>text.includes('Camera DJI Inspire 3')&&text.includes('Lens 35 mm')&&text.includes('Speed 3.0 m/s')&&text.includes('Tilt -4.5°')&&text.includes('Pan 265.0°')));
 app.events.get('offset:sim-stopped')();assert.equal(app.counts().trackStops,1);assert.equal(app.counts().restored,1);
 assert.equal(app.panel.classList.contains('sim-clean'),false);assert.equal(app.nodes.find(n=>n.tag==='dialog').open,true);
 assert.equal(app.nodes.find(n=>n.tag==='a').download,'Grønne Fingre-preview.mp4');
});
test('encoder setup failure restores controls and releases capture tracks',async()=>{
 const app=setup({failEncoder:true});await app.record().click();
 assert.equal(app.panel.classList.contains('sim-clean'),false);assert.equal(app.counts().trackStops,1);
 assert.ok(app.texts.some(text=>text.includes('encoder unavailable')));
});
test('leaving before first frame safely cancels capture preparation',async()=>{
 const app=setup();const pending=app.record().click();app.back().click();await pending;
 assert.equal(app.panel.classList.contains('sim-clean'),false);assert.equal(app.recorder(),undefined);
});
test('backgrounding stops capture and labels the saved recording as partial',async()=>{
 const app=setup();await app.record().click();app.render();
 app.events.get('offset:sim-destroying')();
 assert.equal(app.counts().trackStops,1);assert.ok(app.nodes.some(n=>n.textContent?.includes('partial shot')));
});

test('encoder start failure restores the clean view and capture tracks',async()=>{
 const app=setup({failStart:true});await app.record().click();app.render();
 assert.equal(app.panel.classList.contains('sim-clean'),false);assert.equal(app.counts().trackStops,1);
 assert.ok(app.texts.some(text=>text.includes('encoding start failed')));
});

test('metadata formatting wraps pan angles and reports unknown values without inventing data',()=>{
 const {helpers}=setup();
 assert.match(helpers.metadataLabel({pan:-10,tilt:0,speed:.5}),/Speed 0.5 m\/s · Tilt 0.0° · Pan 350.0°/);
 assert.match(helpers.metadataLabel({}),/Camera — · Lens — · Speed — · Tilt — · Pan —/);
});

test('portrait, tablet and ultrawide screens show a complete 16:9 recording frame',()=>{
 const {helpers}=setup();
 for(const [width,height] of [[390,844],[1536,1000],[3440,1440]]){
  const [w,h]=helpers.frameSize(width,height);
  assert.ok(w<=width&&h<=height);assert.equal(w/h,16/9);
 }
});


test('recording keeps the sensor gate and only burns in guides when requested',async()=>{
 for(const enabled of [false,true]){
  const app=setup({recordGuides:enabled});
  await app.record().click();
  app.render();
  assert.equal(app.guideFrames.length,1);
  assert.equal(app.guideFrames[0].settings.format,'ff-17:9');
  assert.equal(app.guideFrames[0].includeGuides,enabled);
  app.events.get('offset:sim-stopped')();
 }
});


test('recording composites an opted-in reference below guides and stops its playback on exit',async()=>{
 for(const include of [false,true]){
  const app=setup({recordGuides:true,recordReference:include});
  await app.record().click();
  app.render();
  app.events.get('offset:sim-stopped')();
  assert.deepEqual(app.referenceEvents,include?['reference','guides','play','stop']:['guides']);
 }
});


test('tapping Clean view reveals the bar and dragging keeps it visible while pausing at the scrub position',()=>{
 const app=setup();
 app.clean().click();
 assert.equal(app.panel.classList.contains('sim-clean-reveal'),false);
 app.view.listeners.pointerup();
 assert.equal(app.panel.classList.contains('sim-clean-reveal'),true);
 app.seek.listeners.pointerdown({pointerId:4,button:0});
 assert.equal(app.counts().stops,1);
 app.runTimers();
 assert.equal(app.panel.classList.contains('sim-clean-reveal'),true);
 app.windowEvents.get('pointerup')({pointerId:4});
 app.runTimers();
 assert.equal(app.panel.classList.contains('sim-clean-reveal'),false);
 app.view.listeners.pointerup();
 app.back().click();
 assert.equal(app.panel.classList.contains('sim-clean-reveal'),false);
});

test('keyboard scrub pauses playback and record mode keeps the stop control without enabling scrubbing',async()=>{
 const viewer=setup();
 viewer.clean().click();
 viewer.view.listeners.pointerup();
 viewer.seek.value='402';
 viewer.controls.listeners.input({target:viewer.seek});
 assert.equal(viewer.counts().stops,1);
 assert.equal(viewer.seek.value,'402');

 const recording=setup();
 await recording.record().click();
 recording.render();
 recording.view.listeners.pointerup();
 assert.equal(recording.back().textContent,'Stop recording');
 recording.seek.listeners.pointerdown({pointerId:2,button:0});
 assert.equal(recording.counts().stops,0);
 const css=fs.readFileSync(require('node:path').join(__dirname,'../static/planner-preview-capture.css'),'utf8');
 assert.match(css,/sim-clean-reveal:not\(\.sim-recording\)>#shot-simulator-controls/);
});

test('Map + Camera shares the shot recording flow and prints the current cordon size',async()=>{
 const app=setup({withMap:true});
 const button=app.nodes.find(n=>n.id==='sim-record-map');
 assert.equal(button.hidden,false);
 await button.click();
 const monitor=app.view.children.find(el=>el.className==='sim-record-monitor');
 assert.ok(monitor instanceof Object && typeof monitor.captureStream==='function');
 app.seek.value='1000';app.render();
 assert.match(app.back().textContent,/REC/);
 assert.ok(app.texts.includes('Map pose 40'));
 assert.ok(app.texts.includes('Oslo · Grønne Fingre'));
 assert.ok(app.texts.some(text=>text.includes('Radius 40 m · Diameter 80 m')));
 app.events.get('offset:sim-stopped')();
 assert.match(app.nodes.find(n=>n.tag==='video').poster,/^data:image\/jpeg/);
 assert.equal(app.nodes.find(n=>n.tag==='a').download,app.helpers.filename('Grønne Fingre','video/mp4',true,'Oslo'));
 assert.equal(app.counts().trackStops,1);
});
