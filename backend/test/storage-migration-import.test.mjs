import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {storageDb} from './workspace-storage-fixture.mjs';
test('production migration uses the documented file importer and commits its ledger with the unchanged storage SQL',async()=>{
 assert.ok(fs.existsSync(new URL('../scripts/migrate-d1-files.mjs',import.meta.url)),'file-import migration runner is missing');
 const {applyPendingMigrations}=await import('../scripts/migrate-d1-files.mjs');
 const DB=storageDb({skipStorageMigration:true});DB.raw.exec('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)');
 const dir=new URL('../migrations/',import.meta.url);for(const name of fs.readdirSync(dir).filter(x=>x!=='0031_workspace_storage.sql').sort())DB.raw.prepare('INSERT INTO d1_migrations(name) VALUES(?)').run(name);
 const calls=[];
 const fetchImpl=async(url,options)=>{const body=JSON.parse(options.body);DB.raw.exec(body.sql.startsWith('CREATE TABLE')?body.sql:'');return Response.json({success:true,result:[{success:true,results:body.sql.startsWith('SELECT')?DB.raw.prepare(body.sql).all():[]}]});};
 const runWrangler=async args=>{calls.push(args);assert.ok(args.includes('--file'));assert.equal(args.includes('--command'),false);const sql=fs.readFileSync(args[args.indexOf('--file')+1],'utf8');assert.ok(sql.includes(fs.readFileSync(new URL('0031_workspace_storage.sql',dir),'utf8')));DB.raw.exec('BEGIN');try{DB.raw.exec(sql);DB.raw.exec('COMMIT');}catch(e){DB.raw.exec('ROLLBACK');throw e;}};
 const options={environment:{CLOUDFLARE_API_TOKEN:'fixture',CLOUDFLARE_ACCOUNT_ID:'fixture-account'},fetchImpl,runWrangler,log(){}};
 await applyPendingMigrations(options);assert.equal(calls.length,1);assert.equal(DB.raw.prepare("SELECT count(*) n FROM d1_migrations WHERE name='0031_workspace_storage.sql'").get().n,1);
 await applyPendingMigrations(options);assert.equal(calls.length,1);
 assert.equal(DB.raw.prepare("SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id='storage-w1'").get().records_bytes,0);
});
test('the search engine has its own database, folder and ledger, and the main one never sees its migrations',async()=>{
 const {applyPendingMigrations}=await import('../scripts/migrate-d1-files.mjs'),ledger=new Map(),ran=[];
 const id=url=>String(url).match(/database\/([^/]+)\//)[1];
 const fetchImpl=async(url,options)=>{const {sql}=JSON.parse(options.body),names=ledger.get(id(url))||[],one=sql.match(/name='([^']+)'/)?.[1];return Response.json({success:true,result:[{success:true,results:sql.startsWith('SELECT')?names.filter(n=>!one||n===one).map(name=>({name})):[]}]});};
 const run=database=>async args=>{const sql=fs.readFileSync(args[args.indexOf('--file')+1],'utf8');ran.push(args[2]);const list=ledger.get(database)||[];list.push(sql.match(/VALUES\('([^']+)'\);\s*$/)[1]);ledger.set(database,list);};
 const config=fs.readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8'),ids=[...config.matchAll(/database_id = "([^"]+)"/g)].map(m=>m[1]);
 const base={environment:{CLOUDFLARE_API_TOKEN:'fixture',CLOUDFLARE_ACCOUNT_ID:'fixture-account'},fetchImpl,log(){}};
 assert.deepEqual(await applyPendingMigrations({...base,binding:'SITE_INDEX',runWrangler:run(ids[1])}),['0001_site_index.sql','0002_found_sites.sql']);assert.deepEqual([...new Set(ran)],['leadintel-site-index']);
 assert.deepEqual(await applyPendingMigrations({...base,binding:'SITE_INDEX',runWrangler:run(ids[1])}),[]);
 ran.length=0;const main=await applyPendingMigrations({...base,runWrangler:run(ids[0])});assert.ok(!main.includes('0001_site_index.sql'));assert.deepEqual([...new Set(ran)],['leadintel']);
});
