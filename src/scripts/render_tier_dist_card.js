#!/usr/bin/env node
/**
 * 롤체(TFT) 한국 서버 티어 분포 비교 카드 2x PNG 렌더러.
 *   node scripts/render_tier_dist_card.js <payload.json> <out.png>
 *
 * 디자인:
 * - 디스코드 일간 티어 카드(880px, #101217, Pretendard, 매트 티어 팔레트)와 통일된 에디토리얼 톤
 * - 상단: 기준 시점(예: 12/06) vs 현재(12/10) 100% 누적 비율 가로 바 2개 + 티어 경계 흐름 리본
 * - 하단: 8개 티어별 이중 막대 + 비율·증감(%p)·상위 % 변화·18시즌 동급 이동
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const CARD_W = 880;
const INNER_W = CARD_W - 60; // 820px

const TIER_KO = {
  'MASTER+': '마스터+', DIAMOND: '다이아', EMERALD: '에메랄드', PLATINUM: '플래티넘',
  GOLD: '골드', SILVER: '실버', BRONZE: '브론즈', IRON: '아이언',
};
const TIER_ICON_FILE = {
  'MASTER+': 'master.webp', DIAMOND: 'diamond.webp', EMERALD: 'emerald.webp',
  PLATINUM: 'platinum.webp', GOLD: 'gold.webp', SILVER: 'silver.webp',
  BRONZE: 'bronze.webp', IRON: 'iron.webp',
};
const TIER_COL = {
  'MASTER+': '#9E68CC', MASTER: '#9E68CC', GRANDMASTER: '#D15454', CHALLENGER: '#DFB44C',
  DIAMOND: '#5B86D8', EMERALD: '#36A468', PLATINUM: '#36A393',
  GOLD: '#D1A544', SILVER: '#90A1B5', BRONZE: '#B3784F', IRON: '#6B727E',
};
const TIER_TEXT = {
  CHALLENGER: '#F0CA6C', GRANDMASTER: '#EE7373', MASTER: '#BF8EEA',
  DIAMOND: '#7FA7EE', EMERALD: '#58C789', PLATINUM: '#57C5B8',
  GOLD: '#E4BC5F', SILVER: '#B2C1D4', BRONZE: '#CF966C', IRON: '#8B93A3',
};
const TIER_INK = {
  'MASTER+': '#F4ECFA', DIAMOND: '#EAF0FC', EMERALD: '#E6F7EE', PLATINUM: '#E5F7F4',
  GOLD: '#18140A', SILVER: '#12161E', BRONZE: '#FAF2EC', IRON: '#EAEEF5',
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
function fmtPct(v) {
  if (v < 1) return v.toFixed(2) + '%';
  return v.toFixed(1) + '%';
}
function fmtTop(v) {
  if (v >= 99.95) return '100%';
  if (v < 1) return v.toFixed(2) + '%';
  return v.toFixed(1) + '%';
}

function renderHtml(payload, assets) {
  const rows = payload.rows || [];
  const hl = payload.highlights || {};
  const same = !!payload.same_season;

  // ---- 상단: 100% 누적 비율 바 2개 + 흐름 리본 ----
  const BAR_X0 = 132;
  const BAR_W = INNER_W - BAR_X0; // 688px
  const RULER_Y = 16;
  const B1_Y = 26;
  const BAR_H = 36;
  const RIBBON_H = 46;
  const B2_Y = B1_Y + BAR_H + RIBBON_H; // 108
  const COMP_SVG_H = B2_Y + BAR_H + 14; // 158

  const px = pct => BAR_X0 + (pct / 100) * BAR_W;

  const ticks = [0, 10, 25, 50, 75, 100];
  const rulerSvg = ticks.map(p => {
    const x = px(p).toFixed(1);
    const anchor = p === 0 ? 'start' : p === 100 ? 'end' : 'middle';
    const isMed = p === 50;
    const lbl = p === 0 ? '상위 0%' : p === 50 ? '상위 50% (중앙)' : `${p}%`;
    return `
      <line x1="${x}" y1="${B1_Y - 4}" x2="${x}" y2="${B2_Y + BAR_H + 4}" stroke="${isMed ? '#394256' : '#1B202C'}" stroke-width="${isMed ? 1.2 : 1}" stroke-dasharray="${isMed ? '3,3' : '2,3'}"/>
      <text x="${x}" y="${RULER_Y}" text-anchor="${anchor}" fill="${isMed ? '#A8B1C2' : '#5D6678'}" font-size="11" font-weight="${isMed ? 600 : 500}">${lbl}</text>`;
  }).join('\n');

  // 리본 (위 바 아래 -> 아래 바 위: 티어 경계가 오른쪽으로 밀려나는 흐름)
  const ribbonsSvg = rows.map(r => {
    const x1a = px(r.base_start), x1b = px(r.base_end);
    const x2a = px(r.cur_start), x2b = px(r.cur_end);
    if (x1b - x1a < 0.3 && x2b - x2a < 0.3) return '';
    const y1 = B1_Y + BAR_H, y2 = B2_Y;
    const ym = (y1 + y2) / 2;
    const col = TIER_COL[r.tier] || '#6B727E';
    const d = `M${x1a.toFixed(1)},${y1} C${x1a.toFixed(1)},${ym.toFixed(1)} ${x2a.toFixed(1)},${ym.toFixed(1)} ${x2a.toFixed(1)},${y2} L${x2b.toFixed(1)},${y2} C${x2b.toFixed(1)},${ym.toFixed(1)} ${x1b.toFixed(1)},${ym.toFixed(1)} ${x1b.toFixed(1)},${y1} Z`;
    const isKey = r.tier === 'PLATINUM' || r.tier === 'GOLD' || r.tier === 'SILVER' || r.tier === 'BRONZE';
    const op = isKey ? '0.22' : '0.13';
    const edge = `M${x1b.toFixed(1)},${y1} C${x1b.toFixed(1)},${ym.toFixed(1)} ${x2b.toFixed(1)},${ym.toFixed(1)} ${x2b.toFixed(1)},${y2}`;
    return `<path d="${d}" fill="${col}" opacity="${op}"/>` +
      (r.tier !== 'IRON' ? `<path d="${edge}" fill="none" stroke="${col}" stroke-opacity="${isKey ? '0.52' : '0.24'}" stroke-width="1.1"/>` : '');
  }).join('\n');

  function drawStackedBar(y, kind, op) {
    const clipId = `clip-${kind}`;
    const segs = rows.map((r, i) => {
      const a = kind === 'base' ? r.base_start : r.cur_start;
      const b = kind === 'base' ? r.base_end : r.cur_end;
      const pct = kind === 'base' ? r.base_pct : r.cur_pct;
      const x = px(a), w = Math.max(0, px(b) - x);
      if (w < 0.4) return '';
      const col = TIER_COL[r.tier] || '#6B727E';
      const ink = TIER_INK[r.tier] || '#ECEFF4';
      const shortName = TIER_KO[r.tier].replace('플래티넘', '플래').replace('에메랄드', '에메');
      const lbl = w >= 66 ? `${shortName} ${pct.toFixed(1)}%`
        : w >= 36 ? `${pct.toFixed(1)}%` : '';
      return `
        <rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${BAR_H}" fill="${col}" opacity="${op}"/>
        ${i > 0 ? `<line x1="${x.toFixed(1)}" y1="${y}" x2="${x.toFixed(1)}" y2="${y + BAR_H}" stroke="#101217" stroke-width="1.2"/>` : ''}
        ${lbl ? `<text x="${(x + w / 2).toFixed(1)}" y="${(y + BAR_H / 2 + 4.2).toFixed(1)}" text-anchor="middle" fill="${ink}" font-size="${w >= 66 ? 11.5 : 10.5}" font-weight="700">${lbl}</text>` : ''}`;
    }).join('\n');
    return `
      <defs><clipPath id="${clipId}"><rect x="${BAR_X0}" y="${y}" width="${BAR_W}" height="${BAR_H}" rx="5"/></clipPath></defs>
      <g clip-path="url(#${clipId})">${segs}</g>
      <rect x="${BAR_X0}" y="${y}" width="${BAR_W}" height="${BAR_H}" rx="5" fill="none" stroke="#222836" stroke-width="1"/>`;
  }

  const baseSubParts = [];
  if (same && payload.base_d_day) baseSubParts.push(`D+${payload.base_d_day}`);
  else baseSubParts.push(`${payload.base_date} 기준`);
  if (payload.base_pop_man) baseSubParts.push(`약 ${payload.base_pop_man}만 명`);

  const curSubParts = [];
  if (payload.cur_d_day) curSubParts.push(`D+${payload.cur_d_day}`);
  else curSubParts.push(payload.cur_date);
  if (payload.cur_pop_man) curSubParts.push(`약 ${payload.cur_pop_man}만 명`);

  const barLabelsSvg = `
    <text x="${BAR_X0 - 14}" y="${B1_Y + 16}" text-anchor="end" fill="#9CA4B5" font-size="13" font-weight="600">${esc(payload.base_label)}</text>
    <text x="${BAR_X0 - 14}" y="${B1_Y + 31}" text-anchor="end" fill="#5D6678" font-size="11" font-weight="500">${esc(baseSubParts.join(' · '))}</text>
    <text x="${BAR_X0 - 14}" y="${B2_Y + 16}" text-anchor="end" fill="#F2F4F8" font-size="13" font-weight="700">${esc(payload.cur_label)}</text>
    <text x="${BAR_X0 - 14}" y="${B2_Y + 31}" text-anchor="end" fill="#8C95A8" font-size="11" font-weight="500">${esc(curSubParts.join(' · '))}</text>`;

  const medX = px(50).toFixed(1);
  const medLineOverlay = `
    <line x1="${medX}" y1="${B1_Y + BAR_H}" x2="${medX}" y2="${B2_Y}" stroke="#CBD3E2" stroke-opacity="0.42" stroke-width="1.2" stroke-dasharray="3,3"/>
    <path d="M${(+medX - 4).toFixed(1)},${B1_Y - 5} L${(+medX + 4).toFixed(1)},${B1_Y - 5} L${medX},${B1_Y} Z" fill="#CBD3E2" opacity="0.85"/>
    <path d="M${(+medX - 4).toFixed(1)},${B2_Y + BAR_H + 5} L${(+medX + 4).toFixed(1)},${B2_Y + BAR_H + 5} L${medX},${B2_Y + BAR_H} Z" fill="#CBD3E2" opacity="0.85"/>`;

  const compSvg = `<svg viewBox="0 0 ${INNER_W} ${COMP_SVG_H}" width="${INNER_W}" height="${COMP_SVG_H}">
    ${rulerSvg}
    ${ribbonsSvg}
    ${drawStackedBar(B1_Y, 'base', '0.72')}
    ${drawStackedBar(B2_Y, 'cur', '0.96')}
    ${medLineOverlay}
    ${barLabelsSvg}
  </svg>`;

  // ---- 하단: 8개 티어별 이중 막대 + 상세 비교 표 ----
  const T_PAD_L = 104;
  const T_BAR_W = 248;
  const T_COL_CUR = T_PAD_L + T_BAR_W + 72;   // 424
  const T_COL_DLT = T_COL_CUR + 76;           // 500
  const T_COL_TOP = T_COL_DLT + 162;          // 662
  const T_COL_EQ = INNER_W;                   // 820

  const maxShare = Math.max(45, ...rows.map(r => Math.max(r.cur_pct, r.base_pct)));
  const scaleMax = Math.ceil(maxShare / 10) * 10; // 50%
  const tbx = pct => T_PAD_L + (pct / scaleMax) * T_BAR_W;

  const T_HEAD_Y = 18;
  const T_ROW_Y0 = 30;
  const T_ROW_H = 38;
  const T_SVG_H = T_ROW_Y0 + rows.length * T_ROW_H + 4;

  const tGrid = [];
  for (let p = 0; p <= scaleMax; p += 10) {
    const x = tbx(p).toFixed(1);
    const isZero = p === 0;
    tGrid.push(`<line x1="${x}" y1="${T_ROW_Y0 - 4}" x2="${x}" y2="${T_ROW_Y0 + rows.length * T_ROW_H}" stroke="${isZero ? '#2C3445' : '#171C26'}" stroke-width="${isZero ? 1.2 : 1}"/>`);
    if (p < scaleMax) {
      tGrid.push(`<text x="${isZero ? (+x + 1).toFixed(1) : x}" y="${T_HEAD_Y}" text-anchor="${isZero ? 'start' : 'middle'}" fill="${isZero ? '#555E70' : '#4E5668'}" font-size="11" font-weight="${isZero ? 600 : 500}">${p}%</text>`);
    }
  }

  const curColHead = same ? payload.cur_date : `시즌 ${payload.set_num}`;
  const topColHead = same ? `상위 % (${payload.base_short} → ${payload.cur_date})` : `상위 % (${payload.base_short})`;
  const eqColHead = same && payload.ref_short ? `${payload.ref_short} 동급 이동` : `${payload.base_short} 환산 구간`;

  const tHeaders = `
    <text x="0" y="${T_HEAD_Y}" fill="#555E70" font-size="11.5" font-weight="600">티어</text>
    <text x="${T_COL_CUR}" y="${T_HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(curColHead)}</text>
    <text x="${T_COL_DLT}" y="${T_HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(payload.base_short)} 대비</text>
    <text x="${T_COL_TOP}" y="${T_HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(topColHead)}</text>
    <text x="${T_COL_EQ}" y="${T_HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(eqColHead)}</text>
    <line x1="0" y1="${T_ROW_Y0 - 4}" x2="${INNER_W}" y2="${T_ROW_Y0 - 4}" stroke="#1E232F" stroke-width="1"/>`;

  const tRows = rows.map((r, i) => {
    const y0 = T_ROW_Y0 + i * T_ROW_H;
    const midY = y0 + T_ROW_H / 2;
    const col = TIER_COL[r.tier] || '#6B727E';
    const ic = assets.icons[r.tier];

    const wCur = Math.max(r.cur_pct > 0 ? 2 : 0, (r.cur_pct / scaleMax) * T_BAR_W);
    const wBase = Math.max(r.base_pct > 0 ? 2 : 0, (r.base_pct / scaleMax) * T_BAR_W);

    const d = r.delta_pp;
    const dTxt = Math.abs(d) < 0.005 ? '0.0%p'
      : Math.abs(d) < 0.1 ? `${d > 0 ? '+' : ''}${d.toFixed(2)}%p`
      : `${d > 0 ? '+' : ''}${d.toFixed(1)}%p`;
    const dCol = Math.abs(d) < 0.015 ? '#6E7789' : d > 0 ? '#E0BC5D' : '#68BFD4';

    const topCurTxt = fmtTop(r.cur_end);
    const topBaseTxt = fmtTop(r.base_end);

    const topCellSvg = same
      ? (topBaseTxt === topCurTxt
          ? `<text x="${T_COL_TOP}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" font-size="12.5" fill="#AEB7C7" font-weight="600">${topCurTxt}</text>`
          : `<text x="${T_COL_TOP}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" font-size="12.5"><tspan fill="#6B7487" font-weight="500">${topBaseTxt}</tspan><tspan fill="#464F63" font-weight="500"> → </tspan><tspan fill="#E5EAF3" font-weight="600">${topCurTxt}</tspan></text>`)
      : `<text x="${T_COL_TOP}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" font-size="12.5"><tspan fill="#DCE2EC" font-weight="600">${topCurTxt}</tspan><tspan fill="#5D6678" font-weight="500"> (${topBaseTxt})</tspan></text>`;

    let eqCellSvg;
    if (same && r.eq_from && r.eq_to) {
      const toCol = TIER_TEXT[r.eq_to_tier] || '#C4CCD9';
      if (r.eq_from === r.eq_to) {
        eqCellSvg = `<text x="${T_COL_EQ}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" font-size="12" fill="${toCol}" font-weight="600">${esc(r.eq_to)}</text>`;
      } else {
        eqCellSvg = `<text x="${T_COL_EQ}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" font-size="12"><tspan fill="#6D7689" font-weight="500">${esc(r.eq_from)}</tspan><tspan fill="#464F63" font-weight="500"> → </tspan><tspan fill="${toCol}" font-weight="600">${esc(r.eq_to)}</tspan></text>`;
      }
    } else {
      eqCellSvg = `<text x="${T_COL_EQ}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" fill="#AEB6C6" font-size="12" font-weight="600">${esc(payload.base_short)} ${esc(r.eq_span)}</text>`;
    }

    return `
      <g>
        ${i < rows.length - 1 ? `<line x1="0" y1="${y0 + T_ROW_H}" x2="${INNER_W}" y2="${y0 + T_ROW_H}" stroke="#161A23" stroke-width="1"/>` : ''}
        ${ic ? `<image href="${ic}" x="0" y="${(midY - 9).toFixed(1)}" width="18" height="18"/>` : ''}
        <text x="25" y="${(midY + 4.5).toFixed(1)}" fill="#EAEEF5" font-size="13" font-weight="600">${TIER_KO[r.tier]}</text>
        <rect x="${T_PAD_L}" y="${y0 + 8}" width="${wCur.toFixed(1)}" height="11" rx="2.5" fill="${col}" opacity="0.95"/>
        <rect x="${T_PAD_L}" y="${y0 + 22}" width="${wBase.toFixed(1)}" height="7" rx="2" fill="${col}" opacity="0.34"/>
        <text x="${T_COL_CUR}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" fill="#F2F4F8" font-size="13" font-weight="600">${fmtPct(r.cur_pct)}</text>
        <text x="${T_COL_DLT}" y="${(midY + 4.5).toFixed(1)}" text-anchor="end" fill="${dCol}" font-size="12" font-weight="600">${dTxt}</text>
        ${topCellSvg}
        ${eqCellSvg}
      </g>`;
  }).join('\n');

  const detailSvg = `<svg viewBox="0 0 ${INNER_W} ${T_SVG_H}" width="${INNER_W}" height="${T_SVG_H}">
    ${tGrid.join('\n')}
    ${tHeaders}
    ${tRows}
  </svg>`;

  const medBaseCol = TIER_TEXT[payload.med_base_tier] || '#D6AA46';
  const medCurCol = TIER_TEXT[payload.med_cur_tier] || '#B2C1D4';

  const hdTitle = same ? `롤체 시즌 ${payload.set_num} 티어 분포 이동` : '롤체 티어 분포 비교';
  const hdMeta = same
    ? `한국 랭크 · ${payload.base_date}${payload.base_d_day ? ` (D+${payload.base_d_day})` : ''} vs ${payload.cur_date} 현재${payload.cur_d_day ? ` (D+${payload.cur_d_day})` : ''}${payload.day_gap ? ` · ${payload.day_gap}일 변화` : ''}`
    : `한국 랭크 · ${payload.base_label} (${payload.base_date}) vs ${payload.cur_label} (${payload.cur_date})`;

  const calloutsHtml = same
    ? `
      플래티넘+ <b>${hl.plat_cur}%</b> <span class="muted">(${hl.plat_base}%</span> <span style="color:#E0BC5D;font-weight:600">${hl.plat_diff >= 0 ? '+' : ''}${hl.plat_diff}%p</span><span class="muted">)</span>
      <span class="sep">·</span>
      골드+ <b>${hl.gold_cur}%</b> <span class="muted">(${hl.gold_base}%</span> <span style="color:#E0BC5D;font-weight:600">${hl.gold_diff >= 0 ? '+' : ''}${hl.gold_diff}%p</span><span class="muted">)</span>
      <span class="sep">·</span>
      브론즈 <b>${hl.bronze_cur}%</b> <span style="color:#68BFD4;font-weight:600">(${hl.bronze_delta >= 0 ? '+' : ''}${hl.bronze_delta}%p)</span>`
    : `
      플래티넘+ <b>${hl.plat_cur}%</b> <span class="muted">(${esc(payload.base_short)} ${hl.plat_base}%)</span>
      <span class="sep">·</span>
      골드+ <b>${hl.gold_cur}%</b> <span class="muted">(${esc(payload.base_short)} ${hl.gold_base}%)</span>
      <span class="sep">·</span>
      실버 구간 <b>${hl.silver_cur}%</b> <span style="color:#E0BC5D;font-weight:600">(${hl.silver_delta >= 0 ? '+' : ''}${hl.silver_delta}%p)</span>`;

  const ftLeft = same
    ? `최다 밀집 ${esc(payload.peak_base)} → ${esc(payload.peak_cur)} · 상위 %는 각 티어 진입(IV 0LP) 기준 · 동급 이동은 18시즌 마감(12/2) 기준`
    : `상위 %는 각 티어 진입(IV 0LP) 기준 누적 비율 · 환산 구간은 동일 상위 %에 해당하는 ${esc(payload.base_short)} 티어 범위`;

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${assets.fontCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: #101217; color: #ECEFF4; font-family: 'Pretendard', sans-serif; -webkit-font-smoothing: antialiased; width: ${CARD_W}px; }
.card { background: #101217; border: 1px solid #1E232E; border-radius: 10px; padding: 24px 30px 20px; }
.hd { display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 14px; border-bottom: 1px solid #1C202A; }
.hd-l { display: flex; align-items: baseline; gap: 10px; }
.hd h1 { font-size: 19px; font-weight: 700; letter-spacing: -0.025em; color: #F2F4F8; }
.hd .meta { font-size: 13px; font-weight: 500; color: #7C8496; }
.hd .sum { font-size: 13px; font-weight: 600; color: #8E96A7; font-variant-numeric: tabular-nums; }
.hd .sum b { font-weight: 700; }
.comp { padding: 16px 0 10px; }
.callouts { display: flex; align-items: center; justify-content: space-between; padding: 10px 0 14px; border-bottom: 1px solid #1C202A; font-size: 12.5px; color: #8A93A5; font-variant-numeric: tabular-nums; }
.callouts b { color: #ECEFF4; font-weight: 700; }
.callouts .muted { color: #636C7F; font-weight: 500; }
.callouts .sep { margin: 0 9px; color: #2D3444; }
.leg { display: flex; align-items: center; gap: 12px; font-size: 11.5px; color: #6E7789; }
.leg i { display: inline-block; width: 14px; height: 7px; border-radius: 2px; vertical-align: -1px; margin-right: 5px; background: #90A1B5; }
.leg i.old { opacity: 0.34; height: 5px; vertical-align: 0; }
.tbl { padding-top: 14px; }
svg { display: block; width: ${INNER_W}px; font-family: 'Pretendard', sans-serif; font-variant-numeric: tabular-nums; }
.ft { display: flex; align-items: center; justify-content: space-between; margin-top: 10px; padding-top: 12px; border-top: 1px solid #1C202A; font-size: 11.5px; color: #5D6678; font-variant-numeric: tabular-nums; }
</style></head><body>
<div class="card">
  <div class="hd">
    <div class="hd-l">
      <h1>${esc(hdTitle)}</h1>
      <span class="meta">${esc(hdMeta)}</span>
    </div>
    <div class="sum">중앙값 <b style="color:${medBaseCol}">${esc(payload.med_base)}</b> → <b style="color:${medCurCol}">${esc(payload.med_cur)}</b></div>
  </div>
  <div class="comp">${compSvg}</div>
  <div class="callouts">
    <div>${calloutsHtml}</div>
    <div class="leg">
      <span><i></i>${esc(same ? payload.cur_date : `시즌 ${payload.set_num}`)}</span>
      <span><i class="old"></i>${esc(payload.base_short)}</span>
    </div>
  </div>
  <div class="tbl">${detailSvg}</div>
  <div class="ft">
    <div>${ftLeft}</div>
    <div>${esc(payload.time_label)} 기준 · 출처 롤체지지</div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const payloadPath = process.argv[2];
  const outPath = process.argv[3];
  if (!payloadPath || !outPath) {
    console.error('Usage: node scripts/render_tier_dist_card.js <payload.json> <out.png>');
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
