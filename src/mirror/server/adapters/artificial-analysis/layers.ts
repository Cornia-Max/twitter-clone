/* The look of what the page's script puts in front of it: menus, dialogs, the drawer of a phone, tips. */

export const LAYERS = `
[hidden]{display:none!important}
#aa-layer{display:contents}
.aa-topic[aria-current]{color:hsl(var(--foreground))}
.aa-topic[aria-current]>:last-child{opacity:1}
:where(.aa-popover,.aa-dialog){inset:auto;max-width:none;max-height:none;margin:0;color:inherit}
.aa-popover{transition:opacity .15s,scale .15s,display .15s allow-discrete,overlay .15s allow-discrete}
.aa-popover:not(:popover-open){display:none}
.aa-popover:not(:popover-open),.aa-dialog:not([open]){opacity:0;scale:.95}
.aa-popover input::placeholder{color:inherit}
.aa-dialog{position:fixed;transition:opacity .2s,scale .2s,translate .5s cubic-bezier(.32,.72,0,1),display .5s allow-discrete,overlay .5s allow-discrete}
.aa-dialog:not([open]){display:none}
.aa-dialog::backdrop{background:rgb(0 0 0/.8);transition:opacity .3s}
.aa-dialog:not([open])::backdrop{opacity:0}
.aa-search{inset:10vh 0 auto;margin:0 auto}
.aa-window{inset:0;margin:auto}
.aa-tip{position:fixed;z-index:60;pointer-events:none;transition:opacity .15s,scale .15s}
.aa-over{position:fixed;left:0;top:0;z-index:50;width:max-content;pointer-events:none;color:#000}
.aa-popover[style*=width]{display:flex;flex-direction:column}
.aa-popover [role=option][aria-selected=true]{background:hsl(var(--muted))}
.aa-range{position:relative;height:24px;--line:hsl(var(--neutral-600));--rest:hsl(var(--neutral-100))}
.aa-range::before{content:"";position:absolute;left:8px;right:8px;top:11px;height:2px;background:linear-gradient(90deg,var(--rest) calc(100%*var(--from)),var(--line) 0 calc(100%*var(--to)),var(--rest) 0)}
.aa-range>input{position:absolute;inset:0;width:100%;height:100%;margin:0;appearance:none;background:none;outline:none;pointer-events:none}
.aa-range>input::-webkit-slider-thumb{appearance:none;box-sizing:border-box;width:16px;height:16px;border:1px solid hsl(var(--neutral-700));border-radius:50%;background:#fff;box-shadow:0 1px 2px rgb(0 0 0/.05);pointer-events:auto;cursor:pointer;transition:box-shadow .15s}
.aa-range>input::-moz-range-thumb{box-sizing:border-box;width:16px;height:16px;border:1px solid hsl(var(--neutral-700));border-radius:50%;background:#fff;pointer-events:auto;cursor:pointer}
.aa-range>input:is(:hover,:focus-visible)::-webkit-slider-thumb{box-shadow:0 0 0 4px hsl(var(--neutral-700)/.25)}
.aa-search [aria-selected=true]{background:hsl(var(--muted))}
.aa-drawer:not([open]){opacity:1;scale:none;translate:0 100%}
@starting-style{
.aa-tip{opacity:0;scale:.95}
.aa-popover:popover-open,.aa-dialog[open]{opacity:0;scale:.95}
.aa-drawer[open]{opacity:1;scale:none;translate:0 100%}
.aa-dialog[open]::backdrop{opacity:0}
}
@media (prefers-reduced-motion:reduce){
.aa-popover,.aa-dialog,.aa-dialog::backdrop{transition:none}
}
`;
