'use strict';
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const MAX_HEAD=256*1024, MAX_TAIL=2*1024*1024, MAX_FILES=200, MAX_SESSIONS=80, FRESH_MS=180000, RATE_FRESH_MS=600000, LOOKBACK_DAYS=14;
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex').slice(0,16);
const safeName=(v,max=80)=>typeof v==='string'&&v.length<=max&&/^[\p{L}\p{N} ._:\-]+$/u.test(v)?v:'';
const safeTool=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(v)?v:'tool';
const time=v=>typeof v==='string'? (Number.isFinite(Date.parse(v))?Date.parse(v):null):typeof v==='number'&&Number.isFinite(v)?(v<1e12?v*1000:v):null;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
function objectLine(line){try{const o=JSON.parse(line);return o&&typeof o==='object'?o:null}catch{return null}}
function projectName(s){if(typeof s!=='string')return 'Unknown';const parts=s.replace(/[\\/]+$/,'').split(/[\\/]/);return safeName(parts.at(-1),120)||'Unknown'}
function metaOf(o){if(o?.type!=='session_meta')return null;const m=o.payload||{},id=m.id||m.session_id;if(typeof id!=='string'||!id||id.length>160)return null;const thread=m.thread_source,spawn=m.source?.subagent?.thread_spawn;
  if(thread&&thread!=='user'&&thread!=='subagent')return null;
  if(m.source&&typeof m.source==='object'&&!spawn)return null;
  const parent=spawn?.parent_thread_id||m.parent_thread_id;
  return {id:hash(id),parentId:typeof parent==='string'?hash(parent):null,kind:spawn||thread==='subagent'?'agent':'session',project:projectName(m.cwd),name:safeName(spawn?.agent_nickname,64)||null,role:safeName(spawn?.agent_role,64)||null,source:safeName(m.originator,64)||safeName(m.source,64)||'Unknown',created:time(m.timestamp)||time(o.timestamp),model:null};
}
function limitWindow(v){if(!v||!finite(v.used_percent)||v.used_percent<0||v.used_percent>100||!finite(v.window_minutes)||v.window_minutes<=0||v.window_minutes>100000)return null;return {used:v.used_percent,remaining:Math.round((100-v.used_percent)*100)/100,minutes:v.window_minutes,resetAt:time(v.resets_at)};}
function rateOf(v,at){if(!v||!at)return null;const primary=limitWindow(v.primary),secondary=limitWindow(v.secondary);if(!primary&&!secondary)return null;return {observedAt:at,primary,secondary,id:safeName(v.limit_id,64)||null};}
function statusFor(i){if(i.status==='failed'||i.status==='error'||i.result?.isError===true||(finite(i.exit_code)&&i.exit_code!==0))return 'error';if(['declined','rejected','denied','aborted','canceled','cancelled'].includes(i.status))return 'interrupted';if(i.status==='completed'||i.status==='success')return 'completed';return 'returned';}
function stepCounts(p){let value=p.arguments??p.input;if(typeof value==='string'&&value.length<=65536)value=objectLine(value);if(!value||!Array.isArray(value.plan)||value.plan.length>100)return null;const counts={pending:0,in_progress:0,completed:0};for(const x of value.plan){if(!Object.hasOwn(counts,x?.status))return null;counts[x.status]++}return counts;}
function parseTail(meta,text,cut=false){const lines=text.split('\n');if(cut)lines.shift();if(lines.at(-1)!=='')lines.pop();let state={...meta,lastActivity:meta.created,turn:null,rate:null,steps:null,decision:null,tools:[],pending:[],counts:{completed:0,error:0,interrupted:0,returned:0},observedFrom:null,truncated:cut,invalidLines:0};let calls=new Map(),typed=new Set();
  const event=(at,name,outcome,source)=>{state.counts[outcome]++;state.tools.push({at,name,outcome,source});if(state.tools.length>20)state.tools.shift()};
  for(const line of lines){if(!line.trim())continue; // Pre-filter structural records; don't parse user messages, reasoning, world state or compaction.
    if(!/"type"\s*:\s*"(?:event_msg|turn_context|response_item)"/.test(line))continue;
    if(!/"type"\s*:\s*"(?:task_started|turn_started|task_complete|turn_complete|turn_aborted|turn_failed|error|item_completed|token_count|permission_request|approval_requested|permission_resolved|approval_resolved|function_call|custom_tool_call|function_call_output|custom_tool_call_output|turn_context)"/.test(line))continue;
    if(/"type"\s*:\s*"item_completed"/.test(line)&&!/"item"\s*:\s*\{\s*"type"\s*:\s*"(?:CommandExecution|FileChange|McpToolCall|CollabAgentToolCall|WebSearch)"/.test(line))continue;
    const o=objectLine(line);if(!o){state.invalidLines++;continue}const q=o.payload||{},at=time(o.timestamp)||time(q.completed_at)||time(q.started_at);if(!at)continue;let recognized=false;
    if(o.type==='turn_context'){state.model=safeName(q.model,100)||state.model;recognized=true;}
    else if(o.type==='event_msg'){
      const turnId=typeof q.turn_id==='string'?q.turn_id:null;
      if(['task_started','turn_started'].includes(q.type)){state.turn={id:turnId,kind:'started',at};calls.clear();state.decision=null;state.steps=null;recognized=true;}
      else if(['task_complete','turn_complete','turn_aborted','turn_failed','error'].includes(q.type)){if(!state.turn?.id||!turnId||state.turn.id===turnId){state.turn={id:turnId||state.turn?.id||null,kind:['task_complete','turn_complete'].includes(q.type)?'completed':q.type==='turn_aborted'?'interrupted':'error',at};state.decision=null;calls.clear()}recognized=true;}
      else if(q.type==='token_count'){let r=rateOf(q.rate_limits,at);if(r)state.rate=r;recognized=true;}
      else if(q.type==='item_completed'){const i=q.item||{};let name=null;if(i.type==='CommandExecution')name='Bash / Shell';else if(i.type==='FileChange')name='File change';else if(i.type==='McpToolCall')name=safeTool(i.server)+':'+safeTool(i.tool);else if(i.type==='CollabAgentToolCall')name=safeTool(i.tool);else if(i.type==='WebSearch')name='Web search';if(name){const id=i.id;if(!id||!typed.has(id)){if(id)typed.add(id);event(at,name,statusFor(i),'item_completed');}}recognized=true;}
      else if(['permission_request','approval_requested'].includes(q.type)){state.decision={at,kind:'request_recorded'};recognized=true;}
      else if(['permission_resolved','approval_resolved'].includes(q.type)){state.decision=null;recognized=true;}
    }else if(o.type==='response_item'){
      if(['function_call','custom_tool_call'].includes(q.type)&&typeof q.call_id==='string'){const name=safeTool(q.name);calls.set(q.call_id,{name,at});if(name==='update_plan'){const s=stepCounts(q);if(s)state.steps={...s,at};}recognized=true;}
      else if(['function_call_output','custom_tool_call_output'].includes(q.type)&&typeof q.call_id==='string'){const call=calls.get(q.call_id);if(call){calls.delete(q.call_id); // Generic return is not proof of success; keep separate from typed count.
        state.pendingReturned=(state.pendingReturned||0)+1;state.lastReturn={at,name:call.name};}recognized=true;}
    }
    if(recognized){if(!state.observedFrom){state.observedFrom=at;state.lastActivity=at}else state.lastActivity=Math.max(state.lastActivity||0,at)}
  }
  state.pending=[...calls.values()].slice(-8);delete state.pendingReturned; // no counting duplicates with typed events
  // Internal turn id is required to match lifecycle records but never leaves collector.
  if(state.turn)delete state.turn.id;
  return state;
}
function snapshot(s,now){const elapsed=s.lastActivity===null?null:Math.max(0,now-s.lastActivity),fresh=elapsed!==null&&elapsed<=FRESH_MS&&s.lastActivity<=now+60000;let status='unknown',evidence='No complete lifecycle record in observed tail';if(s.turn?.kind==='started'){status=fresh?'active':'unknown';evidence=fresh?'Task started; recent local activity':'Task started; no recent activity (not proof of running)'}else if(s.turn){status=s.turn.kind;evidence='Latest recorded '+s.turn.kind+' turn'}let rate=s.rate?{...s.rate,stale:now-s.rate.observedAt>RATE_FRESH_MS||s.rate.observedAt>now+60000}:null;if(rate){for(const k of ['primary','secondary'])if(rate[k])rate[k]={...rate[k],expired:rate[k].resetAt!==null&&rate[k].resetAt<=now};}
  return {...s,status,evidence,fresh,elapsedMs:elapsed,rate,decision:s.decision&&fresh&&s.turn?.kind==='started'?s.decision:null};
}
async function readBounded(file,size){const fd=await fs.open(file,'r');try{const head=Buffer.alloc(Math.min(size,MAX_HEAD));await fd.read(head,0,head.length,0);const nl=head.indexOf(10);if(nl<0)return null;const meta=metaOf(objectLine(head.subarray(0,nl).toString('utf8').replace(/^\uFEFF/,'')));if(!meta)return null;const offset=Math.max(0,size-MAX_TAIL),buf=Buffer.alloc(size-offset);let {bytesRead}=await fd.read(buf,0,buf.length,offset);return parseTail(meta,buf.subarray(0,bytesRead).toString('utf8'),offset>0);}finally{await fd.close()}}
async function recentFiles(root,now){let found=[],skipped=0;for(let i=0;i<LOOKBACK_DAYS;i++){const d=new Date(now-i*86400000),date=[d.getFullYear(),('0'+(d.getMonth()+1)).slice(-2),('0'+d.getDate()).slice(-2)];let dir=root;let ok=true;for(const part of date){dir=path.join(dir,String(part));try{let st=await fs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink()){ok=false;break}}catch(e){if(e.code!=='ENOENT')skipped++;ok=false;break}}if(!ok)continue;let entries;try{entries=await fs.readdir(dir,{withFileTypes:true})}catch{skipped++;continue}for(const e of entries){if(!e.isFile()||!/^rollout-.*\.jsonl$/i.test(e.name))continue;const file=path.join(dir,e.name);try{let st=await fs.lstat(file);if(st.isFile()&&!st.isSymbolicLink())found.push({file,size:st.size,mtime:st.mtimeMs})}catch{skipped++}}}found.sort((a,b)=>b.mtime-a.mtime);return {files:found.slice(0,MAX_FILES),found:found.length,skipped};}
function collector(root){const cache=new Map();return async function collect(now=Date.now()){let available=true;try{const st=await fs.lstat(root);available=st.isDirectory()&&!st.isSymbolicLink()}catch{available=false}if(!available)return {now,available:false,sessions:[],scanned:0,found:0,skipped:0,scopeDays:LOOKBACK_DAYS,maxSessions:MAX_SESSIONS,tailBytes:MAX_TAIL};const scan=await recentFiles(root,now),out=[];let failed=scan.skipped,examined=0;for(const x of scan.files){examined++;let c=cache.get(x.file);if(!c||c.size!==x.size||c.mtime!==x.mtime){try{c={size:x.size,mtime:x.mtime,value:await readBounded(x.file,x.size)};cache.set(x.file,c)}catch{failed++;continue}}if(c.value)out.push(snapshot(c.value,now));if(out.length>=MAX_SESSIONS)break;}const current=new Set(scan.files.map(x=>x.file));for(const k of cache.keys())if(!current.has(k))cache.delete(k);out.sort((a,b)=>(b.lastActivity||0)-(a.lastActivity||0));return {now,available:true,sessions:out,scanned:examined,found:scan.found,skipped:failed,scopeDays:LOOKBACK_DAYS,maxSessions:MAX_SESSIONS,tailBytes:MAX_TAIL};};}
module.exports={metaOf,parseTail,snapshot,rateOf,collector,readBounded,MAX_TAIL,FRESH_MS};
