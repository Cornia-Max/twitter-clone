import { clock } from './clock';

/**
 * For JavaScript of this world that runs in a worker or a frame of its own: after a skip its `Date` has to say the same
 * day as the phone around it. Goes in front of the code. Empty while this world and the real one agree.
 */
export function sandboxDate(): string {
  const ahead = Math.round(clock.ahead());
  if (Math.abs(ahead) < 1000) return '';
  return `(()=>{const R=Date,now=()=>R.now()+${ahead};const D=new Proxy(R,{construct:(T,a,N)=>a.length?Reflect.construct(T,a,N===D?T:N):new T(now()),apply:()=>new R(now()).toString(),get:(T,k)=>k==='now'?now:Reflect.get(T,k)});R.prototype.constructor=D;globalThis.Date=D})();`;
}
