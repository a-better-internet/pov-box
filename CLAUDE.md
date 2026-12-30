# POV Box — project rules

POV Box is a browser instrument for designing subjective hearing (concussion, underwater, fainting...).
The design brief is `docs/POV_Box_Brief.pdf`.

## Before and after work
- **Read `SPEC.md` before any work.** It holds goals, decisions, reasons and acceptance criteria.
- **Update `SPEC.md` after work**: record new decisions (with the reason), and tick or amend acceptance criteria.

## Workflow
- Spec first: drafts and critiques by separate subagents; the user approves the spec before building.
- One builder while the app is a single file. Parallel builders only after the code is split into files, and only with the user's OK.
- After building, run the `reviewer` subagent (`.claude/agents/reviewer.md`), fix what it finds, report what changed and what is open.
- Show before/after screenshots (Playwright + Chromium are available) for UI changes.

## Code rules
- Single file: `index.html` (HTML + CSS + JS inline). No build step, no external network requests, no CDNs. Must work offline from `file://`.
- Plain modern JavaScript (ES2020+), no frameworks. Group code into clearly headed sections: State/Model, Ingredients, Engine, Render/Export, Timeline UI, Recipe UI, Transport.
- Web Audio API for all DSP. AudioWorklets are loaded from Blob URLs built from inline source strings (so the single file works offline).
- The audio clock (`AudioContext.currentTime`) is the master clock; video follows it.
- Intensity → parameter automation is scheduled in 5 ms steps.
- Safety is non-negotiable: Ring level is capped, a limiter sits on the monitor output, long high-ringing sessions trigger a reminder.
- No `alert()`; use the in-app toast/status line. Errors from decoding/loading must be shown to the user, never swallowed.
- Keep pure functions (curve evaluation, mapping, timecode) free of DOM access so they can be tested in Node.

## Visual rules
- Dark studio UI. Background `#16121a`, panels `#1f1a24`, raised `#2a2430`, lines `#3a3242`, text `#ece6f0`, muted `#9a90a4`.
- Accent: rose `#c75b84` (from the brief) for selection, intensity curves and primary actions. Secondary: teal `#4fb3a9` for playhead and audio meters. Warning: amber `#e0a040`.
- Each state type has its own hue for its timeline block; curves always rose on top.
- Font: system UI stack; timecode and numbers in a monospace stack with tabular numerals.
- Layout per brief: video + timecode top, timeline middle, recipe editor right, transport bottom.
- Hit targets ≥ 24 px; visible focus rings; every control has a label or `title`.
