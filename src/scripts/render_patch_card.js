#!/usr/bin/env node
/**
 * TFT 본섭 패치 노트 & PBE 변경 감지 디스코드 2x PNG 렌더러.
 * scripts/render_discord_card.js와 동일한 다크 에디토리얼 톤(#101217, 880px, Pretendard, tnum) 사용.
 *
 * 사용법:
 *   node scripts/render_patch_card.js <payload.json> <output.png> [details.pdf]
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const CARD_W = 880;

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

function detailCard(payload) {
  const sections = payload.sections || [];

  const labels = { buff: '상향', nerf: '하향', adjust: '조정', roster: '신규·삭제', fix: '버그 수정' };
  const index = Object.entries(payload.group_index || {}).map(([key, entry]) => {
    const active = payload.page >= entry.first && payload.page <= entry.last;
    const range = entry.first === entry.last ? entry.first : `${entry.first}–${entry.last}`;
    const pages = payload.total_pages > 1 ? `<small>${range}쪽</small>` : '';
    return `<span class="nav-item ${key}${active ? ' active' : ''}">${labels[key]} <b>${entry.count}</b>${pages}</span>`;
  }).join('');

  const pageTag = payload.total_pages > 1
    ? `<span class="pg">${payload.page} / ${payload.total_pages}</span>`
    : '';

  const secHtml = sections.map(sec => {
    const groupTag = sec.group ? `<span class="group ${sec.group}">${labels[sec.group]}</span>` : '';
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
          ${groupTag}<span class="sec-title">${esc(sec.title)}</span>
          <span class="sec-cnt">${(sec.items || []).length}</span>
        </div>
        <div class="rows">${rowsHtml}</div>
      </section>`;
  }).join('');

  return `<div class="card">
  <div class="accent"></div>
  <div class="hd">
    <div class="hd-l">
      <h1>${esc(payload.title)}</h1>
      ${payload.badge ? `<span class="badge">${esc(payload.badge)}</span>` : ''}
      ${payload.date_label ? `<span class="meta">${esc(payload.date_label)}</span>` : ''}
    </div>
    <div class="hd-r">
      ${pageTag}
    </div>
  </div>
  ${index ? `<div class="index">${index}</div>` : ''}
  <div class="body">${secHtml}</div>
  <div class="ft">
    <div>${esc(payload.footer_left || '')}</div>
    <div>${esc(payload.meta_right || '')}</div>
  </div>
</div>
`;
}

function detailHtml(pages, fontCss) {
  const isPbe = pages[0].kind === 'pbe';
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
  padding: 23px 30px 19px;
  overflow: hidden;
}
.accent {
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2px;
  background: ${isPbe ? '#5E8EC2' : '#C8A858'};
  opacity: 0.85;
}
.hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 13px;
  border-bottom: 1px solid #1C202A;
}
.hd-l { display: flex; align-items: center; gap: 9px; min-width: 0; }
.hd h1 {
  font-size: 19px;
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
  font-size: 11px;
  font-weight: 600;
  letter-spacing: -0.01em;
  white-space: nowrap;
  ${isPbe
    ? 'background: rgba(94,142,194,0.14); color: #8AB5E3; border: 1px solid rgba(94,142,194,0.32);'
    : 'background: rgba(200,168,88,0.13); color: #E2C374; border: 1px solid rgba(200,168,88,0.30);'}
}
.meta {
  font-size: 12.5px;
  color: #6B7487;
  font-weight: 500;
  white-space: nowrap;
}
.hd-r {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: #828C9F;
  white-space: nowrap;
}
.index { display:flex; gap:8px; flex-wrap:wrap; margin:12px 0 16px; }
.buff { --tone:#63DCA1; --tint:#173029; }
.nerf { --tone:#FF858A; --tint:#361F27; }
.adjust { --tone:#F2C66D; --tint:#342C1E; }
.roster, .fix { --tone:#A7C7FA; --tint:#1F2B40; }
.nav-item, .group {
  display:inline-flex; align-items:center; gap:6px; color:var(--tone);
  font-size:14px; font-weight:700; padding:4px 9px; border-radius:5px;
}
.nav-item { background:#191D27; border:1px solid transparent; }
.nav-item small { color:#B4BECE; font-size:12px; font-weight:500; margin-left:3px; }
.nav-item.active, .group { background:var(--tint); }
.nav-item.active { border-color:var(--tone); }
.pg {
  padding: 1px 7px;
  border-radius: 4px;
  background: #171B24;
  border: 1px solid #262C3A;
  color: #9CA5B8;
  font-size: 11.5px;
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
  font-size: 15px;
  font-weight: 700;
  color: #D7DFEB;
  letter-spacing: -0.01em;
}
.sec-cnt {
  font-size: 11px;
  font-weight: 600;
  color: #9AA6BC;
}
.rows { display: flex; flex-direction: column; }
.row {
  display: grid;
  grid-template-columns: 184px 1fr;
  align-items: start;
  gap: 14px;
  padding: 7px 0;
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
  font-size: 9px;
  line-height: 1;
}
.dg-up { color: #48BF82; }
.dg-dn { color: #E25E62; }
.dg-ad { color: #DFB95C; }
.dg-nu { color: #5D6679; font-size: 12px; }
.ic {
  width: 22px;
  height: 22px;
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
.ic-trait img { object-fit: contain; opacity: 0.92; }
.ent-nm {
  overflow-wrap: anywhere;
  font-size: 15px;
  font-weight: 600;
  color: #EFF2F7;
  letter-spacing: -0.015em;
  line-height: 1.3;
  word-break: keep-all;
}
.chgs {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.chg-ln {
  font-size: 14px;
  overflow-wrap: anywhere;
  line-height: 1.46;
  color: #A2ABBC;
  letter-spacing: -0.01em;
  word-break: keep-all;
}
.lbl { color: #A7B2C5; }
.val-old { color: #7C869B; font-weight: 500; }
.arr { color: #4E586C; margin: 0 5px; font-weight: 500; }
.val-up { color: #5BD195; font-weight: 600; }
.val-dn { color: #EE7377; font-weight: 600; }
.val-hi { color: #EDF0F6; font-weight: 600; }
.plain { color: #9DA6B8; }
.bug-ul {
  list-style: none;
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.bug-li {
  display: flex;
  align-items: baseline;
  gap: 7px;
  font-size: 12px;
  line-height: 1.45;
  color: #8892A6;
  word-break: keep-all;
}
.bug-dot { color: #4E586B; flex-shrink: 0; }
.bug-extra {
  margin-top: 5px;
  font-size: 11.5px;
  color: #5C6578;
  padding-left: 12px;
}
.ft {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid #1A1E28;
  font-size: 11.5px;
  color: #5C6578;
}
</style></head><body>
${pages.map(detailCard).join('')}
</body></html>`;
}

function briefHtml(brief, page, fontCss) {
  const labels = { buff:'상향', nerf:'하향', adjust:'조정', roster:'변경', fix:'수정' };
  const rows = brief.rows.map(row => {
    const icon = loadIconDataUri(row.icon);
    return `<div class="row ${row.group}">
      <span>${labels[row.group]}</span>
      <div><h2>${icon ? `<img src="${icon}" alt=""/>` : ''}${esc(row.name)}</h2>
      <p>${esc(row.text)}</p></div></div>`;
  }).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><style>
    ${fontCss}
    * { box-sizing:border-box; margin:0 }
    body { font-family:Pretendard,sans-serif; background:#111620; color:#F4F6FB;
      word-break:keep-all; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
    .card { width:600px; padding:26px 30px 22px; border-top:5px solid ${page.kind === 'pbe' ? '#87C1FC' : '#EABB60'} }
    header,footer { display:flex; justify-content:space-between; align-items:center; gap:14px;
      font-size:17px; color:#AEBBD0; font-weight:500 }
    header b { color:#F4F6FB; font-size:20px }
    h1 { font-size:30px; line-height:1.27; letter-spacing:-.04em; margin:20px 0 10px }
    p { color:#C9D4E6; font-size:20px; line-height:1.41; letter-spacing:-.02em }
    main { margin:20px 0 16px; border-block:1px solid #374255 }
    .row { display:grid; grid-template-columns:57px 1fr; gap:14px; padding:14px 0; align-items:start }
    .row+.row { border-top:1px solid #283143 }
    span { font-weight:700; font-size:18px; color:#E9C16E; background:#342C1F; text-align:center; border-radius:6px; padding:4px 0 }
    .buff span { color:#63E4AB; background:#16352E }
    .nerf span { color:#FF9194; background:#3D242E }
    h2 { display:flex; align-items:center; gap:9px; font-size:22px; letter-spacing:-.025em; min-height:30px; margin-bottom:3px }
    img { width:30px; height:30px; border-radius:6px; object-fit:contain }
    footer { font-size:16px }
  </style><div class="card">
    <header><b>${esc(page.title)} · 요약</b>${esc(page.date_label)}</header>
    <h1>${esc(brief.headline)}</h1>${brief.lead ? `<p>${esc(brief.lead)}</p>` : ''}
    <main>${rows}</main>
    <footer><b>상세 내역은 첨부 PDF에서</b>${page.kind === 'pbe' ? 'PBE · 본섭 적용 전' : esc(page.meta_right.split(' · ').pop())}</footer>
  </div></html>`;
}

async function printDetails(page, pages, fontCss, pdf) {
  // 화면의 목차와 PDF 쪽수를 맞추기 위해 각 카드의 실제 높이를 재고 한 쪽씩 인쇄한다.
  const html = detailHtml(pages, fontCss);
  await page.setContent(html, {waitUntil:'load'});
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => Math.ceil(Math.max(...Array.from(document.querySelectorAll('.card'), el => el.getBoundingClientRect().height))));
  await page.addStyleTag({content:'.card { break-after:page; } .card:last-child { break-after:auto; }'});
  await page.pdf({path:pdf, width:CARD_W+'px', height:(height+3)+'px', printBackground:true});
}

async function main() {
  const [payloadPath, outPath, pdfPath] = process.argv.slice(2);
  if (!payloadPath || !outPath) {
    console.error('Usage: node scripts/render_patch_card.js <payload.json> <output.png> [details.pdf]');
    process.exit(1);
  }
  const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
  const fonts = loadFontCss();
  const html = payload.brief ? briefHtml(payload.brief, payload.pages[0], fonts) : detailHtml([payload], fonts);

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
    if (pdfPath) await printDetails(page, payload.pages, fonts, pdfPath);
    console.log('Rendered:', outPath);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
