import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonForDate,SOURCE_SHA256} from '../calendar/seasonal.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const expected=['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'];
for(const [m,s] of expected.entries())test(`local month ${m+1} -> ${s}`,()=>{
 assert.equal(seasonForDate(new Date(2026,m,1,0,0,0)),s);
 assert.equal(seasonForDate(new Date(2026,m+1,0,23,59,59)),s);
});
test('invalid local date rejected',()=>assert.throws(()=>seasonForDate(new Date(NaN))));
test('approved prototype hash and original source integrity',()=>{
 assert.equal(SOURCE_SHA256,'06e03d6fe32ae3249b169f98b65dddbdee8b138d521d6ee03475c06ff4edf00f');
 const js=readFileSync(new URL('../calendar/seasonal.mjs',import.meta.url),'utf8');
 const hash=x=>createHash('sha256').update(x).digest('hex');
 const parse=name=>JSON.parse(js.match(new RegExp('^const '+name+'=(.*);$','m'))[1]);
 const css=parse('originalCSS'),edges=parse('edges'),fallbacks=parse('fallbacks');
 assert.equal(hash(css),'1a7901a4bcd4e176276602873de6d68b61ab91bd54bb6ef78adbb805be128285');
 for(const name of Object.keys(edges)){assert.equal(hash(edges[name]),{"winter": "efaa020eefb9e654f59ca07ef378c7e09be78dbd733f9d3b6aa0f969d91cc9df", "spring": "2dba4eea68f9c71e3fa3371341affa4a6e194761e3c9b42c1a2a40133bbed935", "summer": "b31bdc932ba41edabc6e51e4d72c60c1b9ebe40864d8dc0a4dcefb9ac7d08384", "autumn": "08d481dcae71bcf54e9afd58ef9497a8e826481950d0a40f10ccfc60f88981b1"}[name]);assert.equal(hash(fallbacks[name]),{"winter": "983f6538c5dbd3ff2ab29c1a48c9f10e0a4ae0e912df7d74ea618096fab7d74b", "spring": "0d9e9d45b89a54c5994ec5524fff50b00e147d7046e202989fccab04e254eb92", "summer": "c9da4219ec946519a53577fb82d3f82174df1e0cb3a8f486cb67647bc7e721b7", "autumn": "c520f829346a286f3096bae1308af098330240f2d18fb621f9c02d4af4a156ef"}[name]);}
 assert.equal(Object.keys(edges).length,4);assert.equal(Object.keys(fallbacks).length,4);
});
