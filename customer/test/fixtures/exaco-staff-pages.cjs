// Firecrawl markdown read on 30 November 2026 from exaco.com (the benchmark in
// docs/benchmarks/exaco-com-2026-11-30.md). Navigation, image URLs and long bios are
// shortened; heading levels, line order and the duplicated "Read Bio" modal cards are kept
// exactly, because the staff-card parser depends on them.
const img='![](https://exaco.com/wp-content/uploads/staff.jpg)';
const staff=`# Meet Our Staff - EXACO

Call Now: [(877) 760-8500](tel:8777608500) [Partner Portal](https://exaco.com/partner-portal/)

## Meet Our Staff

Exaco, a small family-run business started in 1988, prides itself on providing individualized service to meet customers’ needs.

#### Common areas of support include:

Whatever your needs, please feel free to get in touch!

#### General Manager

${img}

#### Scott Richey

General Manager

#### Our Staff

${img}

#### Claudia

Customer Service Manager

${img}

#### Diane

Customer Service

${img}

#### Tyler

Customer Service

${img}

#### Alan

IT & Customer Support

${img}

#### Erwin

Accounting

${img}

#### Michael

Sales Manager

${img}

#### Greg

Data & Inventory

${img}

#### Jodie

Marketing

#### Meet the Founders

${img}

#### Kim Cook

Founder

Read Bio


#### Kim Cook

Founder

Kim Tyson Cook spent two decades writing on business issues for the Austin American-Statesman before bringing her experience to Exaco.

${img}

#### Andrew Cook

Founder

Read Bio


#### Andrew Cook

Founder

Andrew, a native of Rotterdam, studied agricultural economics and brought innovative European products to the American market.
`;
const history=`# History - EXACO

- [Support](https://exaco.com/support/)
  - [Contact Us](https://exaco.com/contact-us/)

${img}

## About Exaco

As the founder of Exaco, Andrew Cook has made it his mission to bring European gardening culture to North America.

Andrew grew up in Rotterdam, close to the Dutch capital of Amsterdam.
`;
module.exports={
 candidate:{company:'EXACO',domain:'exaco.com',website:'https://exaco.com/'},
 rows:[
  {url:'https://exaco.com/meet-our-staff/',markdown:staff,sourceRead:true,title:'Meet Our Staff - EXACO'},
  {url:'https://exaco.com/history/',markdown:history,sourceRead:true,title:'History - EXACO'}
 ]
};
