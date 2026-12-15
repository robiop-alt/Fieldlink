(()=>{'use strict';
const size=960, globe=40075016.686, tileSize=256;
const color='#ff9b38';
function project([lat,lon],origin){
 const phi=Math.max(-85.05112878,Math.min(85.05112878,lat))*Math.PI/180;
 const delta=((lon-origin+180)%360+360)%360-180;
 return {x:(origin+delta+180)/360,y:.5-Math.asinh(Math.tan(phi))/(2*Math.PI),perMeter:1/(globe*Math.cos(phi))};
}
function tile(url,z,x,y){
 return new Promise(resolve=>{
  const image=new Image(),limit=2**z;
  const timeout=setTimeout(()=>done(null),4000);
  function done(result){
   clearTimeout(timeout);image.onload=image.onerror=null;resolve(result);
  }
  image.crossOrigin='anonymous';
  image.onload=()=>done(image);image.onerror=()=>done(null);
  image.src=url.replace('{z}',z).replace('{x}',(x%limit+limit)%limit).replace('{y}',y);
 });
}
async function drawVectorMap(ctx,style,x0,y0,span){
 const container=document.createElement('div');
 container.style.cssText='position:fixed;left:-2000px;top:0;width:'+size+'px;height:'+size+'px;pointer-events:none';
 document.body.append(container);
 let map,timer;
 try{
  const latitude=Math.atan(Math.sinh(Math.PI*(1-2*(y0+span/2))))*180/Math.PI;
  map=new window.maplibregl.Map({
   container,style,center:[(x0+span/2)*360-180,latitude],
   zoom:Math.log2(size/span/512),maxPitch:0,interactive:false,attributionControl:false,
   canvasContextAttributes:{preserveDrawingBuffer:true}
  });
  return await new Promise(resolve=>{
   timer=setTimeout(()=>resolve(false),8000);
   map.once('idle',()=>{
    if(!map.isStyleLoaded())return resolve(false);
    try{
     ctx.drawImage(map.getCanvas(),0,0,size,size);
     resolve(true);
    }catch{resolve(false)}
   });
  });
 }catch{return false}
 finally{clearTimeout(timer);map?.remove();container.remove()}
}

async function drawBasemap(ctx,source,scale,x0,y0,span){
 if(source.style)return drawVectorMap(ctx,source.style,x0,y0,span);
 const zoom=Math.max(0,Math.min(source.maxZoom,Math.floor(Math.log2(scale/tileSize))));
 const n=2**zoom,step=size/(span*n),tiles=[];
 for(let y=Math.max(0,Math.floor(y0*n));y<Math.min(n,Math.ceil((y0+span)*n));y++){
  for(let x=Math.floor(x0*n);x<Math.ceil((x0+span)*n);x++){
   tiles.push(tile(source.url,zoom,x,y).then(image=>({x,y,image})));
  }
 }
 const cells=await Promise.all(tiles);
 for(const {x,y,image} of cells)if(image)ctx.drawImage(image,(x/n-x0)*scale,(y/n-y0)*scale,step+.5,step+.5);
 return cells.some(cell=>cell.image);
}

async function prepare(plan,poseAt){
 const origin=plan.points[0][1];
 const count=Math.max(120,Math.min(1600,Math.ceil(plan.total/2)));
 const samples=Array.from({length:count+1},(_,i)=>poseAt(i/count));
 const route=samples.map(p=>{
  const xy=project(p.here,origin);
  return {...xy,r:Math.max(0,p.agl)*xy.perMeter};
 });
 const guards=(plan.shot?.marshals||[]).filter(g=>Array.isArray(g.position)&&g.position.every(Number.isFinite))
  .map((g,i)=>({...project(g.position,origin),r:0,label:g.label||'Marshal '+(i+1)}));
 const bounds=[...route,...guards];
 const left=Math.min(...bounds.map(p=>p.x-p.r)),right=Math.max(...bounds.map(p=>p.x+p.r));
 const top=Math.min(...bounds.map(p=>p.y-p.r)),bottom=Math.max(...bounds.map(p=>p.y+p.r));
 const span=Math.max(right-left,bottom-top,30/globe)/.77;
 const scale=size/span,x0=(left+right-span)/2,y0=(top+bottom-span)/2;
 const at=p=>[(p.x-x0)*scale,(p.y-y0)*scale];
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='#253738';ctx.fillRect(0,0,size,size);
 let source,hasTiles=false;
 try{
  source=await window.OFFSETPlanner.getRecordingBasemap();
  hasTiles=await drawBasemap(ctx,source,scale,x0,y0,span);
 }catch{}
 ctx.fillStyle='rgba(13,24,24,.23)';ctx.fillRect(0,0,size,size);
 ctx.beginPath();
 for(const p of route){
  const [x,y]=at(p),r=p.r*scale;
  ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,2*Math.PI);
 }
 ctx.fillStyle='rgba(255,151,50,.30)';ctx.fill();
 ctx.beginPath();route.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](...at(p)));
 ctx.strokeStyle='#15382d';ctx.lineWidth=7;ctx.stroke();
 ctx.strokeStyle='#91f5af';ctx.lineWidth=3;ctx.stroke();
 ctx.font='600 20px sans-serif';ctx.lineJoin='round';
 plan.points.forEach((point,i)=>{
  const [x,y]=at(project(point,origin));
  ctx.fillStyle='#16362d';ctx.beginPath();ctx.arc(x,y,8,0,2*Math.PI);ctx.fill();
  ctx.strokeStyle='#b1ffbf';ctx.lineWidth=3;ctx.stroke();
  ctx.strokeStyle='#172322';ctx.lineWidth=5;ctx.strokeText(String(i+1),x+11,y-8);
  ctx.fillStyle='#fff';ctx.fillText(String(i+1),x+11,y-8);
 });
 guards.forEach(g=>{
  const [x,y]=at(g);
  ctx.fillStyle='#cb434e';ctx.fillRect(x-7,y-7,14,14);
  ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.strokeRect(x-7,y-7,14,14);
  ctx.strokeStyle='#172322';ctx.lineWidth=5;ctx.strokeText(g.label,x+12,y-8,220);
  ctx.fillStyle='#fff';ctx.fillText(g.label,x+12,y-8,220);
 });
 const centerLatitude=Math.atan(Math.sinh(Math.PI*(1-2*(y0+span/2))));
 const pixelsPerMeter=scale/(globe*Math.cos(centerLatitude));
 const target=150/pixelsPerMeter, base=10**Math.floor(Math.log10(target));
 const meters=[5,2,1].find(multiplier=>multiplier*base<=target)*base;
 const bar=meters*pixelsPerMeter;
 ctx.fillStyle='#152322';ctx.fillRect(14,size-64,Math.max(250,bar+26),50);
 ctx.fillStyle='#fff';ctx.fillRect(26,size-36,bar,3);ctx.font='18px sans-serif';
 ctx.fillText(meters+' m · N ↑',26,size-44);
 const credit=hasTiles?source.credit:'Route diagram · basemap unavailable';
 const creditWidth=ctx.measureText(credit).width+16;
 ctx.textAlign='right';ctx.fillStyle='#152322';ctx.fillRect(size-15-creditWidth,size-38,creditWidth,24);
 ctx.fillStyle='#fff';ctx.fillText(credit,size-23,size-21);
 ctx.textAlign='left';
 return {
  draw(ctx,x,y,pose,width=size){
   ctx.save();ctx.translate(x,y);ctx.scale(width/size,width/size);ctx.drawImage(canvas,0,0);
   const p=project(pose.here,origin),[px,py]=at(p),r=Math.max(0,pose.agl)*p.perMeter*scale;
   ctx.beginPath();ctx.arc(px,py,r,0,2*Math.PI);
   ctx.fillStyle='rgba(255,151,50,.14)';ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=4;ctx.stroke();
   ctx.translate(px,py);ctx.rotate(pose.heading*Math.PI/180);
   ctx.beginPath();ctx.moveTo(0,-16);ctx.lineTo(10,10);ctx.lineTo(0,5);ctx.lineTo(-10,10);ctx.closePath();
   ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#14231e';ctx.lineWidth=2;ctx.stroke();ctx.restore();
  }
 };
}
window.OFFSETRecordingMap={prepare};
})();
