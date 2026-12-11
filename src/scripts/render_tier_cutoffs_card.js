#!/usr/bin/env node
/**
 * 롤체(TFT) 한국 서버 세부 티어 커트라인 표 (직전 시즌 환산) 2x PNG 렌더러.
 *   node scripts/render_tier_cutoffs_card.js <payload.json> <out.png>
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const CARD_W = 1220;

const TIER_COL = {
  CHALLENGER: '#E6B94D',
  GRANDMASTER: '#DF5D5D',
  MASTER: '#A66ED6',
  DIAMOND: '#5F8DE0',
  EMERALD: '#38AE6E',
  PLATINUM: '#39ADA0',
  GOLD: '#D6AA46',
  SILVER: '#94A6BC',
  BRONZE: '#BA7F55',
  IRON: '#6F7785',
};
const TIER_TEXT = {
  CHALLENGER: '#F0CA6C',
  GRANDMASTER: '#EE7373',
  MASTER: '#BF8EEA',
  DIAMOND: '#7FA7EE',
  EMERALD: '#58C789',
  PLATINUM: '#57C5B8',
  GOLD: '#E4BC5F',
  SILVER: '#B2C1D4',
  BRONZE: '#CF966C',
  IRON: '#8B93A3',
};
const TIER_ICON_FILE = {
  CHALLENGER: 'challenger.webp',
  GRANDMASTER: 'grandmaster.webp',
  MASTER: 'master.webp',
  DIAMOND: 'diamond.webp',
  EMERALD: 'emerald.webp',
  PLATINUM: 'platinum.webp',
  GOLD: 'gold.webp',
  SILVER: 'silver.webp',
  BRONZE: 'bronze.webp',
  IRON: 'iron.webp',
};

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function dataUrl(fp, mime) {
  return `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}`;
}
function loadAssets() {
  const fontCss = [
    ['400', 'Pretendard-Regular.subset.woff2'],
    ['500', 'Pretendard-Medium.subset.woff2'],
    ['600', 'Pretendard-SemiBold.subset.woff2'],
    ['700', 'Pretendard-Bold.subset.woff2'],
  ].map(([w, f]) => {
    const fp = path.join(ROOT, 'site/fonts', f);
    if (!fs.existsSync(fp)) return '';
    return `@font-face{font-family:'Pretendard';font-weight:${w};src:url('${dataUrl(fp, 'font/woff2')}') format('woff2');}`;
  }).join('\n');

  const icons = {};
  for (const [k, fname] of Object.entries(TIER_ICON_FILE)) {
    const fp = path.join(ROOT, 'site/icons/tier', fname);
    if (fs.existsSync(fp)) icons[k] = dataUrl(fp, 'image/webp');
  }
  return { fontCss, icons };
}

function fmtCum(v) {
  if (v >= 99.95) return '100%';
  if (v < 0.1) return v.toFixed(3) + '%';
  if (v < 1) return v.toFixed(2) + '%';
  if (v < 10) return v.toFixed(2) + '%';
  return v.toFixed(1) + '%';
}
function fmtShare(v) {
  if (v < 0.01) return '<0.01%';
  return v.toFixed(2) + '%';
}

function renderHtml(p, assets) {
  const leftRows = p.left_rows || [];
  const rightRows = p.right_rows || [];
  const maxRightPct = Math.max(10, ...rightRows.map(r => r.pct));

  const renderTierCell = (r, prevTier) => {
    const isFirst = r.tier !== prevTier;
    const ic = isFirst ? assets.icons[r.tier] : null;
    const col = TIER_COL[r.tier] || '#6F7785';
    const txtCol = TIER_TEXT[r.tier] || '#C8D0DE';
    return `
      <div class="tcell">
        <span class="stripe" style="background:${col}"></span>
        <span class="ico-slot">${ic ? `<img src="${ic}" alt="">` : ''}</span>
        <span class="tname" style="color:${txtCol}">${esc(r.label)}</span>
      </div>`;
  };

  const renderEqCell = (r) => {
    const dotCol = TIER_COL[r.eq_tier] || '#6F7785';
    const txtCol = TIER_TEXT[r.eq_tier] || '#B8C1D1';
    return `<div class="eq" style="color:${txtCol}"><i class="dot" style="background:${dotCol}"></i><span>${esc(r.eq_label)}</span></div>`;
  };

  const leftHtml = leftRows.map((r, i) => {
    const prevTier = i > 0 ? leftRows[i - 1].tier : null;
    const grpCls = i > 0 && r.tier !== prevTier ? ' grp' : '';
    const cntHtml = r.count != null
      ? `<span class="num hi">${r.count.toLocaleString('ko-KR')}명</span>`
      : `<span class="num dim">${fmtShare(r.pct)}</span>`;
    return `
      <div class="row lrow${grpCls}">
        ${renderTierCell(r, prevTier)}
        <div class="col-cnt">${cntHtml}</div>
        <div class="col-cum"><span class="num strong">${fmtCum(r.cum_pct)}</span></div>
        <div class="col-eq">${renderEqCell(r)}</div>
      </div>`;
  }).join('\n');

  const rightHtml = rightRows.map((r, i) => {
    const prevTier = i > 0 ? rightRows[i - 1].tier : null;
    const grpCls = i > 0 && r.tier !== prevTier ? ' grp' : '';
    const isPeak = r.label === p.peak_label;
    const barPct = Math.max(r.pct > 0 ? 1.2 : 0, (r.pct / maxRightPct) * 100);
    const barCol = TIER_COL[r.tier] || '#6F7785';
    const isTiny = r.tier === 'IRON' && r.pct < 0.05;
    return `
      <div class="row rrow${grpCls}${isPeak ? ' peak' : ''}">
        ${renderTierCell(r, prevTier)}
        <div class="col-bar">
          <div class="bar-track">
            <div class="bar-fill" style="width:${barPct.toFixed(1)}%;background:${barCol};opacity:${isPeak ? '1' : isTiny ? '0.45' : '0.88'}"></div>
          </div>
        </div>
        <div class="col-pct"><span class="num${isPeak ? ' peak-num' : isTiny ? ' faint' : ''}">${fmtShare(r.pct)}</span></div>
        <div class="col-cum"><span class="num${isPeak ? ' peak-num' : isTiny ? ' faint' : ' strong'}">${fmtCum(r.cum_pct)}</span></div>
        <div class="col-eq">${renderEqCell(r)}</div>
      </div>`;
  }).join('\n');

  const ti = p.top_info || {};
  const topLine = p.has_chal_gm
    ? `<b>챌·그마 개방</b> — 현재 KR 1위 ${esc(ti.top1_tier_ko)} <b>${(ti.top1_lp || 0).toLocaleString('ko-KR')}LP</b> · 챌린저 <b>${ti.chal}명</b>${ti.chal_cut_lp ? `(컷 ${ti.chal_cut_lp}LP)` : ''} · 그마 <b>${ti.gm}명</b> · 마스터 <b>${ti.master}명</b> · 다이아 <b>${(ti.diamond || 0).toLocaleString('ko-KR')}명</b>`
    : `<b>챌·그마 아직 없음</b> — 현재 KR 1위 ${esc(ti.top1_tier_ko)} <b>${(ti.top1_lp || 0).toLocaleString('ko-KR')}LP</b>, 마스터 총 <b>${ti.master}명</b> · 다이아 총 <b>${(ti.diamond || 0).toLocaleString('ko-KR')}명</b>`;

  const prevPopNote = p.prev_date_short && p.prev_pop_man
    ? ` (${esc(p.prev_date_short)} ${p.prev_pop_man}만)`
    : '';
  const refLine = `<b>환산 기준</b> — 현재 KR 배치 약 <b>${p.cur_total_man}만 명</b>${prevPopNote} vs ${p.ref_num}시즌 마감 약 <b>${p.ref_total_man}만 명</b> (챌 컷 ${p.ref_chal_cut}LP · 그마 컷 ${p.ref_gm_cut}LP)`;

  const peakNote = p.prev_peak_lbl && p.prev_peak_lbl !== p.peak_label
    ? `최다 밀집 구간 <b>${esc(p.peak_label)} (${p.peak_pct.toFixed(2)}%)</b> <span class="muted">(${esc(p.prev_date_short)} ${esc(p.prev_peak_lbl)}에서 이동)</span>`
    : `최다 밀집 구간 <b>${esc(p.peak_label)} (${p.peak_pct.toFixed(2)}%)</b>`;

  const leftTopLabel = leftRows.length ? leftRows[0].label : '챌린저';
  const leftEndLabel = leftRows.length ? leftRows[leftRows.length - 1].label : '플래 4';
  const rightTopLabel = rightRows.length ? rightRows[0].label : '골드 1';
  const rightEndLabel = rightRows.length ? rightRows[rightRows.length - 1].label : '아이언 4';

  const subHead = p.has_chal_gm
    ? `한국 솔로 랭크 (KR) · 챌린저~아이언 ${p.total_divisions}개 전 구간 · ${p.ref_num}시즌 마감(${esc(p.ref_date)}) 순위·LP 동급 환산`
    : `한국 솔로 랭크 (KR) · 챌·그마 미개방 시점 마스터~아이언 ${p.total_divisions}개 전 구간 · ${p.ref_num}시즌 마감(${esc(p.ref_date)}) 순위·LP 동급 환산`;

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${assets.fontCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: #101217;
  color: #ECEFF4;
  font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-font-smoothing: antialiased;
  font-variant-numeric: tabular-nums;
  width: ${CARD_W}px;
}
.card {
  background: #101217;
  border: 1px solid #1E232E;
  border-radius: 10px;
  padding: 26px 32px 22px;
}
.hd {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding-bottom: 16px;
  border-bottom: 1px solid #1C202A;
}
.hd h1 {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: #F4F6FA;
  line-height: 1.25;
}
.hd .sub {
  margin-top: 5px;
  font-size: 12.5px;
  font-weight: 500;
  color: #7D8699;
}
.hd-r {
  text-align: right;
  font-size: 12px;
  line-height: 1.55;
  color: #7D8699;
  padding-top: 2px;
}
.hd-r .ts {
  color: #AEB7C9;
  font-weight: 600;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1.07fr;
  gap: 32px;
  margin-top: 18px;
}
.panel {
  display: flex;
  flex-direction: column;
}
.sec-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}
.sec-hd h2 {
  font-size: 14px;
  font-weight: 700;
  color: #DCE2EE;
  letter-spacing: -0.015em;
}
.sec-hd .rng {
  font-size: 12px;
  font-weight: 500;
  color: #6B7487;
}

.col-hd {
  display: grid;
  align-items: center;
  padding: 0 0 8px;
  border-bottom: 1px solid #1F2533;
  font-size: 11.5px;
  font-weight: 600;
  color: #5E677A;
}
.lhd, .lrow {
  grid-template-columns: 114px 86px 84px 1fr;
  column-gap: 10px;
}
.rhd, .rrow {
  grid-template-columns: 106px 142px 66px 68px 1fr;
  column-gap: 10px;
}
.col-hd .ra { text-align: right; }

.rows {
  display: flex;
  flex-direction: column;
}
.row {
  display: grid;
  align-items: center;
  border-bottom: 1px solid #161A23;
}
.lrow { height: 31.5px; }
.rrow { height: 34px; }
.row.grp {
  border-top: 1px solid #222838;
}
.row.peak {
  background: rgba(148, 166, 188, 0.08);
  border-radius: 4px;
}

.tcell {
  display: flex;
  align-items: center;
  min-width: 0;
}
.stripe {
  width: 2.5px;
  height: 17px;
  border-radius: 1.5px;
  margin-right: 9px;
  flex: none;
}
.ico-slot {
  width: 20px;
  height: 20px;
  margin-right: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.ico-slot img {
  width: 18px;
  height: 18px;
  object-fit: contain;
}
.tname {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.col-cnt, .col-pct, .col-cum { text-align: right; }
.num {
  font-size: 12.5px;
  font-weight: 500;
  color: #A7B0C2;
}
.num.hi {
  color: #E7ECF5;
  font-weight: 600;
}
.num.strong {
  color: #E4E9F2;
  font-weight: 600;
}
.num.dim {
  color: #8892A6;
}
.num.faint {
  color: #5D6679;
}
.num.peak-num {
  color: #F6F8FC;
  font-weight: 700;
}

.col-bar {
  display: flex;
  align-items: center;
}
.bar-track {
  width: 100%;
  height: 8px;
  background: #171B24;
  border-radius: 4px;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 4px;
}

.col-eq {
  display: flex;
  justify-content: flex-end;
  min-width: 0;
}
.eq {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.eq .dot {
  width: 5.5px;
  height: 5.5px;
  border-radius: 50%;
  flex: none;
}

.notes {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid #1C202A;
  font-size: 11.5px;
  line-height: 1.6;
  color: #858E9F;
}
.notes b {
  color: #DDE3EF;
  font-weight: 600;
}
.notes .n2 {
  margin-top: 4px;
}

.ft {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid #1C202A;
  font-size: 11.5px;
  color: #636C7F;
}
.ft b {
  color: #B4BDCE;
  font-weight: 600;
}
.ft .muted {
  color: #7D8699;
}
</style></head><body>
<div class="card">
  <div class="hd">
    <div>
      <h1>TFT 세트 ${p.cur_num} 세부 티어 커트라인 표 (${p.ref_num}시즌 환산)</h1>
      <div class="sub">${subHead}</div>
    </div>
    <div class="hd-r">
      <div class="ts">기준 ${esc(p.timestamp)}</div>
      <div>출처 롤체지지 (dak.gg)</div>
    </div>
  </div>

  <div class="grid">
    <section class="panel">
      <div class="sec-hd">
        <h2>상위권 · ${esc(leftTopLabel)} ~ ${esc(leftEndLabel)}</h2>
        <span class="rng">상위 0% ~ ${fmtCum(p.left_end_pct)}</span>
      </div>
      <div class="col-hd lhd">
        <span>티어</span>
        <span class="ra">인원 · 비율</span>
        <span class="ra">상위 누적</span>
        <span class="ra">${p.ref_num}시즌 마감 환산</span>
      </div>
      <div class="rows">${leftHtml}</div>
      <div class="notes">
        <div>${topLine}</div>
        <div class="n2">${refLine}</div>
      </div>
    </section>

    <section class="panel">
      <div class="sec-hd">
        <h2>중·하위권 · ${esc(rightTopLabel)} ~ ${esc(rightEndLabel)}</h2>
        <span class="rng">상위 ${fmtCum(p.left_end_pct)} ~ 100%</span>
      </div>
      <div class="col-hd rhd">
        <span>티어</span>
        <span>비중</span>
        <span class="ra">비율</span>
        <span class="ra">상위 누적</span>
        <span class="ra">${p.ref_num}시즌 동급</span>
      </div>
      <div class="rows">${rightHtml}</div>
    </section>
  </div>

  <div class="ft">
    <div>${peakNote} · '상위 누적'은 각 단계 진입 커트라인 기준 · LP 환산은 ${p.ref_num}시즌 마감 KR 순위표 실측치</div>
    <div>TFT Set ${p.cur_num} vs Set ${p.ref_num} · KR Ranked</div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const payloadPath = process.argv[2];
  const outPath = process.argv[3];
  if (!payloadPath || !outPath) {
    console.error('Usage: node scripts/render_tier_cutoffs_card.js <payload.json> <out.png>');
    process.exit(1);
  }
  const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
  const assets = loadAssets();
  const html = renderHtml(payload, assets);

  const launchOpts = { headless: true };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const browser = await chromium.launch(launchOpts);
  try {
    const page = await browser.newPage({ viewport: { width: CARD_W, height: 900 }, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(100);
    const el = await page.$('.card');
    await el.screenshot({ path: outPath });
    console.log('Rendered:', outPath);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
