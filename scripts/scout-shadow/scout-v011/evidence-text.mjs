export const clean=v=>String(v??'').normalize('NFKC').replace(/\s+/gu,' ').trim();
export const fold=v=>clean(v).toLowerCase();
const escape=s=>s.replace(/[.*+?^\$\{\}()|[\]\\]/g,'\\$&');
export function has(value, phrase){
 const p=fold(phrase);
 const standard=p.replace(/\u00ad/gu,'').match(/^en(?:\s*[-‐‑–−])?\s*([0-9]{3,5})\s*[-‐‑–−]\s*([0-9]{1,2})$/u);
 if(standard)return new RegExp('(?:^|[^\\p{L}\\p{N}])en(?:\\s*[-‐‑–−])?\\s*'+standard[1]+'\\s*[-‐‑–−]\\s*'+standard[2]+'(?![-‐‑–−]\\s*[0-9])(?=$|[^\\p{L}\\p{N}])','u').test(fold(value).replace(/\u00ad/gu,''));
 return !!p&&new RegExp('(?:^|[^\\p{L}\\p{N}])'+escape(p)+'(?=$|[^\\p{L}\\p{N}])','u').test(fold(value));
}
export function splitText(text){
 return String(text??'').slice(0,100000).split(/\r?\n+|(?<=[.!?])\s+(?=[\p{Lu}\p{N}])/u).map(clean).filter(Boolean);
}
export function caution(s){
 return /\b(?:not|never|no longer|hasn't|haven't|didn't|isn't|wasn't|rumou?r|allegedly|might|may|could|plans? to|propos(?:ed|es|al)|cancel(?:led|ed)|unconfirmed|ikke|aldri|utløpt|avventer)\b/i.test(s);
}
// Reject terms are a field-specific veto, not proof of the opposite claim.
export const rejects=(quote,field)=>(Array.isArray(field.rejectTerms)?field.rejectTerms:[]).some(term=>has(quote,term));
