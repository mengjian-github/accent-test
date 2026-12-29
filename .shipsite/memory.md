# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
- 2026-12-29 · Build speech-rhythm-check per tool_specs selectors: [data-tool] data-state runs idle→recording (primary toggles to Stop recording)→working→success or error, [data-tool-output] visible on success, [data-action=playback] t — why: Acceptance case platform-wav-measured expects success and Measured labels on Shipsite's 4s test music; strict speech-only gating or switching data-state away from success on playback would fail QA. (from run_0af8cfe6-b48)

## Open issues
_(none yet)_

## Lessons
- 2026-12-29 · Cloudflare browser and design render_draft are unavailable in this workspace (cloud_browser_held); build QA must verify the 1440px one-screen tool loop, 320px phone layout and Play/Pause labels locally in code. — why: Both browse and render_draft failed with owner_browser_unavailable during the design stage, so nothing could be visually rendered then. (from run_0af8cfe6-b48)
