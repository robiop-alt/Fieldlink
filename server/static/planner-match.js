(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const framing=window.OFFSETPlannerFraming,core=()=>window.OFFSETPlanner;
 const deg=180/Math.PI;
 function match(width,lens,target){
  const angle=mm=>2*Math.atan(target/(2*mm))*deg;
  const ideal=lens*target/width,ref=angle(ideal);
  const nearest=[18,24,35,50,75].reduce((a,b)=>Math.abs(angle(a)-ref)<=Math.abs(angle(b)-ref)?a:b);
  return {ideal,nearest,ref,error:angle(nearest)-ref};
 }
 function period(samples,lo,hi){
  const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  const ranges=[];
  let start=null;
  for(let m=0;m<=1440;m++){
   if(m<1440&&samples[m]>=lo&&samples[m]<hi){start??=m}
   else if(start!==null){ranges.push(clock(start)+'–'+clock(m));start=null}
  }
  return ranges.join(' · ')||'—';
 }
 // Project an infinitely distant direction into a level-roll perspective camera.
 function project(sun,heading,pitch,focal,w,h){
  const a=sun.azimuth-heading,c=Math.cos(sun.elevation),u=Math.sin(sun.elevation);
  const f=c*Math.cos(a),z=f*Math.cos(pitch)+u*Math.sin(pitch);
  if(z<=0.001)return null;
  return {x:w/2+focal*c*Math.sin(a)/z,y:h/2-focal*(u*Math.cos(pitch)-f*Math.sin(pitch))/z};
 }
 const menu=$('camera-match'),apply=$('match-apply'),result=$('match-result');
 const inputs=['width','lens','height','tilt'].map(k=>$('match-'+k));
 function suggest(){
  const shot=core()?.getShot(),i=core()?.getActiveWaypoint();
  apply.disabled=true;
  if(!shot?.waypointCones?.[i]){result.textContent='Select a waypoint first';return}
  if(inputs.some(el=>!el.validity.valid)){result.textContent='Check dimensions, height (0–200 m) and tilt (−85° to 35°)';return}
  const [width,lens,height,tilt]=inputs.map(el=>el.valueAsNumber);
  const m=match(width,lens,framing.sensorWidth(shot));
  result.textContent='Horizontal FOV '+m.ref.toFixed(1)+'° · X9 '+framing.formatLabel(shot)+' equivalent '+m.ideal.toFixed(1)+' mm. Nearest '+m.nearest+' mm ('+(m.error>0?'+':'')+m.error.toFixed(1)+'°). Lens replaces FOV on all waypoints.';
  apply.textContent='Apply lens to shot + height & tilt to WP '+(i+1);
  apply.disabled=false;
  return {shot,i,height,tilt,lens:m.nearest};
 }
 function reset(){
  if(!menu.open)return;
  const shot=core()?.getShot(),wp=shot?.waypointCones?.[core()?.getActiveWaypoint()];
  inputs[2].value=wp?.altitudeAGL??30;
  inputs[3].value=wp?.tilt??shot?.simPitch??-10;
  suggest();
 }
 for(const el of document.querySelectorAll('.sim-framing-menu')){
  el.addEventListener('toggle',()=>{
   if(!el.open)return;
   for(const other of document.querySelectorAll('.sim-framing-menu'))if(other!==el)other.open=false;
   if(el===menu)reset();
  });
 }
 menu.addEventListener('input',suggest);
 for(const event of ['offset:waypoint-selected','offset:shot-rendered'])document.addEventListener(event,reset);
 apply.onclick=()=>{
  const choice=suggest();if(!choice)return;
  const {shot,i,height,tilt,lens}=choice;
  Object.assign(shot.waypointCones[i],{altitudeAGL:height,tilt});
  core().setShotLens(lens+' mm');
  if($('sim-view').value==='overview'){
   $('sim-view').value='camera';$('sim-view').dispatchEvent(new Event('change'));
  }
  core().setActiveWaypoint(i);menu.open=false;
 };
 const canvas=$('sun-guide'),windows=$('light-windows'),path=$('sun-path'),warn=$('sun-frame');
 const panel=canvas.closest('.shot-preview-panel');
 let dayKey='',points=[],current=null,last='';
 function update(date,p,angles,lighting){
  current=null;last='';canvas.hidden=true;
  windows.hidden=!(lighting||path.checked||warn.checked);
  if(windows.hidden)return;
  if(!date||!Number.isFinite(+date)){
   dayKey='';windows.textContent=p?'Set Shot date for sun times':'Add a waypoint for sun times';return;
  }
  const minute=Number($('sim-sun-time').value),start=+date-minute*60000;
  const key=[start,...p].join('/');
  if(dayKey!==key){
   dayKey=key;
   points=Array.from({length:1441},(_,m)=>angles(new Date(start+m*60000),p[0],p[1]));
   const heights=points.map(s=>s.elevation*deg);
   windows.replaceChildren();
   for(const [label,lo,hi,color] of [['Golden hour',-4,6,'#ffca78'],['Blue hour',-6,-4,'#9dcaff']]){
    const row=document.createElement('div');row.style.color=color;
    row.textContent=label+'  '+period(heights,lo,hi);windows.append(row);
   }
   windows.append('Local time · open horizon · buildings and terrain may block the sun');
  }
  current=points[minute];
  window.OFFSETPlannerPresentation?.viewer()?.scene.requestRender();
 }
 function draw(scene){
  if(!current||!(path.checked||warn.checked)||$('sim-view').value==='overview'||panel.matches('.sim-clean,.sim-recording')){
   canvas.hidden=true;last='';return;
  }
  const w=scene.canvas.clientWidth,h=scene.canvas.clientHeight;
  if(!w||!h)return;
  const {heading,pitch,frustum}=scene.camera;
  const shot=core().getShot(),format=framing.settings(shot).format,ratio=framing.frameRatio(shot);
  const key=[w,h,heading,pitch,frustum.fovy,format,ratio].join('/');
  if(key===last)return;
  last=key;canvas.hidden=false;
  const scale=Math.min(2,window.devicePixelRatio||1);
  canvas.width=w*scale;canvas.height=h*scale;
  const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
  const gate=framing.sensorGate({width:w,height:h},format);
  const frame=ratio?framing.fit(gate,ratio):gate;
  const focal=h/(2*Math.tan(frustum.fovy/2));
  const xy=s=>s.elevation*deg>=-50/60?project(s,heading,pitch,focal,w,h):null;
  const pos=xy(current);
  ctx.beginPath();ctx.rect(gate.x,gate.y,gate.width,gate.height);ctx.clip();
  ctx.font='bold 12px system-ui';ctx.shadowColor='#000';ctx.shadowBlur=4;
  if(path.checked){
   ctx.strokeStyle=ctx.fillStyle='#ffc65a';ctx.lineWidth=2;ctx.beginPath();
   let prev=null;
   for(let m=0;m<points.length;m+=2){
    const v=xy(points[m]);
    if(v){
     if(prev)ctx.lineTo(v.x,v.y);else ctx.moveTo(v.x,v.y);
     if(m%60===0&&m<1440){
      ctx.fillRect(v.x-2,v.y-2,4,4);ctx.fillText(String(m/60).padStart(2,'0')+':00',v.x+4,v.y-6);
     }
    }
    prev=v;
   }
   ctx.stroke();
  }
  if(pos){
   ctx.fillStyle='#ffda72';ctx.beginPath();ctx.arc(pos.x,pos.y,7,0,2*Math.PI);ctx.fill();
   if(warn.checked&&pos.x>=frame.x&&pos.x<=frame.x+frame.width&&pos.y>=frame.y&&pos.y<=frame.y+frame.height){
    ctx.fillStyle='#181305e6';ctx.fillRect(frame.x+6,frame.y+6,102,25);
    ctx.fillStyle='#ffda72';ctx.fillText('Sun in frame',frame.x+14,frame.y+23);
   }
  }
 }
 window.OFFSETMatch={update,draw};
})();
