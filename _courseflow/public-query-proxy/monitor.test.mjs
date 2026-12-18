import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createService} from './service.mjs';
import {validSubscription,base64,encrypt} from './webpush.mjs';
const term='202730', code='CS3100', crn='34561', origin='https://wangcb424.github.io';
const pick={term,code,crn,threshold:1,mode:'opening'};
const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const sub={endpoint:'https://fcm.googleapis.com/fcm/send/testonly',keys:{p256dh:base64(await crypto.subtle.exportKey('raw',pair.publicKey)),auth:base64(crypto.getRandomValues(new Uint8Array(16)))}};
const key=JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey));
function setup(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){const s=db.prepare(sql);let args=[];return {bind(...a){args=a;return this},run(){return {meta:s.run(...args)}},first(){return s.get(...args)},all(){return {results:s.all(...args)}}}},batch(items){return items.map(s=>s.run())}};
 let now=Date.now(), seats=0, truncated=false, delivery=201;
 const sent=[],env={DB,VAPID_JWK:key};
 const handle=createService({now:()=>now,send:async(s,data)=>{sent.push(data);return delivery},lookup:async()=>{if(seats==='error')throw Error();return {fetchedAt:new Date(now).toISOString(),truncated,sections:seats===null?[]:[{term,code,crn,available:seats,capacity:30}]}}});
 const call=(path,body,token='A'.repeat(43))=>handle(new Request('https://example.org/api/'+path,{headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)}),env);
 return {sent,db,status:v=>delivery=v,sync:(watches=[pick],token)=>call('push',{subscription:sub,watches},token),
 async check(value,partial=false,delay=70000){now+=delay;seats=value;truncated=partial;let res=await call('catalog/freshness');assert.equal(res.status,200)},call};
}
test('initial snapshot, de-duplication, threshold, server sync and cancellation',async()=>{
 const f=setup();assert.equal((await f.sync()).status,200);
 await f.check(0);await f.check(1);await f.check(3);await f.sync();await f.check(2);
 assert.equal(f.sent.length,1);assert.match(f.sent[0].body,/0.*1/);
 await f.sync([{...pick,mode:'changes'}]);await f.check(1);assert.equal(f.sent.length,2);
 await f.sync([]);await f.check(0);assert.equal(f.sent.length,2);
});
test('uncertain results never count as removal, two distinct full misses and a return do',async()=>{
 const f=setup();await f.check(3);await f.sync();await f.check(null,true);await f.check('error');await f.check(null);
 await f.check(null,false,10);assert.equal(f.sent.length,0);
 await f.check(null);await f.check(null);await f.check(3);assert.equal(f.sent.length,2);
 assert.match(f.sent[0].body,/missing|no longer/i);assert.match(f.sent[1].body,/back|returned/i);
});
test('pending retry is cancelled by pause; invalid endpoints are retired',async()=>{
 const f=setup();await f.sync();await f.check(0);f.status(503);await f.check(2);await f.sync([]);await f.check(1,false,240000);
 assert.equal(f.sent.length,1);await f.sync();await f.check(0);f.status(410);await f.check(2);
 assert.equal(f.db.prepare('select count(*) as n from devices').get().n,0);
});
test('remote sync requires a capability and cannot overwrite another device',async()=>{
 const f=setup();assert.equal((await f.sync([pick],'bad')).status,401);
 assert.equal((await f.sync([{...pick,threshold:0}])).status,400);
 await f.sync();assert.equal((await f.sync([pick],'B'.repeat(43))).status,409);
 assert.equal((await f.call('push',{subscription:{...sub,endpoint:'https://127.0.0.1/x'},watches:[]})).status,400);
});
test('push provider allowlist and encrypted records',async()=>{
 assert.ok(validSubscription(sub));
 for(const endpoint of ['https://fcm.googleapis.com.attacker.com/x','https://x@fcm.googleapis.com/x','http://fcm.googleapis.com/x','https://fcm.googleapis.com:8080/x'])
  assert.equal(validSubscription({...sub,endpoint}),false);
 const a=await encrypt(sub,'secret seat change'), b=await encrypt(sub,'secret seat change');
 assert.notDeepEqual(a,b);assert.equal(a[20],65);assert.equal(Buffer.from(a).includes('secret seat change'),false);
});
