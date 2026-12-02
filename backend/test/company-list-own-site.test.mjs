import test from 'node:test';
import assert from 'node:assert/strict';
import {ownSite} from '../src/company-list-research.js';

// Hits as a search for "<name> Denmark" returned them on 2 Dec 2026 (hosts in their order; the paths are left out).
const hits=(...hosts)=>hosts.map(host=>({url:`https://${host}/`}));
const cases=[
 ['the host is part of the name','CSK Stålindustri A/S',hits('csk.dk','opencorporates.com','largestcompanies.com'),'https://csk.dk/'],
 ['Danish letters are spelled out in the host','J. Langkjær Stålbyg A/S',hits('staalbyg.dk','building-supply.dk','krak.dk'),'https://staalbyg.dk/'],
 ['the host is made of the name\'s initials and words','CS Wind Offshore A/S',hits('cswoffshore.com','linkedin.com'),'https://cswoffshore.com/'],
 ['a hyphenated host of initials','P. Lindberg Industri A/S',hits('pl-i.dk','companydata.dk'),'https://pl-i.dk/'],
 ['the host holds the name\'s first word','PcP Danmark A/S',hits('pcp-corp.com','opencorporates.com','virmo.dk'),'https://pcp-corp.com/'],
 ['the own website comes after the directories','Lomac A/S',hits('largestcompanies.com','ae.kompass.com','companydata.dk','kompass.com','lomac.dk'),'https://lomac.dk/'],
 ['only directories came back','CKJ Steel A/S',hits('ae.kompass.com','opencorporates.com','largestcompanies.com','companies.creditreports.dk','companydata.dk'),''],
 ['a register page under a subdomain','Bobach Stålentreprise A/S',hits('dma.mst.dk','companydata.dk','dk.kompass.com','datapeeps.app'),''],
 ['a name of legal form alone','A/S',hits('as.dk'),''],
 ['no hits','Welcon A/S',[],'']
];
for(const [what,company,rows,expected] of cases)test(`own website of a listed company: ${what}`,()=>assert.equal(ownSite(company,rows),expected));
