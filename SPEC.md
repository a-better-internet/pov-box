# POV Box — Spec v1 (draft for approval)

Source: `docs/POV_Box_Brief.pdf`. Rules: `CLAUDE.md`. Status: **approved by the user, 2026-12-30** (answers in §5). Revised after critique (§6).

## 1. Goals
- Choose a hearing **state** (concussion, underwater…), drop it on a timeline, draw **one intensity curve** (0 = normal, 1 = full effect), and hear it live against picture.
- All states are built from the same **7 ingredients**, so they can be opened, tuned and saved as new states.
- **Audio clock is master**; video follows it; timecode is shown.
- **Exact offline render** of the mix, the 4 processed stems and the added layers, plus the curve as CSV.
- One `index.html`, offline, `file://`, no network. Safe to listen to.

## 2. Scope for v1
**In**
- M1: load audio, timeline with per-stem waveforms, state blocks with editable intensity curves, Concussion live.
- M2: optional video slaved to the audio clock, timecode at 23.976/24/25/29.97 (DF or NDF)/30, 4 stem slots, offline render, WAV export (mix + stems + layers), CSV curve export.
- M3: all 7 library states; adjacent blocks crossfade by overlapping.
- M4: recipe editor (every ingredient's settings + its intensity map), save/rename/delete custom states (localStorage), state JSON import/export.
- Built-in **demo scene** (2:00, synthesised in-browser, seeded) with dialogue-like, music, effects and ambience stems and pre-placed blocks: grenade concussion at 0:20, a dive (underwater, curve in and out) at 1:00 that crossfades into fainting.
- Transport (play/pause, loop region, frame step), bypass A/B, undo/redo (50 levels), explicit project save/load as JSON (media not embedded; no autosave), safety features.
- M5-lite: a state's JSON is also its "parameter file". No JS player.

**Out (v1)** — video file export/mux; zip download; stutter; fps auto-estimate; ProRes/MOV (toast says why); scenes > 5:00 or chunked processing; multiple stacked state lanes; true time-stretch and FFT spectral freeze (approximations below); focus on a sub-region of a stem; binaural/HRTF; character profiles; Worldizer link; game player.

**Why this cut:** M1–M4 share one engine (graph builder + sampler); once that exists, states and the recipe editor are mostly data and UI. M5's player would need a second packaging of the engine and an API design — not worth risking v1 quality.

## 3. Decisions (with reasons)

### D1 Platform
Primary target: current Chromium (Chrome/Edge), tested with Playwright. Firefox/Safari best-effort. Avoid `cancelAndHoldAtTime` (missing in Firefox). Context and offline render at **48 kHz**; `decodeAudioData` resamples to it. *Reason:* film standard rate; one rate everywhere makes "length ±1 sample" meaningful.

### D2 Model (pure data, JSON-serialisable)
- `Project { seed, fps, dropFrame, startTC, videoOffsetFrames, stems[4], blocks[], customStates[] }`.
- `Block { id, stateId, start, end (s), curve: Breakpoint[], seed }`. One lane; blocks may overlap only with their neighbour (overlap = crossfade). No triple overlaps.
- `Breakpoint { x: 0..1 (fraction of block length), y: 0..1, shape: 'linear'|'smooth' }`. Normalised x so resizing a block stretches its curve (a 20 s recovery becomes 30 s by dragging). Outside blocks intensity = 0.
- `State { id, name, hue, onset: Breakpoint[] (default curve for new blocks), ingredients: {muffle, ring, body, duck, space, time, focus} }`, each ingredient `{ enabled, map: Breakpoint[] (intensity → amount 0..1), params: {name: to}, + static settings }`. Every parameter's `from` is a fixed **neutral** value in a parameter table (e.g. LP 20 kHz, ring −90 dB), so amount 0 is always transparent = normal hearing.
- **One map per ingredient** (not per parameter): intensity → ingredient *amount*; each parameter interpolates `neutral → to` by amount, in a perceptual domain (log for Hz, dB for duck gains, linear amplitude for layer levels, linear otherwise). *Reason:* 7 small curves are editable; per-parameter maps (~40) would not be. Still gives "ring only above 0.4, muffle at once".
- Onset character (instant attack/long release, slow attack/abrupt end) = the state's default `onset` curve. Ring also has its own `release` (s): ring level follows the map instantly upward and decays exponentially downward, computed in the sampler.

### D3 Signal graph (one builder, used live and offline)
```
stem src ─┬─ dry ─────────────────────────────────────┐ (bypass path)
          └─ Duck(gain+compressor) → Focus → Muffle ──→ World bus → Time → Space ─┐
Ring worklet ───────────────────────────────────────────────────────────────────┼→ Master
Body worklet (heart | breath | texture outs) ───────────────────────────────────┘
Master → [live only] master vol → safety limiter → destination
```
- **Muffle** (per stem): highpass 12 dB/oct, lowpass 24 dB/oct (2 cascaded biquads, Q = resonance), peaking "body" resonance (freq, gain, Q), high-shelf "slope" (hearing loss). HP+LP+peak makes walls, water, helmets and radios. Per stem so Focus can keep the target stem less muffled.
- **Ring**: AudioWorklet; 2–3 seeded partials around `pitch` (2–12 kHz clamp), `width` = partial spread + band-limited noise, `wobble` = slow seeded AM/FM, own `release`. In the head: bypasses Time/Space.
- **Body**: AudioWorklet with 3 outputs: **heart** (lub-dub thumps, sine bursts with pitch drop, phase accumulator so rate changes smoothly, seeded jitter), **breath** (shaped filtered noise, inhale/exhale), **texture** (pressure hum, seeded bubbles, hiss — for underwater/fainting). Rate and level are params mapped from intensity.
- **Duck** (per stem): gain (per-stem depth in dB in the recipe, e.g. concussion: DX −3, MX −32, FX −14, AMB −22) + DynamicsCompressor (threshold/ratio mapped). The compressor's automatic makeup gain (spec: −0.6·thr·(1−1/ratio) dB) is subtracted in the stem gain, so Duck's dB values mean what they say.
- **Focus** (per stem): recipe picks a target stem (default DX). Amount boosts target (+dB, presence peak ~2.5 kHz, reduces its muffle by `focusMuffleRelief`) and pushes others down. *Reason:* the brief calls dialogue survival essential; per-stem focus is the cheap, reliable version. "One sound" within a stem is out.
- **Time** (world bus): modulated DelayNode, **max 150 ms** (user decision). Drift = seeded slow delay modulation (pitch wobble); slow-down = rising delay (pitch drops while it rises), returning to 0 as intensity falls. The delay is slew-limited to 0.2 s/s, so an abrupt block end glides back (≤ ~0.75 s) instead of jumping. No stutter in v1. *Reason:* `playbackRate` would break picture sync; real time-stretch needs FFT work.
- **Space** (world bus): **two fixed ConvolverNodes** with seeded generated IRs — "room" (1.2 s) and "bloom" (6 s, dense, smeared, used for freeze/dream) — each with its own send; dry gain; M/S width (side gain → 0 = mono); L/R balance (one-ear option). Dream's reverse swells = a rising-sawtooth envelope on the bloom send (`swell`). *Reason (critique):* swapping a convolver's buffer during a crossfade clicks; two fixed IRs morph cleanly.
- World bus is linear (delay, convolver, gains), so a stem rendered alone through the full graph is that stem's processed contribution; the 4 stems sum to the mix.
- **Bypass**: 20 ms equal-power crossfade from wet buses to the dry path; layers muted. Live only.
- Worklets loaded from Blob URLs of inline source. Their DSP is written as plain functions in the pure section and stringified into the worklet source, so Node tests exercise the same code. If `addModule` fails, show an error toast and disable Ring/Body (no silent failure).

### D4 Automation (intensity → parameters every 5 ms)
- Pure `buildAutomation(project)` → one Float32Array per parameter on the absolute 5 ms grid (evaluates curves, crossfade weights, maps, then ring release as a sequential pass). Rebuilt on every edit (a few ms). Live and offline both read this table, so they are identical by construction.
- **Offline**: one `setValueCurveAtTime` per varying AudioParam per pass (constant tracks just set `.value`); worklet params the same way.
- **Live**: lookahead scheduler (25 ms tick, 150 ms horizon; 2 s horizon while tab hidden because timers throttle) issues `linearRampToValueAtTime` at each 5 ms grid point, skipping unchanged values (re-anchoring before the next change). Edits while playing: cancel from the next grid point ≥ 15 ms ahead and reschedule from there, so the ramp in progress is never dropped (no step). Loop wrap = a new playback segment with new sources started sample-accurately at the loop end; never read `param.value`.
- Grid points are absolute scene times (k × 5 ms), so live and offline sample the identical values.

### D5 Crossfades between states
Overlap of two adjacent blocks = crossfade region; weight w(t) = smoothstep over the overlap. A block inside another fades in and back out (≤ 1.5 s each way). At most **two** blocks may overlap at any time; edits that would make three are refused. Each block's own curve is evaluated; resulting parameter values are **morphed** `lerp(paramA, paramB, w)` in each parameter's perceptual domain; layer levels mix in gain. *Reason:* one universal chain (cheap, deterministic, no doubled reverbs/compressors), and "dive-in → underwater → surface-out" becomes a continuous move. Cost: no true audio crossfade of two different reverbs — accepted.

### D6 Video and timecode
- Video `<video muted>`, element never drives time. Scene position `pos = startOffset + (ctx.currentTime − ctxStart)`; display target = `pos − outputLatency` (`ctx.outputLatency || baseLatency`).
- `requestVideoFrameCallback`: compare `metadata.mediaTime` to target. |drift| > 2 frames → hard seek, then a 500 ms cooldown; otherwise nudge `playbackRate` within ±3 % proportional to drift. A manual A/V offset (frames) covers unreliable `outputLatency` (Bluetooth, headless). Paused/scrubbing: `currentTime = (frame + 0.5)/fps` (frame centre avoids boundary ambiguity). Drift readout (ms and frames) shown in a small debug line.
- fps: 23.976 = 24000/1001 (NDF, counts at 24), 24, 25, 29.97 = 30000/1001 (DF default on, `;` separator; NDF selectable), 30. User picks fps. Start TC (default 00:00:00:00) and video offset in frames are editable.
- Timecode functions are pure (`secondsToFrames`, `framesToTC`, `tcToFrames`, DF math).
- No video loaded: viewer shows a generated canvas slate (timecode, frame number, flash on the demo grenade) driven by the audio clock.
- Dropping a video with no stems: its audio track is decoded into the first free slot as a full mix (stem-aware Duck/Focus then degenerate; UI says so). Video formats: H.264 MP4 and WebM; others get a clear toast.

### D7 Stems and loading
4 fixed slots: DX, MX, FX, AMB. Files auto-assigned by name keywords (`dia|dx|dlg`, `mus|mx`, `fx|sfx`, `amb|bg|atm`), else first free slot; user can reassign. Mono upmixed to stereo. Scene length = max(stem lengths, video duration). **5:00 cap**: longer files are truncated to 5:00 with an amber toast. *Reason:* ~115 MB per decoded 5-min stereo stem; 4 stems ≈ 460 MB before render buffers. Decode/format errors are toasted with file name and reason.

### D8 Offline render and export
- `OfflineAudioContext(2, N, 48000)`, N = round(sceneLength × 48000), same graph builder, monitor limiter excluded.
- **One pass per loaded stem** plus **one 8-channel pass for the 4 layers**; the mix is computed in JS as the sum of stems + layers (the per-stem graph and world bus are linear across stems, so this equals a joint render, and AC-14 holds by construction). Each result is encoded to WAV as soon as it is ready. Progress bar, cancel button.
- WAV writer (pure): RIFF, 48 kHz stereo, **24-bit PCM default** (TPDF dither off — float source already), 32-bit float option. Peak per file reported; >0 dBFS flagged amber (24-bit clips).
- Downloads: a list of per-file links (no zip: it would double peak memory). Names: `<project>_<part>.wav`. The render dialog offers **per-stem** (default on) or a single processed-scene pass, and 24-bit PCM (default) or 32-bit float.
- Stems start `COMP_LAT` (288 samples, measured) into the buffer, so the compressor look-ahead does not delay stems against picture; live, the bypass path is delayed by the same amount.
- CSV: `time_s,timecode,intensity,state,xfade_weight`, one row per video frame; in crossfades `intensity` = w-weighted blend, `state` = "A>B".

### D9 Safety (non-negotiable)
- Ring output hard-capped at **−18 dBFS peak** in the engine (clamp in sampler and a fixed max gain), regardless of recipe.
- Live monitor: master volume (default −6 dB) → DynamicsCompressor (thr −3 dB, ratio 20, attack 1 ms, release 100 ms) → hard clip at −1 dBFS.
- Exposure: accumulate live play time with ring level ≥ −36 dBFS; at 10 min cumulative, amber reminder toast ("take a break / ring preview −12 dB"), repeating every further 10 min. "Ring preview −12 dB" toggle (live only).
- Sensitive states (panic, hearing loss) ship as restrained presets with a one-line description.

### D10 Seeded variation
mulberry32 PRNG. Project seed + per-block seed seed ring partial detune/wobble, heartbeat jitter, breath noise, bubbles, IR noise, stutter events and the demo scene. "Reroll" per block changes only that block's ring/body variation (passed to the worklets as a `variant` parameter); IRs and drift come from the project seed. Same project, same browser build → bit-identical renders.

### D11 UI
Per `CLAUDE.md` visual rules and brief layout: video + TC top; timeline middle (ruler with TC, 4 stem lanes with min/max waveform overviews, state lane with hue blocks and rose curve on top; zoom/scroll); recipe editor right (state library list to drag from, then 7 collapsible ingredient panels: enable, settings, small map editor); transport bottom (play, stop, loop, frame step, bypass, TC, render/export, meters). Curve editing: click adds a point, drag moves, double-click deletes, right-click toggles linear/smooth. Keys: Space play, B bypass, L loop, ←/→ frame, Ctrl+Z/Shift+Ctrl+Z undo/redo (snapshot stack, 50 levels). Custom states are stored in localStorage.

### D12 Code structure and tests
Sections per `CLAUDE.md`. Pure functions (curves, maps, morph, sampler, timecode, PRNG, WAV/zip writers, worklet DSP) live in one `<script id="pure">` without DOM access; Node tests extract and run it via `vm`. Playwright e2e on `file://` index.html. Test video for sync AC generated as VP9/WebM with ffmpeg if available (Playwright Chromium has no H.264), else AC-12 is manual.

## 4. Acceptance criteria
- **AC-1** Opening `index.html` from `file://` with network disabled loads with zero console errors and zero network requests.
- **AC-2** "Load demo" builds a 2:00 scene with 4 non-silent stems and pre-placed Concussion and Underwater blocks in ≤ 5 s; with the same seed, stems are bit-identical across loads.
- **AC-3** Dropping WAV/MP3/M4A/OGG files assigns them to slots by name; an undecodable file shows a toast with its name and the error; nothing is swallowed.
- **AC-4** A file > 5:00 is truncated to exactly 5:00 (14 400 000 samples) with an amber toast.
- **AC-5** Dragging a state from the library onto the lane creates a block with that state's onset curve; blocks can be moved, resized (curve stretches) and deleted; all undoable.
- **AC-6** Curve editing: add/move/delete points and toggle shape; `evalCurve` unit tests cover endpoints, linear, smooth, single-point, x-sorted input.
- **AC-7** Concussion: in an offline render of the demo, ring rises within 10 ms of the curve's attack, MX ducks ≥ 20 dB, DX is ≤ 6 dB down (before muffle), recovery follows the drawn curve; changing a point during playback is heard within 200 ms. "Convincing" = the user's listening sign-off.
- **AC-8** Live automation: AudioParam events are placed on the 5 ms grid; unit test shows `sampleParams` values used live and offline are identical for the same t.
- **AC-9** Bypass is an equal-power crossfade of ≤ 20 ms (unit-tested gain function) and mutes the layers.
- **AC-10** Loop region plays seamlessly; automation wraps with the audio (no stuck values after 10 loops).
- **AC-11** Timecode: unit tests pass for all 5 fps, including 29.97 DF (e.g. frame 1800 → `00:01:00;02`, frame 17982 → `00:10:00;00`) and round-trip `tcToFrames(framesToTC(n)) = n` for n in 0..10⁶.
- **AC-12** With a 2:00 test video at 25 fps, after 2:00 of playback the drift log shows median |drift| ≤ 1 frame, max ≤ 2 frames, no hard seeks after lock, and scrubbing paused shows the frame whose number matches the displayed TC.
- **AC-13** Render produces up to 9 WAVs (mix, each loaded stem, ring, heart, breath, texture), 48 kHz stereo, each exactly round(length × 48000) samples (±0).
- **AC-14** Sum of the 4 stem renders equals the mix render with residual ≤ −80 dBFS peak (layers included in both sides as appropriate).
- **AC-15** Two renders of the same project in the same browser build are byte-identical; changing a block seed changes the ring/body files and not the stem files.
- **AC-16** A demo marker click at t is at sample round(t × 48000) ± 1 in the rendered mix (render alignment / no drift).
- **AC-17** The 2:00 demo renders all files in less than its real-time length on the dev machine (measured, reported); cancel stops it.
- **AC-18** WAV files open in a standard reader (Python `wave` in tests) with a correct 24-bit header.
- **AC-19** CSV export has one row per frame, header as D8, timecodes matching AC-11 functions.
- **AC-20** All 7 states (Concussion, Underwater, Fainting, Through a wall, Panic attack, Dream, Hearing loss) play live and render without errors; each differs from the others at intensity 1 (per-state parameter sets differ; user listening check).
- **AC-21** Two overlapping blocks (dive-in → underwater → surface-out in the demo) crossfade with no discontinuity: no parameter jumps between consecutive 5 ms samples larger than the per-param step limit, no clicks in render.
- **AC-22** Recipe editor shows, for the selected state, all 7 ingredients with enable, settings and an intensity map; edits are heard live.
- **AC-23** A user can build a "helmet radio" state from Custom (HP ~300 Hz, LP ~3 kHz, body peak, texture hiss), save it, reload the page and find it in the library; export/import as JSON round-trips exactly.
- **AC-24** Safety: no recipe value can make the ring layer exceed −18 dBFS peak (fuzz test over params); monitor clip curve never exceeds −1 dBFS (unit test on the shaper curve); 10 min cumulative ring ≥ −36 dBFS triggers the reminder (tested with a fake clock).
- **AC-25** Project save/load JSON round-trips; on reload, missing media is listed for re-drop.
- **AC-26** UI follows `CLAUDE.md` visual rules: colours, hit targets ≥ 24 px, focus rings, labels/titles on every control; no `alert()`.

## 5. Open questions — answered by the user (all defaults accepted)
1. **Render is audio-only.** No video file is written; users lay the WAVs back in their NLE/DAW. *Default: yes, audio-only.*
2. **Crossfades morph parameters on one chain, and there is one state lane** (no concussion-while-underwater stacking). *Default: yes; stacking is a v2 feature.*
3. **Time and freeze are approximations** (delay-based drift/slow-down bounded to 1 s; freeze = long smeared reverb), not real time-stretch or FFT freeze. *Default: accept for v1.*
4. **Browser target** is Chromium; Firefox/Safari best-effort. *Default: yes.*
5. **Export levels:** 24-bit WAV, no limiter on exports (peaks reported, >0 dBFS flagged), float option. *Default: yes.*
6. **Safety numbers:** ring cap −18 dBFS peak, reminder after 10 min cumulative ring ≥ −36 dBFS, monitor clip −1 dBFS. *Default: these values; adjust if you have house standards.*
7. **Build plan:** all of M1–M4 in one pass, with the critique's cuts. *User: yes.*
8. **Time ingredient lag:** max 150 ms, back to 0 as intensity falls. *User: yes.*
9. **Defaults bundle** (audio-only render, one lane, Chromium, H.264/WebM, Dream swells approximated, M5 player cut, state JSON kept). *User: accepted.*

## 6. Revisions after critique
- Two fixed convolvers instead of IR swapping (clicks); Time capped at 150 ms; no stutter.
- Precomputed automation table; edit rescheduling that never drops the ramp in progress; never read `param.value`.
- Mix = Σ stems + layers in JS (saves passes and memory); no zip; per-file downloads.
- Seek cooldown and manual A/V offset for sync; WebM test video.
- Vague ACs (7, 9, 12, 15, 17, 20, 24) made measurable or marked as listening checks.

## 7. Build status (v1, 2026-12-30)
Built as `index.html` (single file, ~2.3k lines). Tests: `node tests/unit.test.js` (24 checks), `node tests/e2e.js` (Playwright, file://). Measured in this container (4 vCPU, headless Chromium):
- AC-2 demo ≈ 3–4 s; AC-12 2:00 WebM @ 25 fps: median drift 0.12 fr, max 0.72 fr, 1 seek (initial lock); AC-13/14/16/19/24 pass; AC-17 ≈ 95–110 s for the 2:00 demo with per-stem export (just under real time here; single-pass "scene" export is ~3× faster).
- Listening checks: AC-7 concussion and the underwater → fainting crossfade **signed off by the user (2026-12-30)**. Still open: AC-20 audible differences between all states.

Reviewer findings fixed: layers kept sounding after pause; compressor makeup gain and 6 ms look-ahead; media loading trimmed blocks; contained/triple overlaps; loop set during playback; HTML injection via imported JSON; hidden-tab loop catch-up; Time delay jump at block end; library states lost on project open; stacked video-frame callbacks; keyboard in sliders/modals; AudioContext init race; 32-bit float option; stem lane reassignment (click a lane label); 24 px zoom buttons; CSV row count.
Known limits: Chromium only verified; render cancel takes effect at the next 5 s checkpoint; a stem shorter than the scene simply ends; DynamicsCompressor still behaves level-dependently (a compressor worklet would make it exact — reviewer's suggested alternative).
