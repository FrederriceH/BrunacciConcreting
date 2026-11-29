import {build} from 'esbuild';
import {mkdir,rm,cp,writeFile} from 'node:fs/promises';
import sharp from 'sharp';
await rm('dist',{recursive:true,force:true});await cp('public','dist',{recursive:true});await mkdir('dist/assets/images',{recursive:true});
await build({entryPoints:['scripts/setup-crypto.mjs'],bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,external:['node:crypto'],outfile:'dist/setup-crypto.js'});
const browserHeaders={'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36','Accept':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8','Accept-Language':'en-AU,en;q=0.9'};
async function get(url){const r=await fetch(url,{headers:browserHeaders,signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error(url+': '+r.status);return r;}
let selected=null;
try{
 let html;for(const site of ['https://brunacciconcreting.com/','https://www.brunacciconcreting.com/']){try{html=await(await get(site)).text();break;}catch(e){console.log(e.message);}}
 if(!html)throw Error('Website did not respond.');
 const contexts=[html];
 for(const match of html.matchAll(/<link[^>]+href=["']([^"']+\.css[^"']*)["']/gi)){try{contexts.push(await(await get(new URL(match[1],'https://brunacciconcreting.com/'))).text());}catch{}if(contexts.length>5)break;}
 const candidates=new Map();
 for(const text of contexts){
  const normal=text.replaceAll('\\/','/').replaceAll('&amp;','&');
  for(const m of normal.matchAll(/(?:https?:\/\/[^\s"'()<>\\]+|\/__static\/[^\s"'()<>\\]+)\.(?:png|jpe?g|webp|svg)(?:\?[^\s"'()<>\\]*)?/gi)){
   const url=new URL(m[0],'https://brunacciconcreting.com/').href;if(!url.includes('brunacciconcreting.com'))continue;
   const around=normal.slice(Math.max(0,m.index-160),m.index+160).toLowerCase();
   const score=(/logo/i.test(url)?100:0)+(/brunacci/i.test(new URL(url).pathname)?45:0)+(/logo/.test(around)?35:0)+(/header/.test(around)?20:0)+(/favicon/.test(url)?10:0);
   candidates.set(url,Math.max(candidates.get(url)||0,score));
  }
 }
 console.log('Website image candidates:',JSON.stringify([...candidates].sort((a,b)=>b[1]-a[1]).slice(0,35)));
 for(const [url,score] of [...candidates].sort((a,b)=>b[1]-a[1]).slice(0,12)){
  try{const buffer=Buffer.from(await(await get(url)).arrayBuffer()),meta=await sharp(buffer).metadata();console.log('Asset',url,score,meta.width,meta.height);
   if(score>=15&&meta.width>50&&meta.height>20){selected={buffer,url};break;}
  }catch(e){console.log(e.message);}
 }
 if(selected){await sharp(selected.buffer).resize({width:600,height:200,fit:'inside',withoutEnlargement:true}).png().toFile('dist/assets/logo.png');console.log('Original logo selected:',selected.url);}
}catch(e){console.warn('Brand asset unavailable:',e.message);}
if(!selected){
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="160"><rect width="600" height="160" fill="white"/><text x="20" y="80" font-family="sans-serif" font-size="56" font-weight="700" fill="#202b2a">BRUNACCI</text><text x="23" y="125" font-family="sans-serif" font-size="28" letter-spacing="8" fill="#202b2a">CONCRETING</text></svg>';
 await sharp(Buffer.from(svg)).png().toFile('dist/assets/logo.png');console.warn('Using text fallback pending original logo verification.');
}
// The wide company banner contains the BC monogram at its left. Keep the
// full wordmark for the in-app header and isolate the mark for install icons.
let mark;
if(selected){
 const {width,height}=await sharp(selected.buffer).metadata();
 const cropWidth=Math.min(width,Math.round(height*1.12));
 mark=await sharp(selected.buffer).extract({left:0,top:0,width:cropWidth,height}).flatten({background:'#fff'}).trim({background:'#ffffff',threshold:20}).png().toBuffer();
 // Tiny diagnostic thumbnail of the public brand art for release verification.
 console.log('Brand crop preview (PNG base64): '+(await sharp(mark).resize({width:100,height:100,fit:'inside'}).png().toBuffer()).toString('base64'));
}else{
 mark=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="white"/><text x="120" y="168" font-family="sans-serif" font-size="150" font-weight="800" text-anchor="middle" fill="#202b2a">BC</text></svg>');
}
for(const size of [192,512]){
 const bg=await sharp({create:{width:size,height:size,channels:4,background:'#ffffff'}}).png().toBuffer();
 const logo=await sharp(mark).resize({width:Math.round(size*.78),height:Math.round(size*.78),fit:'inside'}).png().toBuffer();
 await sharp(bg).composite([{input:logo,gravity:'centre'}]).png().toFile('dist/assets/icon-'+size+'.png');
}
for(const [path,url] of [
 ['leaflet.js','https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'],
 ['leaflet.css','https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'],
 ...['marker-icon.png','marker-icon-2x.png','marker-shadow.png','layers.png','layers-2x.png'].map(n=>['images/'+n,'https://unpkg.com/leaflet@1.9.4/dist/images/'+n])
]){
 const r=await get(url);await writeFile('dist/assets/'+path,Buffer.from(await r.arrayBuffer()));
}
await writeFile('dist/assets/branding.json',JSON.stringify({originalLogo:selected?.url||null,source:'https://brunacciconcreting.com/'}));
console.log('Built offline app in dist/');
