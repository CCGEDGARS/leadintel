// Keep explicit roles when resolving Automatic, including when the active
// workspace engine is already assigned to the independent second pass.
// A saved role whose provider is no longer connected counts as an open role
// (Automatic), so a stale selection cannot block research that connected
// providers could run; receipts still record which providers actually ran.
export function researchProviderPair(connected,primary,secondary,active){
 if(primary&&!connected.includes(primary))primary=null;
 if(secondary&&!connected.includes(secondary))secondary=null;
 if(!primary&&connected.length===1&&connected[0]===secondary)return {main:secondary,second:undefined};
 const main=primary||[active,...connected].find(provider=>provider!==secondary&&connected.includes(provider));
 const second=secondary||connected.find(provider=>provider!==main);
 return {main,second};
}
