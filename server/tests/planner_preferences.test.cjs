const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../static/planner-preferences.js'),'utf8');
const key='offset-planner-display-preferences-v1';
function page(storage){
 const nodes={};
 for(const id of ['sim-3d-source','sim-imagery','sim-building-style','sim-quality','sim-hud-toggle','sim-sun-toggle','sim-auto-dusk'])nodes[id]={value:'',checked:false,addEventListener:(_,cb)=>nodes[id].change=cb};
 vm.runInNewContext(source,{document:{getElementById:id=>nodes[id]},localStorage:storage});
 return nodes;
}
function store(value){const data={[key]:value};return {getItem:k=>data[k]||null,setItem:(k,v)=>data[k]=v};}
test('fresh page defaults to Google photorealism, automatic quality and camera HUD',()=>{
 const n=page(store(null));assert.equal(n['sim-3d-source'].value,'google');assert.equal(n['sim-quality'].value,'auto');assert.equal(n['sim-hud-toggle'].checked,true);assert.equal(n['sim-sun-toggle'].checked,false);
});
test('explicit settings follow users to another planner page and survive automatic fallback',()=>{
 const storage=store(null),classic=page(storage);classic['sim-quality'].value='quality';classic['sim-quality'].change();classic['sim-hud-toggle'].checked=false;classic['sim-hud-toggle'].change();
 classic['sim-3d-source'].value='reearth'; // Automatic fallback does not fire change.
 classic['sim-sun-toggle'].checked=true;classic['sim-sun-toggle'].change();
 const studio=page(storage);assert.equal(studio['sim-quality'].value,'quality');assert.equal(studio['sim-hud-toggle'].checked,false);assert.equal(studio['sim-sun-toggle'].checked,true);assert.equal(studio['sim-3d-source'].value,'google');
 studio['sim-3d-source'].value='reearth';studio['sim-3d-source'].change();assert.equal(page(storage)['sim-3d-source'].value,'reearth');
});
test('malformed preferences and blocked storage keep defaults usable',()=>{
 for(const value of ['{bad','[]','{"sim-3d-source":"invalid","sim-hud-toggle":"false"}'])assert.equal(page(store(value))['sim-3d-source'].value,'google');
 const n=page({getItem:()=>{throw Error('blocked')},setItem:()=>{throw Error('blocked')}});assert.equal(n['sim-hud-toggle'].checked,true);n['sim-quality'].change();
});
test('both pages load shared preferences before the 3D engine',()=>{
 for(const name of ['planner.html','planner-studio.html']){
  const html=fs.readFileSync(path.join(__dirname,'../static',name),'utf8');
  assert.ok(html.indexOf('/static/planner-preferences.js')>=0);assert.ok(html.indexOf('/static/planner-preferences.js')<html.indexOf('/static/planner-terrain3d.js'));
 }
});
test('Auto night follows sunlight by default and remembers explicit choices across reloads',()=>{
 const storage=store(null);
 const nodes=page(storage);
 const sun=nodes['sim-sun-toggle'],night=nodes['sim-auto-dusk'];
 assert.equal(night.checked,false);
 sun.checked=true;sun.change();
 assert.equal(night.checked,true);
 assert.equal(page(storage)['sim-auto-dusk'].checked,true);
 night.checked=false;night.change();
 sun.checked=false;sun.change();
 sun.checked=true;sun.change();
 assert.equal(night.checked,false);
 assert.equal(page(storage)['sim-auto-dusk'].checked,false);
 night.checked=true;night.change();
 assert.equal(page(storage)['sim-auto-dusk'].checked,true);
});
