import {validateEmailContent,validateEmailSubject} from './email-content.js';

const encoder=new TextEncoder();
const decoder=new TextDecoder();
const REPLY_CATEGORIES=new Set(['meeting_request','positive','objection','not_now','referral','unsubscribe','out_of_office','neutral']);

function bytesToBase64(bytes){let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);return btoa(binary);}
function base64ToBytes(value){const binary=atob(value);const out=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)out[i]=binary.charCodeAt(i);return out;}
export function base64UrlEncode(value){return bytesToBase64(encoder.encode(String(value??''))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
export function base64UrlDecode(value){const base=String(value||'').replaceAll('-','+').replaceAll('_','/');const padded=base+'='.repeat((4-base.length%4)%4);return decoder.decode(base64ToBytes(padded));}
export function normalizeEmail(value){const raw=String(value??'').trim().toLowerCase();if(!raw||/[\r\n]/.test(raw)||raw.length>254)return '';return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)?raw:'';}
function safeHeader(value,max=500){const text=String(value??'');if(/[\r\n]/.test(text))throw new Error('Email header contains invalid newline characters');if(text.length>max)throw new Error('Email subject is too large');return text;}
function encodeHeader(value){const bytes=encoder.encode(safeHeader(value,998));return `=?UTF-8?B?${bytesToBase64(bytes)}?=`;}
function crlf(value){return String(value??'').replace(/\r\n|\r|\n/g,'\r\n');}
function mimeBase64(value){const encoded=bytesToBase64(encoder.encode(String(value)));return encoded.match(/.{1,76}/g)?.join('\r\n')||'';}
function mimeBoundary(){return `leadintel_${crypto.randomUUID().replaceAll('-','_')}`;}

export function buildMimeMessage({from='',to,subject,body,textBody,htmlBody}){
  const recipient=normalizeEmail(to);if(!recipient)throw new Error('Valid recipient email is required');
  const sender=from?normalizeEmail(from):'';if(from&&!sender)throw new Error('Valid sender email is required');
  const cleanSubject=validateEmailSubject(subject);
  const content=validateEmailContent({body,text_body:textBody,html_body:htmlBody});
  const headers=[];if(sender)headers.push(`From: ${sender}`);headers.push(`To: ${recipient}`,`Subject: ${encodeHeader(cleanSubject)}`,'MIME-Version: 1.0');
  if(!content.htmlBody){headers.push('Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: 8bit');return `${headers.join('\r\n')}\r\n\r\n${crlf(content.textBody)}`;}
  const boundary=mimeBoundary();headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
  const plain=[`--${boundary}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',mimeBase64(content.textBody)].join('\r\n');
  const html=[`--${boundary}`,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',mimeBase64(content.htmlBody)].join('\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${plain}\r\n${html}\r\n--${boundary}--\r\n`;
}

export async function refreshGoogleAccessToken(refreshToken,{clientId,clientSecret},fetchImpl=fetch){
  if(!refreshToken)throw new Error('Gmail refresh token is missing');
  const body=new URLSearchParams({client_id:clientId||'',client_secret:clientSecret||'',refresh_token:refreshToken,grant_type:'refresh_token'});
  const response=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body});const payload=await response.json().catch(()=>({}));
  if(!response.ok||!payload.access_token)throw new Error(payload.error_description||payload.error||`Google token refresh failed (${response.status})`);
  return {accessToken:String(payload.access_token),expiresIn:Number(payload.expires_in)||0,scope:String(payload.scope||'')};
}
export async function sendGmailMessage(accessToken,message,fetchImpl=fetch,threadId=null){
  if(!accessToken)throw new Error('Gmail access token is required');const raw=base64UrlEncode(message);
  const response=await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(threadId?{raw,threadId}:{raw})});
  const payload=await response.json().catch(()=>({}));if(!response.ok||typeof payload.id!=='string'||!/^[-A-Za-z0-9_]{1,256}$/.test(payload.id)||payload.threadId!==undefined&&(typeof payload.threadId!=='string'||!/^[-A-Za-z0-9_]{1,256}$/.test(payload.threadId)))throw Object.assign(new Error(payload.error?.message||`Gmail send failed (${response.status})`),{deliveryRejected:response.status>=400&&response.status<500&&response.status!==408,retryable:response.status===429});
  return {id:String(payload.id),threadId:String(payload.threadId||payload.id),labelIds:Array.isArray(payload.labelIds)?payload.labelIds:[]};
}
export async function fetchGmailThread(accessToken,threadId,fetchImpl=fetch){
  if(!accessToken||!threadId)throw new Error('Gmail access token and thread id are required');
  const url=`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=full`;
  const response=await fetchImpl(url,{headers:{Authorization:`Bearer ${accessToken}`,'Accept':'application/json'}});const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error?.message||`Gmail thread fetch failed (${response.status})`);return payload;
}
function header(message,name){const headers=message?.payload?.headers||[];return String(headers.find(item=>String(item?.name||'').toLowerCase()===name.toLowerCase())?.value||'');}
function senderEmail(message){const raw=header(message,'From');const angle=raw.match(/<([^>]+)>/);return normalizeEmail(angle?angle[1]:raw.replace(/^.*?\s+/,'').replace(/[<>]/g,''))||normalizeEmail(raw);}
function decodeBodyData(data){if(!data)return '';try{return base64UrlDecode(data);}catch{return '';}}
function stripHtml(value){return String(value||'').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();}
export function extractMessageText(message){
  const payload=message?.payload||{};const direct=decodeBodyData(payload.body?.data);if(direct)return payload.mimeType==='text/html'?stripHtml(direct):direct.trim();
  const parts=[];const walk=part=>{if(!part)return;const data=decodeBodyData(part.body?.data);if(data)parts.push({mime:String(part.mimeType||''),text:data});for(const child of part.parts||[])walk(child);};walk(payload);
  const plain=parts.find(item=>item.mime.startsWith('text/plain'));if(plain)return plain.text.trim();const html=parts.find(item=>item.mime.startsWith('text/html'));return html?stripHtml(html.text):'';
}
export function stripQuotedReplyText(text){return String(text||'').split(/\n\s*(?:On .{0,300}wrote:|_{3,}|-{3,}\s*(?:Original|Forwarded) message|From:\s|>)/i)[0].trim();}
export function extractCurrentReplyText(message){
 const fullText=extractMessageText(message);
 const parts=[];
 const walk=part=>{if(!part)return;if(part.body?.data)parts.push(part);for(const child of part.parts||[])walk(child);};walk(message.payload);
 if(parts.some(part=>part.mimeType==='text/plain'))return stripQuotedReplyText(fullText);
 const html=parts.find(part=>part.mimeType==='text/html');if(!html)return stripQuotedReplyText(fullText);
 let source;try{source=base64UrlDecode(html.body.data);}catch{return '';}
 const quote=source.search(/<blockquote\b|<(?:div|section)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:gmail_quote|yahoo_quoted|protonmail_quote|divRplyFwdMsg)[^"']*["']/i);
 if(quote>=0)source=source.slice(0,quote);
 return stripQuotedReplyText(extractMessageText({payload:{mimeType:'text/html',body:{data:base64UrlEncode(source)}}}));
}
export function classifyReply(text){
  const value=stripQuotedReplyText(text).toLowerCase().replace(/\s+/g,' ').trim();if(!value)return 'neutral';
  if(/out of office|automatic reply|auto-reply|away from the office|vacation reply/.test(value))return 'out_of_office';
  if(/unsubscribe|remove me|do not contact|don't contact|stop emailing|not interested|no thank you|no thanks/.test(value))return 'unsubscribe';
  if(/talk to|contact|reach out to|cc(?:'d)?|colleague|better person|responsible for/.test(value)&&/(instead|please|should|is our|would be)/.test(value))return 'referral';
  if(/not now|later this year|next quarter|next year|circle back|come back|reach out again|too early/.test(value))return 'not_now';
  if(/calendar|schedule|meeting|call|teams|zoom|available|availability|book a time|let's talk|lets talk/.test(value)&&/(yes|sure|happy|can|could|let's|lets|available|schedule|meeting|call)/.test(value))return 'meeting_request';
  if(/not interested|already have|existing supplier|too expensive|no budget|not relevant|doesn't fit|does not fit|why would|concern/.test(value))return 'objection';
  if(/interested|sounds good|sounds interesting|tell me more|send more|please share|worth exploring|happy to discuss|makes sense/.test(value))return 'positive';
  return 'neutral';
}
// A delivery failure notice is not a reply from the prospect. Gmail threads the notice with the sent message, so
// without this check Delivery's Sync replies logged "Reply from mailer-daemon", moved the company to Replied and left
// the dead address sendable (audit 7 Dec 2026, second round). Same rule as conversations.js categoryFor.
export function isDelayNotice(message){
  const subject=header(message,'Subject');
  if(/\(delay\)|delivery delayed|delayed mail|delivery status notification \(delay\)/i.test(subject))return true;
  const status=header(message,'X-Failed-Recipients')?'':extractMessageText(message).slice(0,4000);
  return /\bwill (?:retry|keep trying)|has been delayed|temporar(?:y|ily) (?:problem|failure|unavailable)|Action:\s*delayed/i.test(status)&&/mailer-daemon|postmaster/i.test(header(message,'From'));
}
export function isBounceMessage(message){
  const from=header(message,'From'),subject=header(message,'Subject');
  // A delay notice ("will retry") is not proof the address is dead (Codex review on #1206).
  if(isDelayNotice(message))return false;
  if(/mailer-daemon|postmaster/i.test(from))return true;
  if(/^(?:delivery status notification|undeliverable|undelivered mail|mail delivery (?:failed|failure|subsystem)|returned mail|delivery (?:has )?failed|failure notice)\b/i.test(subject.trim()))return true;
  return false;
}
export function normalizeInboundReplies(thread,{sentMessageId,sentAt,connectedEmail}){
  const sentTime=new Date(sentAt||0).getTime();const own=normalizeEmail(connectedEmail);const out=[];
  for(const message of thread?.messages||[]){
    if(String(message?.id||'')===String(sentMessageId||''))continue;const received=Number(message?.internalDate)||new Date(header(message,'Date')||0).getTime();if(!Number.isFinite(received)||received<=sentTime)continue;
    const sender=senderEmail(message);if(!sender||sender===own||(message.labelIds||[]).includes('SENT'))continue;const text=extractMessageText(message).slice(0,20000);if(!text)continue;const authoredText=extractCurrentReplyText(message);
    if(isDelayNotice(message))continue;const bounce=isBounceMessage(message);out.push({gmailMessageId:String(message.id||''),gmailThreadId:String(message.threadId||thread?.id||''),senderEmail:sender,receivedAt:new Date(received).toISOString(),bodyText:text,authoredText,bounce,category:bounce?'neutral':REPLY_CATEGORIES.has(classifyReply(authoredText))?classifyReply(authoredText):'neutral'});
  }
  return out.sort((a,b)=>a.receivedAt.localeCompare(b.receivedAt));
}
