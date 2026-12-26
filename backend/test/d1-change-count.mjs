// Live D1 reports in meta.changes every row a statement wrote, the rows written by its triggers included
// (measured 26 Dec 2026: 2 for one updated row on a table with a storage trigger). node:sqlite reports the
// statement's own rows only, so a test on the plain fixture can never see the difference.
// `raw` is the node:sqlite database; the returned object counts the way D1 does.
export function d1Counted(raw,DB){
 const total=()=>Number(raw.prepare('SELECT total_changes() n').get().n);
 return {...DB,raw,prepare(sql){
  const make=statement=>({
   bind:(...args)=>make(statement.bind(...args)),
   first:(...a)=>statement.first(...a),all:(...a)=>statement.all(...a),raw:(...a)=>statement.raw?.(...a),
   async run(){const before=total(),result=await statement.run();return {...result,meta:{...result?.meta,changes:total()-before}};}
  });
  return make(DB.prepare(sql));
 }};
}
