// RFC 6238 / RFC 4226. SHA-1 is used only for authenticator-compatible HMAC,
// never for password or recovery-code storage.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const encoder=new TextEncoder();
export function base32Encode(bytes){let bits=0,value=0,out='';for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out;}
export function base32Decode(input){let bits=0,value=0,out=[];for(const ch of String(input).replace(/=+$/,'').toUpperCase()){const index=alphabet.indexOf(ch);if(index<0)throw new Error('INVALID_BASE32');value=(value<<5)|index;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return new Uint8Array(out);}
export function constantTimeEqual(a,b){a=String(a);b=String(b);let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
export function randomBase32(bytes=20){return base32Encode(crypto.getRandomValues(new Uint8Array(bytes)));}
export async function totpAt(secret,counter,digits=6,algorithm='SHA-1'){
  if(!Number.isSafeInteger(counter)||counter<0)throw new Error('INVALID_TOTP_COUNTER');
  const buffer=new ArrayBuffer(8);new DataView(buffer).setBigUint64(0,BigInt(counter));
  const key=await crypto.subtle.importKey('raw',base32Decode(secret),{name:'HMAC',hash:algorithm},false,['sign']);
  const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,buffer)),offset=digest[digest.length-1]&15;
  const value=((digest[offset]&127)<<24)|(digest[offset+1]<<16)|(digest[offset+2]<<8)|digest[offset+3];
  return String(value%(10**digits)).padStart(digits,'0');
}
export async function matchTotp(secret,code,{now=Date.now(),lastCounter=-1}={}){
  if(!/^\d{6}$/.test(String(code)))return null;
  const current=Math.floor(now/30000);let match=null;
  for(const offset of [-1,0,1]){const counter=current+offset;if(counter<0)continue;const valid=constantTimeEqual(await totpAt(secret,counter),code);if(valid&&counter>lastCounter)match=counter;}
  return match;
}
async function encryptionKey(master,principal){
  if(new TextEncoder().encode(String(master||'')).length<32)throw new Error('MFA_MASTER_NOT_CONFIGURED');
  const root=await crypto.subtle.importKey('raw',encoder.encode(master),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:encoder.encode('KCL operational security v1'),info:encoder.encode('TOTP AES-GCM\0'+principal)},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
function unhex(value){if(!/^(?:[0-9a-f]{2})+$/i.test(value))throw new Error('INVALID_ENCRYPTED_SECRET');return Uint8Array.from(value.match(/../g),part=>parseInt(part,16));}
export async function encryptTotpSecret(master,principal,secret){
  const iv=crypto.getRandomValues(new Uint8Array(12)),key=await encryptionKey(master,principal);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('KCL TOTP v1\0'+principal)},key,encoder.encode(secret));
  return {version:1,iv:hex(iv),cipher:hex(new Uint8Array(cipher))};
}
export async function decryptTotpSecret(master,principal,envelope){
  if(envelope?.version!==1)throw new Error('INVALID_ENCRYPTED_SECRET');
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(envelope.iv),additionalData:encoder.encode('KCL TOTP v1\0'+principal)},await encryptionKey(master,principal),unhex(envelope.cipher));
  return new TextDecoder().decode(plain);
}
export function normalizeRecoveryCode(code){return String(code||'').toUpperCase().replace(/[\s-]/g,'');}
export async function recoveryDigest(principal,salt,code){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode('KCL recovery v1\0'+principal+'\0'+salt+'\0'+normalizeRecoveryCode(code)))));}
export async function generateRecoveryCodes(principal){
  const salt=randomBase32(16),codes=Array.from({length:8},()=>randomBase32(16).slice(0,24).match(/.{6}/g).join('-'));
  return {salt,codes,hashes:await Promise.all(codes.map(code=>recoveryDigest(principal,salt,code)))};
}
