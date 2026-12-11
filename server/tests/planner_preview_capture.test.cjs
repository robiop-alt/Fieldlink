const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../static/planner-preview-capture.js'),'utf8');
function setup({supported=true,failEncoder=false,failStart=false}={}){
 const nodes=[],events=new Map(),timers=new Map();let timerId=0,render=null,recorder,restored=0,plays=0,stops=0,trackStops=0;
 const texts=[];
 class Element{
  constructor(tag='div'){this.tag=tag;this.hidden=false;this.disabled=false;this.listeners={};this.children=[];this.attributes={};const set=new Set();this.classList={add:(...v)=>v.forEach(x=>set.add(x)),remove:(...v)=>v.forEach(x=>set.delete(x)),contains:x=>set.has(x)};nodes.push(this)}
  append(...children){this.children.push(...children)} prepend(...children){this.children.unshift(...children)}
  setAttribute(k,v){this.attributes[k]=v} addEventListener(k,fn){this.listeners[k]=fn}
  click(){return this.listeners.click?.()} showModal(){this.open=true} close(){this.open=false;this.listeners.close?.()} pause(){}
  querySelector(){return actions} querySelectorAll(){return []}
 }
 const actions=new Element(),panel=new Element(),view=new Element();
 const ctx={fillRect(){},drawImage(){},fillText(text){texts.push(text)},measureText(text){return {width:text.length*7}}};
 class Canvas extends Element{
  constructor(){super('canvas');this.width=1536;this.height=1000}
  getContext(){return ctx} captureStream(){return {getTracks:()=>[{stop(){trackStops++}}]}}
 }
 class Recorder{
  static isTypeSupported(type){return supported&&type==='video/mp4'}
  constructor(stream,options){if(failEncoder)throw Error('encoder unavailable');this.state='inactive';this.mimeType=options.mimeType;recorder=this}
  start(){if(failStart)throw Error('encoding start failed');this.state='recording'}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['video'],{type:this.mimeType})});this.onstop?.()}
 }
 const viewer={scene:{canvas:new Canvas(),postRender:{addEventListener(fn){render=fn;return ()=>{render=null}}}},bottomContainer:{innerText:'Google Maps · Google · Airbus',querySelectorAll(){return []}}};
 const bridge={viewer:()=>viewer,plan:()=>({points:[[1,2],[2,3]],total:20,shot:{title:'Grønne Fingre'}}),prepare(){},isPlaying:()=>false,
  enter:()=>()=>{restored++},resize(){},play(){plays++},stop(){stops++},status(text){texts.push(text)}};
 const document={hidden:false,createElement:tag=>tag==='canvas'?new Canvas():new Element(tag),getElementById:()=>view,querySelector:()=>panel,body:new Element(),addEventListener(k,fn){events.set(k,fn)}};
 const window={OFFSETPlannerPresentation:bridge,MediaRecorder:Recorder,addEventListener(){}};
 vm.runInNewContext(source,{window,document,HTMLCanvasElement:Canvas,MediaRecorder:Recorder,Blob,File,navigator:{},URL:{createObjectURL:()=> 'blob:video',revokeObjectURL(){}},
  setTimeout:fn=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>fn()});
 return {helpers:window.OFFSETPreviewRecording,nodes,panel,events,back:()=>nodes.find(n=>n.className==='secondary sim-clean-return'),
  record:()=>nodes.find(n=>n.id==='sim-record'),clean:()=>nodes.find(n=>n.id==='sim-clean'),render:()=>render?.(),recorder:()=>recorder,texts,
  counts:()=>({restored,plays,stops,trackStops}),flush:()=>new Promise(resolve=>setImmediate(resolve))};
}
test('MP4 is preferred and unsupported capture is disabled',()=>{
 const app=setup();assert.equal(app.helpers.mimeType(),'video/mp4');assert.equal(app.record().disabled,false);
 assert.equal(setup({supported:false}).record().disabled,true);
});
test('output fits 1080p with even dimensions and preserves Norwegian filenames',()=>{
 const {helpers}=setup();const [w,h]=helpers.dimensions(2732,2048);
 assert.ok(w<=1920&&h<=1080);assert.equal(w%2,0);assert.equal(h%2,0);assert.ok(Math.abs(w/h-2732/2048)<.005);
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
