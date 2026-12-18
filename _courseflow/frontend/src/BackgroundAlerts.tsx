import {useEffect,useState} from 'react';
import {dateTime,type Status,type Watch} from './api';
import {localWatches} from './freeStore';

const DEVICE='courseflow.push.v1',endpoint=(import.meta.env.VITE_PUBLIC_API_URL||'').replace(/\/$/,'')+'/api/push';
function device(){try{return localStorage.getItem(DEVICE)||''}catch{return ''}}
function rules(watches:Watch[]){
 return watches.filter(w=>w.enabled).map(({section:s,threshold,mode})=>({term:s.term,code:s.code,crn:s.crn,threshold,mode:mode||'opening'}));
}
async function write(key:string,data:unknown){
 const response=await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),body:JSON.stringify(data)});
 if(!response.ok)throw new Error((await response.json().catch(()=>({}))).message||'Unable to save alert settings.');
}
const registration=async()=>await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL)||await navigator.serviceWorker.ready;
// Serialize changes, including rapid edits from different browser tabs.
let queue=Promise.resolve();
function serial(job:()=>Promise<void>){
 const result=queue.then(()=>navigator.locks?navigator.locks.request('courseflow-push-sync',job):job());
 queue=result.catch(()=>{});return result;
}
async function save(key:string,publicKey:string,enable=false){
 if(!enable&&device()!==key)return;
 if(!('Notification' in window)||Notification.permission!=='granted')throw Error('Notifications are blocked. Change this site’s permissions and reconnect.');
 const manager=(await registration()).pushManager;
 const bytes=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 let subscription=await manager.getSubscription();
 if(!subscription)subscription=await manager.subscribe({applicationServerKey:bytes,userVisibleOnly:true});
 const watches=rules(localWatches());
 await write(key,{subscription:subscription.toJSON(),watches});
}
export default function BackgroundAlerts({status,watches,show}:{status?:Status;watches:Watch[];show:boolean}){
 const [key,setKey]=useState(device),[busy,setBusy]=useState(false),[error,setError]=useState(''),[synced,setSynced]=useState('');
 const [retry,setRetry]=useState(0);
 const signature=JSON.stringify(rules(watches)),publicKey=status?.pushPublicKey;
 const supported='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 useEffect(()=>{
  const read=()=>setKey(device()),retry=()=>setRetry(r=>r+1);
  window.addEventListener('storage',read);window.addEventListener('online',retry);
  return()=>{window.removeEventListener('storage',read);window.removeEventListener('online',retry);};
 },[]);
 useEffect(()=>{
  if(!key||!publicKey||!supported||signature===synced)return;
  let live=true;const timer=setTimeout(()=>{
   void serial(()=>save(key,publicKey)).then(()=>{if(live){setSynced(signature);setError('')}})
    .catch(()=>{if(live)setError('Changes are not synced. Earlier alerts may still arrive. Check permissions and retry.')});
  },100);
  return()=>{live=false;clearTimeout(timer);};
 },[signature,key,publicKey,retry,supported,synced]);
 useEffect(()=>{
  if(!key||!error)return;
  const timer=setTimeout(()=>setRetry(r=>r+1),60000);return()=>clearTimeout(timer);
 },[retry,key,error]);
 async function enable(){
  setBusy(true);setError('');
  try{
   if(!publicKey||!supported)throw Error('Push is not supported here.');
   if(await Notification.requestPermission()!=='granted')throw Error('Allow notifications in site settings to enable alerts.');
   const id=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
   localStorage.setItem(DEVICE+'.pending',id);
   try{await serial(()=>save(id,publicKey,true));localStorage.setItem(DEVICE,id)}
   catch(e){await write(id,{disconnect:true}).catch(()=>{});throw e}
   finally{localStorage.removeItem(DEVICE+'.pending')}
   setSynced(signature);setKey(id);
  }catch(e){setError((e as Error).message+' In-app alerts still work.')}
  finally{setBusy(false)}
 }
 async function disable(){
  setBusy(true);
  try{
   await serial(async()=>{
    await write(key,{disconnect:true});localStorage.removeItem(DEVICE);
    if(supported)await (await registration()).pushManager.getSubscription().then(s=>s?.unsubscribe()).catch(()=>{});
   });
   setKey('');setSynced('');setError('');
  }catch{setError('Could not disconnect. Alerts may still arrive. Retry when online.')}
  finally{setBusy(false)}
 }
 async function test(){
  try{await (await registration()).showNotification('CourseFlow',{body:'This device can display alerts. This is a local test.'})}
  catch{setError('Check the browser’s notification settings.')}
 }
 if(!show&&!error)return null;
 return <section className="push-box" aria-label="Background notifications">
  <div><strong>{key?(synced===signature?'Background alerts · '+rules(watches).length+' active':'Syncing alerts…'):'In-app + optional device notifications'}</strong>
   <p>{!supported?'Use a supported browser. On iPhone or iPad, add CourseFlow to your Home Screen and open it there.':!publicKey?'Background service unavailable. In-app alerts still work while this tab is open.':key?'Checks run in hourly batches and on course searches. Delivery can be delayed.':'Get notified even when this tab is closed. Active watches and a device subscription are saved on the server. Checks run in hourly batches and on searches.'}</p>
   {key&&<small>{status?.backgroundMonitoring?'Latest server pass: '+dateTime(status.lastSweep||null):'Background checks delayed. Check seats manually.'} · Reopen within 270 days to renew.</small>}
   {error&&<p role="alert">{error}</p>}
  </div>
  <div className="push-actions">{key?<>{error?<button className="secondary" onClick={()=>{setSynced('');setRetry(x=>x+1)}}>Retry sync</button>:<button className="secondary" disabled={!supported} onClick={()=>void test()}>Test display</button>}
   <button className="text-button" disabled={busy} onClick={()=>void disable()}>Turn off alerts</button></>:
   <button className="primary" disabled={busy||!publicKey||!supported} onClick={()=>void enable()}>{busy?'Connecting…':'Enable background alerts'}</button>}</div>
 </section>
}
