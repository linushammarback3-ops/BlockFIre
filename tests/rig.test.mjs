globalThis.document={createElement:()=>({getContext:()=>new Proxy({}, {get:()=>()=>({addColorStop(){}})}),width:0,height:0})};
const { BUILDERS, WeaponRig } = await import('./public/js/weapons.js');
const { WEAPONS, getStats } = await import('./shared/weapons.js');
let calls = { eject: 0, drop: 0, light: 0 };
const fx = { flashLight(){calls.light++}, ejectShell(o,t){calls.eject++; calls.last=t}, dropMag(){calls.drop++} };
for (const id of Object.keys(WEAPONS)) {
  if (!BUILDERS[id]) throw new Error('missing builder '+id);
  const r = new WeaponRig(id, fx);
  if (!r.muzzle || !r.eject || !r.trim.length) throw new Error('rig incomplete '+id);
  r.setRarityColor('#eab308'); r.draw(0.3);
  for (let i=0;i<30;i++) r.update(0.016);
  calls.eject = 0; r.fire(); for (let i=0;i<40;i++) r.update(0.016);
  r.reload(getStats(id).reload); for (let i=0;i<300;i++) r.update(0.016);
  console.log(id.padEnd(8),'ok  mag:',!!r.mag,'pump:',!!r.pump,'slide:',!!r.slide,'ejects after 1 shot:',calls.eject,calls.last||'','reload done:',r.reloadT<0);
}
