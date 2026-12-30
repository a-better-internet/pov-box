// Unit tests for the pure section of index.html. Run: node tests/unit.test.js
const assert = require('assert');
const loadPure = require('./load-pure');
const POV = loadPure();
let n = 0, failed = 0;
const test = (name, fn) => { n++; try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); } };
const near = (a, b, eps, msg) => assert(Math.abs(a - b) <= eps, (msg || '') + ' ' + a + ' vs ' + b);
const { P } = { P: (x, y, s) => ({ x, y, shape: s || 'linear' }) };

test('AC-6 evalCurve endpoints, linear, smooth, single point', () => {
  const c = [P(0, 0), P(0.5, 1, 'smooth'), P(1, 0)];
  assert.strictEqual(POV.evalCurve(c, -1), 0); assert.strictEqual(POV.evalCurve(c, 2), 0);
  near(POV.evalCurve(c, 0.25), 0.5, 1e-9, 'linear mid');
  near(POV.evalCurve(c, 0.75), 0.5, 1e-9, 'smooth mid');
  near(POV.evalCurve(c, 0.6), 1 - (0.2 * 0.2 * (3 - 0.4)), 1e-9, 'smoothstep');
  assert.strictEqual(POV.evalCurve([P(0.3, 0.7)], 0.9), 0.7);
  assert.strictEqual(POV.evalCurve([], 0.5), 0);
  const sorted = POV.sortCurve([P(1, 1), P(0, 0)]); near(POV.evalCurve(sorted, 0.5), 0.5, 1e-9);
});
test('AC-11 timecode: 29.97 DF reference frames', () => {
  assert.strictEqual(POV.framesToTC(1800, '29.97', true), '00:01:00;02');
  assert.strictEqual(POV.framesToTC(17982, '29.97', true), '00:10:00;00');
  assert.strictEqual(POV.framesToTC(1799, '29.97', true), '00:00:59;29');
  assert.strictEqual(POV.framesToTC(25 * 3600, '25', false), '01:00:00:00');
  assert.strictEqual(POV.framesToTC(24, '23.976', false), '00:00:01:00');
});
test('AC-11 timecode round trip 0..1e6 for all rates', () => {
  for (const [f, df] of [['23.976', false], ['24', false], ['25', false], ['29.97', true], ['29.97', false], ['30', false]])
    for (let i = 0; i <= 1e6; i += (i < 40000 ? 1 : 997)) { const tc = POV.framesToTC(i, f, df); const back = POV.tcToFrames(tc, f, df); if (back !== i) throw new Error(f + (df ? 'DF' : '') + ' ' + i + ' -> ' + tc + ' -> ' + back); }
});
test('neutral state is transparent', () => {
  const t = POV.NEUTRAL_TRACKS, TI = POV.TI;
  for (const s of POV.STEMS) { near(t[TI[s + '.gain']], 1, 1e-12); near(t[TI[s + '.lp']], 20000, 1e-6); near(t[TI[s + '.hp']], 20, 1e-6); assert.strictEqual(t[TI[s + '.ratio']], 1); }
  assert.strictEqual(t[TI['ring.level']], 0); assert.strictEqual(t[TI['sp.room']], 0); near(t[TI['sp.dry']], 1, 1e-12);
});
test('ingredient map: ring only above 0.4 for concussion', () => {
  const st = POV.BUILTIN_STATES.find(s => s.id === 'concussion');
  const a = POV.deriveTracks(st, 0.39, 0), b = POV.deriveTracks(st, 0.8, 0);
  assert.strictEqual(a[POV.TI['ring.level']], 0); assert(b[POV.TI['ring.level']] > 0);
  assert(a[POV.TI['mx.lp']] < 20000, 'muffle starts at once');
});
const demoProject = () => ({ seed: 1234, blocks: POV.demoBlocks(1234), states: POV.cloneJSON(POV.BUILTIN_STATES) });
test('AC-8 automation is on the 5 ms grid and deterministic', () => {
  const a = POV.buildAutomation(demoProject(), 120), b = POV.buildAutomation(demoProject(), 120);
  assert.strictEqual(a.M, 24001);
  for (let i = 0; i < POV.NT; i++) for (let k = 0; k < a.M; k += 13) if (a.tracks[i][k] !== b.tracks[i][k]) throw new Error('nondeterministic ' + POV.TRACK_DEFS[i].key);
  near(POV.trackAt(a.tracks[0], 20.0025), (a.tracks[0][4000] + a.tracks[0][4001]) / 2, 1e-6);
});
test('AC-7 concussion parameters: instant attack, MX ducked, DX survives', () => {
  const a = POV.buildAutomation(demoProject(), 120), TI = POV.TI, k = 4001; // 20.005 s
  assert(a.tracks[TI['ring.level']][4000] > 0.05, 'ring at block start');
  assert(20 * Math.log10(a.tracks[TI['mx.gain']][k]) <= -30, 'mx gain');
  const mk = POV.compMakeupDb(a.tracks[TI['dx.thr']][k], a.tracks[TI['dx.ratio']][k]);
  assert(20 * Math.log10(a.tracks[TI['dx.gain']][k]) + mk >= -6, 'dx gain before compression');
  assert.strictEqual(a.tracks[TI['ring.level']][3999], 0, 'no ring before');
});
test('ring release decays after the block, never above cap', () => {
  const a = POV.buildAutomation(demoProject(), 120), r = a.tracks[POV.TI['ring.level']];
  for (let k = 0; k < a.M; k++) assert(r[k] <= POV.RING_CAP + 1e-7);
  let mono = true; for (let k = Math.round(44 / 0.005); k < Math.round(50 / 0.005); k++) if (r[k + 1] > r[k] + 1e-9) mono = false;
  assert(mono, 'monotone decay after block');
});
test('AC-21 crossfade underwater -> fainting has no parameter jumps', () => {
  const a = POV.buildAutomation(demoProject(), 120);
  for (let i = 0; i < POV.NT; i++) {
    const d = POV.TRACK_DEFS[i]; if (d.key.endsWith('variant') || d.internal) continue;
    const tr = a.tracks[i];
    for (let k = Math.round(86 / 0.005) - 2; k < Math.round(90 / 0.005) + 2; k++) {
      const x = tr[k], y = tr[k + 1];
      const step = d.hz ? Math.abs(Math.log(y / x)) : Math.abs(y - x);
      const lim = d.hz ? 0.05 : d.key.endsWith('.thr') ? 0.5 : d.key.endsWith('.ratio') ? 0.1 : d.key.endsWith('.q') || d.key.endsWith('.bg') || d.key.endsWith('.shelf') || d.key.endsWith('.pres') ? 0.3 : 0.02;
      if (step > lim) throw new Error(d.key + ' jumps ' + step + ' at ' + (k * 0.005).toFixed(3));
    }
  }
});
test('AC-24 ring cap fuzz: no recipe exceeds -18 dBFS', () => {
  const W = loadPure.loadWorklets(POV); const rnd = POV.mulberry32(42);
  for (let trial = 0; trial < 30; trial++) {
    const r = new W['pov-ring']({ processorOptions: { seed: trial, cap: POV.RING_CAP } });
    const out = [[new Float32Array(128), new Float32Array(128)]];
    const prm = { level: [rnd() * 2], pitch: [200 + rnd() * 15000], width: [rnd()], wobble: [rnd()], variant: [rnd()] };
    for (let i = 0; i < 200; i++) { r.process([], out, prm); for (const ch of out[0]) for (const v of ch) if (Math.abs(v) > POV.RING_CAP + 1e-9) throw new Error('peak ' + v); }
  }
  // the state model cannot store a louder ring level either
  const s = POV.normalizeState({ ingredients: { ring: { enabled: true, params: { level: 12 } } } });
  assert(s.ingredients.ring.params.level <= -18);
});
test('AC-24 monitor clip curve never exceeds -1 dBFS', () => {
  const c = POV.makeClipCurve(4097, POV.MONITOR_CEIL); let m = 0; for (const v of c) m = Math.max(m, Math.abs(v));
  assert(m <= POV.MONITOR_CEIL + 1e-7); near(c[2048], 0, 1e-6);
});
test('AC-24 exposure reminder after 10 min (fake clock)', () => {
  const e = POV.makeExposure(600, -36); let fired = 0;
  for (let t = 0; t < 1300; t += 0.025) if (e.add(0.025, POV.dbToGain(-30))) fired++;
  assert.strictEqual(fired, 2);
  const q = POV.makeExposure(600, -36); for (let t = 0; t < 1300; t += 0.025) assert(!q.add(0.025, POV.dbToGain(-40)));
});
test('AC-9 bypass gains are equal-power', () => {
  for (let x = 0; x <= 1; x += 0.125) { const g = POV.bypassGains(x); near(g.wet * g.wet + g.dry * g.dry, 1, 1e-9); }
});
test('AC-18 WAV header is 24-bit stereo 48 kHz', () => {
  const buf = POV.encodeWav24([new Float32Array([0, 1, -1, 0.5]), new Float32Array([0, -1, 1, -0.5])], 48000), dv = new DataView(buf);
  assert.strictEqual(String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)), 'RIFF');
  assert.strictEqual(dv.getUint16(22, true), 2); assert.strictEqual(dv.getUint32(24, true), 48000); assert.strictEqual(dv.getUint16(34, true), 24);
  assert.strictEqual(buf.byteLength, 44 + 4 * 2 * 3);
  const s = i => { let v = dv.getUint8(44 + i * 3) | (dv.getUint8(45 + i * 3) << 8) | (dv.getUint8(46 + i * 3) << 16); return v >= 8388608 ? v - 16777216 : v; };
  assert.strictEqual(s(2), 8388607); assert.strictEqual(s(3), -8388607);
});
test('AC-19 CSV rows per frame with matching timecode', () => {
  const p = demoProject(), a = POV.buildAutomation(p, 10);
  const lines = POV.buildCSV(p, a, '29.97', true, 0).trim().split('\n');
  assert.strictEqual(lines[0], 'time_s,timecode,intensity,state,xfade_weight');
  assert.strictEqual(lines.length, 1 + Math.ceil(10 * 30000 / 1001));
  assert(lines[31].split(',')[1] === POV.framesToTC(30, '29.97', true));
});
test('AC-23 helmet radio: custom state JSON round trip', () => {
  const s = POV.normalizeState(POV.cloneJSON(POV.BUILTIN_STATES.find(x => x.id === 'custom')));
  s.name = 'Helmet radio'; const m = s.ingredients.muffle; m.enabled = true; m.params.hp = 300; m.params.lp = 3000; m.params.bodyF = 1200; m.params.bodyG = 6;
  s.ingredients.body.enabled = true; s.ingredients.body.params.hiss = -30;
  const back = POV.normalizeState(JSON.parse(JSON.stringify(s)));
  assert.deepStrictEqual(back, s);
  const t = POV.deriveTracks(back, 1, 0); near(t[POV.TI['dx.hp']], 300, 1e-6); near(t[POV.TI['dx.lp']], 3000, 1e-6);
});
test('AC-20 all states differ at intensity 1', () => {
  const sts = POV.BUILTIN_STATES.filter(s => s.id !== 'custom'); const v = sts.map(s => Array.from(POV.deriveTracks(s, 1, 0)));
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) assert.notDeepStrictEqual(v[i], v[j], sts[i].id + ' == ' + sts[j].id);
});
test('Time ingredient never exceeds 150 ms', () => {
  const p = demoProject(); p.blocks.push({ id: 'x', stateId: 'dream', start: 0, end: 20, seed: 3, curve: [P(0, 1), P(1, 1)] });
  p.states.find(s => s.id === 'dream').ingredients.time.params.slow = 150; p.states.find(s => s.id === 'dream').ingredients.time.params.drift = 30;
  const a = POV.buildAutomation(p, 30), d = a.tracks[POV.TI['time.delay']]; for (const v of d) assert(v >= 0 && v <= POV.TIME_MAX + 1e-6, 'delay ' + v);
});
test('AC-2 demo stems are deterministic for a seed', () => {
  const a = POV.synthDemo(7, 6), b = POV.synthDemo(7, 6);
  for (const s of POV.STEMS) for (let c = 0; c < a.stems[s].length; c++) assert.deepStrictEqual(a.stems[s][c].slice(0, 48000 * 6), b.stems[s][c].slice(0, 48000 * 6));
});
test('overlaps: contained block fades in and back out; max two at once', () => {
  const A = { start: 0, end: 60 }, B = { start: 20, end: 30 };
  assert.strictEqual(POV.activeAt([A, B], 19.99).b, null);
  near(POV.activeAt([A, B], 25).w, 1, 1e-9);
  assert(POV.activeAt([A, B], 29.9).w < 0.2, 'fades back before B ends');
  assert.strictEqual(POV.maxOverlap([A, B]), 2);
  assert.strictEqual(POV.maxOverlap([A, B, { start: 25, end: 40 }]), 3);
  assert.strictEqual(POV.maxOverlap([{ start: 0, end: 10 }, { start: 10, end: 20 }]), 1);
});
test('compressor makeup gain is compensated', () => {
  near(POV.compMakeupDb(-30, 4), 13.5, 1e-9); near(POV.compMakeupDb(0, 1), 0, 1e-12);
  const st = POV.normalizeState({ ingredients: { duck: { enabled: true, map: [{ x: 0, y: 1 }, { x: 1, y: 1 }], params: { dx: 0, thr: -30, ratio: 4 } } } });
  near(20 * Math.log10(POV.deriveTracks(st, 1, 0)[POV.TI['dx.gain']]), -13.5, 1e-6);
});
test('Time delay is slew-limited (no 5 ms drop at an abrupt block end)', () => {
  const a = POV.buildAutomation(demoProject(), 120), d = a.tracks[POV.TI['time.delay']];
  for (let k = 1; k < a.M; k++) assert(Math.abs(d[k] - d[k - 1]) <= POV.TIME_SLEW * POV.STEP + 1e-7, 'step at ' + k);
});
test('32-bit float WAV header and data', () => {
  const buf = POV.encodeWavFloat([new Float32Array([0.25, -1.5]), new Float32Array([0, 1])], 48000), dv = new DataView(buf);
  assert.strictEqual(dv.getUint16(20, true), 3); assert.strictEqual(dv.getUint16(34, true), 32);
  assert.strictEqual(dv.getFloat32(58, true), 0.25); assert.strictEqual(dv.getFloat32(62, true), 0); assert.strictEqual(dv.getFloat32(66, true), -1.5);
});
test('imported state fields are sanitised', () => {
  const s = POV.normalizeState({ hue: '"><img src=x onerror=alert(1)>', name: 5, ingredients: { ring: { enabled: true, set: { pitch: 'abc', release: 1e9, evil: 1 } }, focus: { set: { target: '<b>' } } } });
  assert.strictEqual(typeof s.hue, 'number'); assert.strictEqual(s.name, '5');
  assert.strictEqual(s.ingredients.ring.set.pitch, 4000); assert.strictEqual(s.ingredients.ring.set.release, 30);
  assert(!('evil' in s.ingredients.ring.set)); assert.strictEqual(s.ingredients.focus.set.target, 'dx');
});
console.log('\n' + (n - failed) + '/' + n + ' passed');
process.exit(failed ? 1 : 0);
