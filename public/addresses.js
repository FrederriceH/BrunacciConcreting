const normalize=value=>String(value||'').toLowerCase().replace(/\b(rd|st|ave|dr|cres|hwy)\b/g,w=>({rd:'road',st:'street',ave:'avenue',dr:'drive',cres:'crescent',hwy:'highway'}[w])).replace(/[^a-z0-9]+/g,' ').trim();
export function strongAddress(query,items){
 const q=normalize(query),house=q.match(/^\d+[a-z]?\b/)?.[0];if(!house)return null;
 const matches=items.filter(p=>p.house===house&&p.street&&q.includes(normalize(p.street)));
 return matches.length===1?matches[0]:null;
}
export function streetQuery(query){
 const q=normalize(query),m=q.match(/^(\d+[a-z]?)\s+(.+?\b(?:road|street|avenue|drive|crescent|highway|lane|place|court|close|way|parade|terrace|circuit|boulevard))\b(?:\s+(.*))?$/);
 return m?{house:m[1],street:m[2],locality:(m[3]||'').replace(/\b(?:nsw|australia|\d{4})\b/g,'').trim()}:null;
}
export function nswAddressResults(query,data){
 const q=streetQuery(query);if(!q)return [];
 const prefix=q.house+' '+q.street;
 const out=(data.features||[]).map(f=>{const address=String(f.attributes?.address||''),n=normalize(address),lat=f.geometry?.y,lng=f.geometry?.x;if(n!==prefix&&!n.startsWith(prefix+' '))return null;if(q.locality&&!n.slice(prefix.length).includes(q.locality))return null;if(!Number.isFinite(lat)||!Number.isFinite(lng))return null;return {address,lat,lng,house:q.house,street:q.street,addressVerified:true,source:'NSW Spatial Services'};}).filter(Boolean);
 return out.filter((x,i)=>out.findIndex(y=>normalize(y.address)===normalize(x.address))===i);
}
export class AddressSearch{
 constructor(fetcher=(...args)=>fetch(...args)){this.fetcher=fetcher;this.cache=new Map();this.chain=Promise.resolve();this.last=0;}
 async search(query){
  const key=normalize(query);if(this.cache.has(key))return this.cache.get(key);if(!navigator.onLine)throw Error('Offline');
  const run=this.chain.then(async()=>{await new Promise(resolve=>setTimeout(resolve,Math.max(0,1100-(Date.now()-this.last))));this.last=Date.now();
   const parsed=streetQuery(query);
   if(parsed){try{
    const url=new URL('https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_Query/MapServer/0/query');
    const prefix=(parsed.house+' '+parsed.street).toUpperCase();
    Object.entries({where:"UPPER(address) LIKE '"+prefix+" %'",outFields:'address',returnGeometry:'true',outSR:'4326',f:'json',resultRecordCount:'30'}).forEach(([k,v])=>url.searchParams.set(k,v));
    const response=await this.fetcher(url,{signal:AbortSignal.timeout(4500)});
    if(response.ok){const items=nswAddressResults(query,await response.json());if(items.length){this.cache.set(key,items);return items;}}
   }catch{}}
   const url=new URL('https://photon.komoot.io/api/');Object.entries({q:normalize(query),countrycode:'AU',lat:'-33.72',lon:'150.8',limit:'5',lang:'en'}).forEach(([k,v])=>url.searchParams.set(k,v));
   const response=await this.fetcher(url,{signal:AbortSignal.timeout(6500)});if(!response.ok)throw Error('Address search unavailable');const data=await response.json();
   const items=(data.features||[]).filter(f=>f.geometry?.type==='Point').map(f=>{const p=f.properties,[lng,lat]=f.geometry.coordinates;return {address:[p.street?[p.housenumber,p.street].filter(Boolean).join(' '):p.name,p.city||p.district||p.locality,p.state,p.postcode].filter(Boolean).join(', '),lat,lng,house:normalize(p.housenumber),street:p.street,addressVerified:!!p.housenumber};}).filter(p=>p.address&&Number.isFinite(p.lat)&&Number.isFinite(p.lng));const safe=parsed?items.filter(p=>p.house===parsed.house&&p.street&&normalize(p.street)===parsed.street):items; if(safe.length)this.cache.set(key,safe);return safe;
  });this.chain=run.catch(()=>{});return run;
 }
}
