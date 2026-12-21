// Side-by-side diagnostic for protected fixed-list reports. Do not change
// the historical score or infer purchasing authority from a job title.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const historical=/inköp|innkjøp|indkøb|projek(tleder|tledare)|prosjektleder|project manager|produktions(chef|leder)|produksjons(sjef|leder)|verkstads(chef|ansvarig)|verksmester|værkfører|montageleder|montageledare|montasjeleder|procurement|purchasing|installation manager|workshop manager/i;
const manager=/\b(?:production|procurement|purchasing|operations|supply chain|workshop) (?:manager|director)\b|head of (?:procurement|purchasing|production)|^(?:inköpschef|innkjøpssjef|indkøbschef|inköpsansvarig|innkjøpsansvarlig|indkøbsansvarlig|produktionschef|produktionsleder|produktionsledare|produksjonssjef|produksjonsleder|driftsleder|verkstadschef|verkstedleder|verksmester|værkfører)(?:\s|$|\/)/iu;
const influence=/proje[ck]t manager|projektledare|projektledning|projektleder|prosjektleder|montage-ansvarig|montageledare|montageleder|montasjeleder|teamleder montage|installation manager|verkstadsansvarig|inköpare|innkjøper|indkøber|formann (?:verksted|montasje)|site manager|platschef|byggeleder|anleggsleder/iu;
export function score(companies){
 const counts={companies:companies.length,saved:0,review:0,external:0,prior:0,reads:0};
 for(const c of companies){
  if(c.error||!Array.isArray(c.people))throw Error('Incomplete company result');
  counts.saved+=Number(!!(c.identity&&c.reopened));
  counts.review+=Number(c.status==='needs_review');
  counts.external+=c.external||0; counts.prior+=Number(!!c.prior); counts.reads+=c.bounded||0;
 }
 for(const [key,match] of Object.entries({
  legacy:t=>historical.test(t),potentialDecision:t=>manager.test(t),
  influencer:t=>!manager.test(t)&&influence.test(t),expanded:t=>manager.test(t)||influence.test(t)
 })){
  const rows=companies.map(c=>c.people.filter(([title,,,source])=>(key==='legacy'||source)&&match(title)));
  const contacts=p=>p[1]||p[2];
  counts[key]={people:rows.flat().length,employers:rows.filter(r=>r.length).length,three:rows.filter(r=>r.length>=3).length,
   channels:rows.flat().filter(contacts).length,contactable:rows.filter(r=>r.some(contacts)).length,
   domains:companies.filter((c,i)=>rows[i].length).map(c=>c.domain)};
 }
 return counts;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {arms}=JSON.parse(readFileSync(process.argv[2],'utf8'));
 for(const key of ['companies','repeat']){
  if(key==='repeat'&&arms.every(a=>!a.repeat))continue;
  if(arms.length!==3||arms.some(a=>a.error||a[key]?.length!==10)||new Set(arms.flatMap(a=>a[key].map(c=>c.domain))).size!==30)throw Error('Expected three distinct ten-company cohorts');
  console.log(JSON.stringify({key,...score(arms.flatMap(a=>a[key]))}));
 }
}
