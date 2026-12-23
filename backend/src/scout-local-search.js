// Reviewed market terms. Never infer an individual's language from their name.
const packs=[
 [/^(Sweden|Sverige|SE)$/i,'kontakt ledning medarbetare inköp','Inköpschef Inköpare Projektledare Produktionschef Verkstadschef Montageledare','utställare mässa talare branschorganisation årsredovisning intervju pressmeddelande','upphandling leverantör faktureringsuppgifter byggprojekt kontaktperson'],
 [/^(Norway|Norge|Noreg|NO)$/i,'kontakt ledelse ansatte innkjøp','Innkjøpssjef Innkjøper Prosjektleder Produksjonssjef Verksmester Montasjeleder','utstiller messe foredragsholder bransjeforening årsrapport intervju pressemelding','anbud leverandør fakturaadresse byggeprosjekt kontaktperson'],
 [/^(Denmark|Danmark|DK)$/i,'kontakt ledelse medarbejdere indkøb','Indkøbschef Indkøber Projektleder Produktionschef Værkfører Montageleder','udstiller messe oplægsholder brancheforening årsrapport interview pressemeddelelse','udbud leverandør fakturering byggeprojekt kontaktperson'],
 [/^(Germany|Deutschland|DE)$/i,'Kontakt Geschäftsführung Mitarbeiter Einkauf','Einkaufsleiter Einkäufer Projektleiter Produktionsleiter Werkstattleiter Montageleiter','Aussteller Messe Referent Branchenverband Jahresbericht Interview Pressemitteilung','Ausschreibung Vergabe Zuschlag Auftragsbekanntmachung Lieferant Rechnungsadresse Bauprojekt Ansprechpartner'],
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
 const extra=[
  ['Inköpsansvarig','Produktionsledare','Platschef','Teknisk chef'],
  ['Innkjøpsansvarlig','Produksjonsleder','Anleggsleder','Teknisk sjef'],
  ['Indkøbsansvarlig','Produktionsleder','Byggeleder','Teknisk chef']
 ][packs.indexOf(pack(c))]||[];
 const families=[groups[0],groups[3],/site|construction|installation/i,/technical|engineering/i];
 const additional=[
  ['Projektledning','Montage-Ansvarig','Driftchef'],
  ['Prosjektledelse','Montasjeansvarlig','Driftsleder'],
  ['Projekt Manager','Teamleder Montage','Driftsleder']
 ][packs.indexOf(pack(c))]||[];
 const related=[groups[2],groups[5],groups[3]];
 return [...new Set([...extra.filter((term,i)=>families[i].test(requested)||requested.toLowerCase().includes(term.toLowerCase())),...words.filter((w,i)=>groups[i].test(requested)||requested.toLowerCase().includes(w.toLowerCase())),
  ...additional.filter((term,i)=>related[i].test(requested)),
  ...(groups[0].test(requested)?['Supply Chain Manager']:[]),
  ...(groups[3].test(requested)?['Operations Manager']:[]),
  ...roles.filter(r=>typeof r==="string").flatMap(r=>globalThis.LeadIntelDiscovery.localBuyerRoleAliases(r.trim(),c.market)).filter(v=>v.length>3&&v.length<55)])];
}
export function localQueries(c){
 const p=pack(c),company=String(c.company||'').replace(/["\r\n]/g,' ').slice(0,100);
 const group=s=>'('+s.split(' ').join(' OR ')+')';
 const roles=localRoles(c).filter(r=>/^[\p{L} -]+$/u.test(r)).slice(0,4);
 const exact='"'+company+'" ';
 const gaps=gapTerms(c);
 // The project word in the tender pack is a construction term. Keep it only for an offer that sells into building or metalwork.
 const offers=Array.isArray(c.offers)?c.offers.join(' '):String(c.offers||'');
 const building=!offers.trim()||/steel|metal|weld|construct|build|install|fabricat|stål|staal|stahl|svets|svejs|sveis|bygg|byg|bau|bouw|rakenn/i.test(offers);
 const tender=building?p[4]:p[4].split(' ').filter(w=>!/^(?:byggprojekt|byggeprosjekt|byggeprojekt|Bauprojekt|bouwproject|rakennushanke|construction)$/.test(w)).join(' ');
 return [exact+(roles.length?'('+roles.map(v=>'"'+v+'"').join(' OR ')+') ':'')+group(p[3]),
  exact+(gaps?'('+tender.split(' ').join(' OR ')+' OR '+gaps+')':group(tender))+' (contact OR '+p[1].split(' ')[0]+' OR filetype:pdf)'];
}
export function nativePath(c){
 const paths=['/kontakt/','/kontakt-oss/','/kontakt/','/kontakt/','/contact/','/yhteystiedot/'];
 return paths[packs.indexOf(pack(c))]||'';
}

// Responsibility language is a discovery term, never a title assertion.
const responsibilities=[
 ['inköpsansvarig|underleverantörer','produktionsledare driftchef','platschef underentreprenörer','teknisk chef','inhyrd personal|bemanning'],
 ['innkjøpsansvarlig underleverandører','produksjonsleder driftssjef','anleggsleder underentreprenører','teknisk sjef','innleid arbeidskraft|bemanning'],
 ['indkøbsansvarlig underleverandører','produktionsleder driftschef','byggeleder underentreprenører','teknisk chef','indlejet arbejdskraft|bemanding'],
 ['Einkauf Lieferanten','Produktionsleitung','Bauleiter','technische Leitung','Leiharbeit'],
 ['inkoop leveranciers','productieleiding','projectleider','technisch directeur','personeel'],
 ['hankinta alihankinta','tuotantopäällikkö','työmaapäällikkö','tekninen johtaja','vuokratyö']
];
export function gapTerms(c){
 const terms=responsibilities[packs.indexOf(pack(c))]||['procurement suppliers','production operations','site subcontractors','technical director','agency staff'];
 const keys=['procurement','operations','projects','technical','workforce'];
 return [...new Set((c.missingFunctions||[]).map(k=>terms[keys.indexOf(k)]).filter(Boolean))].slice(0,3).flatMap(term=>term.includes('|')?term.split('|'):/^(technical|teknisk|technisch|technische|tekninen|agency) /i.test(term)?[term]:term.split(' ')).map(term=>'"'+term+'"').join(' OR ');
}
export function reverseQuery(c,lead){
 const company=String(c.company).replace(/["\r\n]/g,' ').slice(0,100);
 return '"'+lead.name+'" "'+company+'" "'+lead.title+'"';
}
