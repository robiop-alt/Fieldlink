const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../static', name), 'utf8');

function setup() {
 const ids = {};
 const nodes = id => ids[id] ??= {
  id, type: ['center','thirds','record'].some(name=>id==='sim-frame-'+name)?'checkbox':'select-one',
  addEventListener(_, handler) { this.change=handler; }, style:{}
 };
 const shot = {lens:'35 mm'};
 const calls = {save:0,format:0};
 const window = {OFFSETPlanner:{
  getShot:()=>shot,save:()=>{calls.save++},captureFormatChanged:()=>{calls.format++}
 }};
 vm.runInNewContext(read('planner-framing.js'),{
  window,document:{getElementById:nodes,addEventListener(){}},ResizeObserver:class{observe(){}}
 });
 return {api:window.OFFSETPlannerFraming,shot,nodes,calls};
}

test('X9 focal length shares the active capture width and supports older shots and 75 mm',()=>{
 const {api,shot} = setup();
 assert.ok(Math.abs(api.lensFov(shot)-54.43)<.1);
 shot.captureFormat='ff-16:9';
 assert.ok(Math.abs(api.lensFov(shot)-51.54)<.1);
 shot.captureFormat='s35-16:9';
 assert.ok(Math.abs(api.lensFov(shot)-36.53)<.1);
 shot.lens='75 mm';
 assert.ok(api.lensFov(shot)<20);
 shot.captureFormat='invalid';
 assert.equal(api.settings(shot).format,'ff-17:9');
});

test('fitting the X9 gate preserves the horizontal projection when the viewport changes shape',()=>{
 const {api}=setup();
 const angle=54*Math.PI/180;
 for(const [width,height] of [[1920,1080],[380,720],[1300,400],[420,400]]){
  const format='ff-2.39',gate=Math.min(width,height*8192/3424);
  const total=api.projectionFov(angle,{width,height},format);
  const horizontal=2*Math.atan(Math.tan(total/2)*Math.min(1,width/height)*gate/width);
  assert.ok(Math.abs(horizontal-angle)<1e-12);
 }
});

test('guides are saved per shot and recording can draw the same guide or just the source gate',()=>{
 const {api,shot,nodes,calls}=setup();
 assert.equal(api.settings(shot).record,false);
 nodes('sim-capture-format').value='ff-16:9';
 nodes('sim-capture-format').change();
 nodes('sim-frame-ratio').value='9:16';
 nodes('sim-frame-record').checked=true;
 nodes('sim-frame-ratio').change();
 assert.equal(shot.captureFormat,'ff-16:9');
 assert.equal(shot.frameGuides.ratio,'9:16');
 assert.equal(shot.frameGuides.record,true);
 assert.deepEqual(calls,{save:2,format:1});

 const outlines=[],fills=[];
 const ctx={fillRect:(...args)=>fills.push(args),strokeRect:(...args)=>outlines.push(args)};
 const box={x:0,y:0,width:1920,height:1080};
 api.draw(ctx,box,api.settings(shot),false);
 assert.equal(outlines.length,0);
 api.draw(ctx,box,api.settings(shot),true);
 assert.equal(outlines.length,1);
 assert.equal(outlines[0][2]/outlines[0][3],9/16);
 assert.equal(outlines[0][0]*2+outlines[0][2],1920);
 assert.equal(fills.length,12);
});
