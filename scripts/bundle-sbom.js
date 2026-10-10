const fs=require('fs'),path=require('path');
const meta=JSON.parse(fs.readFileSync('dist/metafile.json','utf8'));
const packages=new Map();
for(const input of Object.keys(meta.inputs)) {
 if(!input.includes('node_modules/'))continue;
 let dir=path.dirname(path.resolve(input));
 while(dir!==path.dirname(dir)) {
  const file=path.join(dir,'package.json');
  if(fs.existsSync(file)) {
   const p=JSON.parse(fs.readFileSync(file,'utf8'));
   if(p.name&&p.version) {packages.set(p.name+'@'+p.version,{type:'library',name:p.name,version:p.version,purl:'pkg:npm/'+p.name.replace('@','%40')+'@'+p.version});break;}
  }
  dir=path.dirname(dir);
 }
}
const components=[...packages.values()].sort((a,b)=>(a.name+a.version).localeCompare(b.name+b.version));
fs.writeFileSync('dist/bundle.cdx.json',JSON.stringify({bomFormat:'CycloneDX',specVersion:'1.5',version:1,components},null,2)+'\n');
console.log('Actual bundle SBOM: '+components.length+' package versions');
