const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../static/planner-studio-resize.js'),'utf8');
function setup({saved=null,wide=true,width=1200}={}){
 let stored=saved,invalidated=0,cameraResized=0;
 const events={},media={matches:wide,addEventListener(name,fn){this[name]=fn}};
 const style={},classes=new Set(),camera={};
 const workspace={style:{setProperty:(k,v)=>style[k]=v},classList:{add:v=>classes.add(v),remove:v=>classes.delete(v)},
  querySelector:()=>camera,getBoundingClientRect:()=>({width}),insertBefore(node,target){assert.equal(target,camera);this.divider=node}};
 const divider={events:{},attrs:{},captured:null,addEventListener(name,fn){this.events[name]=fn},setAttribute(k,v){this.attrs[k]=v},focus(){},setPointerCapture(id){this.captured=id},hasPointerCapture(id){return this.captured===id},releasePointerCapture(){this.captured=null}};
 const window={matchMedia:()=>media,addEventListener:(k,v)=>events[k]=v,OFFSETPlanner:{getMap:()=>({invalidateSize(){invalidated++}})},OFFSETPlannerPresentation:{resize(){cameraResized++}}};
 vm.runInNewContext(source,{window,document:{querySelector:()=>workspace,createElement:()=>divider},localStorage:{getItem:()=>stored,setItem:(_,v)=>stored=v},requestAnimationFrame:fn=>fn()});
 const fire=(name,props={})=>divider.events[name]({pointerId:1,button:0,clientX:400,preventDefault(){},...props});
 return {fire,divider,style,media,classes,events,share:()=>parseFloat(style['--studio-map-size'])/100,stored:()=>stored,counts:()=>[invalidated,cameraResized]};
}
test('drag resizes map and camera, updates both renderers and remembers the share',()=>{
 const x=setup();assert.equal(x.share(),.38);x.fire('pointerdown');x.fire('pointermove',{clientX:635.2});
 assert.ok(Math.abs(x.share()-.58)<.001);assert.equal(x.stored(),null);
 x.fire('pointerup');assert.ok(Math.abs(Number(x.stored())-.58)<.001);assert.equal(x.divider.captured,null);assert.ok(!x.classes.has('studio-workspace-resizing'));
 assert.ok(x.counts().every(n=>n>=2));assert.ok(Math.abs(setup({saved:x.stored()}).share()-.58)<.001);
});
test('cancel restores the previous width and does not overwrite the saved preference',()=>{
 const x=setup({saved:'.45'});x.fire('pointerdown');x.fire('pointermove',{clientX:500});x.fire('pointercancel');
 assert.equal(x.share(),.45);assert.equal(x.stored(),'.45');assert.equal(x.divider.captured,null);
});
test('limits preserve usable map and camera widths, keyboard works and double-click resets',()=>{
 const x=setup({width:800});x.fire('keydown',{key:'End'});assert.ok((800-24)*(1-x.share())>=299.9);
 x.fire('keydown',{key:'Home'});assert.ok((800-24)*x.share()>=239.9);
 x.fire('dblclick');assert.equal(x.share(),.38);x.fire('keydown',{key:'ArrowRight',shiftKey:true});assert.equal(x.share(),.48);
});
test('stacked phone layout disables divider focus and dragging',()=>{
 const x=setup({wide:false});assert.equal(x.divider.tabIndex,-1);x.fire('pointerdown');x.fire('pointermove',{clientX:900});assert.equal(x.share(),.38);
});
test('malformed saved preferences use the default',()=>{
 assert.equal(setup({saved:'not-a-number'}).share(),.38);assert.equal(setup({saved:'1'}).share(),.38);
});
