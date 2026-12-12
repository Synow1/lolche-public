#!/usr/bin/env node
/**
 * Playwright + ffmpeg 60fps 고해상도(2x) MP4 바 차트 레이스 익스포터.
 *   node scripts/render_bar_race.js <race.html> <out.mp4> [fps=60] [--keyframes]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

async function writeChunk(stream, buf) {
  if (!stream.write(buf)) {
    await new Promise(res => stream.once('drain', res));
  }
}

async function main() {
  const htmlPath = path.resolve(process.argv[2] || '');
  const mp4Path = path.resolve(process.argv[3] || '');
  const fps = Math.max(15, Math.min(60, Number(process.argv[4]) || 60));
  const saveKeyframes = process.argv.includes('--keyframes');

  if (!htmlPath || !mp4Path || !fs.existsSync(htmlPath)) {
    console.error('Usage: node scripts/render_bar_race.js <race.html> <out.mp4> [fps=60] [--keyframes]');
    process.exit(1);
  }

  const launchOpts = { headless: true, args: ['--font-render-hinting=none'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }

  const browser = await chromium.launch(launchOpts);
  try {
    const page = await browser.newPage({
      viewport: { width: 960, height: 760 },
      deviceScaleFactor: 2,
    });
    await page.goto('file://' + htmlPath + '?export=1', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__raceReady === true, { timeout: 30000 });
    const meta = await page.evaluate(() => window.__raceMeta);
    const totalFrames = Math.ceil(meta.duration * fps);
    const outW = meta.width * meta.dpr;
    const outH = meta.height * meta.dpr;

    console.log(`MP4 렌더링 시작: ${outW}x${outH} @ ${fps}fps, 총 ${totalFrames}프레임 (${meta.duration.toFixed(1)}s)`);

    fs.mkdirSync(path.dirname(mp4Path), { recursive: true });
    const ff = spawn('ffmpeg', [
      '-y',
      '-loglevel', 'error',
      '-f', 'image2pipe',
      '-vcodec', 'png',
      '-framerate', String(fps),
      '-i', '-',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-crf', '18',
      '-preset', 'medium',
      '-movflags', '+faststart',
      mp4Path,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });

    const ffDone = new Promise((res, rej) => {
      ff.on('error', rej);
      ff.on('close', code => code === 0 ? res() : rej(new Error(`ffmpeg exited with code ${code}`)));
    });

    // 검증용 키프레임 시점 (초반 / 토-일 폭발 / 후반 추월 / 피날레)
    const kfMap = new Map();
    if (saveKeyframes) {
      const fracs = [
        [0.08, 'kf1_start.png'],
        [0.44, 'kf2_sunday.png'],
        [0.78, 'kf3_mid.png'],
        [0.98, 'kf4_finale.png'],
      ];
      for (const [f, name] of fracs) {
        kfMap.set(Math.min(totalFrames - 1, Math.floor(totalFrames * f)), path.join(path.dirname(mp4Path), name));
      }
    }

    const t0 = Date.now();
    for (let i = 0; i < totalFrames; i++) {
      const sec = i / fps;
      const dataUrl = await page.evaluate((s) => window.__renderFrame(s), sec);
      const buf = Buffer.from(dataUrl.slice(22), 'base64'); // strip "data:image/png;base64,"
      await writeChunk(ff.stdin, buf);
      if (kfMap.has(i)) {
        fs.writeFileSync(kfMap.get(i), buf);
      }
      if ((i + 1) % (fps * 5) === 0 || i === totalFrames - 1) {
        const pct = Math.round(((i + 1) / totalFrames) * 100);
        const elap = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`  진행 ${pct}% (${i + 1}/${totalFrames}, ${elap}s)`);
      }
    }
    ff.stdin.end();
    await ffDone;
    const mb = (fs.statSync(mp4Path).size / (1024 * 1024)).toFixed(2);
    console.log(`MP4 완성: ${mp4Path} (${mb}MB)`);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
