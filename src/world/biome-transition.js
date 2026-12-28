// Time-driven biome sequence. Only moving time counts; stopped time is ignored.
const BIOME_NAMES = ['grassland','desert','snow','forest','mountains'];
const clamp01 = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t=clamp01(value); return t*t*(3-2*t); };

export function createBiomeTransition({ interval=720, duration=90, startIndex=0 }={}) {
  let elapsed=0, current=startIndex, active=false, blend=0, from=current, to=(current+1)%BIOME_NAMES.length;
  return {
    update(dt, speed, enabled=true) {
      if (!enabled) return this.state;
      if (!active) {
        if (Math.abs(speed)>0.75) elapsed+=Math.max(0,dt);
        if (elapsed>=interval) { elapsed-=interval; active=true; from=current; to=(current+1)%BIOME_NAMES.length; blend=0; }
      } else {
        blend=Math.min(1,blend+Math.max(0,dt)/duration);
        if (blend>=1) { current=to; active=false; blend=0; }
      }
      return this.state;
    },
    force() {
      if (!active) { active=true; from=current; to=(current+1)%BIOME_NAMES.length; blend=0; }
      return this.state;
    },
    get state() {
      const displayFrom=active?from:current, displayTo=active?to:current;
      return { current, from:displayFrom, to:displayTo, blend:active?smooth(blend):0, active, elapsed, remaining:Math.max(0,interval-elapsed),
        fromName:BIOME_NAMES[displayFrom], toName:BIOME_NAMES[displayTo], currentName:BIOME_NAMES[current] };
    }
  };
}
