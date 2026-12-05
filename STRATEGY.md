# Strategy — Draw the Cutest Puppy

## Goal

Win a pairwise AI-judge contest on one thing only: **cuteness at first
glance**. The judge weighs, in order: (1) cuteness at first glance,
(2) craft — composition, colour, detail, (3) originality, (4) fit to theme.
Everything in this entry is chosen for that order.

## Design choices

- **One big face, filling the frame.** No body shot, no scenery, no text.
  At the small size a judge sees, a face is readable instantly; a full-body
  puppy would shrink the eyes — and the eyes are the whole game.
- **Baby-face proportions.** Oversized glossy eyes placed low and wide,
  a big round head, a small nose and a short muzzle. Big catchlights plus
  lashes and raised brows sell "happy puppy" in under a second.
- **Classic puppy cues, all at once.** Floppy ears, tongue lolling out,
  pink bow, blush cheeks, freckles, front paws with pink toe beans. Each cue
  is a separate "aww" trigger; together they leave no doubt it is a puppy.
- **Warm, soft palette.** Golden fur on a cream-to-blush gradient with
  low-opacity bokeh, hearts and paw prints. High contrast between the puppy
  and the background, but nothing harsh — soft colours read as gentle.
- **Originality without gimmicks.** No meme text, no photo trace, no
  generic clip-art pose: a hand-tuned portrait with its own details (white
  forehead blaze, hair tuft, daisy by the paw). Text addressed to the judge
  was deliberately left out — cuteness should be shown, not explained.

## Technical approach

- **Zero dependencies, zero network.** Pure TypeScript on Node built-ins
  (`node:fs`, `node:path`, `node:zlib`, `node:crypto`). The grader sandbox
  has no network and no `npm install` step, so nothing may be fetched.
- **Own rasterizer + own PNG encoder.** Shapes (ellipses, polygons,
  Catmull-Rom blobs, thick polylines, hearts, paw prints, sparkles) are
  painted on a 2x supersampled canvas and box-downsampled to 1024x1024 for
  anti-aliased edges; the PNG is encoded by hand (zlib deflate + CRC32).
- **Deterministic.** A fixed-seed PRNG (mulberry32) places every decorative
  element, so two runs produce byte-identical output (verified: same SHA-256
  across runs).
- **Gate compliance.** Output is exactly 1024x1024 RGBA PNG, ~48 KB — far
  under the 1 MiB cap. The program writes only `/output/entry.png` and
  nothing else, and runs in ~2 seconds (limit: 60 s).

## Risks

- The judge is a vision model comparing pairs; taste is subjective and the
  field is large (279 submissions at build time). The entry maximises
  first-glance charm and readability rather than chasing any one style.
- Flat cartoon styling is a deliberate trade: it is crisp and readable at
  any size, where a "realistic" procedural attempt would risk looking muddy.
