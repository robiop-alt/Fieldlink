const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const read=name=>require('node:fs').readFileSync(__dirname+'/../static/'+name,'utf8');
const source=read('planner-match.js');
const {match,period,project,sunTimes}=vm.runInNewContext(source.slice(source.indexOf('const deg='),source.indexOf('const menu='))+';({match,period,project,sunTimes})');
test('X9 matches horizontal angle using active widths and reports signed lens error',()=>{
 assert.equal(match(36,50,36).error,0);
 const m=match(24,35,36);
 assert.equal(m.ideal,52.5);
 assert.equal(m.nearest,50);
 assert.ok(m.error>0);
});
test('golden and blue intervals split at midnight, exclude missing phases and include polar all-day',()=>{
 const values=Array(1440).fill(-5);
 assert.equal(period(values,-4,6),'—');
 assert.equal(period(values,-6,-4),'00:00–24:00');
 values.fill(0,60,1200);
 assert.equal(period(values,-6,-4),'00:00–01:00 · 20:00–24:00');
 assert.equal(period(values,-4,6),'01:00–20:00');
});
test('sun projection follows camera heading and tilt and rejects rear hemisphere',()=>{
 const solar={azimuth:1,elevation:0.2};
 const center=project(solar,1,.2,500,800,600);
 assert.equal(center.x,400);assert.equal(center.y,300);
 assert.equal(project(solar,1+Math.PI,0,500,800,600),null);
 assert.ok(project(solar,0,0,500,800,600).x>800);
});
test('both previews defer Match Camera after framing and before terrain',()=>{
 for(const file of ['planner.html','planner-studio.html']){
  const html=read(file);
  assert.match(html,/planner-framing\.js[^>]* defer>[\s\S]*planner-match\.js[^>]* defer>[\s\S]*planner-terrain3d\.js/);
  assert.doesNotMatch(html,/id="(?:sun-frame|match-width)"/);
  assert.match(html,/sim-reference-menu">[\s\S]*?<details id="camera-match">/);
  for(const id of ['camera-match','sun-guide','sun-path','light-windows','match-camera','match-format'])assert.ok(html.includes('id="'+id+'"'));
 }
});

test('both preview toolbars target distinct inline panels below the timeline',()=>{
 for(const page of ['planner.html','planner-studio.html']){
  const html=read(page);
  const timeline=html.indexOf('id="sim-timeline"');
  const dock=html.indexOf('id="preview-dock"');
  assert.ok(timeline>0&&dock>timeline);
  for(const tool of ['camera','monitor','light','reference']){
   const button=html.indexOf('aria-controls="tool-'+tool+'"');
   assert.ok(button>0&&button<timeline);
   assert.ok(html.indexOf('id="tool-'+tool+'"')>dock);
  }
 }
});

test('sun times use the first minute across the horizon, including midnight and polar days',()=>{
 const day=Array(1440).fill(-10);
 const horizon=-50/60;
 assert.equal(sunTimes(day,horizon,-10),'Polar night');
 day.fill(1,480,960);
 assert.equal(sunTimes(day,horizon,-10),'Sun up 08:00 · Sun down 16:00');
 day.fill(1);
 assert.equal(sunTimes(day,horizon,1),'Midnight sun');
 assert.equal(sunTimes(day,horizon,-1),'Sun up 00:00 · Sun down —');
});
