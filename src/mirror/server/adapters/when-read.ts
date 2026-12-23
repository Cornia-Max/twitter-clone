/**
 * An adapter's script stands in the head of the page, so it has to wait for the rest. When the page's owners change it
 * once more, the whole body is put back as it was and changed anew: what the script had taken hold of is gone then, so
 * it runs again on what is there now.
 */
export const whenRead = (call: string): string =>
  `document.addEventListener('DOMContentLoaded',()=>{let body;const run=()=>{if(body===document.body)return;body=document.body;${call};};run();addEventListener('message',({source,data})=>{if(source===parent&&data?.type==='mirror:edit')run();});});`;

/** The mark of what only exists in this world, right behind the name of a model that its owners have added. */
export const simMark = (name: string): string =>
  `[data-mw] ${name}::after{content:"SIM"/"simulated";display:inline-block;margin-left:5px;padding:0 4px;border:1px solid;border-radius:4px;font-size:9px;font-weight:600;line-height:13px;letter-spacing:.025em;vertical-align:middle;opacity:.6}`;
