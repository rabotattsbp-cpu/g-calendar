import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,cp,rm,writeFile,readFile,symlink,readdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {inspect,packageRelease,ASSETS} from '../tools/package-release.mjs';
const source=resolve('calendar'),version='0.6.0+4';
async function fixture(fn){const root=await mkdtemp(join(tmpdir(),'g-cal-'));try{const dir=join(root,'src');await cp(source,dir,{recursive:true});await fn(dir,root)}finally{await rm(root,{recursive:true,force:true})}}
test('reproducible allowlisted package; byte hashes agree',()=>fixture(async(dir,root)=>{
 const a=await packageRelease(dir,join(root,'a'),version),b=await packageRelease(dir,join(root,'b'),version);
 assert.deepEqual(a,b);assert.equal(a.files.length,12);assert.deepEqual((await readdir(join(root,'a','calendar'))).sort(),[...ASSETS].sort());
 for(const n of ASSETS)assert.deepEqual(await readFile(join(dir,n)),await readFile(join(root,'a','calendar',n)));
}));
test('reject extra file including private docs',()=>fixture(async(dir,root)=>{await writeFile(join(dir,'ROADMAP.md'),'private');await assert.rejects(packageRelease(dir,join(root,'out'),version),/Unexpected/);assert.ok(!(await readdir(root)).includes('out'))}));
test('reject missing asset',()=>fixture(async(dir)=>{await rm(join(dir,'core.mjs'));await assert.rejects(inspect(dir,version),/Unexpected/)}));
test('reject symlink asset',()=>fixture(async(dir,root)=>{await rm(join(dir,'core.mjs'));await writeFile(join(root,'secret'),'secret');await symlink(join(root,'secret'),join(dir,'core.mjs'));await assert.rejects(inspect(dir,version),/Invalid asset/)}));
test('reject version mismatch',()=>fixture(async(dir)=>{await assert.rejects(inspect(dir,'0.6.1'),/version mismatch/)}));
test('reject stale module version',()=>fixture(async(dir)=>{const p=join(dir,'app.mjs');await writeFile(p,(await readFile(p,'utf8')).replace('core.mjs?v=0.6.0+4','core.mjs?v=0.4.6'));await assert.rejects(inspect(dir,version),/Invalid asset reference/)}));
test('reject missing cached resource',()=>fixture(async(dir)=>{const p=join(dir,'sw.js');await writeFile(p,(await readFile(p,'utf8')).replace(',"./icon.svg"',''));await assert.rejects(inspect(dir,version),/Cache asset mismatch/)}));
test('reject unexpected manifest destination',()=>fixture(async(dir)=>{const p=join(dir,'manifest.webmanifest'),m=JSON.parse(await readFile(p,'utf8'));m.start_url='https://example.invalid';await writeFile(p,JSON.stringify(m));await assert.rejects(inspect(dir,version),/manifest start URL/)}));
test('reject obvious credential marker',()=>fixture(async(dir)=>{const p=join(dir,'app.mjs');await writeFile(p,(await readFile(p,'utf8'))+'\n// -----BEGIN PRIVATE KEY-----');await assert.rejects(inspect(dir,version),/Possible credential/)}));
test('existing output untouched',()=>fixture(async(dir,root)=>{const o=join(root,'out');await mkdir(o);await writeFile(join(o,'sentinel'),'keep');await assert.rejects(packageRelease(dir,o,version),/EEXIST/);assert.equal(await readFile(join(o,'sentinel'),'utf8'),'keep')}));
test('reject symlink output destination',()=>fixture(async(dir,root)=>{const o=join(root,'out'),t=join(root,'target');await mkdir(t);await symlink(t,o);await assert.rejects(packageRelease(dir,o,version),/EEXIST/);assert.deepEqual(await readdir(t),[])}));
test('reject empty asset',()=>fixture(async(dir)=>{await writeFile(join(dir,'style.css'),'');await assert.rejects(inspect(dir,version),/Invalid asset/)}));
test('reject unexpected cache entry',()=>fixture(async(dir)=>{const p=join(dir,'sw.js');await writeFile(p,(await readFile(p,'utf8')).replace('FILES=[','FILES=["./private.md",'));await assert.rejects(inspect(dir,version),/Cache asset mismatch/)}));

test('reject previously published build and malformed build identifiers',()=>fixture(async dir=>{await assert.rejects(inspect(dir,'0.6.0'),/version mismatch/);for(const version of ['0.6.0+','0.6.0+0','0.6.0+01','0.6.0+4/2'])await assert.rejects(inspect(dir,version),/Invalid release version/)}));

test('previous published build cannot pass as current build',()=>fixture(async dir=>{await assert.rejects(inspect(dir,'0.6.0+1'),/version mismatch/)}));

test('previous advanced build cannot pass as current build',()=>fixture(async dir=>{await assert.rejects(inspect(dir,'0.6.0+2'),/version mismatch/)}));

test('winter module required in atomic offline cache',()=>fixture(async dir=>{const p=join(dir,'sw.js');await writeFile(p,(await readFile(p,'utf8')).replace(',"./seasonal.mjs?v='+version+'"',''));await assert.rejects(inspect(dir,version),/Cache asset mismatch/)}));
