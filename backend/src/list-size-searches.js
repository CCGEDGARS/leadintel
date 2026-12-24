// The searches for published lists of the largest companies of an industry. In English they return data sellers: the
// first full list for Germany (24 Dec 2026) read Statista, LeadIQ, Prospeo, companydata and others from them. Asked in
// the words the country itself uses, the same day and the same web index, they return rankings by trade associations,
// trade papers and Wikipedia. The words below were each tried that way and are used only where the local wording
// brought better pages. Danish "metalvirksomheder" and "maskinfabrikker" and Swedish "metallföretag" brought only
// lists of a country's largest companies of any kind, so those industries keep the English wording, as does every
// language and industry not listed here. Registered in docs/word-library/search-words.json (use "size-list").
const LOCAL={
 Germany:{lead:'größte',tail:'Deutschland Liste Mitarbeiter',words:{10:'Lebensmittelhersteller',25:'Metallbau Unternehmen',28:'Maschinenbauunternehmen',31:'Möbelhersteller',41:'Bauunternehmen',42:'Tiefbauunternehmen',43:'Ausbauunternehmen Handwerksbetriebe Bau',46:'Großhändler'}},
 Denmark:{lead:'største',tail:'i Danmark liste antal ansatte',words:{41:'byggefirmaer entreprenører',42:'anlægsentreprenører'}},
 Norway:{lead:'største',tail:'i Norge liste antall ansatte',words:{25:'mekaniske verksteder',41:'entreprenører'}},
 Sweden:{lead:'största',tail:'i Sverige lista antal anställda',words:{41:'byggföretag'}}
};
const MARKET=new Map(Object.keys(LOCAL).map(name=>[name.toLowerCase(),LOCAL[name]]));

export function sizeListSearch(division,market){
 const local=MARKET.get(String(market||'').trim().toLowerCase()),word=local?.words[division.code];
 return word?`${local.lead} ${word} ${local.tail}`:`largest ${division.label} companies in ${market} list by number of employees`;
}
const form=text=>String(text||'').normalize('NFC').replace(/\s+/g,' ').trim().toLowerCase();
const OWN=new Set(Object.values(LOCAL).flatMap(l=>Object.values(l.words).map(word=>form(`${l.lead} ${word} ${l.tail}`))));
// The application's own search, not the planner's: it keeps its wording and is not judged by the companies it kept.
export const isSizeListSearch=query=>/^largest .+ companies in .+ list by number of employees$/i.test(String(query||''))||OWN.has(form(query));
export const SIZE_LIST_WORDS=Object.fromEntries(Object.entries(LOCAL).map(([market,l])=>[market,Object.values(l.words)]));
