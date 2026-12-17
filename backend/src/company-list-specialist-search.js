// Specialize existing first-round slots only. These are discovery terms,
// never evidence of fit, purchasing intent, or permission to bypass review.
export function specialistSearches(criteria, seeds) {
  if (seeds.length < 3 || criteria.markets.length !== 1 ||
      !/^(denmark|danmark|dānija|dk)$/i.test(criteria.markets[0])) return seeds;
  const industries = criteria.target.industries;
  const profiles = (criteria.profiles || []).filter(p => p.type === 'core' && p.active !== false);
  const steel = /\bsteel\b|\bstål|\btēraud/iu;
  const construction = /\b(?:construction|contractors?|buildings?|industrial halls?|entreprenør|byggeri|būvniec|ģenerāluzņēm)/iu;
  const relevant = profiles.filter(p => steel.test(p.offers) && /fabricat|structur|erection|montage|stålkonstruktion|konstrukcij|metālapstrād/i.test(p.offers) && construction.test(p.description));
  if (!relevant.length) return seeds;
  const local = [];
  if (industries.includes('41') || industries.includes('43')) {
    local.push('site:dk stålhaller totalentreprise halbyggeri erhvervsbyggeri');
  }
  if (industries.includes('25') && relevant.some(p =>
    /fabricat|workforce|overflow|subcontract|svejs|metālapstrād|darbaspēk/i.test(p.offers))) {
    local.push('site:dk stålkonstruktioner eget værksted bygningsstål EN 1090');
  }
  return [...seeds.slice(0, seeds.length - local.length), ...local];
}
