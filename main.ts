// Cutest Kitten Picture Showdown — "First Sunbeam"
// A tiny orange tabby kitten on a windowsill, reaching for a butterfly
// in a warm morning sunbeam. Procedural rasterizer, stdlib only.
// Deterministic: fixed seed, no Date / Math.random / timezone in output.
// Node 22, TypeScript as-is. Writes one 1024x1024 PNG to
// MAKEFUN_OUTPUT_DIR (or /output when present, else ./out)/entry.png.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SEED = 20261202;

// ---------- deterministic PRNG + value noise ----------
function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
function hash2(ix: number, iy: number): number {
  let h = (ix * 374761393 + iy * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296);
}
function smooth(t: number): number { return t * t * (3 - 2 * t); }
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  const u = smooth(fx), v = smooth(fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number): number {
  return vnoise(x, y) * 0.6 + vnoise(x * 2.13 + 7.7, y * 2.13 + 3.1) * 0.28
    + vnoise(x * 4.31 + 13.3, y * 4.31 + 9.4) * 0.12;
}

// ---------- small helpers ----------
const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB =>
  [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// Signed-distance helpers (negative = inside).
function sdEllipse(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  const dx = (x - cx) / rx, dy = (y - cy) / ry;
  return (Math.hypot(dx, dy) - 1) * Math.min(rx, ry);
}
function sdCircle(x: number, y: number, cx: number, cy: number, r: number): number {
  return Math.hypot(x - cx, y - cy) - r;
}
function sdCapsule(x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number): number {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}
function sdRoundRect(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number): number {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSeg(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay || 1), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}
// Point-in-triangle signed distance (negative inside).
function sdTriangle(x: number, y: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const d1 = sdSeg(x, y, ax, ay, bx, by);
  const d2 = sdSeg(x, y, bx, by, cx, cy);
  const d3 = sdSeg(x, y, cx, cy, ax, ay);
  const d = Math.min(d1, d2, d3);
  const sign = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const sign2 = (cx - bx) * (y - by) - (cy - by) * (x - bx);
  const sign3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
  const inside = (sign >= 0 && sign2 >= 0 && sign3 >= 0) || (sign <= 0 && sign2 <= 0 && sign3 <= 0);
  return inside ? -d : d;
}

// ---------- palette ----------
const WALL_TOP: RGB = [253, 238, 214];
const WALL_BOT: RGB = [244, 214, 178];
const SKY_TOP: RGB = [176, 214, 238];
const SKY_BOT: RGB = [232, 224, 182];
const GARDEN: RGB = [132, 186, 112];
const GARDEN_DARK: RGB = [92, 156, 88];
const FRAME: RGB = [255, 251, 242];
const SILL: RGB = [196, 148, 98];
const SILL_DARK: RGB = [168, 122, 76];
const FUR: RGB = [232, 146, 62];
const FUR_DARK: RGB = [198, 110, 38];
const FUR_LIGHT: RGB = [250, 196, 120];
const CREAM: RGB = [255, 232, 196];
const CREAM_SOFT: RGB = [255, 240, 214];
const PINK: RGB = [244, 150, 158];
const PINK_SOFT: RGB = [250, 190, 188];
const IRIS: RGB = [214, 138, 32];
const IRIS_DARK: RGB = [150, 88, 16];
const BUTTERFLY: RGB = [255, 178, 92];
const YARN: RGB = [214, 110, 122];
const SUN: RGB = [255, 214, 130];

// Seeded bokeh dots (garden + sunbeam dust), fixed order.
interface Dot { x: number; y: number; r: number; a: number; c: RGB }
const gardenDots: Dot[] = [];
for (let i = 0; i < 26; i++) {
  gardenDots.push({
    x: 130 + rand() * 764, y: 480 + rand() * 300, r: 18 + rand() * 46,
    a: 0.10 + rand() * 0.14, c: rand() < 0.5 ? GARDEN : GARDEN_DARK,
  });
}
const dustDots: Dot[] = [];
for (let i = 0; i < 42; i++) {
  // along the sunbeam band (line from (150,0) to (640,1024)), kept
  // inside the window so no dust floats on the wall below the sill
  const t = rand() * 0.72;
  const cx = lerp(150, 640, t) + (rand() - 0.5) * 300;
  const cy = t * 1024 + (rand() - 0.5) * 60;
  dustDots.push({ x: cx, y: cy, r: 2 + rand() * 7, a: 0.25 + rand() * 0.45, c: [255, 236, 190] });
}
const bokehDots: Dot[] = [];
for (let i = 0; i < 14; i++) {
  // only in the window corners, never over the kitten
  const left = rand() < 0.5;
  bokehDots.push({
    x: left ? 140 + rand() * 160 : 724 + rand() * 170,
    y: 120 + rand() * 560, r: 8 + rand() * 22,
    a: 0.10 + rand() * 0.16, c: [255, 244, 214],
  });
}

// ---------- pixel buffer ----------
const img = new Float32Array(W * H * 3);
function blendAt(idx: number, col: RGB, a: number): void {
  if (a <= 0) return;
  if (a > 1) a = 1;
  const o = idx * 3;
  img[o] = lerp(img[o], col[0], a);
  img[o + 1] = lerp(img[o + 1], col[1], a);
  img[o + 2] = lerp(img[o + 2], col[2], a);
}
function shapeAlpha(d: number, feather: number): number {
  return 1 - sstep(0, feather, d);
}

// Kitten geometry (head centre 512,470 r~205; body centre 512,735).
const HEAD = { cx: 512, cy: 470, r: 205 };
function furEdge(x: number, y: number): number {
  // gentle fur fuzz on the head/body outline
  const ang = Math.atan2(y - HEAD.cy, x - HEAD.cx);
  return (fbm(Math.cos(ang) * 2.2 + 5, Math.sin(ang) * 2.2 + 5) - 0.5) * 9;
}
function headDist(x: number, y: number): number {
  const d = sdCircle(x, y, HEAD.cx, HEAD.cy, HEAD.r) - furEdge(x, y) * 0.55;
  // slightly wider cheeks: blend a lower ellipse
  const cheek = sdEllipse(x, y, 512, 520, 196, 178);
  return Math.min(d, cheek);
}
function bodyDist(x: number, y: number): number {
  const d = sdEllipse(x, y, 512, 742, 212, 158) - (fbm(x * 0.02, y * 0.02) - 0.5) * 7;
  return d;
}

// Stripes as soft capsules (drawn over fur).
const stripes: [number, number, number, number, number, number][] = [
  // forehead (x1,y1,x2,y2,width,alpha)
  [480, 302, 474, 332, 7, 0.24], [512, 294, 512, 326, 7, 0.24], [544, 302, 550, 332, 7, 0.24],
  // head sides
  [330, 420, 356, 452, 8, 0.22], [694, 420, 668, 452, 8, 0.22],
  // body
  [392, 660, 430, 730, 10, 0.20], [632, 660, 594, 730, 10, 0.20],
  [360, 760, 420, 800, 9, 0.16], [664, 760, 604, 800, 9, 0.16],
  // tail bands
  [800, 742, 828, 716, 9, 0.26], [838, 690, 856, 660, 8, 0.26],
  // raised leg
  [668, 560, 692, 520, 7, 0.20], [700, 480, 716, 446, 7, 0.20],
];

function render(): void {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const o = idx * 3;
      const t = y / (H - 1);
      // 1. wall
      let col: RGB = mix(WALL_TOP, WALL_BOT, t);
      img[o] = col[0]; img[o + 1] = col[1]; img[o + 2] = col[2];

      // 2. window (rounded rect) — sky + garden
      const win = sdRoundRect(x, y, 96, 64, 928, 800, 26);
      if (win < 40) {
        const sky = mix(SKY_TOP, SKY_BOT, clamp((y - 64) / 736, 0, 1));
        const gardenMix = sstep(400, 640, y);
        let wc: RGB = mix(sky, GARDEN, gardenMix * 0.95);
        // garden bokeh blobs
        for (const d of gardenDots) {
          const dd = sdCircle(x, y, d.x, d.y, d.r);
          const a = shapeAlpha(dd, d.r * 0.9) * d.a;
          if (a > 0) wc = mix(wc, d.c, a);
        }
        // soft clouds
        const cl = fbm(x * 0.006 + 3, y * 0.008);
        if (y < 420) wc = mix(wc, [255, 255, 255], sstep(0.62, 0.85, cl) * 0.35 * (1 - y / 420));
        blendAt(idx, wc, shapeAlpha(win, 12));
      }
      // window frame + mullions
      const frameD = sdRoundRect(x, y, 96, 64, 928, 800, 26);
      const frameRing = sdRoundRect(x, y, 112, 80, 912, 784, 18);
      if (frameD < 0 && frameRing > 0) blendAt(idx, FRAME, 1);
      const mullV = sdRoundRect(x, y, 500, 80, 524, 784, 6);
      const mullH = sdRoundRect(x, y, 112, 408, 912, 432, 6);
      if (frameD < -4) {
        blendAt(idx, FRAME, shapeAlpha(mullV, 4) * 0.95);
        blendAt(idx, FRAME, shapeAlpha(mullH, 4) * 0.95);
      }
      // sheer curtain edges inside window
      const curtL = sstep(96, 190, x) * sstep(928, 830, x);
      if (frameD < -2 && y < 800) {
        const wob = fbm(x * 0.03, y * 0.012) * 26;
        const edge = Math.min(x - 96 - wob, 928 - x - wob);
        blendAt(idx, [255, 252, 246], sstep(90, 10, edge) * 0.30 * (frameD < -2 ? 1 : 0));
        void curtL;
      }

      // 3. sunbeam (diagonal band, additive warm light)
      {
        // line from (150,0) to (640,1024)
        const dx = 490, dy = 1024;
        const len2 = dx * dx + dy * dy;
        const tt = clamp(((x - 150) * dx + y * dy) / len2, 0, 1);
        const px = 150 + dx * tt, py = dy * tt;
        const dist = Math.hypot(x - px, y - py);
        const band = (1 - sstep(100, 260, dist)) * 0.26;
        if (band > 0) blendAt(idx, SUN, band);
        // soft glow top-left
        const glow = Math.max(0, 1 - Math.hypot(x - 170, y - 60) / 620);
        blendAt(idx, [255, 226, 160], glow * glow * 0.16);
      }

      // 4. windowsill
      const sill = sdRoundRect(x, y, 60, 796, 964, 872, 10);
      if (sill < 30) {
        const wood: RGB = mix(SILL, SILL_DARK, sstep(796, 872, y));
        const grain = fbm(x * 0.02, y * 0.09);
        const wc2: RGB = mix(wood, SILL_DARK, sstep(0.55, 0.8, grain) * 0.25);
        blendAt(idx, wc2, shapeAlpha(sill, 22));
        // sill top highlight
        blendAt(idx, [255, 226, 180], shapeAlpha(sdCapsule(x, y, 70, 800, 954, 800, 4), 5) * 0.5);
      }

      // 5. yarn ball (left, on the sill) + loose thread
      {
        const yd = sdCircle(x, y, 178, 812, 56);
        if (yd < 26) {
          const wrap = Math.sin((x * 0.16 + y * 0.10) * 1.0 + Math.sin(y * 0.05) * 2);
          let yc: RGB = mix(YARN, [236, 150, 156], sstep(0.2, 0.9, wrap) * 0.55);
          const hi = sdCircle(x, y, 158, 788, 20);
          yc = mix(yc, [255, 220, 220], shapeAlpha(hi, 18) * 0.55);
          const sh = sdCircle(x, y, 196, 834, 22);
          yc = mix(yc, [150, 70, 80], shapeAlpha(sh, 18) * 0.4);
          blendAt(idx, yc, shapeAlpha(yd, 20));
        }
        const th = sdCapsule(x, y, 228, 830, 330, 852, 5);
        blendAt(idx, YARN, shapeAlpha(th, 5) * 0.9);
        const th2 = sdCapsule(x, y, 330, 852, 392, 838, 4);
        blendAt(idx, YARN, shapeAlpha(th2, 4) * 0.9);
      }

      // 6. tail (curled around the right side, behind body)
      {
        const t1 = sdCapsule(x, y, 690, 830, 800, 800, 24);
        const t2 = sdCapsule(x, y, 800, 800, 852, 730, 21);
        const t3 = sdCapsule(x, y, 852, 730, 822, 668, 17);
        const td = Math.min(t1, t2, t3);
        if (td < 18) {
          let tc: RGB = FUR;
          const tip = sdCircle(x, y, 820, 664, 20);
          tc = mix(tc, FUR_LIGHT, shapeAlpha(tip, 20) * 0.6);
          const shade = sstep(700, 850, y);
          tc = mix(tc, FUR_DARK, shade * 0.18);
          blendAt(idx, tc, shapeAlpha(td, 16));
        }
      }

      // 7. body
      {
        const bd = bodyDist(x, y);
        if (bd < 22) {
          let bc: RGB = FUR;
          // fur mottling
          const n = fbm(x * 0.03, y * 0.03);
          bc = mix(bc, FUR_LIGHT, sstep(0.66, 0.88, n) * 0.22);
          bc = mix(bc, FUR_DARK, sstep(0.36, 0.14, n) * 0.14);
          // warm rim light on the left
          const rim = sstep(-30, -160, x - 512) * sstep(500, 900, y);
          bc = mix(bc, [255, 214, 140], rim * 0.28);
          // soft shadow at the bottom
          bc = mix(bc, FUR_DARK, sstep(800, 890, y) * 0.25);
          blendAt(idx, bc, shapeAlpha(bd, 18));
        }
        // cream chest
        const chest = sdEllipse(x, y, 512, 762, 118, 108);
        if (chest < 16) blendAt(idx, CREAM, shapeAlpha(chest, 14) * 0.92);
      }

      // (raised front paw is drawn after the head, section 12b, so it
      // stays visible in front of the cheek while reaching for the butterfly)
      // resting front paw + hind paws on the sill
      {
        const rp = sdEllipse(x, y, 428, 838, 58, 38);
        if (rp < 14) blendAt(idx, FUR, shapeAlpha(rp, 12));
        const hp1 = sdEllipse(x, y, 350, 852, 62, 34);
        if (hp1 < 14) blendAt(idx, FUR, shapeAlpha(hp1, 12));
        const hp2 = sdEllipse(x, y, 676, 852, 62, 34);
        if (hp2 < 14) blendAt(idx, FUR, shapeAlpha(hp2, 12));
      }

      // 9. ears (behind head)
      {
        const eL = sdTriangle(x, y, 336, 372, 388, 238, 462, 332);
        const eR = sdTriangle(x, y, 688, 372, 636, 238, 562, 332);
        const ear = Math.min(eL, eR);
        if (ear < 16) {
          let ec: RGB = FUR;
          const n = fbm(x * 0.05, y * 0.05);
          ec = mix(ec, FUR_LIGHT, sstep(0.6, 0.85, n) * 0.25);
          blendAt(idx, ec, shapeAlpha(ear, 13));
        }
        // inner ears (pink)
        const iL = sdTriangle(x, y, 364, 352, 390, 272, 438, 326);
        const iR = sdTriangle(x, y, 660, 352, 634, 272, 586, 326);
        const inner = Math.min(iL, iR);
        if (inner < 10) blendAt(idx, PINK, shapeAlpha(inner, 9) * 0.9);
      }

      // 10. head
      {
        const hd = headDist(x, y);
        if (hd < 22) {
          let hc: RGB = FUR;
          const n = fbm(x * 0.028, y * 0.028);
          hc = mix(hc, FUR_LIGHT, sstep(0.66, 0.88, n) * 0.24);
          hc = mix(hc, FUR_DARK, sstep(0.36, 0.14, n) * 0.13);
          // sunbeam rim light from the upper left
          const rim = sstep(0, -1, (x - 512) / 205) * 0.5 + sstep(0, -1, (y - 470) / 205) * 0.5;
          hc = mix(hc, [255, 216, 142], clamp(rim, 0, 1) * 0.30);
          // lower shadow
          hc = mix(hc, FUR_DARK, sstep(560, 660, y) * 0.16);
          blendAt(idx, hc, shapeAlpha(hd, 18));
        }
        // cream muzzle patch
        const mz = sdEllipse(x, y, 512, 566, 96, 62);
        if (mz < 14) blendAt(idx, CREAM_SOFT, shapeAlpha(mz, 12) * 0.95);
        // forehead cream patch
        const fh = sdEllipse(x, y, 512, 330, 78, 42);
        if (fh < 12) blendAt(idx, CREAM_SOFT, shapeAlpha(fh, 10) * 0.15);
      }

      // 11. tabby stripes (soft, over fur)
      for (const [ax, ay, bx, by, w, a] of stripes) {
        const sd = sdCapsule(x, y, ax, ay, bx, by, w);
        if (sd < 8) blendAt(idx, FUR_DARK, shapeAlpha(sd, 7) * a);
      }

      // 12. face — eyes, nose, mouth, whiskers, blush
      {
        // eye whites + amber irises, looking up-right at the butterfly
        for (const ex of [430, 594]) {
          const ew = sdEllipse(x, y, ex, 448, 54, 60);
          if (ew < 12) blendAt(idx, [255, 252, 244], shapeAlpha(ew, 10));
          const ir = sdEllipse(x, y, ex + 10, 438, 40, 46);
          if (ir < 10) {
            let ic: RGB = mix(IRIS_DARK, IRIS, sstep(46, 0, Math.hypot(x - (ex + 10), y - 438)));
            // iris radial streaks
            const ang = Math.atan2(y - 438, x - (ex + 10));
            const streak = fbm(Math.cos(ang) * 3 + ex, Math.sin(ang) * 3);
            ic = mix(ic, [240, 180, 70], sstep(0.55, 0.8, streak) * 0.35);
            blendAt(idx, ic, shapeAlpha(ir, 8) * 0.98);
          }
          const pu = sdEllipse(x, y, ex + 12, 436, 15, 22);
          if (pu < 8) blendAt(idx, [24, 16, 12], shapeAlpha(pu, 6));
          const hl = sdCircle(x, y, ex + 24, 420, 13);
          if (hl < 8) blendAt(idx, [255, 255, 255], shapeAlpha(hl, 6) * 0.95);
          const hl2 = sdCircle(x, y, ex - 2, 458, 6);
          if (hl2 < 5) blendAt(idx, [255, 255, 255], shapeAlpha(hl2, 4) * 0.7);
        }
        // blush
        for (const bx of [408, 616]) {
          const bl = sdEllipse(x, y, bx, 540, 34, 20);
          if (bl < 12) blendAt(idx, PINK_SOFT, shapeAlpha(bl, 10) * 0.45);
        }
        // nose (pink, soft triangle)
        const nose = sdTriangle(x, y, 492, 522, 532, 522, 512, 546);
        if (nose < 8) blendAt(idx, PINK, shapeAlpha(nose, 6) * 0.95);
        // mouth: small soft curve under the nose
        const m1 = sdCapsule(x, y, 512, 548, 496, 562, 3);
        const m2 = sdCapsule(x, y, 512, 548, 528, 562, 3);
        blendAt(idx, [150, 80, 70], shapeAlpha(m1, 3) * 0.6);
        blendAt(idx, [150, 80, 70], shapeAlpha(m2, 3) * 0.6);
        // whiskers (short, thin, pale)
        const whisk: [number, number, number, number][] = [
          [424, 542, 330, 522], [424, 556, 336, 552], [424, 568, 342, 580],
          [600, 542, 694, 522], [600, 556, 688, 552], [600, 568, 682, 580],
        ];
        for (const [ax, ay, bx, by] of whisk) {
          const wd = sdCapsule(x, y, ax, ay, bx, by, 1.8);
          blendAt(idx, [255, 244, 226], shapeAlpha(wd, 2) * 0.55);
        }
      }

      // 12b. raised front paw — in front of the cheek, reaching up-right
      // toward the butterfly at (727, 240)
      {
        const pd = sdCapsule(x, y, 622, 690, 716, 420, 32);
        if (pd < 18) {
          let pc: RGB = FUR;
          const n = fbm(x * 0.04 + 9, y * 0.04);
          pc = mix(pc, FUR_LIGHT, sstep(0.66, 0.88, n) * 0.22);
          blendAt(idx, pc, shapeAlpha(pd, 14));
        }
        const paw = sdEllipse(x, y, 730, 386, 36, 42);
        if (paw < 16) {
          blendAt(idx, FUR, shapeAlpha(paw, 12));
          // pink toe beans on the front of the paw, not on top
          const bean = sdEllipse(x, y, 732, 402, 14, 9);
          blendAt(idx, PINK_SOFT, shapeAlpha(bean, 6) * 0.85);
          // toe lines
          const toe1 = sdCapsule(x, y, 720, 372, 718, 388, 2);
          const toe2 = sdCapsule(x, y, 736, 372, 736, 388, 2);
          blendAt(idx, FUR_DARK, shapeAlpha(toe1, 2) * 0.5);
          blendAt(idx, FUR_DARK, shapeAlpha(toe2, 2) * 0.5);
        }
      }

      // 13. butterfly above the raised paw
      {
        const wl = sdEllipse(x, y, 704, 240, 30, 22);
        const wr = sdEllipse(x, y, 750, 240, 30, 22);
        const wl2 = sdEllipse(x, y, 709, 262, 20, 14);
        const wr2 = sdEllipse(x, y, 745, 262, 20, 14);
        const wing = Math.min(wl, wr, wl2, wr2);
        if (wing < 10) {
          let bc: RGB = BUTTERFLY;
          const spot = sdCircle(x, y, 704, 238, 8);
          bc = mix(bc, [255, 244, 220], shapeAlpha(spot, 6) * 0.8);
          const spot2 = sdCircle(x, y, 750, 238, 8);
          bc = mix(bc, [255, 244, 220], shapeAlpha(spot2, 7) * 0.8);
          blendAt(idx, bc, shapeAlpha(wing, 8) * 0.97);
        }
        const bd = sdCapsule(x, y, 727, 226, 727, 266, 4);
        blendAt(idx, [70, 44, 30], shapeAlpha(bd, 3) * 0.95);
        const a1 = sdCapsule(x, y, 727, 226, 718, 210, 1.5);
        const a2 = sdCapsule(x, y, 727, 226, 736, 210, 1.5);
        blendAt(idx, [70, 44, 30], shapeAlpha(a1, 2) * 0.9);
        blendAt(idx, [70, 44, 30], shapeAlpha(a2, 2) * 0.9);
      }

      // 14. sunbeam dust + bokeh sparkle
      for (const d of dustDots) {
        const dd = sdCircle(x, y, d.x, d.y, d.r);
        if (dd < 6) blendAt(idx, d.c, shapeAlpha(dd, 5) * d.a);
      }
      for (const d of bokehDots) {
        const dd = sdCircle(x, y, d.x, d.y, d.r);
        if (dd < 10) blendAt(idx, d.c, shapeAlpha(dd, 9) * d.a);
      }

      // 15. gentle warm vignette + fine grain (smooth noise keeps PNG small)
      {
        const dx = (x - 512) / 512, dy = (y - 512) / 512;
        const vig = Math.hypot(dx, dy);
        const v = sstep(0.75, 1.35, vig) * 0.14;
        if (v > 0) blendAt(idx, [120, 70, 40], v);
        const g = (fbm(x * 0.09, y * 0.09) - 0.5) * 5;
        img[o] = clamp(img[o] + g, 0, 255);
        img[o + 1] = clamp(img[o + 1] + g, 0, 255);
        img[o + 2] = clamp(img[o + 2] + g, 0, 255);
      }
    }
  }
}

// ---------- PNG encoder (zlib deflate, filter Up) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  const prev = new Uint8Array(W * 3);
  for (let y = 0; y < H; y++) {
    const rowStart = y * (1 + W * 3);
    raw[rowStart] = y === 0 ? 0 : 2; // filter: none for row 0, Up after
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = clamp(Math.round(img[o + c]), 0, 255);
        const px = x * 3 + c;
        raw[rowStart + 1 + px] = y === 0 ? v : (v - prev[px] + 256) & 0xff;
        prev[px] = v;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0)),
  ]);
}

function outputDir(): string {
  const env = process.env.MAKEFUN_OUTPUT_DIR;
  if (env) return env;
  try {
    mkdirSync("/output", { recursive: true });
    return "/output";
  } catch {
    return "./out";
  }
}

function main(): void {
  const t0 = Date.now();
  render();
  const png = encodePNG();
  const dir = outputDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "entry.png"), png);
  console.log(JSON.stringify({
    file: join(dir, "entry.png"), bytes: png.length,
    width: W, height: H, ms: Date.now() - t0,
  }));
}
main();
