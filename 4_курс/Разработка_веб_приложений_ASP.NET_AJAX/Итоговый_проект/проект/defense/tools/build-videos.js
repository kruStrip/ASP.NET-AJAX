'use strict';
// Builds the deliverable videos in defense/videos/ from the raw Playwright recordings.
//
// Every raw .webm starts when its browser context is created, so the first moments are a lead-in
// (context setup, navigation, sign-in). Each recorder reports how many seconds of the recording are
// real content (tools/out/video-*-marks.json); the lead-in is therefore cut as
// `duration - contentSeconds`, which keeps the caption marks measured from the first caption valid.
//
// Output clips: ajax, signalr (built by build-signalr-video.js), swagger-jwt, authorization,
// and full-demo — the 90-second fragment cut (обзор 10 / AJAX 15 / SignalR 20 / CSRF 10 / Swagger 20 / права 15).
// Everything is 1920x1080, 16:9, 30 fps, H.264 (yuv420p), no audio.
//
// Run: node defense/tools/build-videos.js [--frames]

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const RAW = path.join(ROOT, 'defense', 'tools', 'out', 'video-raw');
const OUT = path.join(ROOT, 'defense', 'tools', 'out');
const VIDEOS = path.join(ROOT, 'defense', 'videos');
const TMP = '/tmp/opencode/vid-build';

const W = 1920;
const H = 1080;
const FPS = 30;
const ENCODE = ['-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'];

// The 90-second fragment plan from the spec, in seconds.
const PLAN = { overview: 10, ajax: 15, signalr: 20, csrf: 10, swagger: 20, authz: 15 };

const probe = (file) => Number(execFileSync('ffprobe',
  ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));

/** Lead-in of a raw recording: what happens before the first caption. Never negative (clock rounding). */
function leadIn(name, contentSeconds) {
  const file = path.join(RAW, name + '.webm');
  if (!fs.existsSync(file)) throw new Error('missing ' + file);
  const duration = probe(file);
  return { file, duration, lead: Math.max(0, Math.min(duration - 0.05, duration - contentSeconds)) };
}

/**
 * Re-encode one piece of a raw recording to 1920x1080/30 fps.
 * `target` (seconds): cut/pad the piece to exactly that length (a short piece is freeze-padded),
 * `from` (seconds): start this many seconds into the content (for cutting a window out of a long clip).
 */
function render(file, lead, out, opts = {}) {
  const from = opts.from || 0;
  const filters = [`fps=${FPS}`, `scale=${W}:${H}:flags=lanczos`, 'setsar=1'];
  const args = ['-y', '-v', 'error', '-ss', (lead + from).toFixed(3), '-i', file];
  if (opts.target) {
    // tpad only pads after the last frame, so it is a no-op for pieces that are already long enough.
    filters.push(`tpad=stop_mode=clone:stop_duration=${opts.target.toFixed(2)}`);
    args.push('-vf', filters.join(','), '-t', opts.target.toFixed(3));
  } else {
    args.push('-vf', filters.join(','));
  }
  args.push(...ENCODE, out);
  execFileSync('ffmpeg', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  const got = probe(out);
  console.log(`  ${path.basename(out).padEnd(26)} ${got.toFixed(2)}s` +
    (opts.target ? `  (target ${opts.target}s)` : ''));
  return out;
}

/** Stream-copy concatenation of pieces that were encoded with identical parameters. */
function concat(parts, out) {
  const list = path.join(TMP, 'concat-' + path.basename(out, '.mp4') + '.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n') + '\n', 'utf8');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list,
    '-c', 'copy', '-movflags', '+faststart', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  return out;
}

function main() {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(VIDEOS, { recursive: true });

  // ---- content lengths reported by the recorders --------------------------------
  const overview = readJson('video-overview-marks.json');
  const authz = readJson('video-authz-marks.json');
  const csrf = readJson('video-csrf-marks.json');
  const swagger = readJson('video-swagger-marks.json');

  // ---- AJAX: one clip, all three actions, no cutting ---------------------------
  // record-ajax.js predates finishStageMarks(): its lead-in is the blank first frame (~0.25 s).
  const ajaxLead = leadIn('ajax', 24.55);
  const ajax = render(ajaxLead.file, ajaxLead.lead, path.join(VIDEOS, 'ajax.mp4'));

  // ---- Swagger / JWT -----------------------------------------------------------
  const swaggerLead = leadIn('swagger', swagger.contentSeconds);
  const swaggerMp4 = render(swaggerLead.file, swaggerLead.lead, path.join(VIDEOS, 'swagger-jwt.mp4'));

  // ---- Authorization: three parts, one story ----------------------------------
  const authzParts = authz.parts.map((part) => {
    const l = leadIn(part.file, part.contentSeconds);
    return render(l.file, l.lead, path.join(TMP, 'part-' + part.file + '.mp4'));
  });
  const authorization = concat(authzParts, path.join(VIDEOS, 'authorization.mp4'));
  console.log(`  authorization.mp4         ${probe(authorization).toFixed(2)}s (3 parts)`);

  // ---- Overview: public page + staff dashboard (used by full-demo) -------------
  const overviewParts = overview.parts.map((part) => {
    const l = leadIn(part.file, part.contentSeconds);
    return render(l.file, l.lead, path.join(TMP, 'part-' + part.file + '.mp4'));
  });
  const overviewMp4 = concat(overviewParts, path.join(TMP, 'overview.mp4'));

  // ---- full-demo: the 90-second fragment cut ----------------------------------
  const signalr = path.join(VIDEOS, 'signalr.mp4');
  if (!fs.existsSync(signalr)) throw new Error('run build-signalr-video.js first: ' + signalr);

  const segments = [
    ['01-overview', overviewMp4, 0, PLAN.overview],
    ['02-ajax', ajax, 0, PLAN.ajax],
    ['03-signalr', signalr, 0, PLAN.signalr],
    ['04-csrf', csrfLeadFile(csrf), 0, PLAN.csrf],
    ['05-swagger', swaggerMp4, 0, PLAN.swagger],
    ['06-authz', authorization, 0, PLAN.authz],
  ];
  const segFiles = segments.map(([name, file, from, target]) => {
    const src = path.join(TMP, name + '.mp4');
    return render(file, 0, src, { from, target });
  });
  const full = concat(segFiles, path.join(VIDEOS, 'full-demo.mp4'));

  // ---- summary ----------------------------------------------------------------
  console.log('\n  defense/videos:');
  for (const name of ['ajax', 'signalr', 'swagger-jwt', 'authorization', 'full-demo']) {
    const file = path.join(VIDEOS, name + '.mp4');
    const d = probe(file);
    const streams = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,r_frame_rate,codec_name', '-of', 'csv=p=0', file]).toString().trim();
    console.log(`    ${name.padEnd(14)} ${d.toFixed(2)}s  ${streams}`);
  }
  if (PLAN && Math.abs(probe(full) - 90) > 0.05) console.log('  NOTE: full-demo is not exactly 90.00 s');

  if (process.argv.includes('--frames')) {
    const dir = path.join(TMP, 'frames');
    fs.mkdirSync(dir, { recursive: true });
    for (const t of [2, 8, 12, 22, 30, 45, 55, 70, 82, 88]) {
      execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(t), '-i', full,
        '-frames:v', '1', path.join(dir, `full-${t}.png`)]);
    }
    console.log('frames in', dir);
  }
}

/** CSRF clip: raw .webm, so it is rendered to a part first. */
function csrfLeadFile(csrf) {
  const l = leadIn('csrf', csrf.contentSeconds);
  return render(l.file, l.lead, path.join(TMP, 'part-csrf.mp4'));
}

main();
