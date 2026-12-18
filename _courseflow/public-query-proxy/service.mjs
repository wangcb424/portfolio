import worker,{createBannerReader} from './worker.mjs';
import {base64,publicKey,validSubscription,remoteKey,sendPush} from './webpush.mjs';
import {deliver,record,sync,refresh,health} from './monitor.mjs';
const reader=createBannerReader();
const hash=async value=>base64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
function valid(w){
 return w&&typeof w.term==='string'&&/^20\d{4}$/.test(w.term)&&typeof w.code==='string'&&/^[A-Z]{2,6}\d{4}[A-Z]?$/.test(w.code)&&
  typeof w.crn==='string'&&/^\d{4,8}$/.test(w.crn)&&Number.isInteger(w.threshold)&&w.threshold>=1&&w.threshold<=100&&['opening','changes'].includes(w.mode);
}
export function createService({now=Date.now,send=sendPush,lookup=(term,code)=>reader.search(term,code)}={}){
 return async function handle(request,env){
  const url=new URL(request.url),path=url.pathname,origin=request.headers.get('Origin');
  const db=env.DB,ready=!!db&&!!env.VAPID_JWK;
  const headers={'Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':'https://wangcb424.github.io',
   'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS, GET'};
  const reply=(data,status=200)=>Response.json(data,{status,headers});
  const fail=(message,status)=>reply({message},status);
  if(path==='/api/push'||path==='/api/catalog/freshness'){
   if(origin&&origin!==headers['Access-Control-Allow-Origin'])return fail('Origin not allowed.',403);
   if(request.method==='OPTIONS')return new Response(null,{headers,status:204});
   if(!ready)return fail('Background service is not configured.',503);
   try{
    const jwk=JSON.parse(env.VAPID_JWK);
    if(path==='/api/catalog/freshness'){
     // No external input: readers can only observe a rate-limited refresh of the due queue.
     if(request.method!=='GET'||url.search)return fail('Read freshness without parameters.',400);
     return reply(await refresh(db,lookup,send,jwk,now));
    }
    if(request.method!=='POST'||origin!==headers['Access-Control-Allow-Origin']||url.search)return fail('Not allowed.',403);
    const token=/^Bearer ([\w-]{43})$/.exec(request.headers.get('Authorization')||'')?.[1];
    if(!token)return fail('Device key required.',401);
    const id=await hash(token);
    if(!request.headers.get('content-type')?.startsWith('application/json')||Number(request.headers.get('content-length'))>12000)return fail('Invalid request.',400);
    const raw=await request.text();
    if(raw.length>12000)return fail('Request too large.',413);
    let data;try{data=JSON.parse(raw)}catch{return fail('Invalid JSON.',400)}
    if(data?.disconnect===true){
     await db.prepare('DELETE FROM devices WHERE id=?').bind(id).run();return reply({disconnected:true});
    }
    const {subscription:s,watches}=data||{};
    if(!validSubscription(s)||!Array.isArray(watches)||watches.length>20||!watches.every(valid)||
     new Set(watches.map(w=>w.term+':'+w.crn)).size!==watches.length)return fail('Invalid subscription or watchlist.',400);
    try{await remoteKey(s)}catch{return fail('Invalid browser key.',400)}
    const ip=request.headers.get('cf-connecting-ip');
    if(ip){
     const bucket='ip:'+Math.floor(now()/60000)+':'+await hash(ip+':'+Math.floor(now()/60000));
     const count=await db.prepare('INSERT INTO clock VALUES(?,1) ON CONFLICT(id) DO UPDATE SET stamp=stamp+1 RETURNING stamp').bind(bucket).first();
     if(count.stamp>60)return fail('Try again in a minute.',429);
    }
    const subscription={endpoint:s.endpoint,keys:{auth:s.keys.auth,p256dh:s.keys.p256dh}};
    if(!await sync(db,id,subscription,watches,now()))return fail('Reconnect this browser to enable notifications.',409);
    // Seed a new watch immediately; never accept a client-provided seat count.
    const pending=await db.prepare('SELECT DISTINCT term,code FROM watches WHERE device=? AND observed=0 LIMIT 3').bind(id).all();
    for(const {term,code} of pending.results){
     try{await record(db,term,code,await lookup(term,code),now())}catch{/* queued for the next pass */}
    }
    return reply({active:watches.length});
   }catch{return fail('Unable to update background checks. Retry shortly.',503)}
  }
  const response=await worker.fetch(request,env);
  if(!ready||!response.ok||request.method!=='GET')return response;
  try{
   const jwk=JSON.parse(env.VAPID_JWK);
   if(path==='/api/status')return Response.json({...await response.clone().json(),version:'0.3.0/free',mode:'web-push',
    ...await health(db,now()),pushPublicKey:publicKey(jwk)}, {headers:response.headers});
   if(path==='/api/catalog/sections'){
    const term=url.searchParams.get('term'),code=url.searchParams.get('q').toUpperCase().replace(/\s/g,'');
    await record(db,term,code,await response.clone().json(),now());
    await deliver(db,send,jwk,now());
   }
  }catch{console.warn('Background monitoring unavailable; serving public lookup.')}
  return response;
 };
}
export default createService();
