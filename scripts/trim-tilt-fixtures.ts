/**
 * Trim the forehead-tilt probe recordings into small replay fixtures.
 *
 *   bun scripts/trim-tilt-fixtures.ts [probe-logs-dir]
 *
 * Output (src/lib/game/tilt/fixtures/*.json): { source, platformSign,
 * segments: [[tStart, label]], samples: [[t, gx, gy, gz]] }, values rounded to
 * 2 decimals. A sample's prompt label is the last segment starting at or
 * before its time. Labels: calibrate | down | up | rest | noise.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_DIR =
  "/Volumes/Verbatim-Vi560-Media/Development/notes/scratchpad/10-Projects/kea/forehead-tilt-probe/logs";
const OUT = join(import.meta.dir, "../src/lib/game/tilt/fixtures");

const r2 = (n: number) => Math.round(n * 100) / 100;
type Segment = [number, string];

function write(name: string, source: string, platformSign: 1 | -1, segments: Segment[], samples: number[][]) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify({ source, platformSign, segments, samples }) + "\n");
  console.log(name, samples.length, "samples");
}

/** v2: samples [t, step, kind, gx, gy, gz, pitch]. */
function v2(dir: string, file: string, out: string) {
  const d = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const segments: Segment[] = [];
  const samples: number[][] = [];
  for (const [t, , kind, gx, gy, gz] of d.samples as [number, number, string, number, number, number][]) {
    if (segments.length === 0 || segments[segments.length - 1][1] !== kind) segments.push([t, kind]);
    samples.push([t, r2(gx), r2(gy), r2(gz)]);
  }
  write(out, `${file} (v2, lock ${d.lock})`, d.ios ? 1 : -1, segments, samples);
}

/** v1 Android: samples [t, phase, gx, gy, gz, pitchRaw, interval]; keeps neutral, down and the rest after it. */
function v1Android(dir: string, file: string, out: string) {
  const d = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const label: Record<string, string> = { neutral: "calibrate", down: "down", neutral2: "rest" };
  const segments: Segment[] = [];
  const samples: number[][] = [];
  for (const [t, phase, gx, gy, gz] of d.samples as [number, string, number, number, number][]) {
    const kind = label[phase];
    if (!kind) continue;
    if (segments.length === 0 || segments[segments.length - 1][1] !== kind) segments.push([t, kind]);
    samples.push([t, r2(gx), r2(gy), r2(gz)]);
  }
  write(out, `${file} (v1 Android)`, -1, segments, samples);
}

const dir = process.argv[2] ?? DEFAULT_DIR;
v2(dir, "v2-iphone-lock-off-a.json", "iphone-lock-off-a.json");
v2(dir, "v2-iphone-lock-on.json", "iphone-lock-on.json");
v1Android(dir, "v1-android.json", "android-down.json");
