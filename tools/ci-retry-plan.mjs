import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const REPO='rabotattsbp-cpu/g-calendar';
export const WORKFLOW='.github/workflows/release-rehearsal.yml';
export const WORKFLOW_SHAS=Object.freeze({
  '05cbc5c8a82526c00ac7c553d41e7cd515ca2fef':false,
  '9d4e088b108244f94db234c507224a31f2afd7c0':true,
  'bf4b0fa8cc9a7d87a02747a9939ea9c5e816b37a':true,
  '6f924e35ab05cf05df89228f40a9497734c53e91':true,
  '4921707c7fdda494341d99cd659584cdba0c7e3e':true,
  'f13bf194556c55b2713bd20aba4f0d97290b5394':true,
  'df8ec645d2e63546e6923060ba89c30b5b9244a4':true,
  '83f6ae00d17b532aa024091b48837aeeee70f731':true,
  '32421ef48ffcdd3d22ad379aaedba7609eb61b30':true,
  'b8931f39bebbdc5afce39d41a89a8aa0c4d01ca2':true
});
export const JOBS=Object.freeze({
  unit:'Syntax, package adversarial and event regression',
  package:'Independent reproducible package and SHA-256',
  release:'Full browser matrix, data safety and update rehearsal'
});
const names=Object.freeze({
  candidate:'calendar-0.6.0-staged-candidate',
  provenance:'calendar-candidate-provenance',
  approved:'calendar-0.6.0-approved-package',
  evidence:'calendar-0.6.0-rehearsal-evidence'
});
const shaOK=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const idOK=n=>Number.isSafeInteger(n)&&n>0;
const bad=new Set(['failure','timed_out','cancelled']);
const own=(o,k)=>Object.hasOwn(o,k);
const completeList=(p,key)=>Array.isArray(p?.[key])&&Number.isInteger(p.total_count)&&p.total_count===p[key].length;

export function planRetry({run,jobList,artifactList,workflowSha,currentHead,expectedSha,diagnoses=[],now=Date.now()}={}){
  const result=(action,reason,extra={})=>({action,reason,repository:REPO,runId:run?.id??null,expectedSha:expectedSha??null,...extra});
  const stop=reason=>result('diagnose',reason);
  if(!shaOK(expectedSha)||!shaOK(run?.head_sha)||!shaOK(currentHead)||!idOK(run?.id))return stop('Invalid or missing exact SHA/run ID');
  if(run.repository?.full_name!==REPO||run.head_repository?.full_name!==REPO||run.path!==WORKFLOW||!['push','workflow_dispatch'].includes(run.event))return stop('Unsupported repository, workflow or event');
  if(run.head_sha!==expectedSha)return result('new-candidate','The previous run belongs to another SHA; test the corrected candidate, never rerun old code as evidence');
  if(currentHead!==expectedSha)return result('stale-ref','Candidate branch moved; resolve current candidate first');
  if(!own(WORKFLOW_SHAS,workflowSha))return stop('Workflow graph is not a reviewed exact blob');
  if(run.status!=='completed')return result('wait','Run is not finished; do not duplicate it');
  if(!Number.isInteger(run.run_attempt)||run.run_attempt<1||!completeList(jobList,'jobs')||jobList.jobs.length!==3)return stop('Incomplete or unexpected run/job list');
  const by={};
  for(const [key,name] of Object.entries(JOBS)){
    const match=jobList.jobs.filter(j=>j.name===name);
    if(match.length!==1)return stop('Unexpected job graph');
    const j=match[0];
    if(!idOK(j.id)||j.run_id!==run.id||j.head_sha!==expectedSha||j.status!=='completed'||!Number.isInteger(j.run_attempt)||j.run_attempt<1||j.run_attempt>run.run_attempt)return stop('Inconsistent job identity, SHA, attempt or status');
    by[key]=j;
  }
  if(new Set(Object.values(by).map(j=>j.id)).size!==3)return stop('Duplicate job IDs');
  const keys=Object.keys(JOBS),success=k=>by[k].conclusion==='success';
  if(run.conclusion==='success'&&keys.every(success))return result('no-repeat','All reviewed workflow jobs already succeeded for this SHA; no new run needed');
  if(!bad.has(run.conclusion))return stop('Unexpected workflow conclusion; inspect before retry');
  if(run.run_attempt!==1)return stop('Retry budget exhausted or attempt history is uncertain; diagnose, do not loop');
  if(Object.values(by).some(j=>j.run_attempt!==1))return stop('Mixed attempt records');
  const created=Date.parse(run.created_at);
  if(!Number.isFinite(now)||!Number.isFinite(created)||now<created||now-created>=30*86400*1000)return stop('Run age not eligible for safe rerun');

  const roots=['unit','package'].filter(k=>!success(k));
  if(roots.some(k=>!bad.has(by[k].conclusion)))return stop('Unexpected independent job conclusion');
  if(roots.length){
    if(by.release.conclusion!=='skipped')return stop('Dependent release state inconsistent with failed prerequisite');
  }else{
    if(!bad.has(by.release.conclusion))return stop('Missing actionable failed job');
    roots.push('release');
  }
  if(!Array.isArray(diagnoses)||diagnoses.length!==roots.length)return stop('Every failed root needs a confirmed transient-infrastructure diagnosis from its logs');
  for(const key of roots){
    const j=by[key],matches=diagnoses.filter(d=>d?.jobId===j.id);
    const d=matches[0];
    if(matches.length!==1||d.kind!=='transient-infrastructure'||d.sha!==expectedSha||d.runId!==run.id||typeof d.evidence!=='string'||!d.evidence.trim())return stop('Failure cause is not confirmed transient infrastructure for this exact job/SHA');
  }
  if(!completeList(artifactList,'artifacts'))return stop('Artifact inventory is incomplete');
  const artifacts=artifactList.artifacts;
  const named=n=>artifacts.filter(a=>a.name===n);
  const fresh=a=>a&&a.expired===false&&a.size_in_bytes>0&&/^sha256:[a-f0-9]{64}$/.test(a.digest??'')&&a.workflow_run?.id===run.id&&a.workflow_run?.head_sha===expectedSha;
  if(success('package')){
    for(const n of [names.candidate,names.provenance]){
      const matches=named(n);
      if(matches.length!==1||!fresh(matches[0]))return stop('Required package/provenance artifact missing, expired or not bound to this run/SHA');
    }
  }else if(named(names.candidate).length||named(names.provenance).length){
    return stop('Partial package upload exists; targeted retry could collide with immutable artifacts; inspect and use a justified fresh run if necessary');
  }
  if(named(names.approved).length)return stop('An approved-package artifact already exists in a failed run; inspect finalization before retry');
  if((!WORKFLOW_SHAS[workflowSha]&&named(names.evidence).length)||named(names.evidence+'-attempt-2').length)return stop('Evidence artifact name would collide; preserve evidence and diagnose');
  const scheduled=keys.filter(k=>roots.includes(k)||k==='release');
  const retain=keys.filter(k=>success(k)&&!scheduled.includes(k));
  const command=['gh','run','rerun',String(run.id),'--repo',REPO,...(roots.length===1?['--job',String(by[roots[0]].id)]:['--failed'])];
  return result(roots.length===1?'rerun-job':'rerun-failed','Only after log diagnosis, authorization, immediate fresh state check and artifact checks; GitHub also reruns dependent jobs',{
    attempt:run.run_attempt,workflowSha,rootJobIds:roots.map(k=>by[k].id),scheduledJobs:scheduled,retainSuccessfulJobs:retain,command
  });
}

export async function readSnapshot(get,runId,expectedSha,diagnoses=[]){
  if(!idOK(runId)||!shaOK(expectedSha))throw Error('Use numeric run ID and full lowercase SHA');
  const root='repos/'+REPO,endpoint=root+'/actions/runs/'+runId;
  const run=await get(endpoint);
  if(run.id!==runId||!shaOK(run.head_sha)||typeof run.head_branch!=='string'||!run.head_branch||run.head_repository?.full_name!==REPO)throw Error('Unexpected run identity');
  const ref=root+'/git/ref/heads/'+run.head_branch.split('/').map(encodeURIComponent).join('/');
  const [jobList,artifactList,workflow,branch]=await Promise.all([
    get(endpoint+'/jobs?filter=latest&per_page=100'),
    get(endpoint+'/artifacts?per_page=100'),
    get(root+'/contents/'+WORKFLOW+'?ref='+run.head_sha),
    get(ref)
  ]);
  const [again,branchAgain]=await Promise.all([get(endpoint),get(ref)]);
  for(const key of ['id','head_sha','head_branch','status','conclusion','run_attempt','updated_at']){
    if(run[key]!==again[key])throw Error('Run changed while reading; do not act on stale snapshot');
  }
  if(branch.object?.sha!==branchAgain.object?.sha)throw Error('Branch changed while reading');
  return {run,jobList,artifactList,workflowSha:workflow.sha,currentHead:branch.object?.sha,expectedSha,diagnoses};
}

function ghGet(endpoint){
  const p=spawnSync('gh',['api','--hostname','github.com',endpoint],{encoding:'utf8',timeout:30000,maxBuffer:10*1024*1024,windowsHide:true});
  if(p.error||p.status!==0)throw Error('Read-only GitHub request failed; check authorized connection, no rerun attempted');
  return JSON.parse(p.stdout);
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const [id,sha,file,...extra]=process.argv.slice(2);
    if(extra.length||!/^[1-9]\d*$/.test(id??'')||!shaOK(sha))throw Error('Usage: node tools/ci-retry-plan.mjs RUN_ID FULL_SHA [diagnoses.json]');
    const diagnoses=file?JSON.parse(readFileSync(file,'utf8')):[];
    const snapshot=await readSnapshot(ghGet,Number(id),sha,diagnoses);
    console.log(JSON.stringify(planRetry(snapshot),null,2));
  }catch(error){console.error(error.message);process.exitCode=2}
}
