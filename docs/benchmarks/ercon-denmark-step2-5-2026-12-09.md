# Steps 2 and 5 benchmark: Ercon → Denmark (proposal, not yet frozen)

Proposed on 9 December 2026 by Claude (lead engineer). Edgars has **not yet approved** it. Once Edgars approves it, the file is frozen and never changed in a code PR (manual §5). It sits alongside `exaco-com-2026-11-30.md`, which remains the reference for non-Nordic sites.

## Why this case

Ercon sells steel fabrication, installation and workforce capacity to Danish contractors. Step 2 (website scan → management people) and Step 5 (Find buyers on a selected company) must find the people who buy that work. On contractor sites those are purchasing, estimating and project management, not only the managing director. The three companies below come from the Step 4 comparator (`ercon-denmark-step4-2026-12-03.md`), one from each tier.

## Run protocol

- Input: the company's website domain only, in the Ercon test workspace.
- Step 2: website scan, then Find buyers. Step 5: select the company in Companies, then Find buyers.
- Free sources only (website, public search, Firecrawl, Apollo Free). No paid email or phone lookups.
- Record the app SHA, elapsed time, Firecrawl credits and the exported buyer list.

## Known-good answers (from the companies' own staff pages, read on 9 Dec 2026)

Every person below is published on the company's own site with title, work email and (for Vesti Olsen and Kaj Bech) a direct phone. Pages saved as `backend/test/fixtures/danish-staff/`.

### Kaj Bech A/S (kajbech.dk/kontakt, Tier B)

| Must be in top 10 | Title | Email | Phone |
|---|---|---|---|
| Karsten Vejsgård | Indkøbsleder (purchasing manager) | kav@kajbech.dk | +45 23 68 21 19 |
| Rasmus Svarre Rasmussen | Kalkulationschef | rsr@kajbech.dk | +45 23 64 90 31 |
| Per Lauridsen | Beregner Byg/Anlæg | pl@kajbech.dk | +45 22 70 88 16 |
| Niels Kruse | Afdelingschef Byg | nk@kajbech.dk | +45 22 70 88 49 |
| Peter Elberg Bech | Administrerende direktør | peb@kajbech.dk | +45 53 80 70 15 |
| Anders Bech | Direktør | ab@kajbech.dk | +45 22 70 88 35 |

### Vesti Olsen A/S (vesti-olsen.dk/kontakt, Tier B, about 20 staff)

| Must be in top 10 | Title | Email | Phone |
|---|---|---|---|
| Christian Vesti Olsen | Adm. direktør | christian@vesti-olsen.dk | 21 66 57 67 |
| Frederik Vesti Olsen | Direktør | frederik@vesti-olsen.dk | 24 89 87 52 |
| Ronni Desauv Pedersen | Projektdirektør | rp@vesti-olsen.dk | 23 83 34 42 |
| Claus Bruun | Projektchef | clb@vesti-olsen.dk | 23 41 86 58 |
| Lars Vesti Olsen | Salgschef · Tilbudsberegner | lars@vesti-olsen.dk | 23 23 96 99 |
| Claus Vesti Olsen | Projektering · Salg & tilbud | claus@vesti-olsen.dk | 21 73 50 78 |
| Jan Knudsen | Beregner | — | — |

### CPH Steel A/S (cphsteel.dk/kontakt-os, Tier C fabricator, workforce/overflow buyer)

| Must be in top 10 | Title | Email |
|---|---|---|
| Tom Larsen | Tilbudsansvarlig | tl@cphsteel.dk |
| Morten Rosenberg | Direktør | mr@cphsteel.dk |
| Jens Buch Mikkelsen | Projektchef, partner | jbm@cphsteel.dk |
| Dennis Stark | Projektchef | ds@cphsteel.dk |
| Jess Andersen | Salgs- og marketingchef | jess@cphsteel.dk |

CPH Steel publishes no personal phones, only the switchboard +45 3510 7000. "Phone not published" is the correct free answer.

## Score per company (0–100)

- Key people in the top 10 (recall): 40
- Published email attached to the right person: 20
- Published phone attached to the right person: 10 (CPH Steel: the switchboard is shown as company-only and is not given to any person)
- No invented or garbled people (for example, a department name glued to a name, or a person from another company): 20, minus 5 for each
- Website roster count equals the number of people on the staff page: 10

## Traps

1. Department headings above cards ("Direktion", "Anlæg", "Indkøb") must never become part of a name.
2. Initials addresses (rp@, clb@, mr@) belong to the card they sit in.
3. "Send en mail til Morten" is a link label. The address is in the link target.
4. Namesakes: "CPH Steel" vs CPH Bespoke / Steelbox CPH (same group, different companies); "Kaj Bech" vs Kaj Bech Rasmussen (person).

## Baseline (controlled replay of the saved pages, not a live run)

| | People found | Emails | Phones | Roster | Key people in top 10 |
|---|---|---|---|---|---|
| main before the 9 Dec fix | 25 / 43 | 8 / 40 | 0 / 28 | 0 / 0 / 0 | 13 / 18 |
| after the 9 Dec fix | 43 / 43 | 40 / 40 | 28 / 28 | 16 / 12 / 14 | 18 / 18 |

A live run in the Ercon workspace is still needed to score Apollo Free merging, LinkedIn matching, time and credits.
