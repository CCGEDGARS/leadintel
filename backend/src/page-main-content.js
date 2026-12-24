// A page whose menu is longer than the reading limit used to reach the assessment as menu only. Per Aarsleff's about
// page (24 Dec 2026, list aecb9760): 21,338 characters, the first 19,000 of them navigation links, the company text,
// the staff count and the head-office address after that; the 16,000-character cut kept none of it and twelve reads
// of the site were refused as "navigation text only". Page readers that keep the main content (Firecrawl's
// onlyMainContent, Readability, Crawl4AI's pruning filter) drop link-dense blocks. Nothing is dropped here: when a
// page is over the limit, its long runs of link-only lines move behind the rest, so the cut removes menu first.
// Picture addresses and link tooltips are no text either. On 40 German contractors' home pages (24 Dec 2026) they and
// the links took half of the characters: 21 pages were over the limit and 6 of the 28 that print the company's postal
// address in the footer lost it to the cut, so the home page could not prove the location. Over the limit, pictures
// and tooltips go first; every word and every link address a visitor can follow stays.
const slim=text=>text.replace(/!\[[^\]]*\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"\n]*")?\)/g,'').replace(/(\]\([^()\s]+)\s+"[^"\n]*"\)/g,'$1)').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n');
const linkOnly=line=>{const rest=line.replace(/!?\[[^\]]*\]\([^)]*\)/g,'').replace(/[\s|*#·•›»>–-]+/g,'');return rest.length<3&&/\]\(/.test(line);};
export function contentFirst(text,limit=16000,minRun=8){
 const full=String(text||'');
 if(full.length<=limit)return full;
 const value=slim(full);
 if(value.length<=limit)return value;
 const lines=value.split('\n'),kept=[],moved=[];
 for(let i=0;i<lines.length;){
  if(!linkOnly(lines[i])){kept.push(lines[i++]);continue;}
  let end=i;
  // A blank line inside a menu does not end it.
  while(end<lines.length&&(linkOnly(lines[end])||!lines[end].trim()&&end+1<lines.length&&linkOnly(lines[end+1])))end++;
  (end-i>=minRun?moved:kept).push(...lines.slice(i,end));
  i=end;
 }
 return moved.length?[...kept,'',...moved].join('\n'):value;
}
