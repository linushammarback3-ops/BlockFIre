globalThis.document={createElement:()=>({getContext:()=>new Proxy({}, {get:()=>()=>({addColorStop(){}})}),width:0,height:0})};
const { BUILDERS, WeaponRig } = await import('./public/js/weapons.js');
const { WEAPONS, getStats } = await import('./shared/weapons.js');
let calls = { eject: 0, drop: 0, light: 0 };
const fx = { flashLight(){calls.light++}, ejectShell(o,t){calls.eject++; calls.last=t}, dropMag(){calls.drop++} };
if (Object.keys(WEAPONS).length !== 24) throw new Error('expected 24 weapons');
for (const id of Object.keys(WEAPONS)) {
  if (!BUILDERS[id]) throw new Error('missing builder '+id);
  const r = new WeaponRig(id, fx);
  if (!r.muzzle || !r.eject || !r.trim.length) throw new Error('rig incomplete '+id);
  if (['raygun','wunderwaffe','thompson','galil','ppsh','hk21'].includes(id)) { const mz = Math.hypot(r.muzzle.position.x, r.muzzle.position.y, r.muzzle.position.z); if (!(mz < 1.43)) throw new Error('muzzle too far from the grip '+id+' '+mz); }
  { // Phase 9D: Pack-a-Punch finish = static material swap on this rig only (shared MAT untouched), reversible, trim magenta, no lights
    const before = []; r.group.traverse((o) => { if (o.material) before.push([o, o.material]); });
    const L0 = calls.light; r.setRarityColor('#eab308'); r.setPap(true);
    const swapped = before.filter(([o, m]) => o.material !== m).length;
    if (!swapped) throw new Error('setPap changed no surfaces '+id);
    if (r.trim[0].color.hex !== '#ff3df7' && r.trim[0].color !== '#ff3df7') throw new Error('pap trim not magenta '+id);
    r.setPap(true); r.setPap(false);
    if (before.some(([o, m]) => o.material !== m)) throw new Error('setPap(false) did not restore '+id);
    if (calls.light !== L0) throw new Error('setPap must not add lights '+id);
  }
  r.setRarityColor('#eab308'); r.draw(0.3);
  for (let i=0;i<30;i++) r.update(0.016);
  calls.eject = 0; r.fire(); for (let i=0;i<40;i++) r.update(0.016);
  r.reload(getStats(id).reload); for (let i=0;i<300;i++) r.update(0.016);
  console.log(id.padEnd(8),'ok  mag:',!!r.mag,'pump:',!!r.pump,'slide:',!!r.slide,'ejects after 1 shot:',calls.eject,calls.last||'','reload done:',r.reloadT<0);
}
