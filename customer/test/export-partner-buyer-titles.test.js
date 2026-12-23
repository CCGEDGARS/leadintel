const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Buyers at a distributor, importer, wholesaler or dealer (owner request 23 Dec 2026: a producer entering an export
// market looks for business partners). Before the range, importing, sales and brand families a fixed check of ten
// partner titles per language kept 9 in English, 4 in Danish, 6 in German and 3 in Swedish, Norwegian and Finnish.
const partner={decisionMakers:'Owner; Category Manager; Import Manager; Sales Director; Brand Manager'};
const industrial={decisionMakers:'Procurement Manager; Production Manager; Project Manager; Technical Director'};
const role=(title,profile)=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],profile,20)[0]?.matchedBuyerRole||'';
const families={Range:/Category Manager/,Import:/Import Manager/,Sales:/Sales Director/,Brand:/Brand Manager/};
const titles={
  English:{Range:['Category Manager','Head of Assortment','Product Manager','Merchandise Manager'],Import:['Import Manager','Head of Import'],Sales:['Sales Director','Head of Sales','Commercial Director','Business Development Manager'],Brand:['Brand Manager','Head of Brand']},
  Danish:{Range:['Kategorichef','Sortimentschef','Produktchef'],Import:['Importchef'],Sales:['Salgsdirektør','Salgschef','Forretningsudvikler'],Brand:['Brand Manager']},
  Norwegian:{Range:['Kategorisjef','Sortimentssjef','Produktsjef'],Import:['Importsjef'],Sales:['Salgsdirektør','Salgssjef','Forretningsutvikler'],Brand:['Merkevaresjef']},
  Swedish:{Range:['Kategorichef','Sortimentschef','Produktchef'],Import:['Importchef'],Sales:['Försäljningschef','Försäljningsdirektör','Affärsutvecklare'],Brand:['Varumärkeschef']},
  German:{Range:['Category Manager','Sortimentsmanager','Produktmanager','Warengruppenmanager'],Import:['Leiter Import','Importleiter'],Sales:['Vertriebsleiter','Leiter Vertrieb','Vertriebsleitung','Leiter Business Development'],Brand:['Markenmanager']},
  Dutch:{Range:['Categoriemanager','Assortimentsmanager','Productmanager'],Import:['Importmanager'],Sales:['Verkoopdirecteur','Commercieel directeur'],Brand:['Merkmanager']},
  Finnish:{Range:['Kategoriapäällikkö','Valikoimapäällikkö','Tuotepäällikkö'],Import:['Tuontipäällikkö'],Sales:['Myyntijohtaja','Myyntipäällikkö','Liiketoiminnan kehityspäällikkö'],Brand:['Brändipäällikkö']},
  French:{Range:['Chef de catégorie','Chef de produit'],Import:['Responsable import'],Sales:['Directeur commercial','Directrice commerciale'],Brand:['Chef de marque']},
  Polish:{Range:['Kierownik kategorii','Kierownik asortymentu','Kierownik produktu'],Import:['Kierownik importu'],Sales:['Dyrektor sprzedaży','Dyrektor handlowy','Kierownik rozwoju biznesu'],Brand:['Kierownik marki']},
  Latvian:{Range:['Kategoriju vadītājs','Produktu vadītājs'],Import:['Importa vadītājs'],Sales:['Pārdošanas vadītājs','Komercdirektors'],Brand:['Zīmola vadītājs']}
};
for(const [language,groups] of Object.entries(titles))test(language+' category, import, sales and brand titles fill the roles a partner-seeking profile asks for',()=>{
  for(const [family,list] of Object.entries(groups))for(const title of list)assert.match(role(title,partner),families[family],language+': '+title);
});

test('the local partner titles fill no role when the profile asks for industrial buyers only',()=>{
  for(const [language,groups] of Object.entries(titles))if(language!=='English')for(const list of Object.values(groups))for(const title of list)
    if(!/manager|business development/i.test(title))assert.equal(role(title,industrial),'',title);
});

test('sales staff, assistants and look-alike words are not partner buyers',()=>{
  // "Produktionschef" runs production, not the product range; a sales consultant sells and does not choose brands.
  for(const title of ['Salgskonsulent','Salgsassistent','Sælger','Verkäufer','Vertriebsmitarbeiter','Produktionschef','Produktionsleiter','Tuotantopäällikkö','Importkoordinator','Lagerchef','Receptionist'])
    assert.equal(role(title,partner),'',title);
});

test('a search for a partner buyer asks for the local title too',()=>{
  assert.ok(D.localBuyerRoleAliases('Category Manager','Denmark').includes('Kategorichef'));
  assert.ok(D.localBuyerRoleAliases('Import Manager','Germany').includes('Leiter Import'));
  assert.ok(D.localBuyerRoleAliases('Sales Director','Sweden').includes('Försäljningschef'));
  assert.ok(D.localBuyerRoleAliases('Brand Manager','Finland').includes('Brändipäällikkö'));
  assert.ok(!D.localBuyerRoleAliases('Procurement Manager','Denmark').includes('Kategorichef'));
});

test('a buyer description in sentences yields the partner roles it names',()=>{
  const roles=D.buyerSelectionRoles({decisionMakers:'Distributors: the category manager, product manager or import manager selects new brands; the sales director signs.'});
  for(const title of ['Category Manager','Product Manager','Import Manager','Sales Director'])assert.ok(roles.includes(title),title);
});

test('purchasing stays in the search for a partner-seeking profile, as it did before',()=>{
  assert.ok(D.buyerSelectionRoles(partner).includes('Procurement Director'));
  assert.ok(D.buyerSelectionRoles({decisionMakers:'Sales Director; Owner'}).includes('Procurement Director'));
});
