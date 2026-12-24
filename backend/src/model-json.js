// Reads the one JSON answer out of a model's reply. Models asked for "strict JSON only" still add a sentence before or
// after it on some pages. On 24 Dec 2026 up to 17 of about 85 small-model answers in a list could not be read and were
// asked again from the model that costs twenty times more, although an answer of normal length was there.
// Nothing is repaired or guessed: the reply must hold exactly one complete object. `shape` says what was found, so a
// receipt can tell an answer with a remark from a broken one.
function objectEnd(text,start){
  let depth=0,inString=false;
  for(let at=start;at<text.length;at++){
    const char=text[at];
    if(inString){if(char==='\\')at++;else if(char==='"')inString=false;continue;}
    if(char==='"')inString=true;
    else if(char==='{')depth++;
    else if(char==='}'&&--depth===0)return at+1;
  }
  return -1;
}
export function readModelJson(reply){
  const text=String(reply||'').trim();
  if(!text)return {shape:'empty_answer'};
  const bare=text.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  try{return {value:JSON.parse(bare),shape:'json'};}catch{}
  const start=bare.indexOf('{');
  if(start<0)return {shape:'no_json'};
  // A broken list is not one answer.
  if(bare.startsWith('['))return {shape:'broken_json'};
  const end=objectEnd(bare,start);
  if(end<0)return {shape:'unfinished_json'};
  let value;try{value=JSON.parse(bare.slice(start,end));}catch{return {shape:'broken_json'};}
  // Two answers, such as a draft and a correction, leave open which one counts.
  if(bare.slice(end).includes('{'))return {shape:'several_answers'};
  return {value,shape:'json_with_text'};
}
