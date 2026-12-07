#!/usr/bin/env node
// GPX -> compact track JSON for scroll-linked posts (see
// docs/javascripts/posts/san-joaquin-river-trail.js).
//
//   node bin/gpx-track.mjs <in.gpx> <out.json> [step_m=30]
//
// Keeps position, elevation, distance and elapsed time only; heart rate and
// the other Garmin extensions are deliberately dropped.
import fs from "node:fs";

const [src, out, stepArg] = process.argv.slice(2);
if (!src || !out) {
  console.error("usage: gpx-track.mjs <in.gpx> <out.json> [step_m]");
  process.exit(1);
}
const step = Number(stepArg ?? 30);
const xml = fs.readFileSync(src, "utf8");

const pts = [];
const re = /<trkpt lat="([^"]+)" lon="([^"]+)">([\s\S]*?)<\/trkpt>/g;
for (let m; (m = re.exec(xml)); ) {
  const ele = m[3].match(/<ele>([^<]+)/);
  const time = m[3].match(/<time>([^<]+)/);
  pts.push({
    lat: +m[1],
    lon: +m[2],
    ele: ele ? +ele[1] : NaN,
    t: time ? Date.parse(time[1]) / 1000 : NaN,
  });
}
if (pts.length < 2) throw new Error("no track points found");

const R = 6371000;
const rad = Math.PI / 180;
let d = 0;
pts[0].d = 0;
for (let i = 1; i < pts.length; i++) {
  const a = pts[i - 1];
  const b = pts[i];
  d += R * Math.hypot((b.lat - a.lat) * rad, (b.lon - a.lon) * rad * Math.cos(a.lat * rad));
  b.d = d;
}

// Light elevation smoothing (±5 samples) so the profile isn't barometer fuzz.
const ele = pts.map((_, i) => {
  let s = 0;
  let n = 0;
  for (let j = Math.max(0, i - 5); j <= Math.min(pts.length - 1, i + 5); j++) {
    if (!Number.isNaN(pts[j].ele)) { s += pts[j].ele; n++; }
  }
  return n ? s / n : 0;
});

const t0 = pts[0].t;
const keep = [];
let next = 0;
pts.forEach((p, i) => {
  if (p.d >= next || i === pts.length - 1) {
    keep.push([+p.lon.toFixed(5), +p.lat.toFixed(5), Math.round(ele[i]), Math.round(p.d), Math.round(p.t - t0)]);
    next = p.d + step;
  }
});

const name = (xml.match(/<trk>\s*<name>([^<]+)/) || [])[1] || "";
fs.writeFileSync(out, JSON.stringify({ name, t0, fields: ["lon", "lat", "ele_m", "dist_m", "elapsed_s"], pts: keep }));
console.error(`${pts.length} -> ${keep.length} points, ${(d / 1000).toFixed(2)} km, ${fs.statSync(out).size} bytes`);
