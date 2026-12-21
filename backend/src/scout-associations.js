// Fixed public member indexes only. Never send a company, a person or a
// campaign query to an association. Keep public paths, never page bodies.
const indexes=[
 [/^(?:sweden|sverige|se)$/i,'https://www.sbi.se/medlemsforetag/'],
 [/^(?:norway|norge|no)$/i,'https://www.stalforbund.no/medlemsforetak/'],
 [/^(?:denmark|danmark|dk)$/i,'https://censec.dk/medlemmer/']
];
const cache=new Map();
const slug=value=>value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ø/g,'o').replace(/æ/g,'ae').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export function associationIndex(market,offers){
 if(!/steel|metalwork|metal fabrication|welding|stål|svets|svejs|sveis/i.test(String(offers||'')))return '';
 return indexes.find(([rx])=>rx.test(market))?.[1]||'';
}
export async function memberLinks(index,c,read,signal,now=Date.now()){
 if(!indexes.some(([,url])=>url===index))return [];
 const brand=slug(c.company.replace(/\s+(?:AB|A\/S|ApS|AS)$/i,''));
 if(brand.length<5)return [];
 const root=new URL(index);
 const same=url=>{try{const u=new URL(url);return u.origin===root.origin&&u.pathname.startsWith(root.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false;}};
 let entry=cache.get(index);
 if(entry?.unavailable && entry.until>now)throw Error('Member index temporarily unavailable');
 if(!entry||entry.until<=now){
  try{
   const {data}=await read(index,{signal,allowRedirect:same});
   if(!same(data?.metadata?.sourceURL)||!Array.isArray(data.links))throw Error('Member index unavailable');
   const links=[...new Set(data.links.filter(link=>same(link)&&/^[-a-z0-9]{3,110}\/?$/i.test(new URL(link).pathname.slice(root.pathname.length))))].slice(0,500);
   if(!links.length)throw Error('Member index unavailable');
   entry={links,until:now+600000};
   cache.set(index,entry);
  }catch(error){
   // A caller cancellation must not disable a public route for others.
   if((!signal.aborted||signal.reason?.name==='TimeoutError')&&cache.get(index)===entry)
    cache.set(index,{unavailable:true,until:now+120000});
   throw error;
  }
 }
 // A route is only a discovery lead. The reader still requires the exact employer.
 return entry.links.filter(link=>{
  const id=slug(new URL(link).pathname.slice(root.pathname.length));
  return id===brand||id.startsWith(brand+'-');
 }).slice(0,2);
}
