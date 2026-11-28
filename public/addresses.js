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
export function nswLocationResults(query,data){
 const q=streetQuery(query);if(!q)return [];
 return (data.addressResult?.addresses||[]).filter(p=>{
  const street=normalize(p.roadName+' '+p.roadType),first=String(p.houseNumberFirst)+(p.houseNumberFirstSuffix||''),last=String(p.houseNumberSecond||'')+(p.houseNumberSecondSuffix||'');
  return street===q.street&&(q.house===normalize(first)||q.house===normalize(last))&&Number.isFinite(p.addressPoint?.centreX)&&Number.isFinite(p.addressPoint?.centreY);
 }).map(p=>({address:p.shortAddressString+', NSW '+p.postCode,lat:p.addressPoint.centreY,lng:p.addressPoint.centreX,house:q.house,street:q.street,addressVerified:true,source:'NSW Spatial Services'}));
}
export class AddressSearch{
 constructor(fetcher=(...args)=>fetch(...args)){this.fetcher=fetcher;this.cache=new Map();this.requests=new Map();this.chain=Promise.resolve();this.last=0;}
 async location(query,locality){
  const q=streetQuery(query),parts=q.street.split(' '),roadType=parts.pop(),url=new URL('https://mapsq.six.nsw.gov.au/services/public/Address_Location');
  Object.entries({houseNumber:q.house,roadName:parts.join(' '),roadType,suburb:locality.replace(/\b[a-z]/g,c=>c.toUpperCase()),projection:'EPSG:4326'}).forEach(([k,v])=>url.searchParams.set(k,v));
  const response=await this.fetcher(url,{signal:AbortSignal.timeout(4000)});return response.ok?nswLocationResults(query,await response.json()):[];
 }
 async search(query,isCurrent=()=>true){
  const key=normalize(query);if(this.cache.has(key))return this.cache.get(key);if(this.requests.has(key))return this.requests.get(key);if(!navigator.onLine)throw Error('Offline');
  const run=this.chain.then(async()=>{if(!isCurrent())return [];await new Promise(resolve=>setTimeout(resolve,Math.max(0,1100-(Date.now()-this.last))));if(!isCurrent())return [];this.last=Date.now();
   const parsed=streetQuery(query);
   if(parsed?.locality){try{const found=await this.location(query,parsed.locality);if(found.length){this.cache.set(key,found);return found;}}catch{}}
   if(parsed){try{
    const url=new URL('https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Geocoded_Addressing_Theme/FeatureServer/1/query');
    Object.entries({where:"housenumber = '"+parsed.house.toUpperCase()+"'",outFields:'address',returnGeometry:'true',outSR:'4326',f:'json',resultRecordCount:'1000'}).forEach(([k,v])=>url.searchParams.set(k,v));
    const response=await this.fetcher(url,{signal:AbortSignal.timeout(4500)});
    if(response.ok){const items=nswAddressResults(query,await response.json());if(items.length){this.cache.set(key,items);return items;}}
   }catch{}}
   if(!isCurrent())return [];
   const url=new URL('https://photon.komoot.io/api/');Object.entries({q:normalize(query),countrycode:'AU',lat:'-33.72',lon:'150.8',limit:'5',lang:'en'}).forEach(([k,v])=>url.searchParams.set(k,v));
   const response=await this.fetcher(url,{signal:AbortSignal.timeout(6500)});if(!response.ok)throw Error('Address search unavailable');const data=await response.json();
   const items=(data.features||[]).filter(f=>f.geometry?.type==='Point').map(f=>{const p=f.properties,[lng,lat]=f.geometry.coordinates;return {address:[p.street?[p.housenumber,p.street].filter(Boolean).join(' '):p.name,p.city||p.district||p.locality,p.state,p.postcode].filter(Boolean).join(', '),lat,lng,house:normalize(p.housenumber),street:p.street,addressVerified:!!p.housenumber};}).filter(p=>p.address&&Number.isFinite(p.lat)&&Number.isFinite(p.lng));let safe=parsed?items.filter(p=>p.house===parsed.house&&p.street&&normalize(p.street)===parsed.street):items;
   if(parsed&&!safe.length){
    const localities=parsed.locality?[parsed.locality]:[...new Set((data.features||[]).filter(f=>normalize(f.properties?.street||f.properties?.name)===parsed.street).map(f=>f.properties.district||f.properties.locality||f.properties.city).filter(Boolean))].slice(0,2);
    for(const locality of localities){try{
     safe=await this.location(query,locality);if(safe.length)break;
    }catch{}}
   } if(safe.length)this.cache.set(key,safe);return safe;
  });this.chain=run.catch(()=>{});this.requests.set(key,run);try{return await run;}finally{this.requests.delete(key);}
 }
}
