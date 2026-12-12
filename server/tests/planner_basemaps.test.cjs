const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../static/planner.js','utf8');
function setup(saved){
 const picker={},layers=new Set(['waypoints','zones']);
 function layer(url,options){
  return {url,options,addTo(){layers.add(this)},remove(){layers.delete(this)},on(){},once(){},
   getMaplibreMap(){return {on(){},once(){}}}};
 }
 const L={tileLayer:layer,maplibreGL:options=>layer(options.style,options)};
 const ctx=vm.createContext({L,window:{maplibregl:{}},$:()=>picker,map:{setMaxZoom(){}},
  localStorage:{getItem:()=>saved,setItem:(key,value)=>{saved=value}}});
 vm.runInContext(source.slice(source.indexOf('const basemapPicker'),source.indexOf('function initMap()')),ctx);
 ctx.initBasemap();
 return {layers,picker,saved:()=>saved};
}
test('all six backgrounds replace only the base and restore preferences',async()=>{
 const {layers,picker,saved}=setup('grey');
 assert.equal(picker.value,'grey');
 for(const [value,url] of Object.entries({dark:'styles/dark',minimal:'styles/positron',kartverket:'/topo/',grey:'/topograatone/',terrain:'/toporaster/',standard:'openstreetmap.org'})){
  picker.value=value;
  await picker.onchange();
  assert.equal(layers.size,3);
  assert.ok(layers.has('zones')&&layers.has('waypoints'));
  assert.ok([...layers].at(-1).url.includes(url));
  assert.equal(saved(),value);
 }
});
test('a delayed vector style cannot override a later selection',async()=>{
 const {picker,layers}=setup('dark');
 picker.value='terrain';
 await picker.onchange();
 assert.match([...layers].at(-1).url,/toporaster/);
});
