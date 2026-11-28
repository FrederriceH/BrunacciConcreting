const normalize=value=>String(value||'').toLowerCase().replace(/\b(rd|st|ave|dr|cres|hwy)\b/g,w=>({rd:'road',st:'street',ave:'avenue',dr:'drive',cres:'crescent',hwy:'highway'}[w])).replace(/[^a-z0-9]+/g,' ').trim();
export function strongAddress(query,items){
 const q=normalize(query),house=q.match(/^\d+[a-z]?\b/)?.[0];if(!house)return null;
 const matches=items.filter(p=>p.house===house&&p.street&&q.includes(normalize(p.street)));
 return matches.length===1?matches[0]:null;
}
export class AddressSearch{
 constructor(fetcher=(...args)=>fetch(...args)){this.fetcher=fetcher;this.cache=new Map();this.chain=Promise.resolve();this.last=0;}
 async search(query){
  const key=normalize(query);if(this.cache.has(key))return this.cache.get(key);if(!navigator.onLine)throw Error('Offline');
  const run=this.chain.then(async()=>{await new Promise(resolve=>setTimeout(resolve,Math.max(0,1100-(Date.now()-this.last))));this.last=Date.now();
   const url=new URL('https://photon.komoot.io/api/');Object.entries({q:query,countrycode:'AU',lat:'-33.72',lon:'150.8',limit:'5',lang:'en'}).forEach(([k,v])=>url.searchParams.set(k,v));
   const response=await this.fetcher(url,{signal:AbortSignal.timeout(6500)});if(!response.ok)throw Error('Address search unavailable');const data=await response.json();
   const items=(data.features||[]).filter(f=>f.geometry?.type==='Point').map(f=>{const p=f.properties,[lng,lat]=f.geometry.coordinates;return {address:[p.street?[p.housenumber,p.street].filter(Boolean).join(' '):p.name,p.city||p.district||p.locality,p.state,p.postcode].filter(Boolean).join(', '),lat,lng,house:normalize(p.housenumber),street:p.street,addressVerified:!!p.housenumber};}).filter(p=>p.address&&Number.isFinite(p.lat)&&Number.isFinite(p.lng));this.cache.set(key,items);return items;
  });this.chain=run.catch(()=>{});return run;
 }
}
