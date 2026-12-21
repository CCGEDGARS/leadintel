// Reviewed market terms. Never infer an individual's language from their name.
const packs=[
 [/^(Sweden|Sverige|SE)$/i,'kontakt ledning medarbetare inköp','Inköpschef Inköpare Projektledare Produktionschef Verkstadschef Montageledare','utställare mässa talare branschorganisation årsredovisning intervju pressmeddelande','upphandling leverantör faktureringsuppgifter byggprojekt kontaktperson'],
 [/^(Norway|Norge|Noreg|NO)$/i,'kontakt ledelse ansatte innkjøp','Innkjøpssjef Innkjøper Prosjektleder Produksjonssjef Verksmester Montasjeleder','utstiller messe foredragsholder bransjeforening årsrapport intervju pressemelding','anbud leverandør fakturaadresse byggeprosjekt kontaktperson'],
 [/^(Denmark|Danmark|DK)$/i,'kontakt ledelse medarbejdere indkøb','Indkøbschef Indkøber Projektleder Produktionschef Værkfører Montageleder','udstiller messe oplægsholder brancheforening årsrapport interview pressemeddelelse','udbud leverandør fakturering byggeprojekt kontaktperson'],
 [/^(Germany|Deutschland|DE)$/i,'Kontakt Geschäftsführung Mitarbeiter Einkauf','Einkaufsleiter Einkäufer Projektleiter Produktionsleiter Werkstattleiter Montageleiter','Aussteller Messe Referent Branchenverband Jahresbericht Interview Pressemitteilung','Ausschreibung Lieferant Rechnungsadresse Bauprojekt Ansprechpartner'],
 [/^(Netherlands|Nederland|NL)$/i,'contact directie medewerkers inkoop','Inkoopmanager Inkoper Projectleider Productiemanager Werkplaatschef Montageleider','exposant beurs spreker branchevereniging jaarverslag interview persbericht','aanbesteding leverancier factuuradres bouwproject contactpersoon'],
 [/^(Finland|Suomi|FI)$/i,'yhteystiedot johto henkilöstö hankinta','Hankintapäällikkö Ostaja Projektipäällikkö Tuotantopäällikkö Korjaamopäällikkö Asennuspäällikkö','näytteilleasettaja messut puhuja toimialajärjestö vuosikertomus haastattelu tiedote','tarjouskilpailu toimittaja laskutus rakennushanke yhteyshenkilö']
];
const fallback=[null,'contact staff team management procurement','Procurement Buyer Projects Production Workshop Installation','exhibitor conference speaker association annual-report interview newsroom','tender supplier invoicing construction contact'];
const pack=c=>packs.find(([rx])=>rx.test(String(c.market||'').trim()))||fallback;
export const directoryWords=c=>pack(c)[1]+' '+pack(c)[2].toLowerCase();
export function localRoles(c){
 const roles=Array.isArray(c.buyerRoles)?c.buyerRoles:String(c.buyerRoles||'').split(/[,;]+/);
 const words=pack(c)===fallback?[]:pack(c)[2].split(' ');
 const groups=[/procure|purchas|sourcing|buyer/i,/procure|purchas|buyer/i,/project/i,/production|manufactur/i,/workshop/i,/installation|assembly/i];
 const requested=roles.join(' ');
 return [...new Set([...words.filter((w,i)=>groups[i].test(requested)||requested.toLowerCase().includes(w.toLowerCase())),
  ...roles.filter(r=>typeof r==="string").flatMap(r=>globalThis.LeadIntelDiscovery.localBuyerRoleAliases(r.trim(),c.market)).filter(v=>v.length>3&&v.length<55)])];
}
export function localQueries(c){
 const p=pack(c),company=String(c.company||'').replace(/["\r\n]/g,' ').slice(0,100);
 const group=s=>'('+s.split(' ').join(' OR ')+')';
 const roles=localRoles(c).filter(r=>/^[\p{L} -]+$/u.test(r)).slice(0,4);
 const exact='"'+company+'" ';
 return [exact+(roles.length?'('+roles.map(v=>'"'+v+'"').join(' OR ')+') ':'')+group(p[3]),
  exact+group(p[4])+' (contact OR '+p[1].split(' ')[0]+' OR filetype:pdf)'];
}
export function nativePath(c){
 const paths=['/kontakt/','/kontakt-oss/','/kontakt/','/kontakt/','/contact/','/yhteystiedot/'];
 return paths[packs.indexOf(pack(c))]||'';
}
