# Draw the Cutest Puppy

[![make.fun · Draw the Cutest Puppy](https://make.fun/badge/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8.svg)](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)
![Node >= 22](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

A program that draws **one cute puppy image entirely with code** and writes
it to `/output/entry.png` — an entry for the
[Draw the Cutest Puppy](https://make.fun/bounty/u-aff-the-assassin-draw-the-cutest-puppy-7b1e50d8)
bounty on [make.fun](https://make.fun).

## What it draws

A golden puppy portrait, front-facing and filling the frame, built for the
"aww at first glance" test:

- **Huge glossy eyes** with big catchlights, lashes and happy raised brows
- **Big floppy ears**, a white forehead blaze and a little hair tuft
- **Pink bow** on one ear, pink blush cheeks and freckles on the muzzle
- **Tongue lolling out** under a shiny nose and a smile
- **Front paws with pink toe beans**, a tiny daisy, and a soft pastel
  background of bokeh, hearts and paw prints

## How it works

Zero dependencies, zero network, fully deterministic:

- `main.ts` is a tiny software rasterizer (ellipses, polygons, Catmull-Rom
  blobs, thick polylines, hearts, paw prints, sparkles) painting onto a 2x
  supersampled canvas, box-downsampled to 1024x1024 for smooth edges.
- A hand-rolled PNG encoder (zlib deflate + CRC32, Node built-ins only)
  writes the final image — no libraries, no assets, no copied artwork.
- Every decorative element comes from a fixed-seed PRNG, so two runs
  produce byte-identical output.

## Run

```sh
node main.ts            # writes /output/entry.png (Node >= 22)
OUTPUT_DIR=/tmp/out node main.ts   # local test override
```

Output: one PNG, 1024x1024, well under the 1 MiB gate.

## Strategy

See [STRATEGY.md](STRATEGY.md).

## License

MIT — see [LICENSE](LICENSE).
