// Keep the matched sentence intact. A cut-off clause could reverse its meaning.
// Never expand the provider context for automatic delivery or court notices.
export function matchEvidence(event, workflow) {
  if (workflow.messageMode !== 'draft' || workflow.radar?.auto ||
      workflow.purpose !== 'custom' || event.purpose !== 'custom' ||
      event.access !== 'read' || !event.sourceRead || event.sensitive ||
      event.subjects?.length !== 1 || event.subjects[0].kind !== 'organization' ||
      event.subjects[0].anonymized) return {};

  const terms = workflow.queryTerms.map(term => term.trim().toLowerCase()).filter(Boolean);
  if (!terms.length) return {};
  const name = event.subjects[0].name.toLowerCase();
  // Extraction flattens the labelled header into the first sentence.
  let body = event.bodyText;
  if (event.reference) {
    for (const label of ['Reference: ', 'Event ID: ']) {
      const prefix = label + event.reference + ' ';
      const at = body.indexOf(prefix);
      if (at >= 0 && at < 500) {
        body = body.slice(at + prefix.length);
        break;
      }
    }
  }
  // Keep conditions following abbreviations with the claim they qualify.
  const sentences = body.split(/(?<=[.!?。！？])(?<!\b\p{L}\.)(?<!\b(?:Inc|Ltd|Corp|Co|Dr|Mr|Ms|St|No|etc)\.)\s+/iu);
  for (const sentence of sentences) {
    if (sentence.length > 360 || !/[.!?。！？]$/u.test(sentence) ||
        /[@<>\[\]{}#]|https?:|www\.|\p{Cf}|(?:\d[ ().+-]*){7}|(?:contact|phone|email|address|defendant|claimant|plaintiff)\s*:/iu.test(sentence)) continue;
    const lower = sentence.toLowerCase();
    if (lower.includes(name) && terms.some(term => lower.includes(term))) {
      return {sourceSentence: sentence};
    }
  }
  return {};
}
