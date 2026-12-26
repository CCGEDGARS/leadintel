// A staff address on another mail domain than the company's website (Edgars, 26 Dec 2026: "Yes, when two cards
// prove it").
//
// Measured on 157 saved Danish company sites: at 13 companies the staff cards print addresses on a second domain
// (mje.dk on mjeriksson.dk) and none on the website domain, 100 people in all. The reader showed such an address,
// but the sending rule accepted a work address on the website domain only, so no message could be approved for it.
//
// The browser's word is not enough here: the website domain was the one thing the server itself could check. So
// the server reads its own saved copy of the company's staff pages (company-staff-pages.js) and accepts the address
// only when, on those pages, two or more people's own cards print an address on that one domain, no own card prints
// one on the website domain, and this address stands on this person's own card on the named page. With no saved
// page young enough the address is refused. Free mail and shared mailboxes are refused by the form check.
import '../../customer/discovery-engine.js';
import ContactPolicy from '../../customer/contact-confirmation-policy.js';
import {savedStaffPages} from './company-staff-pages.js';

const D=globalThis.LeadIntelDiscovery;
const text=value=>String(value??'').replace(/\s+/g,' ').trim().toLowerCase();

export async function staffDomainProof(db,workspaceId,company,{email,name,url}={},now=Date.now()){
 const domain=company?.normalized_domain;
 if(!domain||!ContactPolicy.staffDomainSource(email,name,url,domain))return false;
 const pages=[...new Set((await savedStaffPages({DB:db},workspaceId,domain,now)).values())];
 if(!pages.length)return false;
 const candidate={company:company.company_name||domain,domain,website:'https://'+domain+'/',market:'',people:[],buyerDiscovery:{}};
 const contacts=D.discoverCompanyContacts(pages,candidate,[]);
 const cards=contacts.filter(row=>text(row.publicName||row.name)===text(name));
 if(cards.length!==1)return false;
 const listing=D.staffDomainListing(candidate,cards[0],contacts);
 return Boolean(listing&&listing.email===text(email)&&listing.url===D.normalizeUrl(url));
}
