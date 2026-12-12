#!/usr/bin/env node
/**
 * TFT 본섭 패치 노트 & PBE 변경 감지 디스코드 2x PNG 렌더러.
 * scripts/render_discord_card.js와 동일한 다크 에디토리얼 톤(#101217, 880px, Pretendard, tnum) 사용.
 *
 * 사용법:
 *   node scripts/render_patch_card.js <payload.json> <output.png>
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const CARD_W = 600;

const COST_BORDER = {
  1: '#4C5668',
  2: '#3B8F65',
  3: '#4479BD',
  4: '#9255B8',
  5: '#CFA442',
  6: '#D9A74A',
  7: '#E2BA61',
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function loadFontCss() {
  const fonts = [
    ['400', 'Pretendard-Regular.subset.woff2'],
    ['500', 'Pretendard-Medium.subset.woff2'],
    ['600', 'Pretendard-SemiBold.subset.woff2'],
    ['700', 'Pretendard-Bold.subset.woff2'],
  ];
  return fonts.map(([w, f]) => {
    const p = path.join(SITE, 'fonts', f);
    if (!fs.existsSync(p)) return '';
    const b64 = fs.readFileSync(p).toString('base64');
    return `@font-face{font-family:'Pretendard';font-weight:${w};font-style:normal;src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
  }).join('\n');
}

const iconCache = new Map();
function loadIconDataUri(relPath) {
  if (!relPath) return null;
  if (iconCache.has(relPath)) return iconCache.get(relPath);
  const full = path.join(SITE, relPath);
  if (!fs.existsSync(full)) {
    iconCache.set(relPath, null);
    return null;
  }
  const ext = path.extname(full).slice(1).toLowerCase() || 'webp';
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  const uri = `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
  iconCache.set(relPath, uri);
  return uri;
}

function formatChangeLineHtml(lineObj) {
  const txt = String(lineObj.text || '').trim();
  const dir = lineObj.dir || 'neutral';
  const newCls = dir === 'buff' ? 'val-up' : dir === 'nerf' ? 'val-dn' : 'val-hi';

  const arrowIdx = txt.indexOf(' → ');
  if (arrowIdx < 0) {
    // '[더블 업]' 같은 말머리나 '신규 증강:' 강조
    const colIdx = txt.indexOf(': ');
    if (colIdx > 0 && colIdx <= 18) {
      return `<span class="lbl">${esc(txt.slice(0, colIdx + 1))}</span> <span class="val-hi">${esc(txt.slice(colIdx + 2))}</span>`;
    }
    return `<span class="plain">${esc(txt)}</span>`;
  }

  const leftAll = txt.slice(0, arrowIdx);
  const rightAll = txt.slice(arrowIdx + 3);

  // '라벨: 이전값 → 이후값' 분리
  const colIdx = leftAll.lastIndexOf(':');
  if (colIdx >= 0) {
    const label = leftAll.slice(0, colIdx + 1).trim();
    const oldVal = leftAll.slice(colIdx + 1).trim();
    return `<span class="lbl">${esc(label)}</span> <span class="val-old">${esc(oldVal)}</span><span class="arr">→</span><span class="${newCls}">${esc(rightAll)}</span>`;
  }

  // '문맥 이전값 → 이후값 뒤문맥' 형태: 화살표 양옆 첫 숫자/단어 묶음만 깔끔히 강조
  const lm = leftAll.match(/^(.*?\s)?(\S+)$/);
  const rm = rightAll.match(/^(\S+)(\s.*)?$/);
  const pre = lm && lm[1] ? lm[1] : '';
  const oldTok = lm ? lm[2] : leftAll;
  const newTok = rm ? rm[1] : rightAll;
  const post = rm && rm[2] ? rm[2] : '';

  return `${pre ? `<span class="lbl">${esc(pre)}</span>` : ''}<span class="val-old">${esc(oldTok)}</span><span class="arr">→</span><span class="${newCls}">${esc(newTok)}</span>${post ? `<span class="lbl">${esc(post)}</span>` : ''}`;
}

function dirGlyph(dir) {
  if (dir === 'buff') return '<span class="dg dg-up">▲</span>';
  if (dir === 'nerf') return '<span class="dg dg-dn">▼</span>';
  if (dir === 'adjust') return '<span class="dg dg-ad">◆</span>';
  return '<span class="dg dg-nu">•</span>';
}

function renderHtml(payload, fontCss) {
  const isPbe = payload.kind === 'pbe';
  const sections = payload.sections || [];

  // 상단 카운터 집계 (다중 페이지면 전체 패치 합계 우선 사용)
  let cntUp = 0, cntDn = 0, cntAd = 0, cntTotal = 0;
  if (payload.summary_counts) {
    cntUp = payload.summary_counts.up || 0;
    cntDn = payload.summary_counts.dn || 0;
    cntAd = payload.summary_counts.ad || 0;
    cntTotal = payload.summary_counts.total || 0;
  } else {
    for (const sec of sections) {
      if (sec.compact) continue;
      for (const it of sec.items || []) {
        cntTotal++;
        if (it.dir === 'buff') cntUp++;
        else if (it.dir === 'nerf') cntDn++;
        else cntAd++;
      }
    }
  }
  const statBits = [];
  if (cntUp > 0) statBits.push(`<span class="st-up">상향 <b>${cntUp}</b></span>`);
  if (cntDn > 0) statBits.push(`<span class="st-dn">하향 <b>${cntDn}</b></span>`);
  if (cntAd > 0) statBits.push(`<span class="st-ad">조정 <b>${cntAd}</b></span>`);
  if (!statBits.length && cntTotal > 0) statBits.push(`<span class="st-nu">변경 <b>${cntTotal}</b>건</span>`);

  const pageTag = payload.total_pages > 1
    ? `<span class="pg">${payload.page} / ${payload.total_pages}</span>`
    : '';

  const secHtml = sections.map(sec => {
    const isTraitSec = sec.title.startsWith('시너지');
    if (sec.compact) {
      const bugRows = (sec.items || []).map(it => {
        const txt = (it.lines && it.lines[0] && it.lines[0].text) || '';
        return `<li class="bug-li"><span class="bug-dot">·</span><span>${esc(txt)}</span></li>`;
      }).join('');
      const extraHtml = sec.extra_count > 0
        ? `<div class="bug-extra">외 ${sec.extra_count}건 수정</div>`
        : '';
      return `
        <section class="sec">
          <div class="sec-hd">
            <span class="sec-title">${esc(sec.title)}</span>
            <span class="sec-cnt">${(sec.items || []).length + (sec.extra_count || 0)}</span>
          </div>
          <ul class="bug-ul">${bugRows}</ul>
          ${extraHtml}
        </section>`;
    }

    const rowsHtml = (sec.items || []).map(it => {
      const icUri = loadIconDataUri(it.icon);
      let iconHtml = '';
      if (icUri) {
        if (isTraitSec) {
          iconHtml = `<span class="ic ic-trait"><img src="${icUri}" alt=""/></span>`;
        } else {
          const bcol = it.cost && COST_BORDER[it.cost] ? COST_BORDER[it.cost] : '#2A3142';
          iconHtml = `<span class="ic" style="border-color:${bcol}"><img src="${icUri}" alt=""/></span>`;
        }
      }
      const linesHtml = (it.lines || []).map(ln =>
        `<div class="chg-ln">${formatChangeLineHtml(ln)}</div>`
      ).join('');
      return `
        <div class="row">
          <div class="ent">
            ${dirGlyph(it.dir)}
            ${iconHtml}
            <span class="ent-nm">${esc(it.name)}</span>
          </div>
          <div class="chgs">${linesHtml}</div>
        </div>`;
    }).join('');

    return `
      <section class="sec">
        <div class="sec-hd">
          <span class="sec-title">${esc(sec.title)}</span>
          <span class="sec-cnt">${(sec.items || []).length}</span>
        </div>
        <div class="rows">${rowsHtml}</div>
      </section>`;
  }).join('');

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${fontCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: #101217;
  color: #ECEFF4;
  font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
  text-rendering: geometricPrecision;
  font-feature-settings: "tnum" 1;
  font-variant-numeric: tabular-nums;
  width: ${CARD_W}px;
}
.card {
  position: relative;
  background: #101217;
  border: 1px solid #1E232E;
  border-radius: 10px;
  padding: 20px 22px 17px;
  overflow: hidden;
}
.accent {
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2.5px;
  background: ${isPbe ? '#5E8EC2' : '#C8A858'};
  opacity: 0.88;
}
.hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid #1C202A;
}
.hd-l { display: flex; align-items: center; gap: 7px; min-width: 0; flex-wrap: wrap; }
.hd h1 {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #F2F4F8;
  white-space: nowrap;
}
.badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  ${isPbe
    ? 'background: rgba(94,142,194,0.14); color: #8AB5E3; border: 1px solid rgba(94,142,194,0.32);'
    : 'background: rgba(200,168,88,0.13); color: #E2C374; border: 1px solid rgba(200,168,88,0.30);'}
}
.meta {
  font-size: 13px;
  color: #778094;
  font-weight: 500;
  white-space: nowrap;
}
.hd-r {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #8A94A8;
  white-space: nowrap;
  flex-shrink: 0;
}
.hd-stats { display: flex; align-items: center; gap: 8px; }
.hd-stats b { font-weight: 700; }
.st-up { color: #54C28A; }
.st-dn { color: #E2676B; }
.st-ad { color: #DFBA5E; }
.st-nu { color: #9AA3B5; }
.pg {
  padding: 1px 7px;
  border-radius: 4px;
  background: #171B24;
  border: 1px solid #262C3A;
  color: #A4ADC0;
  font-size: 12px;
  font-weight: 600;
}
.body { margin-top: 4px; }
.sec { margin-top: 13px; }
.sec:first-child { margin-top: 10px; }
.sec-hd {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding-bottom: 5px;
  border-bottom: 1px solid #1B202B;
}
.sec-title {
  font-size: 13.5px;
  font-weight: 700;
  color: #8D98AE;
  letter-spacing: -0.01em;
}
.sec-cnt {
  font-size: 12px;
  font-weight: 600;
  color: #566075;
}
.rows { display: flex; flex-direction: column; }
.row {
  display: grid;
  grid-template-columns: 152px 1fr;
  align-items: start;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid #161A23;
}
.row:last-child { border-bottom: none; }
.ent {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding-top: 1px;
}
.dg {
  width: 11px;
  flex-shrink: 0;
  text-align: center;
  font-size: 10px;
  line-height: 1;
}
.dg-up { color: #4CC989; }
.dg-dn { color: #E8666A; }
.dg-ad { color: #E2BD60; }
.dg-nu { color: #636C80; font-size: 13px; }
.ic {
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 4px;
  border: 1px solid #282F3F;
  overflow: hidden;
  background: #171B24;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.ic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ic-trait {
  background: #1B202C;
  border-color: #2B3345;
  padding: 3px;
}
.ic-trait img { object-fit: contain; opacity: 0.94; }
.ent-nm {
  font-size: 14.5px;
  font-weight: 600;
  color: #F2F4F8;
  letter-spacing: -0.015em;
  line-height: 1.3;
  word-break: keep-all;
}
.chgs {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.chg-ln {
  font-size: 14px;
  line-height: 1.46;
  color: #AEB7C8;
  letter-spacing: -0.015em;
  word-break: keep-all;
}
.lbl { color: #96A0B5; }
.val-old { color: #848EA4; font-weight: 500; }
.arr { color: #566075; margin: 0 4px; font-weight: 500; }
.val-up { color: #5BD498; font-weight: 700; }
.val-dn { color: #F0767A; font-weight: 700; }
.val-hi { color: #F0F3F8; font-weight: 700; }
.plain { color: #A6B0C2; }
.bug-ul {
  list-style: none;
  margin-top: 7px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.bug-li {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 13.5px;
  line-height: 1.46;
  color: #96A0B5;
  word-break: keep-all;
}
.bug-dot { color: #566075; flex-shrink: 0; }
.bug-extra {
  margin-top: 6px;
  font-size: 12.5px;
  color: #656F84;
  padding-left: 12px;
}
.ft {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid #1A1E28;
  font-size: 12px;
  color: #656F84;
}
</style></head><body>
<div class="card">
  <div class="accent"></div>
  <div class="hd">
    <div class="hd-l">
      <h1>${esc(payload.title)}</h1>
      ${payload.badge ? `<span class="badge">${esc(payload.badge)}</span>` : ''}
      ${payload.date_label ? `<span class="meta">${esc(payload.date_label)}</span>` : ''}
    </div>
    <div class="hd-r">
      ${statBits.length ? `<div class="hd-stats">${statBits.join('')}</div>` : ''}
      ${pageTag}
    </div>
  </div>
  <div class="body">${secHtml}</div>
  <div class="ft">
    <div>${esc(payload.footer_left || '')}</div>
    <div>${esc(payload.meta_right || '')}</div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const [payloadPath, outPath] = process.argv.slice(2);
  if (!payloadPath || !outPath) {
    console.error('Usage: node scripts/render_patch_card.js <payload.json> <output.png>');
    process.exit(1);
  }
  const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
  const html = renderHtml(payload, loadFontCss());

  const execPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
  const browser = await chromium.launch({
    executablePath: execPath,
    args: ['--no-sandbox', '--font-render-hinting=none'],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: CARD_W, height: 1200 },
      deviceScaleFactor: 2,
    });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.locator('.card').screenshot({ path: outPath });
    console.log('Rendered:', outPath);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
