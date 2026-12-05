// Draw the Cutest Puppy — make.fun bounty entry.
// A zero-dependency TypeScript program that draws ONE cute puppy image
// entirely with code and writes it to /output/entry.png.
//
// How it works:
//  - A tiny software rasterizer (circles, ellipses, polygons, Catmull-Rom
//    blobs, thick polylines, hearts, paw prints, sparkles) paints the scene
//    onto a 2x supersampled canvas, which is then box-downsampled to
//    1024x1024 for smooth, anti-aliased edges.
//  - A hand-rolled PNG encoder (zlib deflate + CRC32, no libraries) writes
//    the final image. No network, no extra files, fully deterministic:
//    every decorative element comes from a fixed-seed PRNG, so two runs
//    produce byte-identical output.
//
// Run:  node main.ts            (Node >= 22; writes /output/entry.png)
//       OUTPUT_DIR=/tmp/out node main.ts   (local test override)

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

// ---------------------------------------------------------------------------
// Deterministic PRNG (mulberry32, fixed seed) — no Math.random anywhere.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------
const W = 1024;
const H = 1024;
const SS = 2; // supersample factor
const IW = W * SS;
const IH = H * SS;

type RGBA = [number, number, number, number]; // r, g, b 0..255; a 0..255
type Pt = [number, number]; // coordinates in 1024-space

const px = new Uint8ClampedArray(IW * IH * 4);

function c(r: number, g: number, b: number, a = 255): RGBA {
  return [r, g, b, a];
}

// Source-over blend of one internal pixel.
function blend(ix: number, iy: number, col: RGBA): void {
  if (ix < 0 || iy < 0 || ix >= IW || iy >= IH) return;
  const i = (iy * IW + ix) * 4;
  const sa = col[3] / 255;
  if (sa <= 0) return;
  if (sa >= 1) {
    px[i] = col[0];
    px[i + 1] = col[1];
    px[i + 2] = col[2];
    px[i + 3] = 255;
    return;
  }
  const da = px[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  px[i] = Math.round((col[0] * sa + px[i] * da * (1 - sa)) / oa);
  px[i + 1] = Math.round((col[1] * sa + px[i + 1] * da * (1 - sa)) / oa);
  px[i + 2] = Math.round((col[2] * sa + px[i + 2] * da * (1 - sa)) / oa);
  px[i + 3] = Math.round(oa * 255);
}

function fillAll(col: RGBA): void {
  for (let i = 0; i < IW * IH; i++) {
    px[i * 4] = col[0];
    px[i * 4 + 1] = col[1];
    px[i * 4 + 2] = col[2];
    px[i * 4 + 3] = col[3];
  }
}

// ---------------------------------------------------------------------------
// Shape rasterizers (all coordinates in 1024-space, scaled by SS internally)
// ---------------------------------------------------------------------------
function ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, col: RGBA): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const r = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor((cx - r - 2) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((cx + r + 2) * SS));
  const y0 = Math.max(0, Math.floor((cy - r - 2) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((cy + r + 2) * SS));
  for (let iy = y0; iy <= y1; iy++) {
    const y = iy / SS;
    for (let ix = x0; ix <= x1; ix++) {
      const x = ix / SS;
      const dx = x - cx;
      const dy = y - cy;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) blend(ix, iy, col);
    }
  }
}

function circle(cx: number, cy: number, r: number, col: RGBA): void {
  ellipse(cx, cy, r, r, 0, col);
}

function pointInPoly(x: number, y: number, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function poly(pts: Pt[], col: RGBA): void {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const x0 = Math.max(0, Math.floor((minX - 1) * SS));
  const x1 = Math.min(IW - 1, Math.ceil((maxX + 1) * SS));
  const y0 = Math.max(0, Math.floor((minY - 1) * SS));
  const y1 = Math.min(IH - 1, Math.ceil((maxY + 1) * SS));
  for (let iy = y0; iy <= y1; iy++) {
    const y = iy / SS;
    for (let ix = x0; ix <= x1; ix++) {
      if (pointInPoly(ix / SS, y, pts)) blend(ix, iy, col);
    }
  }
}

// Closed Catmull-Rom spline through control points, filled as a smooth blob.
function blob(pts: Pt[], col: RGBA, seg = 16): void {
  const n = pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < seg; j++) {
      const t = j / seg;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  poly(out, col);
}

function rrect(x: number, y: number, w: number, h: number, r: number, col: RGBA): void {
  const x0 = Math.max(0, Math.floor(x * SS));
  const x1 = Math.min(IW - 1, Math.ceil((x + w) * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const y1 = Math.min(IH - 1, Math.ceil((y + h) * SS));
  for (let iy = y0; iy <= y1; iy++) {
    const py = iy / SS;
    for (let ix = x0; ix <= x1; ix++) {
      const pxx = ix / SS;
      const cx = Math.min(Math.max(pxx, x + r), x + w - r);
      const cy = Math.min(Math.max(py, y + r), y + h - r);
      const dx = pxx - cx;
      const dy = py - cy;
      if (dx * dx + dy * dy <= r * r) blend(ix, iy, col);
    }
  }
}

function thickLine(x1: number, y1: number, x2: number, y2: number, w: number, col: RGBA): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const hw = w / 2 + 1;
  const x0 = Math.max(0, Math.floor((Math.min(x1, x2) - hw) * SS));
  const x1b = Math.min(IW - 1, Math.ceil((Math.max(x1, x2) + hw) * SS));
  const y0 = Math.max(0, Math.floor((Math.min(y1, y2) - hw) * SS));
  const y1b = Math.min(IH - 1, Math.ceil((Math.max(y1, y2) + hw) * SS));
  for (let iy = y0; iy <= y1b; iy++) {
    const y = iy / SS;
    for (let ix = x0; ix <= x1b; ix++) {
      const x = ix / SS;
      let t = len2 === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const nx = x1 + t * dx - x;
      const ny = y1 + t * dy - y;
      if (nx * nx + ny * ny <= hw * hw) blend(ix, iy, col);
    }
  }
}

function polyline(pts: Pt[], w: number, col: RGBA): void {
  for (let i = 0; i < pts.length - 1; i++) {
    thickLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, col);
  }
}

// Sampled quadratic bezier.
function quad(p0: Pt, p1: Pt, p2: Pt, n = 24): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return out;
}

function heart(cx: number, cy: number, s: number, col: RGBA): void {
  const pts: Pt[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([cx + (x / 16) * s, cy - (y / 16) * s]);
  }
  poly(pts, col);
}

function pawPrint(cx: number, cy: number, s: number, rot: number, col: RGBA): void {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const rotPt = (dx: number, dy: number): Pt => [
    cx + dx * cos - dy * sin,
    cy + dx * sin + dy * cos,
  ];
  const pad = rotPt(0, 0.22 * s);
  ellipse(pad[0], pad[1], 0.34 * s, 0.26 * s, rot, col);
  const toes: Pt[] = [rotPt(-0.3 * s, -0.22 * s), rotPt(0, -0.34 * s), rotPt(0.3 * s, -0.22 * s)];
  for (const t of toes) ellipse(t[0], t[1], 0.13 * s, 0.16 * s, rot, col);
}

function sparkle(cx: number, cy: number, r: number, col: RGBA): void {
  const pts: Pt[] = [];
  const k = 0.22;
  pts.push([cx, cy - r]);
  pts.push([cx + r * k, cy - r * k]);
  pts.push([cx + r, cy]);
  pts.push([cx + r * k, cy + r * k]);
  pts.push([cx, cy + r]);
  pts.push([cx - r * k, cy + r * k]);
  pts.push([cx - r, cy]);
  pts.push([cx - r * k, cy - r * k]);
  poly(pts, col);
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
const FUR = c(243, 184, 119); // golden puppy fur
const FUR_DARK = c(201, 138, 75); // floppy ears
const FUR_EAR_IN = c(224, 162, 102); // inner ear
const FUR_LIGHT = c(255, 246, 232); // muzzle / chest cream
const OUTLINE = c(176, 112, 54); // soft brown outline
const NOSE = c(74, 46, 34);
const EYE_DARK = c(58, 36, 24);
const PINK = c(255, 127, 168); // bow
const PINK_DARK = c(230, 92, 138);
const TONGUE = c(255, 158, 187);
const BLUSH = c(255, 179, 198, 140);
const WHITE = c(255, 253, 248);
const HIGHLIGHT = c(255, 255, 255);

// ---------------------------------------------------------------------------
// Background: warm gradient + glow + bokeh + faint hearts and paw prints.
// ---------------------------------------------------------------------------
function drawBackground(): void {
  // Vertical gradient, three stops, plus a soft radial glow behind the head.
  const top: RGBA = c(255, 243, 228);
  const mid: RGBA = c(255, 228, 217);
  const bot: RGBA = c(255, 211, 224);
  for (let iy = 0; iy < IH; iy++) {
    const y = iy / SS / H;
    let base: RGBA;
    if (y < 0.5) {
      const t = y / 0.5;
      base = [
        Math.round(top[0] + (mid[0] - top[0]) * t),
        Math.round(top[1] + (mid[1] - top[1]) * t),
        Math.round(top[2] + (mid[2] - top[2]) * t),
        255,
      ];
    } else {
      const t = (y - 0.5) / 0.5;
      base = [
        Math.round(mid[0] + (bot[0] - mid[0]) * t),
        Math.round(mid[1] + (bot[1] - mid[1]) * t),
        Math.round(mid[2] + (bot[2] - mid[2]) * t),
        255,
      ];
    }
    // Radial glow centred on the puppy's face.
    const gy = iy / SS - 480;
    for (let ix = 0; ix < IW; ix++) {
      const gx = ix / SS - 512;
      const d = Math.sqrt(gx * gx + gy * gy) / 620;
      const glow = Math.max(0, 1 - d);
      const lift = glow * glow * 14;
      const i = (iy * IW + ix) * 4;
      px[i] = Math.min(255, base[0] + lift);
      px[i + 1] = Math.min(255, base[1] + lift);
      px[i + 2] = Math.min(255, base[2] + lift * 0.6);
      px[i + 3] = 255;
    }
  }

  // Soft bokeh circles.
  const bokeh: Array<[number, number, number, RGBA]> = [];
  for (let i = 0; i < 16; i++) {
    const x = 40 + rand() * 944;
    const y = 40 + rand() * 944;
    const r = 18 + rand() * 72;
    const warm = rand() > 0.5;
    const col = warm ? c(255, 190, 150, 26 + Math.floor(rand() * 30)) : c(255, 255, 255, 30 + Math.floor(rand() * 36));
    bokeh.push([x, y, r, col]);
  }
  for (const [x, y, r, col] of bokeh) circle(x, y, r, col);

  // Faint floating hearts and paw prints near the edges.
  const decoPink = c(255, 150, 180, 42);
  heart(120, 150, 26, decoPink);
  heart(905, 210, 20, decoPink);
  heart(880, 830, 24, decoPink);
  heart(150, 800, 18, decoPink);
  heart(950, 480, 16, decoPink);
  pawPrint(90, 430, 34, -0.4, c(214, 140, 110, 36));
  pawPrint(930, 620, 30, 0.5, c(214, 140, 110, 36));
  pawPrint(700, 110, 26, 0.2, c(214, 140, 110, 30));
}

// ---------------------------------------------------------------------------
// The puppy.
// ---------------------------------------------------------------------------
function drawPuppy(): void {
  // Soft ground shadow.
  ellipse(512, 985, 330, 42, 0, c(190, 110, 80, 40));

  // ---- Chest / sitting body (behind the head) ----
  ellipse(512, 905, 268, 185, 0, FUR);
  // Cream chest patch.
  ellipse(512, 930, 180, 130, 0, FUR_LIGHT);

  // ---- Floppy ears (behind the head, flopping wide so they read clearly) ----
  // Left ear.
  blob(
    [
      [308, 262],
      [196, 320],
      [152, 460],
      [168, 610],
      [222, 686],
      [300, 656],
      [338, 520],
      [348, 380],
      [344, 296],
    ],
    FUR_DARK,
  );
  // Right ear.
  blob(
    [
      [716, 262],
      [828, 320],
      [872, 460],
      [856, 610],
      [802, 686],
      [724, 656],
      [686, 520],
      [676, 380],
      [680, 296],
    ],
    FUR_DARK,
  );
  // Inner ears.
  blob(
    [
      [296, 330],
      [232, 400],
      [216, 510],
      [238, 606],
      [282, 566],
      [302, 430],
      [306, 356],
    ],
    FUR_EAR_IN,
  );
  blob(
    [
      [728, 330],
      [792, 400],
      [808, 510],
      [786, 606],
      [742, 566],
      [722, 430],
      [718, 356],
    ],
    FUR_EAR_IN,
  );

  // ---- Head (soft outline first, then fur) ----
  ellipse(512, 500, 292, 272, 0, OUTLINE);
  ellipse(512, 497, 284, 264, 0, FUR);

  // Forehead tuft: three little swirls on top.
  polyline(
    [
      [470, 246],
      [462, 222],
      [472, 200],
    ],
    9,
    FUR_DARK,
  );
  polyline(
    [
      [512, 238],
      [512, 210],
      [524, 190],
    ],
    9,
    FUR_DARK,
  );
  polyline(
    [
      [554, 246],
      [562, 222],
      [552, 200],
    ],
    9,
    FUR_DARK,
  );

  // White blaze down the forehead.
  blob(
    [
      [512, 268],
      [486, 300],
      [492, 350],
      [512, 392],
      [532, 350],
      [538, 300],
    ],
    c(255, 250, 240, 235),
  );

  // ---- Blush (under the eyes, before muzzle so muzzle overlaps a touch) ----
  ellipse(322, 622, 46, 34, -0.15, BLUSH);
  ellipse(702, 622, 46, 34, 0.15, BLUSH);

  // ---- Muzzle ----
  ellipse(512, 648, 178, 118, 0, FUR_LIGHT);

  // ---- Nose ----
  blob(
    [
      [452, 588],
      [476, 576],
      [512, 572],
      [548, 576],
      [572, 588],
      [560, 626],
      [534, 652],
      [512, 658],
      [490, 652],
      [464, 626],
    ],
    NOSE,
  );
  // Nose shine.
  ellipse(488, 594, 20, 12, -0.4, c(255, 255, 255, 200));
  ellipse(536, 606, 8, 5, -0.4, c(255, 255, 255, 150));

  // ---- Mouth + tongue ----
  polyline(quad([512, 660], [512, 688], [512, 700], 8), 7, NOSE);
  // Smile curves.
  polyline(quad([512, 698], [482, 716], [452, 694], 16), 7, NOSE);
  polyline(quad([512, 698], [542, 716], [572, 694], 16), 7, NOSE);
  // Tongue lolling out, slightly to the puppy's left.
  blob(
    [
      [482, 706],
      [470, 736],
      [472, 776],
      [492, 800],
      [512, 806],
      [532, 800],
      [552, 776],
      [554, 736],
      [542, 706],
    ],
    TONGUE,
  );
  polyline(
    [
      [512, 726],
      [512, 786],
    ],
    5,
    c(230, 110, 150, 180),
  );

  // ---- Eyes: huge, glossy, with catchlights ----
  drawEye(395, 470, -1);
  drawEye(629, 470, 1);

  // ---- Eyebrows (happy, raised) ----
  polyline(quad([352, 386], [392, 366], [436, 382], 14), 9, c(150, 95, 50));
  polyline(quad([588, 382], [632, 366], [672, 386], 14), 9, c(150, 95, 50));

  // ---- Freckles on the muzzle ----
  const freckle = c(190, 130, 90, 170);
  circle(430, 640, 4, freckle);
  circle(452, 660, 4, freckle);
  circle(420, 668, 3.5, freckle);
  circle(594, 640, 4, freckle);
  circle(572, 660, 4, freckle);
  circle(604, 668, 3.5, freckle);

  // ---- Pink bow on the right ear ----
  drawBow(724, 322, 1);

  // ---- Front paws at the bottom ----
  drawPaw(378, 948, -1);
  drawPaw(646, 948, 1);

  // ---- Sparkles ----
  sparkle(300, 330, 16, c(255, 255, 255, 230));
  sparkle(736, 250, 12, c(255, 240, 170, 230));
  sparkle(838, 430, 13, c(255, 255, 255, 210));
  sparkle(196, 560, 11, c(255, 255, 255, 200));

  // ---- Tiny daisy by the right paw ----
  drawDaisy(852, 918, 26);
}

function drawEye(cx: number, cy: number, side: number): void {
  // Eye white (big and round — the "aww" is in the eyes).
  ellipse(cx, cy, 80, 90, 0, WHITE);
  // Iris.
  circle(cx, cy + 6, 58, EYE_DARK);
  // Iris rim light (bottom arc hint).
  ellipse(cx, cy + 26, 44, 30, 0, c(120, 70, 40, 90));
  // Big catchlight, upper side.
  circle(cx - 24, cy - 26, 22, HIGHLIGHT);
  circle(cx + 20, cy + 22, 10, c(255, 255, 255, 220));
  // Upper lid line, thin so it reads as a lid, not a second brow.
  polyline(quad([cx - 72, cy - 52], [cx, cy - 88], [cx + 72, cy - 52], 20), 6, c(120, 72, 38));
  // Eyelashes fanning out on the outer top corner.
  const ox = cx + side * 66;
  const oy = cy - 62;
  polyline(
    [
      [ox, oy],
      [ox + side * 26, oy - 22],
    ],
    7,
    EYE_DARK,
  );
  polyline(
    [
      [ox - side * 4, oy + 12],
      [ox + side * 30, oy - 2],
    ],
    7,
    EYE_DARK,
  );
  polyline(
    [
      [ox - side * 12, oy + 26],
      [ox + side * 22, oy + 22],
    ],
    6,
    EYE_DARK,
  );
}

function drawBow(cx: number, cy: number, side: number): void {
  // Two loops.
  blob(
    [
      [cx, cy],
      [cx - side * 58, cy - 34],
      [cx - side * 66, cy + 6],
      [cx - side * 58, cy + 34],
      [cx, cy + 10],
    ],
    PINK,
  );
  blob(
    [
      [cx, cy],
      [cx + side * 58, cy - 34],
      [cx + side * 66, cy + 6],
      [cx + side * 58, cy + 34],
      [cx, cy + 10],
    ],
    PINK,
  );
  // Tails.
  poly(
    [
      [cx - side * 8, cy + 8],
      [cx - side * 34, cy + 52],
      [cx - side * 14, cy + 56],
    ],
    PINK_DARK,
  );
  poly(
    [
      [cx + side * 8, cy + 8],
      [cx + side * 34, cy + 52],
      [cx + side * 14, cy + 56],
    ],
    PINK_DARK,
  );
  // Knot.
  circle(cx, cy, 16, PINK_DARK);
  circle(cx - 5, cy - 5, 5, c(255, 255, 255, 160));
}

function drawPaw(cx: number, cy: number, side: number): void {
  // Paw pad shape.
  ellipse(cx, cy, 96, 58, 0, FUR_LIGHT);
  // Toe separations.
  const toe = c(176, 112, 54, 200);
  polyline(
    [
      [cx - 34, cy - 34],
      [cx - 30, cy + 6],
    ],
    5,
    toe,
  );
  polyline(
    [
      [cx + 2, cy - 40],
      [cx + 2, cy + 8],
    ],
    5,
    toe,
  );
  polyline(
    [
      [cx + 38, cy - 34],
      [cx + 34, cy + 6],
    ],
    5,
    toe,
  );
  // Pink toe beans peeking at the front edge.
  circle(cx - 34, cy + 34, 10, c(255, 150, 180, 220));
  circle(cx, cy + 38, 10, c(255, 150, 180, 220));
  circle(cx + 34, cy + 34, 10, c(255, 150, 180, 220));
  void side;
}

function drawDaisy(cx: number, cy: number, r: number): void {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px2 = cx + Math.cos(a) * r * 0.62;
    const py2 = cy + Math.sin(a) * r * 0.62;
    ellipse(px2, py2, r * 0.34, r * 0.34, 0, WHITE);
  }
  circle(cx, cy, r * 0.3, c(255, 200, 60));
  // Stem.
  polyline(
    [
      [cx, cy + r * 0.8],
      [cx - 6, cy + r * 1.7],
    ],
    6,
    c(90, 160, 90),
  );
}

// ---------------------------------------------------------------------------
// Downsample + PNG encode (RGBA8, filter 0, zlib level 9).
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  // Box-downsample the supersampled canvas to W x H.
  const rgba = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * IW + (x * SS + sx)) * 4;
          r += px[i];
          g += px[i + 1];
          b += px[i + 2];
          a += px[i + 3];
        }
      }
      const n = SS * SS;
      const o = (y * W + x) * 4;
      rgba[o] = Math.round(r / n);
      rgba[o + 1] = Math.round(g / n);
      rgba[o + 2] = Math.round(b / n);
      rgba[o + 3] = Math.round(a / n);
    }
  }

  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: None
    rgba.copy(raw, y * (1 + W * 4) + 1, y * W * 4, (y + 1) * W * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function main(): void {
  const outDir = process.env.OUTPUT_DIR ?? "/output";
  fillAll(c(255, 243, 228));
  drawBackground();
  drawPuppy();
  const png = encodePng();
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H}, sha256 ${sha})`);
}

main();
