// RFC 8291 (aes128gcm) and RFC 8292 (VAPID). No notification vendor account.
const enc=new TextEncoder(), utf=s=>enc.encode(s), subtle=crypto.subtle;
export const base64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const bytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
function concat(...arrays){return Uint8Array.from(arrays.flatMap(a=>Array.from(new Uint8Array(a))))}
export const publicKey=jwk=>base64(concat([4],bytes(jwk.x),bytes(jwk.y)));
const ec={name:'ECDH',namedCurve:'P-256'};
export function validSubscription(s){
 try{
  const u=new URL(s.endpoint);
  return s.endpoint.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.pathname.length>1&&
    /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*web\.push\.apple\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/.test(u.hostname)&&
    /^[\w-]{87}$/.test(s.keys.p256dh)&&bytes(s.keys.p256dh)[0]===4&&/^[\w-]{22}$/.test(s.keys.auth);
 }catch{return false}
}
export const remoteKey=s=>subtle.importKey('raw',bytes(s.keys.p256dh),ec,false,[]);
async function hkdf(key,salt,info,length){
 const material=await subtle.importKey('raw',key,'HKDF',false,['deriveBits']);
 return subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},material,length*8);
}
export async function encrypt(s,text){
 const sender=await subtle.generateKey(ec,true,['deriveBits']);
 const shared=await subtle.deriveBits({name:'ECDH',public:await remoteKey(s)},sender.privateKey,256);
 const pub=await subtle.exportKey('raw',sender.publicKey);
 const ikm=await hkdf(shared,bytes(s.keys.auth),concat(utf('WebPush: info\0'),bytes(s.keys.p256dh),pub),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await subtle.importKey('raw',await hkdf(ikm,salt,utf('Content-Encoding: aes128gcm\0'),16),'AES-GCM',false,['encrypt']);
 const iv=await hkdf(ikm,salt,utf('Content-Encoding: nonce\0'),12);
 const ciphertext=await subtle.encrypt({name:'AES-GCM',iv},key,concat(utf(text),[2]));
 return concat(salt,[0,0,16,0,65],pub,ciphertext);
}
export async function sendPush(subscription,data,jwk){
 if(!validSubscription(subscription))return 410;
 const header=base64(utf(JSON.stringify({typ:'JWT',alg:'ES256'})));
 const claims={aud:new URL(subscription.endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://wangcb424.github.io/portfolio/'};
 const signing=await subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const payload=header+'.'+base64(utf(JSON.stringify(claims)));
 const sig=await subtle.sign({name:'ECDSA',hash:'SHA-256'},signing,utf(payload));
 const headers={Authorization:'vapid t='+payload+'.'+base64(sig)+', k='+publicKey(jwk),
  TTL:'900',Urgency:'high','Content-Type':'application/octet-stream','Content-Encoding':'aes128gcm'};
 const res=await fetch(subscription.endpoint,{method:'POST',headers,body:await encrypt(subscription,JSON.stringify(data)),redirect:'error',signal:AbortSignal.timeout(6000)});
 await res.body?.cancel();return res.status;
}
