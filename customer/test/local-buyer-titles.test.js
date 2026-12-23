const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Local job titles as staff pages print them. Before the shared title table only Danish, Norwegian, Swedish and
// German titles were ranked; a Finnish, Dutch or Polish staff page was kept in page order (title check 23 Dec 2026).
const profile={decisionMakers:'Executive leadership; Procurement Director; CEO; Managing Director; Operations Director; Production Manager; HR Director; Procurement Manager; Project Manager; Technical Manager'};
const role=title=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],profile,20)[0]?.matchedBuyerRole||'';
const families={Executive:/Executive leadership/,Procurement:/Procurement/,Operations:/Operations|Production/,Project:/Project/,Technical:/Technical/};
const titles={
  Danish:{Operations:['Værkfører','Værkstedsleder','Værkstedschef','Smedemester','Produktionsplanlægger'],Project:['Byggeleder','Entrepriseleder','Entreprisechef','Pladsleder','Montageleder'],Technical:['Teknisk direktør','Teknisk leder','Konstruktionschef']},
  Norwegian:{Executive:['Daglig leder','Eier','Innehaver','Styreleder','Daglig leder og eier'],Operations:['Verksmester','Verkstedleder','Verkstedsjef','Produksjon'],Project:['Byggeleder','Montasjeleder'],Technical:['Teknisk direktør','Teknisk leder']},
  Swedish:{Executive:['VD','Ägare','VD och delägare'],Operations:['Verkstadschef','Verkmästare'],Project:['Arbetsledare','Byggledare'],Technical:['Teknikchef','Konstruktionschef']},
  Finnish:{Executive:['Toimitusjohtaja','Omistaja','Yrittäjä','Hallituksen puheenjohtaja'],Procurement:['Hankintapäällikkö','Ostopäällikkö','Hankintajohtaja','Ostaja','Hankinta'],Operations:['Tuotantopäällikkö','Tuotantojohtaja','Tehdaspäällikkö','Työnjohtaja','Konepajapäällikkö'],Project:['Projektipäällikkö','Projektijohtaja','Työmaapäällikkö','Asennuspäällikkö'],Technical:['Tekninen johtaja','Tekninen päällikkö']},
  Dutch:{Executive:['Directeur','Algemeen directeur','Eigenaar','Directeur-eigenaar','Directeur en eigenaar'],Procurement:['Inkoopmanager','Inkoper','Hoofd inkoop','Inkoop'],Operations:['Productiemanager','Productieleider','Bedrijfsleider','Werkplaatschef','Hoofd productie'],Project:['Projectleider','Projectmanager','Uitvoerder','Montageleider'],Technical:['Technisch directeur','Technisch manager','Hoofd engineering']},
  Polish:{Executive:['Prezes zarządu','Prezes','Dyrektor generalny','Właściciel'],Procurement:['Kierownik zakupów','Dyrektor zakupów','Specjalista ds. zakupów'],Operations:['Kierownik produkcji','Dyrektor produkcji','Dyrektor operacyjny'],Project:['Kierownik projektu','Kierownik budowy'],Technical:['Dyrektor techniczny']},
  French:{Executive:['Directeur général','Gérant','Président','PDG'],Procurement:['Responsable achats','Directeur des achats','Acheteur'],Operations:['Directeur des opérations',"Chef d'atelier"],Project:['Chef de projet','Conducteur de travaux'],Technical:['Directeur technique']},
  Latvian:{Executive:['Valdes priekšsēdētājs','Direktors','Īpašnieks','Valdes loceklis'],Procurement:['Iepirkumu vadītājs','Iepirkumu speciālists'],Operations:['Ražošanas vadītājs','Ražošanas direktors'],Project:['Projektu vadītājs','Būvdarbu vadītājs'],Technical:['Tehniskais direktors']},
  Estonian:{Executive:['Tegevjuht','Juhataja','Juhatuse liige','Omanik'],Procurement:['Ostujuht','Hankejuht'],Operations:['Tootmisjuht','Tehase juht'],Project:['Projektijuht','Objektijuht'],Technical:['Tehnikajuht','Tehnikadirektor']},
  Lithuanian:{Executive:['Direktorius','Generalinis direktorius','Savininkas'],Procurement:['Pirkimų vadovas'],Operations:['Gamybos vadovas','Gamybos direktorius'],Project:['Projektų vadovas','Statybos vadovas'],Technical:['Technikos direktorius']}
};
for(const [language,groups] of Object.entries(titles))test(language+' staff titles fill the profile roles',()=>{
  for(const [family,list] of Object.entries(groups))for(const title of list)assert.match(role(title),families[family],language+': '+title);
});

test('sales, finance, juniors and shop-floor staff fill no buying role in any language',()=>{
  for(const title of ['Sælger','Salgschef','Bogholder','Svejser','Selger','Regnskapsfører','Säljare','Ekonomichef','Svetsare','Myyjä','Myyntipäällikkö','Talouspäällikkö','Hitsaaja','Verkoper','Boekhouder','Handlowiec','Commercial','Pārdevējs','Müügijuht','Pardavimų vadovas',
    'Hankinta-assistentti','Tuotantotyöntekijä','Inkoopmedewerker','Productiemedewerker','Stagiair inkoop','Asystent ds. zakupów','Apprenti acheteur','Produktionsmedarbejder','Produksjonsmedarbeider','Maskinoperatør'])assert.equal(role(title),'',title);
});

test('a functional director or a regional director is not read as leading the company',()=>{
  for(const title of ['Commercieel directeur','Directeur, Benelux','Myyntijohtaja','Försäljningschef','Dyrektor handlowy','Directeur commercial','Pardavimų direktorius','Sekretær for daglig leder','Assistent VD'])assert.notEqual(role(title),'Executive leadership',title);
});

test('a staff page in Finnish ranks purchasing and production above the sales team',()=>{
  const card=(name,title,mail)=>`#### ${name}\n\n${title}\n\n040 000 0000\n\n${mail}@esimerkki-konepaja.example\n`;
  const sales=['Aino Aalto','Eero Eskola','Iida Ilola','Olli Oksa','Ulla Uusi','Ville Virta','Kaisa Koski','Lauri Lehto','Minna Maki','Niko Niemi','Paula Pelto'];
  const page=`# Yhteystiedot\n\n## Myynti\n\n${sales.map((name,i)=>card(name,'Myyntipäällikkö','m'+i)).join('\n')}\n## Tuotanto ja hankinta\n\n${card('Heikki Hanke','Hankintapäällikkö','heikki.hanke')}\n${card('Tuula Tuote','Tuotantopäällikkö','tuula.tuote')}\n${card('Timo Johto','Toimitusjohtaja','timo.johto')}\n`;
  const candidate={company:'Esimerkki Konepaja Oy',domain:'esimerkki-konepaja.example'};
  const found=D.discoverCompanyContacts([{url:'https://esimerkki-konepaja.example/yhteystiedot/',markdown:page,sourceRead:true}],candidate,[]);
  const kept=D.retainBuyerIdentities(D.mergeBuyerPool([],found,profile),profile,candidate).map(person=>person.name);
  assert.deepEqual(kept.slice(0,3).sort(),['Heikki Hanke','Timo Johto','Tuula Tuote']);
});
