'use strict';
// Builds defense/videos/signalr.mp4 from the two 960x1080 recordings of record-signalr.js.
//
// The two windows are recorded as two independent .webm files. Both browser contexts are closed in the same
// moment, so the two videos *end* at the same instant: the shorter one is padded at the start by the duration
// difference, and both are then stacked side by side. Everything after that is drawn on the 1920x1080 frame:
// a window label inside each page's sticky top bar, a divider, and one caption band at the bottom whose
// segments switch at the marks written by record-signalr.js (tools/out/video-signalr-marks.json).
//
// Run: node defense/tools/build-signalr-video.js [--frames]

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const RAW = path.join(ROOT, 'defense', 'tools', 'out', 'video-raw');
const VIDEOS = path.join(ROOT, 'defense', 'videos');
const TMP = '/tmp/opencode/sig-build';
const BOLD = '/usr/share/fonts/liberation/LiberationSans-Bold.ttf';
const REGULAR = '/usr/share/fonts/liberation/LiberationSans-Regular.ttf';

const W = 960, H = 1080;
const BAND_H = 96;
const BAND_Y = H - BAND_H;
const BURGUNDY = '0x7c0103';
const GOLD = '0xe3d473';
const PALE = '0xf2d4d5';
const TARGET = 20.4;   // seconds after the first caption; the fragment budget is 20 s

const ffprobe = (file) => Number(execFileSync('ffprobe',
  ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

function main() {
  const marks = JSON.parse(fs.readFileSync(path.join(ROOT, 'defense', 'tools', 'out', 'video-signalr-marks.json'), 'utf8'));
  const w1 = path.join(RAW, 'signalr-w1.webm');
  const w2 = path.join(RAW, 'signalr-w2.webm');
  for (const f of [w1, w2]) if (!fs.existsSync(f)) throw new Error('missing ' + f);

  const d1 = ffprobe(w1);
  const d2 = ffprobe(w2);
  const total = Math.max(d1, d2);
  const pad = total - Math.min(d1, d2);
  const t0 = marks.segments[0].at;
  const trimStart = total - (marks.closeAt - t0) / 1000;
  const length = (marks.closeAt - t0) / 1000;
  if (trimStart < pad + 0.2) throw new Error(`lead-in ${trimStart.toFixed(2)}s is shorter than the alignment pad ${pad.toFixed(2)}s`);

  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(VIDEOS, { recursive: true });

  const textFile = (name, text) => {
    const file = path.join(TMP, name);
    fs.writeFileSync(file, text, 'utf8');
    return file;
  };

  // Caption segments: [start, end) in the untrimmed timeline.
  const segments = marks.segments.map((seg, i) => ({
    from: (seg.at - t0) / 1000,
    to: i + 1 < marks.segments.length ? (marks.segments[i + 1].at - t0) / 1000 : length,
    title: textFile(`t${i}.txt`, seg.title),
    sub: textFile(`s${i}.txt`, seg.sub),
  }));

  const draw = [];
  const enable = (s) => `enable='between(t,${s.from.toFixed(3)},${s.to.toFixed(3)})'`;
  // One caption band across both windows.
  for (const s of segments) {
    draw.push(`drawbox=x=0:y=${BAND_Y}:w=1920:h=${BAND_H}:color=${BURGUNDY}@0.97:t=fill:${enable(s)}`);
    draw.push(`drawbox=x=0:y=${BAND_Y}:w=1920:h=3:color=${GOLD}:t=fill:${enable(s)}`);
    draw.push(`drawtext=fontfile=${BOLD}:textfile=${s.title}:fontsize=32:fontcolor=white:x=56:y=${BAND_Y + 14}:${enable(s)}`);
    draw.push(`drawtext=fontfile=${REGULAR}:textfile=${s.sub}:fontsize=20:fontcolor=${PALE}:x=56:y=${BAND_Y + 57}:${enable(s)}`);
  }
  // Who is who: a label inside each page's sticky top bar, next to the logo.
  draw.push(`drawtext=fontfile=${BOLD}:text=окно 1 · manager1:fontsize=21:fontcolor=${GOLD}:x=132:y=26`);
  draw.push(`drawtext=fontfile=${BOLD}:text=окно 2 · admin:fontsize=21:fontcolor=${GOLD}:x=${W + 132}:y=26`);
  draw.push(`drawbox=x=${W - 1}:y=0:w=2:h=${H}:color=${GOLD}@0.4:t=fill`);

  const graph = [
    `[0:v]fps=30,scale=${W}:${H},setsar=1,setpts=PTS-STARTPTS[v0]`,
    `[1:v]fps=30,scale=${W}:${H},setsar=1,setpts=PTS-STARTPTS,tpad=start_duration=${pad.toFixed(3)}:start_mode=clone[v1]`,
    `[v0][v1]hstack=inputs=2[base]`,
    // Cut the lead-in first, so the caption marks (measured from the first caption) are the final timeline.
    `[base]trim=start=${trimStart.toFixed(3)},setpts=PTS-STARTPTS[cut]`,
    `[cut]${draw.join(',')}[out]`,
  ].join(';\n');
  const graphFile = path.join(TMP, 'graph.txt');
  fs.writeFileSync(graphFile, graph, 'utf8');

  const out = path.join(VIDEOS, 'signalr.mp4');
  const args = [
    '-y', '-v', 'error', '-stats',
    '-i', w1, '-i', w2,
    '-filter_complex', graph,
    '-map', '[out]',
    '-t', Math.min(TARGET, length).toFixed(2),
    '-r', '30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an',
    out,
  ];
  console.log(`  w1 ${d1}s, w2 ${d2}s, pad ${pad.toFixed(2)}s, trim ${trimStart.toFixed(2)}s, length ${length.toFixed(2)}s`);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  console.log('wrote', path.relative(ROOT, out));

  if (process.argv.includes('--frames')) {
    for (const t of [0.3, 4.0, 9.0, 13.0, 16.0, 19.0]) {
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1',
        path.join(TMP, `frame-${t}.png`)]);
    }
    console.log('frames in', TMP);
  }
}

main();
