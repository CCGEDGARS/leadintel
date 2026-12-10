// Keep explicit roles when resolving Automatic, including when the active
// workspace engine is already assigned to the independent second pass.
// An explicitly saved role is kept even when its provider is disconnected, so
// discovery and evidence review can name the disconnected selection instead of
// silently spending on another provider's key; dossier research applies its own
// connected-only fallback in chooseResearchers.
export function researchProviderPair(connected,primary,secondary,active){
 if(!primary&&connected.length===1&&connected[0]===secondary)return {main:secondary,second:undefined};
 const main=primary||[active,...connected].find(provider=>provider!==secondary&&connected.includes(provider));
 const second=secondary||connected.find(provider=>provider!==main);
 return {main,second};
}
