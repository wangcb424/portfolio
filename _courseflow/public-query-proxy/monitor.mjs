// Durable snapshots and outbox. Only server-read Banner data reaches this module.
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const all=async(db,sql,...args)=>(await stmt(db,sql,...args).all()).results;
const MIN=60000;
export async function lease(db,key,now,interval){
 const r=await stmt(db,'INSERT INTO clock VALUES(?,?) ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp WHERE stamp<=?',key,now,now-interval).run();
 return r.meta.changes===1;
}
export async function sync(db,id,subscription,watches,now){
 const owner=await stmt(db,'SELECT id FROM devices WHERE endpoint=?',subscription.endpoint).first();
 if(owner&&owner.id!==id)return false;
 const ids=watches.map(w=>[id,w.term,w.code,w.crn].join(':'));
 // DELETE propagates to pending alerts via FK; unrelated edits preserve baselines.
 const batch=[
  stmt(db,'INSERT INTO devices VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,endpoint=excluded.endpoint,renewed=excluded.renewed',id,subscription.endpoint,JSON.stringify(subscription),now),
  stmt(db,'DELETE FROM watches WHERE device=? AND id NOT IN (SELECT value FROM json_each(?))',id,JSON.stringify(ids))
 ];
 watches.forEach((w,i)=>{
  const key=ids[i];
  batch.push(stmt(db,'DELETE FROM alerts WHERE watch IN (SELECT id FROM watches WHERE id=? AND (mode<>? OR threshold<>?))',key,w.mode,w.threshold));
  batch.push(stmt(db,'INSERT INTO watches(id,device,term,code,crn,threshold,mode) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mode=excluded.mode,threshold=excluded.threshold',key,id,w.term,w.code,w.crn,w.threshold,w.mode));
 });
 await db.batch(batch);return true;
}
export async function record(db,term,code,result,now){
 const time=Date.parse(result.fetchedAt);
 if(!Number.isFinite(time)||time>now+MIN||now-time>15*MIN)return;
 const rows=await all(db,'SELECT * FROM watches WHERE term=? AND code=? AND observed<? ORDER BY observed LIMIT 40',term,code,time);
 const changes=[];
 for(const w of rows){
  const seat=result.sections.find(s=>s.crn===w.crn&&s.term===term&&s.code===code);
  if(!seat&&(result.truncated!==false||time-w.observed<MIN))continue;
  if(seat&&(!Number.isSafeInteger(seat.available)||seat.available>seat.capacity))continue;
  const before=w.available,after=seat?seat.available:before;
  const missing=seat?0:Math.min(2,w.missing+1);
  let message='';
  if(!seat&&w.missing===1&&before!==null)message='Missing in two complete checks. Verify this section in Banner.';
  if(seat&&w.missing===2&&before!==null)message='Section is back. Available seats: '+after+'.';
  else if(seat&&before!==null&&before!==after&&(w.mode==='changes'||(before<w.threshold&&after>=w.threshold)))
   message='Available seats: '+before+' → '+after+'.';
  if(message){
   const event={title:code+' · CRN '+w.crn,body:message+' Term '+term+'.',id:term+':'+w.crn+':'+time};
   changes.push(stmt(db,'INSERT OR IGNORE INTO alerts(id,watch,payload,due,created) SELECT ?,id,?,?,? FROM watches WHERE id=? AND observed=? AND mode=? AND threshold=?',
    w.id+':'+time,JSON.stringify(event),now,now,w.id,w.observed,w.mode,w.threshold));
  }
  changes.push(stmt(db,'UPDATE watches SET available=?,observed=?,missing=?,due=? WHERE id=? AND observed=? AND mode=? AND threshold=?',
   after,time,missing,now+MIN,w.id,w.observed,w.mode,w.threshold));
 }
 if(changes.length)await db.batch(changes);
}
export async function deliver(db,send,key,now){
 const items=await all(db,'SELECT id FROM alerts WHERE due<=? AND created>? AND attempts<3 ORDER BY created LIMIT 8',now,now-15*MIN);
 for(const a of items){
  const locked=await stmt(db,'UPDATE alerts SET due=?,attempts=attempts+1 WHERE id=? AND due<=?',now+2*MIN,a.id,now).run();
  if(!locked.meta.changes)continue;
  const row=await stmt(db,'SELECT a.payload,a.attempts,d.subscription,d.id,d.endpoint FROM alerts a JOIN watches w ON w.id=a.watch JOIN devices d ON w.device=d.id WHERE a.id=?',a.id).first();
  if(!row)continue;
  const status=await send(JSON.parse(row.subscription),JSON.parse(row.payload),key).catch(()=>503);
  if(status===410||status===404)await stmt(db,'DELETE FROM devices WHERE id=? AND endpoint=?',row.id,row.endpoint).run();
  else if((status>=200&&status<300)||row.attempts>=3)await stmt(db,'DELETE FROM alerts WHERE id=?',a.id).run();
 }
}
export async function refresh(db,lookup,send,key,now){
 if(await lease(db,'minute',now(),MIN)){
  const at=now();
  await db.batch([
   stmt(db,'DELETE FROM alerts WHERE created<=?',at-15*MIN),
   stmt(db,'DELETE FROM devices WHERE renewed<?',at-270*86400000),
   stmt(db,"DELETE FROM clock WHERE id LIKE 'ip:%' AND CAST(substr(id,4,instr(substr(id,4),':')-1) AS INTEGER)<?",Math.floor(at/MIN)-1)
  ]);
  const groups=await all(db,'SELECT term,code FROM watches WHERE due<=? GROUP BY term,code ORDER BY min(due),term,code LIMIT 4',at);
  let failed=0;
  for(const {term,code} of groups){
   await stmt(db,'UPDATE watches SET due=? WHERE term=? AND code=? AND due<=?',at+MIN,term,code,at).run();
   let result;try{result=await lookup(term,code)}catch{failed++;continue}
   await record(db,term,code,result,now());
  }
  await deliver(db,send,key,now());
  await stmt(db,"INSERT OR REPLACE INTO clock VALUES('sweep',?)",now()).run();
  if(failed)await stmt(db,"INSERT OR REPLACE INTO clock VALUES('failure',?)",now()).run();
 }
 return health(db,now());
}
export async function health(db,now){
 const rows=await all(db,"SELECT * FROM clock WHERE id IN ('sweep','failure')");
 const get=id=>rows.find(r=>r.id===id)?.stamp;
 const last=get('sweep'),error=get('failure');
 return {lastSweep:last?new Date(last).toISOString():null,lastFailure:error?new Date(error).toISOString():null,
  backgroundMonitoring:!!last&&now-last<80*MIN};
}
