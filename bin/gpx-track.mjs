#!/usr/bin/env node
// GPX -> compact track JSON for scroll-linked posts (see
// docs/javascripts/posts/san-joaquin-river-trail.js).
//
//   node bin/gpx-track.mjs <in.gpx> <out.json> [step_m=30] [trim_m=0]
//
// trim_m drops the ends of the track that lie within that radius of the first
// and last points; distances still count from the original start. A track with
// no elevation or time gets null in those fields.
//
// Keeps position, elevation, distance and elapsed time only; heart rate and
// the other Garmin extensions are deliberately dropped.
import fs from "node:fs";

const [src, out, stepArg, trimArg] = process.argv.slice(2);
if (!src || !out) {
  console.error("usage: gpx-track.mjs <in.gpx> <out.json> [step_m] [trim_m]");
  process.exit(1);
}
const step = Number(stepArg ?? 30);
const trim = Number(trimArg ?? 0);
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
  return n ? s / n : null;
});

const metres = (a, b) =>
  R * Math.hypot((b.lat - a.lat) * rad, (b.lon - a.lon) * rad * Math.cos(a.lat * rad));
let first = 0;
let end = pts.length - 1;
if (trim > 0) {
  while (first < end && metres(pts[0], pts[first]) < trim) first++;
  while (end > first && metres(pts[pts.length - 1], pts[end]) < trim) end--;
  if (first >= end) throw new Error("trim_m removes the whole track");
}

const t0 = Number.isNaN(pts[0].t) ? null : pts[0].t;
const keep = [];
let next = 0;
pts.forEach((p, i) => {
  if (i < first || i > end) return;
  if (p.d >= next || i === end) {
    keep.push([+p.lon.toFixed(5), +p.lat.toFixed(5), ele[i] === null ? null : Math.round(ele[i]), Math.round(p.d), t0 === null ? null : Math.round(p.t - t0)]);
    next = p.d + step;
  }
});

const name = (xml.match(/<trk>\s*<name>([^<]+)/) || [])[1] || "";
fs.writeFileSync(out, JSON.stringify({ name, t0, fields: ["lon", "lat", "ele_m", "dist_m", "elapsed_s"], pts: keep }));
console.error(`${pts.length} -> ${keep.length} points, ${(d / 1000).toFixed(2)} km, ${fs.statSync(out).size} bytes`);
