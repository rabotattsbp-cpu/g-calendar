import {readFile,lstat,readdir,mkdir,writeFile,rm,realpath} from 'node:fs/promises';
import {resolve,dirname,join,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
export const ASSETS=Object.freeze(['app.mjs','backup.mjs','core.mjs','icon.svg','index.html','manifest.webmanifest','seasonal.mjs','storage.mjs','style.css','sw.js','ui.mjs','update.mjs']);
const versionPattern=/^\d+\.\d+\.\d+(?:\+[1-9]\d*)?$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
const fail=message=>{throw new Error(message)};
export async function inspect(source,version){
 if(!versionPattern.test(version))fail('Invalid release version');
 const root=resolve(source),st=await lstat(root);
 if(!st.isDirectory()||st.isSymbolicLink()||await realpath(root)!==root)fail('Source must be a real directory');
 const names=(await readdir(root)).sort();
 if(JSON.stringify(names)!==JSON.stringify([...ASSETS].sort()))fail('Unexpected or missing asset');
 const assets=new Map();
 for(const name of ASSETS){
  const path=join(root,name),info=await lstat(path);
  if(!info.isFile()||info.isSymbolicLink()||info.size===0||info.size>2*1024*1024)fail('Invalid asset: '+name);
  const bytes=await readFile(path);if(bytes.length!==info.size)fail('Asset changed during read: '+name);
  const str=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-proj-[A-Za-z0-9_-]{20,}/.test(str))fail('Possible credential in '+name);
  assets.set(name,{bytes,str,sha256:digest(bytes)});
 }
 const html=assets.get('index.html').str,sw=assets.get('sw.js').str;
 if(!html.includes('Web preview '+version)||!html.includes('class="version-label">'+version+'</small>')||!html.includes('app.mjs?v='+version)||!html.includes('style.css?v='+version))fail('HTML version mismatch');
 if(!sw.includes('CACHE="g-calendar-web-'+version+'"')||!sw.includes('Web preview '+version)||!sw.includes('app.mjs?v='+version))fail('Service worker version mismatch');
 const list=sw.match(/\bFILES=(\[[^\n;]+\])/);if(!list)fail('Missing cache manifest');
 const cached=JSON.parse(list[1]);
 const expected=['./',...ASSETS.filter(x=>x!=='sw.js').map(x=>'./'+x+(/\.(mjs|css)$/.test(x)?'?v='+version:''))];
 if(JSON.stringify([...cached].sort())!==JSON.stringify(expected.sort()))fail('Cache asset mismatch');
 for(const [name,item] of assets){
  for(const match of item.str.matchAll(/(?:src|href)="\.\/([^"?#]+)(?:\?v=([^"#]+))?"|from\s+["']\.\/([^"'?#]+)(?:\?v=([^"'#]+))?["']/g)){
   const asset=match[1]||match[3],v=match[2]||match[4];
   if(!assets.has(asset)||(/\.(mjs|css)$/.test(asset)&&v!==version))fail('Invalid asset reference: '+name+' -> '+asset);
  }
 }
 const manifest=JSON.parse(assets.get('manifest.webmanifest').str);
 if(manifest.start_url!=='./'&&manifest.start_url!=='./index.html')fail('Unexpected manifest start URL');
 for(const icon of manifest.icons??[]){if(!assets.has(icon.src.replace(/^\.\//,'')))fail('Unknown manifest icon')}
 return {version,assets,manifest:{version,files:ASSETS.map(name=>({name,bytes:assets.get(name).bytes.length,sha256:assets.get(name).sha256}))}};
}
export async function packageRelease(source,output,version){
 const result=await inspect(source,version),out=resolve(output),parent=dirname(out);
 if(await realpath(parent)!==parent)fail('Output parent must be a real directory');
 // mkdir without recursive prevents overwriting existing files, including a symlink.
 await mkdir(out,{mode:0o700});
 try{
  await mkdir(join(out,'calendar'));
  for(const [name,item] of result.assets)await writeFile(join(out,'calendar',name),item.bytes,{flag:'wx'});
  await writeFile(join(out,'release-manifest.json'),JSON.stringify(result.manifest,null,2)+'\n',{flag:'wx'});
  const check=await inspect(join(out,'calendar'),version);
  if(JSON.stringify(check.manifest)!==JSON.stringify(result.manifest))fail('Staged package differs from input');
  return result.manifest;
 }catch(error){await rm(out,{recursive:true,force:true});throw error}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [version,output]=process.argv.slice(2);
 if(!version||!output){console.error('Usage: node tools/package-release.mjs VERSION NEW_OUTPUT_DIRECTORY');process.exitCode=2}
 else {try{console.log(JSON.stringify(await packageRelease(fileURLToPath(new URL('../calendar',import.meta.url)),output,version),null,2))}catch(e){console.error(e.message);process.exitCode=1}}
}
