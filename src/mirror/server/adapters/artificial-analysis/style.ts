/* The look of what the adapter draws. Measured on the real charts; the numbers come from bars.ts and points.ts. */

export const STYLE = `
.aa-bars{--name:34px;position:relative;isolation:isolate;box-sizing:border-box;display:flex;height:100%;min-width:max-content;padding:var(--room) 0 115px var(--left);font-size:11px;line-height:1;color:#000}
.aa-bars>svg{position:absolute;z-index:-1;left:var(--left);top:var(--room);width:calc(100% - var(--left));height:calc(100% - 115px - var(--room));overflow:visible;stroke:#ccc;stroke-dasharray:2 4;pointer-events:none}
.aa-bar{position:relative;flex:1 0 auto;width:max(calc(var(--least) - var(--left)/var(--count)),1px);order:calc(var(--value)*var(--rank));--ink:white}
.aa-bar>b{position:absolute;bottom:0;left:12.5%;width:75%;width:round(down,75%,1px);height:calc(max(var(--value),0)/var(--top)*100%);border-radius:4px 4px 0 0;background:var(--tone,var(--color));font-weight:400}
.aa-bar[style*="--checkered"]>b,.aa-bar i[style*="--checkered"]{background:repeating-conic-gradient(var(--tone,var(--color)) 0 25%,var(--tone-2,var(--checkered)) 0 50%) 0 0/12px 12px}
.aa-bar i[style*="--crosshatch"]{background:repeating-linear-gradient(45deg,var(--crosshatch) 0 1.2px,transparent 0 7px),repeating-linear-gradient(-45deg,var(--crosshatch) 0 1.2px,transparent 0 7px),var(--color)}
.aa-bar>b>span{position:absolute;left:50%;bottom:100%;margin-bottom:2.2px;transform:translateX(-50%);white-space:nowrap}
.aa-bars[data-inside] b{color:var(--ink)}
.aa-bars[data-inside]>.aa-bar>b>span{bottom:50%;margin:0;transform:translate(-50%,50%)}
.aa-bar>img{position:absolute;left:calc(50% - 8px);top:calc(100% + 8px);width:16px;height:16px;max-width:none;object-fit:contain}
.aa-bar>img:has(+img){left:calc(50% - 17px)}
.aa-bar>img+img{left:calc(50% + 1px)}
.aa-bar>a,.aa-bar>em{position:absolute;right:50%;top:calc(100% + var(--name));width:max-content;max-width:80px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;text-align:right;text-wrap:balance;word-break:break-word;font-style:normal;transform:translateY(-50%) rotate(-60deg);transform-origin:100% 50%}
.aa-bar:hover:not(:has(>:is(a,em,img):hover)){background:rgb(204 204 204/.3)}
.aa-bar:has(>a[href])>b{cursor:pointer}
.aa-bar>a:hover{text-decoration:underline;text-decoration-color:#404040}
.aa-bars[data-size=card]{min-width:240px;--fade:25%}
.aa-bars[data-size=cell]{--fade-text:.4}
.aa-bars[data-size=cell]>.aa-bar>b{left:20%;width:60%;width:round(down,60%,1px);border-radius:3px 3px 0 0}
@media (min-width:768px){
.aa-bars[data-size=cell]{--name:30px;font-size:8px}
.aa-bars[data-size=cell]>.aa-bar>b>span{margin-bottom:2.7px}
.aa-bars[data-size=cell]>.aa-bar>img{left:calc(50% - 6px);width:12px;height:12px}
.aa-bars[data-size=cell]>.aa-bar>:is(a,em){font-size:9px;-webkit-line-clamp:2}
}
.aa-bars:is([data-kind=stacked],[data-kind=share])>.aa-bar>b{display:flex;flex-direction:column-reverse;border-radius:0;background:none}
.aa-bars[data-kind=stacked]>.aa-bar>b>span{margin-bottom:2.5px}
.aa-bar i{flex:calc(var(--value)*10000) 0 0;min-height:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;overflow:hidden;background:var(--tone,var(--color));color:var(--ink);font-style:normal}
.aa-bar i::before{content:"";height:100%}
.aa-bar i[data-low]{font-size:0}
.aa-bars>.aa-bar[data-sum]>b{background:var(--tone,var(--color))}
.aa-bar[data-sum] i{visibility:hidden}
.aa-bars[data-colors=agent]>.aa-bar>b{--color:var(--other);--checkered:var(--other-2);--ink:var(--other-ink,white)}
.aa-bars[data-kind=share]>.aa-bar>b{height:100%}
.aa-bar i[data-look=pale]{opacity:.05}
.aa-bar i[data-look=hatched]{background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--color) 15%,white) 0 4.5px,transparent 0 9px);color:#000}
.aa-bars[data-kind=grouped]{--fade-text:.4}
.aa-bars[data-kind=grouped]>.aa-bar{display:flex;align-items:flex-end;gap:2px}
.aa-bars[data-kind=grouped]>.aa-bar>b{position:relative;left:10%;flex:none;width:calc((80% - (var(--parts) - 1)*2px)/var(--parts));width:round(down,calc((80% - (var(--parts) - 1)*2px)/var(--parts)),1px);border-radius:2px 2px 0 0}
.aa-bars[data-kind=grouped]>.aa-bar>b>span{left:0;margin-bottom:4.7px;font-size:10px;line-height:0;transform:rotate(-60deg);transform-origin:0 50%}
.aa-bar[data-faded]:not([data-lit]) :is(b,i),.aa-bar[data-dim] :is(b,i),.aa-bar :is(b,i)[data-dim]{--tone:color-mix(in srgb,var(--color) var(--fade,40%),transparent);--tone-2:color-mix(in srgb,var(--checkered,var(--crosshatch)) var(--fade,40%),transparent);color:rgb(0 0 0/var(--fade-text,.25))}
.aa-points{position:relative;height:100%;min-width:320px;font-size:11px;line-height:1;color:#666}
.aa-points :is(.aa-point,.aa-ticks span){--across:calc((var(--x) - var(--x0))/(var(--x1) - var(--x0)));--up:calc((var(--y) - var(--y0))/(var(--y1) - var(--y0)))}
.aa-points[data-log*=x] :is(.aa-point,.aa-ticks span){--across:calc((log(var(--x)) - log(var(--x0)))/(log(var(--x1)) - log(var(--x0))))}
.aa-points[data-log*=y] :is(.aa-point,.aa-ticks span){--up:calc((log(var(--y)) - log(var(--y0)))/(log(var(--y1)) - log(var(--y0))))}
.aa-plot,.aa-ticks{position:absolute;inset:5px 5px 53px 65px}
.aa-plot>svg{position:absolute;width:100%;height:100%;overflow:visible;fill:none;stroke:rgb(0 0 0/.55);stroke-width:2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.aa-plot>svg path{vector-effect:non-scaling-stroke}
.aa-plot{background:linear-gradient(rgb(144 238 144/.25) 0 0) 0 0/50% 50% no-repeat,linear-gradient(rgb(235 235 235/.25) 0 0) 100% 100%/50% 50% no-repeat}
[data-best=top-right]>.aa-plot{background-position:100% 0,0 100%}
[data-best=bottom-left]>.aa-plot{background-position:0 100%,100% 0}
[data-best=bottom-right]>.aa-plot{background-position:100% 100%,0 0}
.aa-ticks[data-axis=x] span{position:absolute;top:100%;left:calc(var(--across)*100%);padding-top:11px;transform:translateX(-50%);white-space:nowrap}
.aa-ticks[data-axis=y] span{position:absolute;right:100%;bottom:calc(var(--up)*100%);padding-right:10px;transform:translateY(50%);white-space:nowrap}
.aa-ticks span::before{content:"";position:absolute;background:#666}
.aa-ticks[data-axis=x] span::before{left:50%;top:0;width:1px;height:4px;margin-left:-.5px}
.aa-ticks[data-axis=y] span::before{right:0;top:50%;width:4px;height:1px;margin-top:-.5px}
.aa-ticks span[hidden]{display:none}
.aa-points>p{position:absolute;margin:0;color:#000;font-size:13px;line-height:1;white-space:nowrap}
.aa-points>p[data-axis=x]{left:calc(50% + 30px);bottom:5px;transform:translateX(-50%)}
.aa-points>p[data-axis=y]{left:10px;top:calc(50% - 24px);transform:translate(-50%,-50%) rotate(-90deg)}
.aa-point{position:absolute;left:calc(var(--across)*100%);bottom:calc(var(--up)*100%);width:0;height:0}
.aa-point>i{position:absolute;left:-6px;top:-6px;width:12px;height:12px;border-radius:50%;background:var(--color)}
.aa-point>span{position:absolute;left:var(--dx,8px);top:var(--dy,-5.5px);font-size:11px;line-height:11px;white-space:nowrap;color:rgb(0 0 0/.75);-webkit-text-stroke:3px #fff;paint-order:stroke fill;pointer-events:none;z-index:1}
.aa-point>i::after{content:"";position:absolute;left:6px;top:6px;width:var(--line,0);height:1px;margin-top:-.5px;background:rgb(0 0 0/.2);transform:rotate(var(--turn,0deg)) translateX(6px);transform-origin:0 50%}
.aa-point:is([data-dim],[data-faded]:not([data-lit])){opacity:.25}
.aa-point:hover{z-index:2}
.aa-point:hover>span{color:#000}

.aa-ranks{--side:214px;position:relative;isolation:isolate;display:grid;min-width:880px;font-size:11px;line-height:1.15;color:#222}
.aa-ranks svg{position:absolute;left:var(--side);top:0;width:calc(100% - 2*var(--side));height:100%;overflow:visible;fill:none;stroke:#ccc;stroke-dasharray:2 4;pointer-events:none}
.aa-ranks path{vector-effect:non-scaling-stroke}
.aa-rank{grid-area:1/1}
.aa-rank[data-leading]{z-index:1}
.aa-rank[data-on]{z-index:2}
.aa-rank>svg{stroke:var(--color);stroke-dasharray:none}
.aa-rank>b,.aa-column{position:absolute;left:calc(var(--side) + var(--column)*(100% - 2*var(--side)))}
.aa-rank>b{top:calc(56px + (var(--rank) - .5)*32px);width:4px;height:4px;margin:-2px;border-radius:50%;background:var(--color);color:#fff;font-size:0;font-weight:600;line-height:18px;text-align:center}
.aa-rank[data-leading]>svg,.aa-rank[data-on]>svg{stroke-width:2.5}
.aa-rank[data-leading]>b,.aa-rank[data-on]>b{width:18px;height:18px;margin:-9px;font-size:10px;box-shadow:0 0 0 .75px #fff,inset 0 0 0 .75px #fff}
.aa-column{top:20px;display:flex;align-items:center;justify-content:center;width:calc((100% - 2*var(--side))/var(--steps));height:36px;padding:0 4px;transform:translateX(-50%);font-size:13px;font-weight:500;text-align:center}
.aa-rank>a{position:absolute;top:calc(56px + (var(--rank) - 1)*32px);display:flex;align-items:center;gap:6px;width:calc(var(--side) - 24px);height:32px;color:#737373}
.aa-rank>a[data-side=left]{left:0;flex-direction:row-reverse;padding-right:8px;text-align:right}
.aa-rank>a[data-side=right]{right:0;padding-left:8px}
.aa-rank>a>img{flex:none;width:14px;height:14px;object-fit:contain}
.aa-ranks a>span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;word-break:break-word}
.aa-ranks a:hover>span{text-decoration:underline}
.aa-rank[data-leading]>a,.aa-rank[data-on]>a{color:#222;font-weight:600}
.aa-ranks:has(>[data-on])>.aa-rank:not([data-on]){opacity:.1}
.aa-radar{position:relative;height:100%;container-type:size;font-size:13px;line-height:1;color:hsl(var(--neutral-500))}
.aa-radar>svg{position:absolute;left:50%;top:50%;height:81.081%;aspect-ratio:1;transform:translate(-50%,-50%);overflow:visible;fill:none;stroke:#e5e5e5}
.aa-radar path{vector-effect:non-scaling-stroke}
.aa-outline{fill:var(--color);fill-opacity:.08;stroke:var(--color);stroke-width:1.5;stroke-opacity:.8;transition:opacity .15s}
.aa-dots{stroke-width:4;stroke-linecap:round;stroke-opacity:1}
.aa-outline:is([data-dim],[data-faded]:not([data-lit])){opacity:.15}
.aa-radar>small{position:absolute;left:calc(50% + 6px);bottom:calc(50% + var(--ring)*.40541cqh + 2px);font-size:10px;color:#a3a3a3}
.aa-radar>a{position:absolute;left:calc(50% + var(--x)*(40.541cqh + 18px));top:calc(50% + var(--y)*(40.541cqh + 18px));--shift-x:-50%;--shift-y:-50%;transform:translate(var(--shift-x),var(--shift-y));white-space:nowrap}
.aa-radar>a:hover{color:#000}
.aa-radar>[data-x=end]{--shift-x:0%}
.aa-radar>[data-x=start]{--shift-x:-100%}
.aa-radar>[data-y=end]{--shift-y:0%}
.aa-radar>[data-y=start]{--shift-y:-85%}
.aa-axes{display:none;width:100%;max-width:480px;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:12px;line-height:16px;color:hsl(var(--neutral-500));counter-reset:axis}
.aa-axes>li{counter-increment:axis}
.aa-axes>li::before{content:counter(axis) ". "}
[data-aa-entry]{grid-column:1/-1}
.grid>[data-aa-entry]{display:grid;grid-template-columns:subgrid}
.aa-sim::after,.aa-bar[data-aa-sim]::after,.aa-point:is([data-mw],[data-aa-sim])>span::after,.aa-rank[data-aa-sim]>a::after,tr[data-aa-sim] [data-part]:not(:has(~[data-part]))::after,[data-aa-sim] [data-part=news]::after,[data-aa-articles]>[data-aa-sim] p::after{content:"SIM"/"simulated";display:inline-block;margin:-3px 0 -3px 5px;padding:0 4px;border:1px solid;border-radius:4px;font-size:9px;font-weight:600;line-height:13px;letter-spacing:.025em;vertical-align:middle;white-space:nowrap;opacity:.6}
.aa-bar[data-aa-sim]::after{position:absolute;right:calc(50% - 3px);top:calc(100% + var(--name) - 3px);margin:0;padding:0 2px;border-width:.75px;border-radius:3px;font-size:7px;line-height:10px;letter-spacing:0;transform:translateY(-50%) rotate(-60deg);transform-origin:100% 50%}
.aa-rank[data-aa-sim]>a::after{margin:0}
.aa-bar[data-aa-sim]>:is(a,em){right:calc(50% - 3px);max-width:66px;transform:translateY(-50%) rotate(-60deg) translateX(-20px)}
@media (max-width:767px){
.aa-bars{--name:32px}
.aa-bars[data-size=cell]{--least:36px!important;--room:24px!important;--left:20px!important}
.aa-bar>img{left:calc(50% - 7px);width:14px;height:14px}
.aa-bar>img:has(+img){left:calc(50% - 15px)}
.aa-bar>:is(a,em){font-size:10px;-webkit-line-clamp:2}
.aa-bars[data-size=card]>.aa-bar:not([data-aa-sim])>:is(a,em){font-size:11px}
.aa-ranks{--side:154px}
.aa-radar>a{counter-increment:axis}
.aa-radar>a>span{display:none}
.aa-radar>a::after{content:counter(axis)}
.aa-axes{display:grid}
}
`;
