// Which company does a website belong to, by its own pages? Used only as a hint in the second question about a site
// whose first answer named no company. The hint proves nothing: the answer still has to pass every quote, place and
// register check in customer/company-lists.js.
//
// Live German list of 24 Dec 2026 (d64ce5da): 60 of about 210 checks came back with company:"". Most were portals, but
// zueblin.de, koester-bau.de, porr-group.com, haltec.de and spaleck.de were among them although their pages print the
// company's registered name, and the second question, which only said "return that company", came back empty as well.
const FORM='(?:(?:GmbH|AG|SE|UG|ApS|A\\/S|B\\.?V\\.?)\\s?(?:&|\\+|und)\\s?Co\\.?\\s?(?:KGaA|KG|OHG|K\\/S)?|GmbH|mbH|KGaA|AG|KG|OHG|SE|A\\/S|ApS|ASA|AS|AB|Oyj|Oy|SIA|UAB|OÜ|B\\.V\\.|N\\.V\\.|S\\.A\\.|S\\.r\\.l\\.|S\\.p\\.A\\.|Ltd\\.?|Limited|LLC|Inc\\.?|plc)';
const WORD='[\\p{Lu}\\p{N}][\\p{L}\\p{N}.\'’&+-]*';
const NAME=new RegExp('((?:'+WORD+'[ \\u00a0]+(?:(?:&|\\+|und|og|och|and)[ \\u00a0]+)?){1,6})('+FORM+')(?![\\p{L}\\p{N}])','gu');
const LEAD=/^(?:(?:die|der|das|den|dem|bei|von|the|by|copyright|©|\d{4}\.?|willkommen|velkommen|welcome)\s+)+/iu;
const fold=(text,long)=>String(text||'').toLowerCase().replace(/æ/g,'ae').replace(/[øö]/g,long?'oe':'o').replace(/å/g,long?'aa':'a').replace(/ä/g,long?'ae':'a').replace(/ü/g,long?'ue':'u').replace(/ß/g,'ss').normalize('NFKD').replace(/\p{M}/gu,'');
const hostOf=value=>{try{return new URL(value).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
// The name's words spell the site's address, one of them is the address, or the address begins with one of them.
function tied(label,name){
 for(const long of [true,false]){
  const words=fold(name,long).split(/[^a-z0-9]+/).filter(Boolean);
  if(words.some((word,at)=>word.length>=4&&label.startsWith(word)||words.slice(at).join('').startsWith(label)))return true;
 }
 return false;
}
// {name, registered}: registered means the pages print the name with its legal form. A name without one ("Max Muster"
// on maxmuster.example) has to spell the whole address.
export function siteOwner(pages=[]){
 const none={name:'',registered:false},hosts=new Set(pages.map(page=>hostOf(page?.url)));
 if(hosts.size!==1)return none;
 const label=[...hosts][0].split('.')[0].replace(/[^a-z0-9]/g,'');
 if(label.length<3)return none;
 const found=new Map();
 for(const page of pages)for(const match of String(page?.text||'').matchAll(NAME)){
  const words=match[1].replace(/\s+/g,' ').trim().replace(LEAD,'');
  if(!words||!tied(label,words))continue;
  const name=words+' '+match[2].replace(/\s+/g,' '),key=fold(name,false),row=found.get(key)||{name,n:0,words:words.replace(/\s(?:GmbH|AG|SE|UG|ApS|A\/S|B\.?V\.?)\s(?:&|\+|und)(?:\sCo\.?)?$/,'').split(' ').length};
  row.n++;found.set(key,row);
 }
 // A group's site also names its daughters ("Muster Wassertechnik GmbH"): the owner is the shortest name, then the one
 // the site prints most.
 const best=[...found.values()].sort((a,b)=>a.words-b.words||b.n-a.n)[0];
 if(best&&best.name.length<=120)return {name:best.name,registered:true};
 const plain=new Map();
 for(const page of pages)for(const line of String(page?.text||'').split(/[\n|·•()[\]*#:;,!?"„“”]+/)){
  const words=line.trim().split(/\s+/).filter(Boolean).slice(0,60);
  for(let at=0;at<words.length;at++)for(let n=1;n<=4&&at+n<=words.length;n++){
   const name=words.slice(at,at+n).join(' ').replace(/[.,]+$/,'');
   if(!/^[\p{Lu}\p{N}]/u.test(name)||/[./@]/.test(name))continue;
   if([true,false].some(long=>fold(name,long).replace(/[^a-z0-9]/g,'')===label))plain.set(name,(plain.get(name)||0)+1);
  }
 }
 const name=[...plain].sort((a,b)=>b[1]-a[1])[0]?.[0]||'';
 return {name,registered:false};
}
