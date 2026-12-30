# POV Box

A browser instrument for designing **subjective hearing**: load a scene, choose how the character hears it (concussion, underwater, fainting…), draw one intensity curve, and render their experience in sync with the picture.

**Open `index.html` in Chrome or Edge.** It is one file, works offline from `file://`, and needs no install.

- Click **Load demo** for a 2-minute synthesised scene: a grenade at 0:20, then a dive at 1:00 that crossfades into fainting.
- Or drop a video (H.264 MP4 or WebM) and audio stems. Names containing *dia/dx*, *mus/mx*, *fx/sfx* or *amb/bg* go to their lanes.
- Drag states onto the state lane and draw the curve. Edit recipes on the right. **Render & export** writes 24-bit WAV stems and layers; **Curve CSV** exports the curve.

Docs: the design brief is in `docs/POV_Box_Brief.pdf`; decisions and acceptance criteria are in `SPEC.md`; project rules are in `CLAUDE.md`.

## Tests

Run the Node unit tests on the pure section:

```bash
node tests/unit.test.js
```

Run the browser end-to-end test (uses Playwright with Chromium, about 2 minutes):

```bash
node tests/e2e.js
```
