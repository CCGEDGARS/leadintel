import test from 'node:test';
import assert from 'node:assert/strict';

const run = async (...pages) => (await import('../src/scout-project-graph.js')).projectGraph(pages);
const url = 'https://build.example/terminal';
const page = text => ({url, text:'Projekt: Glimt Terminal\n'+text});
const hire = 'Fjordfixture A/S har valgt Svejsefixture ApS som montageentreprenør.';

test('named roles preserve the exact source and imply no contract between participants', async () => {
  const quote = 'Hovedentreprenør: Fjordfixture A/S';
  const g = await run(page(quote+'\nRådgivende ingeniør: Planfixture ApS\nStålleverandør: Bjælkefixture A/S'));
  assert.deepEqual(g.participations.map(p=>p.role), ['main_contractor','engineer','steel_supplier']);
  assert.deepEqual(g.participations[0].evidence, [{quote,url}]);
  assert.equal(g.contracts.length,0);
  assert.equal(g.projects[0].name,'Glimt Terminal');
  assert.equal(g.companies.length,3);
  assert.ok(g.questions.some(q=>q.topic==='steelManufacturing' && q.question.endsWith('?')));
  assert.ok(!g.questions.some(q=>q.company===g.participations[1].company));
});

test('direct appointment has a direction and one role, without invented purchasing authority', async () => {
  const g = await run(page(hire+'\n'+hire));
  assert.equal(g.contracts.length,1);
  const c = g.contracts[0], name = id => g.companies.find(n=>n.id===id).name;
  assert.equal(name(c.from),'Fjordfixture A/S');
  assert.equal(name(c.to),'Svejsefixture ApS');
  assert.deepEqual(c.evidence,[{quote:hire,url}]);
  assert.equal(g.participations.length,1);
  assert.equal(g.participations[0].company,c.to);
  assert.equal(g.questions[0].topic,'workforceRental');
  assert.equal(g.questions[0].company,c.to);
});

test('German indexed bodies and English review pages keep projects separate even with the same title', async () => {
  const g = await run({url,body:'Projekt: Testdock\nKranfixture GmbH ist Generalunternehmer.'},
    {url:url+'-b',text:'Project: Testdock\nKranfixture GmbH appointed Beamfixture Ltd as steel supplier.'});
  assert.equal(g.projects.length,2);
  assert.equal(g.participations[0].role,'main_contractor');
  assert.equal(g.contracts[0].role,'steel_supplier');
  assert.notEqual(g.participations[0].project,g.contracts[0].project);
  assert.equal(g.companies.length,3);
});

test('rejects uncertain roles, mere mentions, unscoped pages and invalid sources', async () => {
  const g = await run(page(['Partnere: Værkfixture ApS','Stålleverandør: søges',
    'Fjordfixture A/S er ikke hovedentreprenør.', 'Fjordfixture A/S har valgt Værkfixture ApS som mulig stålleverandør.',
    'Hovedentreprenør: Ukendt', 'Fjordfixture A/S har valgt Fjordfixture A/S som hovedentreprenør.',
    'Montageentreprenør: Værkfixture ApS eller Testfixture ApS'].join('\n')),
    {url,text:hire}, {...page(hire),url:'javascript:ignored'}, {...page(hire),url:'https://secret@build.example/'});
  assert.equal(g.companies.length,0);
  assert.equal(g.contracts.length,0);
  assert.equal(g.questions.length,0);
  assert.deepEqual(g.skipped.map(s=>s.reason), ['no_explicit_role','no_project_heading','invalid_source','invalid_source']);
});

test('several projects in one saved page never borrow each other’s companies or a later invalid heading', async () => {
  const g = await run(page(hire+'\nProjekt: Kranhal\nBygherre: Testfixture ApS\nProjekt:\n'+hire));
  assert.equal(g.projects.length,2);
  assert.equal(g.contracts.length,1);
  assert.equal(g.participations.length,2);
  assert.notEqual(g.participations[0].project,g.participations[1].project);
});

test('replaying evidence is idempotent and subsequent calls share no workspace state', async () => {
  const a = page(hire+'\nMontageentreprenør: Svejsefixture ApS');
  const g = await run(a,a);
  assert.deepEqual(g,await run(a));
  assert.equal(g.participations[0].evidence.length,2);
  assert.equal(g.questions.length,1);
  assert.deepEqual((await run()).companies,[]);
  await assert.rejects(run(...Array(101).fill(a)),RangeError);
});

test('two sentences in a paragraph stay distinct and a possible appointment stays unconfirmed', async () => {
  const role = 'Fjordfixture A/S er hovedentreprenør.';
  const g = await run(page(role+' '+hire+' Fjordfixture A/S vil muligvis vælge Planfixture ApS som ingeniør.'));
  assert.deepEqual(g.participations.map(p=>p.evidence[0].quote), [role,hire]);
  assert.equal(g.contracts.length,1);
  assert.equal(g.companies.length,2);
});

test('only an explicitly labelled saved title supplies a missing project heading', async () => {
  const title = 'Bauvorhaben: Testhafen';
  const body = 'Projektleitung: Planfixture GmbH\nBeschaffung: Werftfixture GmbH';
  const g = await run({url,title,body}, {url:url+'-list',title:'Partner',body});
  assert.deepEqual(g.projects.map(p=>p.name),['Testhafen']);
  assert.deepEqual(g.participations.map(p=>p.role),['project_management','procurement']);
  assert.equal(g.skipped[0].reason,'no_project_heading');
  assert.equal(g.contracts.length,0);
});
