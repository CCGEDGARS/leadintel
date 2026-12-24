const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 23 Dec 2026, Danish buyer search: "Complianz B.V. · Owner and Data Controller", read from a cookie tool's privacy
// statement, was kept as a buyer. Company and people names below are fictional.
test('a name that ends in a company legal form is not a person',()=>{
  for(const name of ['Cookiehjelp B.V.','Cookiehjelp BV','Acme N.V.','Muster GmbH','Nordlys A/S','Nordlys ApS','Stahl AB','Havn AS','Meri Oy','Acme Ltd','Acme Ltd.','Acme Inc.','Acme LLC','Acme S.A.','Acme S.r.l.','Balt SIA','Nord UAB','Kim Holding'])
    assert.equal(D.hasFullBuyerName(name),false,name);
});
test('people whose names only resemble a legal form keep their names',()=>{
  for(const name of ['Jan Sørensen','Anna Se','Per As','Ab Hansen','Inc Larsen','Lars Abel','Rita Rechner'])
    assert.equal(D.hasFullBuyerName(name),true,name);
});
