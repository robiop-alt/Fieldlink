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
 const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 function sunTimes(heights,threshold,previous){
  let up='—',down='—';
  for(let minute=0;minute<1440;minute++){
   const current=heights[minute];
   if(previous<=threshold&&current>threshold)up=clock(minute);
   if(previous>threshold&&current<=threshold)down=clock(minute);
   previous=current;
  }
  if(up==='—'&&down==='—')return heights[0]>threshold?'Midnight sun':'Polar night';
  return 'Sun up '+up+' · Sun down '+down;
 }
 function period(samples,lo,hi){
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
 // Active image widths from ARRI's camera specifications. The first mode is Open Gate.
 const cameraFormats={
  alexa35:[
   ['4.6K 3:2 Open Gate',27.99],['4.6K 16:9',27.99],['4K 16:9 / 2:1',24.88],
   ['3.8K 16:9',23.33],['3.3K 6:5',20.22],['3K 1:1',18.66],
   ['2.7K 8:9',16.72],['2K 16:9 S16',12.44]
  ],
  mini:[
   ['3.4K Open Gate',28.25],['3.2K / UHD (ProRes)',26.40],
   ['2.8K 16:9 / 4:3 (ARRIRAW)',23.76],['2.8K 4:3 (ProRes)',23.76],
   ['2K (ProRes)',23.66]
  ],
  'mini-lf':[
   ['4.5K LF 3:2 Open Gate',36.70],['4.5K LF 2.39:1',36.70],
   ['4.3K LF 16:9',35.64],['3.8K LF 16:9',31.68],['2.8K LF 1:1',23.76],
   ['3.4K S35 3:2',28.25],['3.2K S35 16:9',26.40],['2.8K S35 4:3 / 16:9',23.76]
  ]
 };
 const menu=$('camera-match'),apply=$('match-apply'),result=$('match-result');
 const camera=$('match-camera'),recordingFormat=$('match-format');
 const inputs=['lens','height','tilt'].map(k=>$('match-'+k));
 function loadFormats(){
  const formats=cameraFormats[camera.value];
  recordingFormat.replaceChildren(new Option('Unknown · assume Open Gate',''));
  for(const [name,width] of formats)recordingFormat.add(new Option(name,String(width)));
  suggest();
 }
 function suggest(){
  const shot=core()?.getShot(),i=core()?.getActiveWaypoint();
  apply.disabled=true;
  if(!shot?.waypointCones?.[i]){result.textContent='Select a waypoint first';return}
  if(inputs.some(el=>!el.validity.valid)){result.textContent='Check focal length, height (0–200 m) and tilt (−85° to 35°)';return}
  const [lens,height,tilt]=inputs.map(el=>el.valueAsNumber);
  const width=Number(recordingFormat.value)||cameraFormats[camera.value][0][1];
  const m=match(width,lens,framing.sensorWidth(shot));
  result.textContent='Horizontal FOV '+m.ref.toFixed(1)+'° · X9 '+framing.formatLabel(shot)+' equivalent '+m.ideal.toFixed(1)+' mm. Nearest '+m.nearest+' mm ('+(m.error>0?'+':'')+m.error.toFixed(1)+'°). Lens replaces FOV on all waypoints.';
  apply.textContent='Apply lens to shot + height & tilt to WP '+(i+1);
  apply.disabled=false;
  return {shot,i,height,tilt,lens:m.nearest};
 }
 function reset(){
  if(!menu.open)return;
  const shot=core()?.getShot(),wp=shot?.waypointCones?.[core()?.getActiveWaypoint()];
  inputs[1].value=wp?.altitudeAGL??30;
  inputs[2].value=wp?.tilt??shot?.simPitch??-10;
  suggest();
 }
 const dock=$('preview-dock');
 const tools=document.querySelectorAll('.preview-tool');
 const previewPanel=dock.closest('.shot-preview-panel');
 function showTool(selected){
  for(const button of tools){
   const active=button===selected;
   button.setAttribute('aria-expanded',String(active));
   $(button.getAttribute('aria-controls')).hidden=!active;
  }
  dock.hidden=!selected;
  previewPanel.classList.toggle('tool-open',!!selected);
  dock.scrollTop=0;
  if(selected&&!previewPanel.classList.contains('sim-expanded')){
   requestAnimationFrame(()=>{
    const top=$('shot-preview-view').getBoundingClientRect().top;
    const overflow=dock.getBoundingClientRect().bottom-window.innerHeight+10;
    if(overflow>0&&top>10)window.scrollBy(0,Math.min(overflow,top-10));
   });
  }
 }
 for(const button of tools){
  button.addEventListener('click',()=>{
   if(previewPanel.classList.contains('sim-expanded-settings'))$('sim-landscape-settings').click();
   showTool(button.getAttribute('aria-expanded')==='true'?null:button);
  });
 }
 $('sim-landscape-settings').addEventListener('click',()=>showTool(null));
 const lensSelect=$('sim-lens');
 const choices=dock.querySelector('.lens-choices');
 for(const option of lensSelect.options){
  if(!option.value)continue;
  const button=document.createElement('button');
  button.type='button';
  button.textContent=option.textContent;
  button.value=option.value;
  button.addEventListener('click',()=>{
   lensSelect.value=button.value;
   lensSelect.dispatchEvent(new Event('change',{bubbles:true}));
  });
  choices.append(button);
 }
 function reflectLens(){
  for(const button of choices.children)button.setAttribute('aria-pressed',String(button.value===lensSelect.value));
 }
 for(const event of ['offset:shot-rendered','offset:shot-lens-changed','offset:sim-ready'])document.addEventListener(event,reflectLens);
 reflectLens();
 // Preserve the active range's screen coordinates until the pointer is released.
 let adjusting=null;
 function releaseSlider(){
  if(!adjusting)return;
  adjusting.classList.remove('adjusting-range');
  dock.style.removeProperty('clip-path');
  adjusting=null;
 }
 dock.addEventListener('pointerdown',event=>{
  const range=event.target;
  if(!range.matches('input[type=range]')||range.disabled||adjusting)return;
  adjusting=range.closest('label')||range;
  adjusting.classList.add('adjusting-range');
  const bounds=dock.getBoundingClientRect();
  const row=adjusting.getBoundingClientRect();
  const above=Math.max(0,row.top-bounds.top-4);
  const below=Math.max(0,bounds.bottom-row.bottom-4);
  dock.style.clipPath='inset('+above+'px 0 '+below+'px round 8px)';
 });
 for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,releaseSlider);
 menu.addEventListener('toggle',reset);
 camera.addEventListener('change',loadFormats);
 menu.addEventListener('input',suggest);
 loadFormats();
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
 const canvas=$('sun-guide'),windows=$('light-windows'),path=$('sun-path');
 const panel=canvas.closest('.shot-preview-panel');
 let dayKey='',points=[],current=null,last='';
 function update(date,p,angles,threshold){
  current=null;last='';canvas.hidden=true;
  windows.hidden=false;
  if(!date||!Number.isFinite(+date)){
   $('sim-sun-time').style.removeProperty('--sun-track');
   dayKey='';windows.textContent=p?'Set Shot date for sun times':'Add a waypoint for sun times';return;
  }
  const minute=Number($('sim-sun-time').value),start=+date-minute*60000;
  const key=[start,...p].join('/');
  if(dayKey!==key){
   dayKey=key;
   points=Array.from({length:1441},(_,m)=>angles(new Date(start+m*60000),p[0],p[1]));
   const heights=points.map(s=>s.elevation*deg);
   const stops=[];
   let lastColor='';
   for(let minute=0;minute<1440;minute++){
    const h=heights[minute];
    const color=h>=6?'#8d9e8e':h>=-4?'#ffbe59':h>=-6?'#65aaff':'#435374';
    if(color===lastColor)continue;
    const position=minute/1440*100+'%';
    if(lastColor)stops.push(lastColor+' '+position);
    stops.push(color+' '+position);
    lastColor=color;
   }
   stops.push(lastColor+' 100%');
   $('sim-sun-time').style.setProperty('--sun-track','linear-gradient(to right,'+stops.join(',')+')');
   const previous=angles(new Date(start-60000),p[0],p[1]).elevation*deg;
   const times=document.createElement('div');
   times.style.color='#e1eee5';
   times.textContent=sunTimes(heights,threshold,previous);
   windows.replaceChildren(times);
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
  if(!current||!path.checked||$('sim-view').value==='overview'||panel.matches('.sim-clean,.sim-recording')){
   canvas.hidden=true;last='';return;
  }
  const w=scene.canvas.clientWidth,h=scene.canvas.clientHeight;
  if(!w||!h)return;
  const {heading,pitch,frustum}=scene.camera;
  const format=framing.settings(core().getShot()).format;
  const key=[w,h,heading,pitch,frustum.fovy,format].join('/');
  if(key===last)return;
  last=key;canvas.hidden=false;
  const scale=Math.min(2,window.devicePixelRatio||1);
  canvas.width=w*scale;canvas.height=h*scale;
  const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
  const gate=framing.sensorGate({width:w,height:h},format);
  const focal=h/(2*Math.tan(frustum.fovy/2));
  const xy=s=>s.elevation*deg>=-50/60?project(s,heading,pitch,focal,w,h):null;
  const pos=xy(current);
  ctx.beginPath();ctx.rect(gate.x,gate.y,gate.width,gate.height);ctx.clip();
  ctx.font='bold 12px system-ui';ctx.shadowColor='#000';ctx.shadowBlur=4;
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
  if(pos){
   ctx.fillStyle='#ffda72';ctx.beginPath();ctx.arc(pos.x,pos.y,7,0,2*Math.PI);ctx.fill();
  }
 }
 window.OFFSETMatch={update,draw};
})();
