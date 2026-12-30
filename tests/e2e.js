// End-to-end smoke test: opens index.html from file:// in Chromium, loads the demo,
// plays, edits, renders, and checks acceptance criteria that need a real browser.
// Usage: node tests/e2e.js [outDir]
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const out = process.argv[2] || path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const url = 'file://' + path.join(__dirname, '..', 'index.html');
const results = []; const ok = (name, pass, info) => { results.push({ name, pass, info }); console.log((pass ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); };
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [], requests = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('request', r => { if (!r.url().startsWith('file:') && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) requests.push(r.url()); });
  await page.addInitScript(() => { window.__POV_TEST = true; });
  await page.goto(url);
  await page.screenshot({ path: path.join(out, '01-empty.png') });
  const t0 = Date.now();
  await page.click('#btnDemo');
  await page.waitForFunction(() => window.POVBOX.App.duration > 0, null, { timeout: 30000 });
  const demoMs = Date.now() - t0;
  ok('AC-2 demo loads <= 5 s', demoMs <= 5000, demoMs + ' ms');
  const info = await page.evaluate(() => ({ dur: POVBOX.App.duration, blocks: POVBOX.App.project.blocks.length, worklets: POVBOX.Engine.worklets, sr: POVBOX.Engine.ctx.sampleRate, stems: POVBOX.App.stems.map(b => b && b.length) }));
  ok('demo: 2:00, 3 blocks, 4 stems', info.dur === 120 && info.blocks === 3 && info.stems.every(Boolean), JSON.stringify(info));
  ok('AudioWorklets load from Blob under file://', info.worklets === true);
  await page.screenshot({ path: path.join(out, '02-demo.png') });
  // play through the grenade
  await page.evaluate(() => POVBOX.Engine.seek(18.5));
  await page.keyboard.press('Space');
  await page.waitForTimeout(3500);
  const live = await page.evaluate(() => ({ playing: POVBOX.Engine.playing, pos: POVBOX.Engine.position(), segs: POVBOX.Engine.segs.length }));
  ok('live playback advances on the audio clock', live.playing && live.pos > 20.5 && live.pos < 23, JSON.stringify(live));
  await page.screenshot({ path: path.join(out, '03-playing-concussion.png') });
  // edit a curve point while playing (exercise reschedule path)
    await page.evaluate(() => { const old = POVBOX.buildAutomation(POVBOX.App.project, POVBOX.App.duration); POVBOX.App.auto = old; const b = POVBOX.App.project.blocks[0]; b.curve[1].y = 0.9; const nu = POVBOX.buildAutomation(POVBOX.App.project, POVBOX.App.duration); POVBOX.App.auto = nu; POVBOX.Engine.onAutomationChanged(old); });
  await page.waitForTimeout(400);
  // bypass and loop
  await page.keyboard.press('b'); await page.waitForTimeout(300); await page.keyboard.press('b');
  await page.keyboard.press('Space');
  await page.evaluate(() => { POVBOX.App.loop.a = 21; POVBOX.App.loop.b = 22; });
  await page.keyboard.press('l');
  await page.keyboard.press('Space');
  await page.waitForTimeout(3300);
  const lp = await page.evaluate(() => ({ pos: POVBOX.Engine.position(), segs: POVBOX.Engine.segs.length, playing: POVBOX.Engine.playing }));
  ok('AC-10 loop wraps', lp.playing && lp.pos >= 21 && lp.pos <= 22.01, JSON.stringify(lp));
  await page.keyboard.press('Space'); await page.keyboard.press('l');
  // pause in the middle of the concussion: layers must fall silent (reverb tails allowed to decay)
  await page.evaluate(() => POVBOX.Engine.seek(21)); await page.keyboard.press('Space'); await page.waitForTimeout(1200); await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  const quiet = await page.evaluate(() => 20 * Math.log10(Math.max(POVBOX.Engine.meterPeak(), 1e-9)));
  ok('pause silences ring/body generators', quiet < -60, quiet.toFixed(1) + ' dBFS 2.5 s after pause');
  // select the underwater block and look at the recipe panel
  await page.evaluate(() => { POVBOX.App.sel.block = 'b2'; POVBOX.App.sel.stateId = 'underwater'; });
  await page.click('.libItem:nth-child(2)');
  await page.evaluate(() => POVBOX.Engine.seek(70));
  await page.screenshot({ path: path.join(out, '04-underwater-recipe.png') });
  // drag a state onto the lane (synthetic DnD)
  const before = await page.evaluate(() => POVBOX.App.project.blocks.length);
  await page.evaluate(() => POVBOX.addBlock('wall', 2));
  const after = await page.evaluate(() => POVBOX.App.project.blocks.length);
  ok('AC-5 block creation', after === before + 1);
  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() => POVBOX.App.project.blocks.length);
  ok('AC-5 undo', undone === before);
  // render
  const r0 = Date.now();
  await page.click('#tRender'); await page.click('#renderStart');
  await page.waitForFunction(() => window.__lastRender || /failed/.test(document.getElementById('renderStatus').textContent), null, { timeout: 300000 });
  const rs = await page.evaluate(() => {
    const L = window.__lastRender; if (!L) return { err: document.getElementById('renderStatus').textContent };
    const c = L.chans, sr = 48000, N = L.N;
    const rms = (ch, a, b) => { let s = 0; for (let i = Math.floor(a * sr); i < Math.floor(b * sr); i++) s += ch[i] * ch[i]; return Math.sqrt(s / ((b - a) * sr)); };
    const db = v => 20 * Math.log10(Math.max(v, 1e-9));
    // ring onset: first sample above -60 dBFS after 19.9 s
    let ringOn = -1; const rL = c.ring[0]; for (let i = Math.floor(19.9 * sr); i < 21 * sr; i++) if (Math.abs(rL[i]) > 0.001) { ringOn = i / sr; break; }
    let ringPk = 0; for (const ch of c.ring) for (let i = 0; i < N; i++) ringPk = Math.max(ringPk, Math.abs(ch[i]));
    // residual mix - sum(stems+layers)
    let res = 0; for (let ch = 0; ch < 2; ch++) for (let i = 0; i < N; i += 7) { let s = 0; for (const k of ['dx', 'mx', 'fx', 'amb', 'ring', 'heart', 'breath', 'texture']) s += c[k][ch][i]; res = Math.max(res, Math.abs(c.mix[ch][i] - s)); }
    // AC-16: a footstep at ~3 s (no state active) lines up with the source to +-2 samples
    const src = POVBOX.App.stems[2].getChannelData(0); const onset = (ch) => { for (let i = Math.floor(2.9 * sr); i < 4 * sr; i++) if (Math.abs(ch[i]) > 0.01) return i; return -1; };
    const align = onset(c.fx[0]) - onset(src);
    return { align, files: L.files, N, secs: L.secs, lens: L.files.map(f => c[f][0].length), ringOn, ringPkDb: db(ringPk),
      mxDuck: db(rms(c.mx[0], 21, 23)) - db(rms(c.mx[0], 15, 17)), dxDuck: db(rms(c.dx[0], 21, 23.5)) - db(rms(c.dx[0], 12, 17)),
      resDb: db(res) };
  });
  const rsecs = (Date.now() - r0) / 1000;
  await page.screenshot({ path: path.join(out, '05-render.png') });
  if (rs.err) ok('render', false, rs.err); else {
    ok('AC-13 files and exact length', rs.files.length === 9 && rs.lens.every(l => l === 120 * 48000), rs.files.join(',') + ' N=' + rs.N);
    ok('AC-17 renders faster than real time', rs.secs < 120, rs.secs.toFixed(1) + ' s (wall ' + rsecs.toFixed(1) + ' s)');
    ok('AC-7 ring rises within 10 ms of 20.000 s', Math.abs(rs.ringOn - 20) <= 0.01, 'onset ' + rs.ringOn);
    ok('AC-24 ring peak <= -18 dBFS', rs.ringPkDb <= -18.0, rs.ringPkDb.toFixed(2) + ' dBFS');
    ok('AC-7 music ducks >= 20 dB (RMS, 21-23 s vs 15-17 s)', rs.mxDuck <= -20, rs.mxDuck.toFixed(1) + ' dB');
    ok('AC-16 render aligned to source (samples)', Math.abs(rs.align) <= 2, 'offset ' + rs.align);
    ok('AC-14 mix = sum of stems + layers', rs.resDb < -80, rs.resDb.toFixed(1) + ' dB');
    console.log('   info: DX level change in concussion (after muffle) ' + rs.dxDuck.toFixed(1) + ' dB');
  }
  // CSV
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { document.getElementById('renderModal').classList.remove('show'); document.getElementById('tCSV').click(); })]);
  const csvPath = path.join(out, 'curve.csv'); await dl.saveAs(csvPath);
  const csv = fs.readFileSync(csvPath, 'utf8').trim().split('\n');
  ok('AC-19 CSV one row per frame', csv[0] === 'time_s,timecode,intensity,state,xfade_weight' && csv.length === 1 + 120 * 25, csv.length + ' lines; ' + csv[501]);
  ok('AC-1 no network requests', requests.length === 0, requests.join(' '));
  ok('AC-1 no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await browser.close();
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
  process.exit(results.every(r => r.pass) ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
