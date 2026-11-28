import {decode64} from './github-store.js';
export async function unlockConnection(password,payload){
 try{
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:decode64(payload.salt),iterations:payload.iterations},material,{name:'AES-GCM',length:256},false,['decrypt']);
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode64(payload.iv),additionalData:new TextEncoder().encode('Brunacci backup v1')},key,decode64(payload.ciphertext));
  return JSON.parse(new TextDecoder().decode(bytes));
 }catch{throw Error('Incorrect app password.');}
}
