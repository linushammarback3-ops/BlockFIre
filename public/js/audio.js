// Tiny procedural WebAudio sound kit (no asset files). Call SFX.init() from a user gesture.
let ctx = null, master = null, noiseBuf = null;

function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function noise(vol, dur, freq, q = 1, type = 'bandpass', decay = 0.15) {
  if (!ctx) return;
  const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur * (0.3 + decay));
  src.connect(f); f.connect(g); g.connect(master); src.start(t, Math.random() * 0.5, dur);
}
function tone(vol, f0, f1, dur, type = 'sine') {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur);
}

export const SFX = {
  init,
  // vol 0..1 (distance attenuation done by caller)
  shot(id, vol = 1) {
    if (id === 'pistol') { noise(0.7 * vol, 0.14, 2400, 0.7); tone(0.5 * vol, 190, 60, 0.12, 'triangle'); }
    else if (id === 'ar') { noise(0.8 * vol, 0.12, 1700, 0.6); tone(0.6 * vol, 140, 45, 0.1, 'sawtooth'); }
    else if (id === 'smg') { noise(0.55 * vol, 0.07, 2200, 0.7); tone(0.4 * vol, 170, 55, 0.07, 'square'); }           // short, snappy
    else if (id === 'heavy_ar') { noise(0.9 * vol, 0.2, 1100, 0.6); tone(0.8 * vol, 120, 38, 0.18, 'sawtooth'); tone(0.45 * vol, 70, 30, 0.22, 'triangle'); }   // deep, punchy
    else if (id === 'flintlock') { noise(1.0 * vol, 0.55, 700, 0.4, 'lowpass', 0.6); noise(0.7 * vol, 0.09, 3200, 0.8); tone(1.0 * vol, 90, 22, 0.5, 'triangle'); tone(0.6 * vol, 160, 35, 0.3, 'sawtooth'); }   // cannon-like crack + boom
    else if (id === 'railgun') { tone(0.55 * vol, 2600, 380, 0.16, 'sawtooth'); tone(0.35 * vol, 1400, 3200, 0.1, 'square'); noise(0.45 * vol, 0.12, 5000, 1.2, 'highpass'); tone(0.95 * vol, 85, 26, 0.35, 'sine'); }   // electric discharge + bass thump
    else if (id === 'sniper') { noise(1.0 * vol, 0.4, 1300, 0.5); tone(0.9 * vol, 200, 28, 0.42, 'sawtooth'); tone(0.5 * vol, 90, 30, 0.5, 'triangle'); }   // loud crack + boom
    else if (id === 'burst_ar') { noise(0.75 * vol, 0.1, 2800, 0.9); tone(0.5 * vol, 200, 65, 0.09, 'sawtooth'); noise(0.3 * vol, 0.04, 5200, 1.2, 'highpass'); }   // crisp, tight crack
    else if (id === 'auto_shotgun') { noise(0.9 * vol, 0.2, 1000, 0.5, 'lowpass', 0.4); noise(0.5 * vol, 0.06, 2600, 0.8); tone(0.7 * vol, 130, 40, 0.16, 'square'); }   // snappy, boxy blast
    else if (id === 'double_barrel') { noise(1.0 * vol, 0.45, 650, 0.4, 'lowpass', 0.6); noise(0.8 * vol, 0.1, 2000, 0.7); tone(1.0 * vol, 95, 24, 0.4, 'triangle'); tone(0.55 * vol, 60, 22, 0.45, 'sine'); }   // huge two-barrel boom
    else if (id === 'lmg') { noise(0.85 * vol, 0.14, 1400, 0.6); tone(0.7 * vol, 100, 38, 0.13, 'sawtooth'); tone(0.4 * vol, 60, 30, 0.16, 'triangle'); }   // thumping belt-fed chug
    else if (id === 'revolver') { noise(1.0 * vol, 0.3, 1500, 0.6); noise(0.5 * vol, 0.05, 3600, 1.0, 'highpass'); tone(0.9 * vol, 150, 30, 0.3, 'triangle'); tone(0.4 * vol, 80, 26, 0.34, 'sine'); }   // sharp crack + rolling boom
    else if (id === 'drum_gun') { noise(0.6 * vol, 0.08, 2000, 0.7); tone(0.5 * vol, 155, 50, 0.08, 'sawtooth'); tone(0.25 * vol, 320, 120, 0.05, 'square'); }   // mid-pitched rattle
    else if (id === 'dmr') { noise(0.9 * vol, 0.22, 1900, 0.6); noise(0.4 * vol, 0.08, 4200, 1.0, 'highpass'); tone(0.75 * vol, 230, 35, 0.24, 'sawtooth'); }   // firm marksman report
    else if (id === 'shock_cannon') { tone(0.6 * vol, 500, 70, 0.3, 'sawtooth'); tone(0.3 * vol, 1800, 300, 0.14, 'square'); noise(0.7 * vol, 0.2, 300, 0.7, 'lowpass', 0.4); tone(0.5 * vol, 160, 24, 0.4, 'sine'); }   // descending energy whump
    else if (id === 'minigun') { noise(0.7 * vol, 0.06, 1500, 0.6); tone(0.55 * vol, 95, 40, 0.05, 'sawtooth'); tone(0.25 * vol, 60, 32, 0.06, 'square'); }   // short thud: fires ~22x/s so it reads as a continuous roar
    else if (id === 'rpg') { noise(1.0 * vol, 0.5, 700, 0.4, 'lowpass', 0.6); noise(0.6 * vol, 0.4, 2600, 0.5, 'highpass', 0.5); tone(0.9 * vol, 120, 30, 0.35, 'sawtooth'); tone(0.7 * vol, 70, 24, 0.5, 'triangle'); }   // back-blast whoomp + rocket hiss
    else if (id === 'raygun') { tone(0.55 * vol, 1800, 220, 0.22, 'sawtooth'); tone(0.35 * vol, 700, 1500, 0.12, 'square'); noise(0.35 * vol, 0.1, 4200, 1.2, 'highpass'); tone(0.45 * vol, 120, 40, 0.2, 'sine'); }   // retro "pew": falling zap + sub thump
    else if (id === 'wunderwaffe') { noise(0.9 * vol, 0.35, 5200, 0.8, 'highpass', 0.5); tone(0.7 * vol, 3000, 120, 0.3, 'sawtooth'); tone(0.5 * vol, 60, 24, 0.45, 'sine'); tone(0.3 * vol, 220, 880, 0.18, 'square'); }   // lightning crackle + thunder
    else if (id === 'thompson') { noise(0.65 * vol, 0.09, 1800, 0.7); tone(0.5 * vol, 150, 48, 0.09, 'sawtooth'); tone(0.2 * vol, 300, 110, 0.05, 'square'); }   // chunky chatter
    else if (id === 'galil') { noise(0.8 * vol, 0.11, 1900, 0.65); tone(0.6 * vol, 150, 46, 0.1, 'sawtooth'); noise(0.25 * vol, 0.04, 4800, 1.1, 'highpass'); }   // sharp battle-rifle crack
    else if (id === 'ppsh') { noise(0.5 * vol, 0.05, 2400, 0.8); tone(0.35 * vol, 210, 70, 0.05, 'square'); }   // very short, fast tick (fires ~20x/s)
    else if (id === 'hk21') { noise(0.85 * vol, 0.14, 1300, 0.6); tone(0.75 * vol, 105, 38, 0.14, 'sawtooth'); tone(0.4 * vol, 62, 30, 0.17, 'triangle'); noise(0.3 * vol, 0.05, 3400, 1.0, 'highpass'); }   // heavier belt-fed chug
    else { noise(1.0 * vol, 0.32, 900, 0.5, 'lowpass', 0.5); tone(0.9 * vol, 110, 30, 0.28, 'triangle'); }
  },
  // Frag grenade: spoon ping + a dull whoosh.
  throw() { tone(0.2, 1800, 2400, 0.04, 'square'); noise(0.35, 0.18, 900, 1.2); },
  // Explosion: deep lowpass noise boom + a sub-bass sine drop. vol 0..1 (distance attenuation done by caller).
  explode(vol = 1) { noise(1.0 * vol, 0.9, 380, 0.4, 'lowpass', 0.9); noise(0.6 * vol, 0.25, 2200, 0.6); tone(1.0 * vol, 90, 24, 0.8, 'sine'); tone(0.5 * vol, 55, 20, 1.0, 'sine'); },
  pump(vol = 1) { noise(0.4 * vol, 0.07, 1200, 3); setTimeout(() => noise(0.45 * vol, 0.08, 800, 3), 130); },
  bolt(vol = 1) { noise(0.35 * vol, 0.05, 1800, 4); setTimeout(() => noise(0.4 * vol, 0.06, 1000, 4), 160); },   // sniper bolt cycle
  scope() { noise(0.18, 0.04, 3500, 5); },                                                                      // scope in/out tick
  reload(vol = 1) { noise(0.35 * vol, 0.05, 3000, 4); setTimeout(() => noise(0.4 * vol, 0.07, 1500, 4), 700); setTimeout(() => noise(0.5 * vol, 0.06, 2500, 5), 1250); },
  empty() { noise(0.4, 0.04, 4000, 6); },
  crate() { noise(0.5, 0.25, 900, 2); tone(0.25, 300, 900, 0.3, 'triangle'); setTimeout(() => tone(0.2, 700, 1400, 0.25, 'sine'), 120); },
  pickup() { tone(0.25, 520, 780, 0.09, 'square'); setTimeout(() => tone(0.22, 780, 1040, 0.12, 'square'), 80); },
  drop() { noise(0.3, 0.08, 1200, 2); },
  // Purchase: mechanical clunk, then a two-note register "cha-ching". vol 0..1 (distance attenuation done by caller).
  buy(vol = 1) {
    noise(0.6 * vol, 0.12, 500, 1.2, 'lowpass'); tone(0.5 * vol, 140, 55, 0.14, 'square');
    setTimeout(() => { noise(0.25 * vol, 0.05, 4200, 3); tone(0.22 * vol, 1319, 1330, 0.12, 'triangle'); }, 110);
    setTimeout(() => tone(0.24 * vol, 1760, 1775, 0.32, 'triangle'), 200);
  },
  // Pack-a-Punch: machine clunk + rising magenta chime (a bright major arpeggio with a shimmer on top). vol 0..1 (distance attenuation done by caller).
  pap(vol = 1) {
    noise(0.55 * vol, 0.16, 420, 1.2, 'lowpass'); tone(0.5 * vol, 110, 45, 0.2, 'square');
    [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(0.2 * vol, f, f * 1.006, 0.3, 'triangle'), 160 + i * 90));
    setTimeout(() => { tone(0.14 * vol, 2093, 2110, 0.5, 'sine'); noise(0.18 * vol, 0.2, 6000, 2, 'highpass'); }, 640);
  },
  // Wunderwaffe chain arc zap, played once per arc volley by the client (vol 0..1).
  zap(vol = 1) { noise(0.5 * vol, 0.12, 5200, 1.0, 'highpass'); tone(0.3 * vol, 2400, 400, 0.12, 'sawtooth'); },
  draw(vol = 1) { noise(0.3 * vol, 0.06, 2000, 3); },
  hit(head) { tone(head ? 0.45 : 0.3, head ? 1500 : 1000, head ? 1100 : 800, 0.07, 'square'); },
  kill() { tone(0.4, 700, 1400, 0.12, 'square'); setTimeout(() => tone(0.4, 1000, 1800, 0.15, 'square'), 90); },
  knock() { noise(0.5, 0.18, 500, 0.8, 'lowpass'); tone(0.5, 150, 40, 0.2, 'triangle'); },                       // railgun / flintlock impulse shove
  hurt() { noise(0.5, 0.15, 300, 0.8, 'lowpass'); tone(0.3, 120, 60, 0.15, 'sine'); },
  impact(vol = 1) { noise(0.25 * vol, 0.05, 3500, 2); },
  // Subtle chime when an Epic / Legendary weapon spawns nearby. vol 0..1 (distance attenuation done by caller). Kept quiet on purpose.
  rare(tier, vol = 1) {
    const v = 0.11 * vol;
    if (tier === 'legendary') { [784, 1047, 1319, 1568].forEach((f, i) => setTimeout(() => tone(v, f, f * 1.005, 0.32, 'sine'), i * 85)); }
    else { [659, 988].forEach((f, i) => setTimeout(() => tone(v * 0.9, f, f * 1.004, 0.26, 'sine'), i * 100)); }
  },
  // Kill-streak banner sting (own banners only).
  streak(tier) {
    const n = { double: [520, 780], triple: [520, 780, 1040], rampage: [440, 660, 880, 1320], unstoppable: [330, 495, 660, 990, 1320] }[tier] || [600];
    n.forEach((f, i) => setTimeout(() => tone(0.2, f, f * 1.02, 0.18, 'square'), i * 70));
  },
  roundEnd() { [660, 550, 440].forEach((f, i) => setTimeout(() => tone(0.25, f, f * 0.98, 0.35, 'triangle'), i * 160)); },
  roundStart() { [440, 660, 880].forEach((f, i) => setTimeout(() => tone(0.22, f, f * 1.01, 0.2, 'square'), i * 110)); },
};
