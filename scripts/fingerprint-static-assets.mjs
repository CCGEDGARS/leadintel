#!/usr/bin/env node
// Build step: give every local script and stylesheet that an HTML page loads a
// content fingerprint (`b=<hash>`, appended at the END of the query so the
// hand-written release markers before it stay readable). The host serves URLs
// carrying `b` as immutable for a year (vercel.json), so a returning user's
// browser reuses unchanged files with no request at all, and a changed file
// always gets a new URL. Hand-bumped cache tokens are no longer what keeps a
// browser from running stale code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pathToFileURL} from 'node:url';

const ASSET=/(<(?:script|link)\b[^>]*?\s(?:src|href)=")([^"#]+?\.(?:js|css))(\?[^"#]*)?(")/gi;
const local=value=>!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value);

export function fingerprintHtml(html,htmlDir,{hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0,12)}={}){
  const missing=[];let count=0;
  const out=html.replace(ASSET,(whole,open,file,query='',close)=>{
    if(!local(file))return whole;
    const target=file.startsWith('/')?null:path.join(htmlDir,decodeURIComponent(file));
    if(!target||!fs.existsSync(target)){missing.push(file);return whole;}
    const params=query?query.slice(1).split('&').filter(part=>part&&!/^b=/.test(part)):[];
    params.push(`b=${hash(target)}`);count++;
    return `${open}${file}?${params.join('&')}${close}`;
  });
  return {html:out,count,missing};
}

export function fingerprintFile(htmlPath){
  const {html,count,missing}=fingerprintHtml(fs.readFileSync(htmlPath,'utf8'),path.dirname(htmlPath));
  if(missing.length)throw Error(`Refusing deployment: ${htmlPath} loads files that are not in the artifact: ${missing.join(', ')}`);
  fs.writeFileSync(htmlPath,html);return count;
}

if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
  for(const file of process.argv.slice(2)){if(!fs.existsSync(file)){console.log(`No ${file} in this artifact`);continue;}console.log(`Fingerprinted ${fingerprintFile(file)} assets in ${file}`);}
}
