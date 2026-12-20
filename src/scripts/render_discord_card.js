#!/usr/bin/env node
/**
 * 디스코드 웹후크용 롤체(TFT) 티어 현황 카드(일간·주간) 고해상도 PNG 렌더러.
 *   node scripts/render_discord_card.js <payload.json> <out_dir> [daily|weekly|both]
 *
 * 디자인 기준:
 * - loltier-bar-chart-race의 400점 단위 수직 티어 경계선 + 굵은 티어색 가로 막대
 * - 행 상단: 티어 막대 + 엠블럼/티어·LP + 고정 우측 열(오늘 변동 · 오늘 · 시즌)
 * - 행 하단: 최근 10판 등수 칩(최신순, 1등/순방/하위권 3단계) + 고정 우측 열(평균 · 순방 · 승률)
 * - 미배치는 표시하지 않고 배치 완료 시 자동 노출, 최대 상위 8등까지만 표기
 * - AI 슬롭 금지 (네온 글로우·광택·이모지·중첩 박스·과장 문구 제거), 2배 해상도 PNG
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const CARD_W = 880;
const INNER_W = CARD_W - 60; // 820px (일간·주간 동일 폭)
const DEFAULT_MAX_SHOW = 8;

const DIV = { I: 1, II: 2, III: 3, IV: 4 };
const TIER_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER'];
const TIER_KO = {
  IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드',
  PLATINUM: '플레티넘', EMERALD: '에메랄드', DIAMOND: '다이아',
  MASTER: '마스터', GRANDMASTER: '그마', CHALLENGER: '챌린저',
};
const TIER_AXIS = {
  IRON: '아이언', BRONZE: '브론즈', SILVER: '실버', GOLD: '골드',
  PLATINUM: '플레티넘', EMERALD: '에메랄드', DIAMOND: '다이아', MASTER: '마스터+',
};
const TIER_SHORT = {
  IRON: '아', BRONZE: '브', SILVER: '실', GOLD: '골',
  PLATINUM: '플', EMERALD: '에', DIAMOND: '다',
  MASTER: '마', GRANDMASTER: '그', CHALLENGER: '챌',
};
// 다크모드 눈부심 억제 매트 티어 팔레트
const TIER_COL = {
  IRON: '#6B727E', BRONZE: '#B3784F', SILVER: '#90A1B5', GOLD: '#D1A544',
  PLATINUM: '#36A393', EMERALD: '#36A468', DIAMOND: '#5B86D8',
  MASTER: '#9E68CC', GRANDMASTER: '#D15454', CHALLENGER: '#DFB44C',
};
// 주간 꺾은선 고유색 팔레트 (비네온, 균일 명도, 순위와 무관하게 소환사별 고정)
const LINE_COLS = [
  '#E0B54E', '#4EA8DE', '#45C486', '#E06D58', '#A78BFA',
  '#DB7AB8', '#4CC9C0', '#E08A3C', '#7594EC', '#A3C454',
  '#D46A7E', '#8FB996',
];
function playerColor(p, origIdx) {
  if (p && p.color) return p.color;
  if (origIdx >= 0) return LINE_COLS[origIdx % LINE_COLS.length];
  const key = (p && (p.puuid || p.id || p.name)) || '';
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return LINE_COLS[(h >>> 0) % LINE_COLS.length];
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtTier(L) {
  if (!L || !L.tier) return '언랭';
  const apex = /MASTER|CHALLENGER/.test(L.tier);
  return (TIER_KO[L.tier] || L.tier) + (apex ? '' : ' ' + (DIV[L.rank] || '')) + ' ' + (L.lp ?? 0) + 'LP';
}
function fmtShortParts(v, tierHint) {
  if (v >= 2800) {
    const t = tierHint && /CHALLENGER/.test(tierHint) ? '챌' : tierHint && /GRANDMASTER/.test(tierHint) ? '그' : '마';
    return { tier: t, lp: (v - 2800) + 'LP' };
  }
  const tiers = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'];
  const ti = Math.max(0, Math.min(6, Math.floor(v / 400)));
  const dv = 4 - Math.floor((v % 400) / 100);
  return { tier: TIER_SHORT[tiers[ti]] + dv, lp: (v % 100) + 'LP' };
}
function fmtShort(v, tierHint) {
  const p = fmtShortParts(v, tierHint);
  return p.tier + ' ' + p.lp;
}
function tierAxisLabel(v) {
  if (v >= 2800) return '마스터+';
  const ti = Math.max(0, Math.min(6, Math.floor(v / 400)));
  return TIER_AXIS[TIER_ORDER[ti]];
}
function textW(str, fsPx) {
  const scale = fsPx / 13;
  return String(str).split('').reduce((a, ch) => {
    const w = /[가-힣]/.test(ch) ? 11.8 : /[A-Z]/.test(ch) ? 7.8 : /[a-z0-9]/.test(ch) ? 6.8 : 4.2;
    return a + w * scale;
  }, 0);
}
function truncName(name, maxPx, fsPx) {
  if (textW(name, fsPx) <= maxPx) return name;
  let out = '';
  for (const ch of name) {
    if (textW(out + ch + '…', fsPx) > maxPx) break;
    out += ch;
  }
  return out + '…';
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

  const tierIcons = {};
  for (const k of Object.keys(TIER_COL)) {
    const fp = path.join(ROOT, 'site/icons/tier', k.toLowerCase() + '.webp');
    if (fs.existsSync(fp)) tierIcons[k] = dataUrl(fp, 'image/webp');
  }
  return { fontCss, tierIcons };
}

// 최근 10판 등수 칩 (최신순, 불투명 다크 필로 세로선 비침 방지)
// 롤체노트 색: 1등 금 / 2등 은 / 3등 동 / 4등 청록 / 5~8등 회색
function renderRecentChips(recent, x0, yTop, active) {
  if (!recent || !recent.length) return '';
  const CW = 23, CH = 19, GAP = 4;
  const op = active ? '1' : '0.84';
  return `<g opacity="${op}">` + recent.slice(0, 10).map((pl, idx) => {
    const x = x0 + idx * (CW + GAP);
    let fill = '#161922', stroke = '#232937', ink = '#6B7488', fw = 500;
    if (pl === 1) {
      fill = '#2A2315'; stroke = '#735C28'; ink = '#F0C55A'; fw = 700;
    } else if (pl === 2) {
      fill = '#1D2531'; stroke = '#566A86'; ink = '#CEDBEC'; fw = 700;
    } else if (pl === 3) {
      fill = '#291E16'; stroke = '#744D32'; ink = '#DF9E6E'; fw = 700;
    } else if (pl === 4) {
      fill = '#132524'; stroke = '#295751'; ink = '#5AC0AE'; fw = 600;
    }
    return `<rect x="${x}" y="${yTop}" width="${CW}" height="${CH}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1"/>` +
      `<text x="${x + CW / 2}" y="${(yTop + CH / 2 + 4).toFixed(1)}" text-anchor="middle" fill="${ink}" font-size="11.5" font-weight="${fw}">${pl}</text>`;
  }).join('') + '</g>';
}

function renderDailyHtml(payload, assets) {
  const maxShow = Number(payload.max_show) || DEFAULT_MAX_SHOW;
  const players = payload.players || [];
  const rankedAll = players.filter(p => p.score != null).sort((a, b) => b.score - a.score || b.plays - a.plays || a.name.localeCompare(b.name, 'ko'));
  const ranked = rankedAll.slice(0, maxShow);
  const countLbl = rankedAll.length > maxShow ? `상위 ${ranked.length}명` : `${ranked.length}명`;

  const PAD_L = 136;           // # (20) + 소환사 (우측 정렬 ~122) + 14 여유
  // 우측 3열 스위스 그리드 (상단: 오늘 변동 / 오늘 / 시즌 · 하단: 평균 / 순방 / 승률)
  const COL_SEASON_X = INNER_W;       // 820
  const COL_TODAY_X = INNER_W - 60;   // 760
  const COL_DELTA_X = INNER_W - 120;  // 700
  const RIGHT_START_X = COL_DELTA_X - 58; // 642 ('평균 3.81' / '+103LP' 좌측 여유 확보)

  let chartBlock = '';
  if (ranked.length) {
    const maxPts = Math.max(...ranked.map(p => p.score), 400);
    const axisMin = 0;
    const axisMax = maxPts >= 2800
      ? Math.ceil((maxPts + 160) / 400) * 400
      : Math.ceil((maxPts + 80) / 400) * 400;

    const maxTipW = Math.max(...ranked.map(p => 10 + 19 + 5 + textW(fmtTier(p.league), 12.5)));
    const topFrac = Math.max(0.15, (maxPts - axisMin) / Math.max(1, axisMax - axisMin));
    const maxBarAllow = (RIGHT_START_X - 10) - PAD_L - maxTipW;
    const PLOT_W = Math.max(220, Math.floor(maxBarAllow / topFrac));
    const bx = v => PAD_L + Math.max(0, (v - axisMin) / (axisMax - axisMin)) * PLOT_W;

    const BAR_H = 24;
    const ROW_H = 58;   // 상단 막대(24) + 간격(6) + 하단 최근10판 칩(19) + 상하 여백(9)
    const HEAD_Y = 21;
    const ROWS_Y0 = 34;
    const PLOT_H = ranked.length * ROW_H;
    const SVG_H = ROWS_Y0 + PLOT_H + 4;

    const grid = [];
    const majorLimit = Math.min(axisMax, 2800);
    const gridMaxX = RIGHT_START_X - 8;
    for (let v = axisMin; v <= majorLimit; v += 200) {
      const xv = bx(v);
      if (xv > gridMaxX) break;
      const x = xv.toFixed(1);
      const major = v % 400 === 0;
      const isZero = v === axisMin;
      grid.push(`<line x1="${x}" y1="${ROWS_Y0 - 4}" x2="${x}" y2="${ROWS_Y0 + PLOT_H}" stroke="${isZero ? '#30394B' : major ? '#202634' : '#151922'}" stroke-width="${isZero ? 1.5 : 1}" ${major ? '' : 'stroke-dasharray="2,3"'}/>`);
      if (major && xv <= gridMaxX - 14) {
        const tx = isZero ? (+x + 2).toFixed(1) : x;
        grid.push(`<text x="${tx}" y="${HEAD_Y}" text-anchor="${isZero ? 'start' : 'middle'}" fill="${isZero ? '#7E889B' : '#707A8E'}" font-size="11.5" font-weight="600">${tierAxisLabel(v)}</text>`);
      }
    }

    const colDeltaLbl = payload.day_col_delta || '24시간 변동';
    const colGamesLbl = payload.day_col_games || '24시간';
    const colHeaders = `
      <text x="10" y="${HEAD_Y}" text-anchor="middle" fill="#555E70" font-size="11.5" font-weight="600">#</text>
      <text x="${PAD_L - 14}" y="${HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">소환사</text>
      <text x="${COL_DELTA_X}" y="${HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(colDeltaLbl)}</text>
      <text x="${COL_TODAY_X}" y="${HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">${esc(colGamesLbl)}</text>
      <text x="${COL_SEASON_X}" y="${HEAD_Y}" text-anchor="end" fill="#555E70" font-size="11.5" font-weight="600">시즌</text>
      <line x1="0" y1="${ROWS_Y0 - 4}" x2="${INNER_W}" y2="${ROWS_Y0 - 4}" stroke="#1E232F" stroke-width="1"/>
    `;

    const rows = ranked.map((p, i) => {
      const rowTop = ROWS_Y0 + i * ROW_H;
      const barY = rowTop + 6;
      const topMidY = barY + BAR_H / 2;
      const chipY = barY + BAR_H + 5;
      const botMidY = chipY + 9.5;

      const active = p.today_games > 0;
      const bw = Math.max(16, bx(p.score) - PAD_L);
      const endX = PAD_L + bw;
      const tier = p.league && p.league.tier;
      const col = (tier && TIER_COL[tier]) || '#6B727E';
      const ic = tier && assets.tierIcons[tier];
      const lx = endX + 10;
      const tierOffsetX = ic ? lx + 23 : lx;

      const rkCol = i === 0 ? '#E8C468' : i === 1 ? '#D4DDE6' : i === 2 ? '#E2A77F' : '#596274';
      const nmCol = active ? '#F2F4F8' : '#9CA4B5';
      const fullId = p.id || p.name || '';
      const hi = fullId.indexOf('#');
      const baseName = hi >= 0 ? fullId.slice(0, hi) : (p.name || fullId);
      const tagStr = hi >= 0 ? fullId.slice(hi) : '';
      const dispName = truncName(baseName, PAD_L - 36, 13.5);
      const tagCol = active ? '#636D82' : '#4C5466';

      let dlTxt = '—', dlCol = '#404756', dlW = 400;
      if (p.today_delta != null && p.today_delta !== 0) {
        dlTxt = (p.today_delta > 0 ? '+' : '') + p.today_delta + 'LP';
        dlCol = p.today_delta > 0 ? '#48BF82' : '#E25E62';
        dlW = 600;
      } else if (active) {
        dlTxt = '0LP';
        dlCol = '#858E9F';
        dlW = 500;
      }

      const dayTxt = active ? `${p.today_games}판` : '—';
      const dayCol = active ? '#EDF1F7' : '#404756';
      const dayW = active ? 600 : 400;
      const seaCol = active ? '#9CA4B5' : '#6A7284';

      // 하단 우측: 평균 등수 · 순방률 · 승률 (고정 3열 정렬)
      const avgTxt = p.avg != null ? p.avg.toFixed(2) : '-';
      const avgCol = p.avg != null && p.avg <= 4.0 ? '#69C396' : '#A9B2C3';
      const t4Txt = p.top4_rate != null ? Math.round(p.top4_rate) + '%' : '-';
      const t4Col = p.top4_rate != null && p.top4_rate >= 60 ? '#79C4D6' : '#A9B2C3';
      const wrTxt = p.win_rate != null ? Math.round(p.win_rate) + '%' : '-';
      const wrCol = p.win_rate != null && p.win_rate >= 20 ? '#E0BC5D' : '#A9B2C3';

      const chipsSvg = renderRecentChips(p.recent10 || [], PAD_L, chipY, active);

      return `
        <g>
          ${i < ranked.length - 1 ? `<line x1="0" y1="${rowTop + ROW_H}" x2="${INNER_W}" y2="${rowTop + ROW_H}" stroke="#171B24" stroke-width="1"/>` : ''}
          <text x="10" y="${(topMidY + 4.5).toFixed(1)}" text-anchor="middle" fill="${rkCol}" font-size="13" font-weight="${i < 3 ? 700 : 600}">${i + 1}</text>
          <text x="${PAD_L - 14}" y="${(topMidY + 4.8).toFixed(1)}" text-anchor="end" fill="${nmCol}" font-size="13.5" font-weight="${active ? 600 : 500}">${esc(dispName)}</text>
          ${tagStr ? `<text x="${PAD_L - 14}" y="${(botMidY + 3.8).toFixed(1)}" text-anchor="end" fill="${tagCol}" font-size="11" font-weight="500">${esc(tagStr)}</text>` : ''}
          <path d="M${PAD_L},${barY} H${(endX - 4).toFixed(1)} Q${endX.toFixed(1)},${barY} ${endX.toFixed(1)},${barY + 4} V${barY + BAR_H - 4} Q${endX.toFixed(1)},${barY + BAR_H} ${(endX - 4).toFixed(1)},${barY + BAR_H} H${PAD_L} Z" fill="${col}" opacity="${active ? '0.95' : '0.58'}"/>
          ${active ? `<rect x="${(endX - 2.5).toFixed(1)}" y="${barY + 4}" width="2.5" height="${BAR_H - 8}" rx="1.2" fill="rgba(255,255,255,0.28)"/>` : ''}
          ${ic ? `<image href="${ic}" x="${lx.toFixed(1)}" y="${(topMidY - 9).toFixed(1)}" width="18" height="18" opacity="${active ? '1' : '0.76'}"/>` : ''}
          <text class="halo" x="${tierOffsetX.toFixed(1)}" y="${(topMidY + 4.4).toFixed(1)}" fill="${active ? '#EAEEF5' : '#949CAE'}" font-size="12.5" font-weight="${active ? 600 : 500}">${esc(fmtTier(p.league))}</text>
          <text x="${COL_DELTA_X}" y="${(topMidY + 4.5).toFixed(1)}" text-anchor="end" fill="${dlCol}" font-size="13" font-weight="${dlW}">${dlTxt}</text>
          <text x="${COL_TODAY_X}" y="${(topMidY + 4.5).toFixed(1)}" text-anchor="end" fill="${dayCol}" font-size="13" font-weight="${dayW}">${dayTxt}</text>
          <text x="${COL_SEASON_X}" y="${(topMidY + 4.5).toFixed(1)}" text-anchor="end" fill="${seaCol}" font-size="12.5" font-weight="500">${p.plays}판</text>
          ${chipsSvg}
          <text class="halo" x="${COL_DELTA_X}" y="${(botMidY + 3.8).toFixed(1)}" text-anchor="end" font-size="11.5"><tspan fill="#5B6477" font-weight="500">평균 </tspan><tspan fill="${avgCol}" font-weight="600">${avgTxt}</tspan></text>
          <text class="halo" x="${COL_TODAY_X}" y="${(botMidY + 3.8).toFixed(1)}" text-anchor="end" font-size="11.5"><tspan fill="#5B6477" font-weight="500">순방 </tspan><tspan fill="${t4Col}" font-weight="600">${t4Txt}</tspan></text>
          <text class="halo" x="${COL_SEASON_X}" y="${(botMidY + 3.8).toFixed(1)}" text-anchor="end" font-size="11.5"><tspan fill="#5B6477" font-weight="500">승률 </tspan><tspan fill="${wrCol}" font-weight="600">${wrTxt}</tspan></text>
        </g>`;
    }).join('\n');

    chartBlock = `<div class="chart"><svg viewBox="0 0 ${INNER_W} ${SVG_H}" width="${INNER_W}" height="${SVG_H}">${grid.join('\n')}${colHeaders}${rows}</svg></div>`;
  } else {
    chartBlock = `<p class="empty">아직 랭크 배치를 완료한 소환사가 없어요</p>`;
  }

  const totToday = ranked.reduce((a, p) => a + (p.today_games || 0), 0);
  const activeToday = ranked.filter(p => (p.today_games || 0) > 0).length;
  const totSeason = ranked.reduce((a, p) => a + (p.plays || 0), 0);
  const bestToday = ranked.filter(p => p.today_delta != null && p.today_delta > 0).sort((a, b) => b.today_delta - a.today_delta)[0];
  const mostToday = ranked.filter(p => (p.today_games || 0) > 0).sort((a, b) => b.today_games - a.today_games || (b.today_delta || 0) - (a.today_delta || 0))[0];
  const mostSeason = ranked.filter(p => (p.plays || 0) > 0).sort((a, b) => b.plays - a.plays)[0];

  const dayMostLbl = payload.day_most_label || '24시간 최다';
  const daySumPrefix = payload.day_sum_prefix || '최근 24시간';
  const ftParts = [];
  if (bestToday) ftParts.push(`최고 상승 <b>${esc(bestToday.name)}</b> +${bestToday.today_delta}LP`);
  if (mostToday && (!bestToday || mostToday.name !== bestToday.name)) ftParts.push(`${esc(dayMostLbl)} <b>${esc(mostToday.name)}</b> ${mostToday.today_games}판`);
  if (mostSeason) ftParts.push(`시즌 최다 <b>${esc(mostSeason.name)}</b> ${mostSeason.plays}판`);
  ftParts.push(`총 누적 <b>${totSeason}판</b>`);

  const sumHtml = `${esc(daySumPrefix)} <b>${totToday}판</b> · ${activeToday}명 플레이`;

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${assets.fontCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: #101217; color: #ECEFF4; font-family: 'Pretendard', sans-serif; -webkit-font-smoothing: antialiased; width: ${CARD_W}px; }
.card { background: #101217; border: 1px solid #1E232E; border-radius: 10px; padding: 24px 30px 20px; }
.hd { display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 14px; border-bottom: 1px solid #1C202A; }
.hd-l { display: flex; align-items: baseline; gap: 10px; }
.hd h1 { font-size: 19px; font-weight: 700; letter-spacing: -0.025em; color: #F2F4F8; }
.hd .meta { font-size: 13.5px; font-weight: 500; color: #7C8496; }
.hd .sum { font-size: 13.5px; font-weight: 600; color: #AEB5C4; font-variant-numeric: tabular-nums; }
.hd .sum b { color: #ECEFF4; font-weight: 700; }
.chart { padding: 12px 0 4px; }
svg { display: block; width: ${INNER_W}px; font-family: 'Pretendard', sans-serif; font-variant-numeric: tabular-nums; font-feature-settings: "tnum"; text-rendering: geometricPrecision; }
svg text.halo { paint-order: stroke; stroke: #101217; stroke-width: 5px; stroke-linejoin: round; }
.empty { padding: 36px 0; text-align: center; font-size: 13.5px; color: #7C8496; }
.sep { margin: 0 9px; color: #353C4B; }
.ft { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; padding-top: 13px; border-top: 1px solid #1C202A; font-size: 12.5px; color: #7C8496; font-variant-numeric: tabular-nums; }
.ft b { color: #CFD6E2; font-weight: 600; }
.ft .src { color: #586071; }
</style></head><body>
<div class="card">
  <div class="hd">
    <div class="hd-l"><h1>TFT 시즌 ${esc(payload.set_num)} 티어 현황</h1><span class="meta">${esc(payload.date_label)} · ${countLbl}</span></div>
    <div class="sum">${sumHtml}</div>
  </div>
  ${chartBlock}
  <div class="ft">
    <div>${ftParts.join('<span class="sep">·</span>')}</div>
    <div class="src">최근 10판 최신순 · ${esc(payload.time_label)} 기준 · 출처 롤체지지</div>
  </div>
</div>
</body></html>`;
}

function renderWeeklyHtml(payload, assets) {
  const maxShow = Number(payload.max_show) || DEFAULT_MAX_SHOW;
  const players = payload.players || [];
  const rankedAll = players.filter(p => p.score != null).sort((a, b) => b.score - a.score || b.plays - a.plays || a.name.localeCompare(b.name, 'ko'));
  const ranked = rankedAll.slice(0, maxShow);
  const countLbl = rankedAll.length > maxShow ? `상위 ${ranked.length}명` : `${ranked.length}명`;

  const x0 = payload.wk_start_ms;
  const x1 = payload.now_ms;

  const series = ranked.map(p => {
    const pts = (p.wk_pts || []).slice();
    return { p, col: playerColor(p, players.indexOf(p)), pts };
  }).filter(s => s.pts.length);

  let chartBlock = '';
  if (series.length) {
    const WW = INNER_W; // 820
    const WH = Math.max(320, series.length * 34 + 68);
    const wpad = { l: 58, r: 352, t: 28, b: 30 };

    const allV = series.flatMap(s => s.pts.map(q => q[1]));
    const lo = Math.floor((Math.min(...allV) - 60) / 400) * 400;
    const hi = Math.ceil((Math.max(...allV) + 80) / 400) * 400;
    const X = t => wpad.l + (WW - wpad.l - wpad.r) * (t - x0) / Math.max(1, x1 - x0);
    const Y = v => wpad.t + (WH - wpad.t - wpad.b) * (1 - (v - lo) / Math.max(1, hi - lo));

    const yTicks = [];
    for (let v = lo; v <= hi; v += 200) yTicks.push(v);

    const labels = series.map(s => {
      const last = s.pts[s.pts.length - 1];
      return { s, rawY: Y(last[1]), y: Y(last[1]), lastV: last[1] };
    }).sort((a, b) => a.rawY - b.rawY);
    const MIN_GAP = 27;
    for (let pass = 0; pass < 18; pass++) {
      for (let i = 1; i < labels.length; i++) {
        const diff = labels[i].y - labels[i - 1].y;
        if (diff < MIN_GAP) {
          const push = (MIN_GAP - diff) / 2;
          labels[i - 1].y -= push;
          labels[i].y += push;
        }
      }
      labels.forEach(l => { l.y = Math.max(wpad.t + 6, Math.min(WH - wpad.b - 6, l.y)); });
    }

    const W_COL_G = WW;            // 820
    const W_COL_D = WW - 48;       // 772
    const W_COL_T = WW - 118;      // 702
    const W_TX = WW - wpad.r + 18; // 486

    const colDeltaLbl = payload.trend_col_delta || '7일 변동';
    const colGamesLbl = payload.trend_col_games || '7일';
    const wHeaders = `
      <text x="${W_TX + 9}" y="${wpad.t - 12}" fill="#555E70" font-size="11" font-weight="600">소환사</text>
      <text x="${W_COL_T}" y="${wpad.t - 12}" text-anchor="end" fill="#555E70" font-size="11" font-weight="600">현재</text>
      <text x="${W_COL_D}" y="${wpad.t - 12}" text-anchor="end" fill="#555E70" font-size="11" font-weight="600">${esc(colDeltaLbl)}</text>
      <text x="${W_COL_G}" y="${wpad.t - 12}" text-anchor="end" fill="#555E70" font-size="11" font-weight="600">${esc(colGamesLbl)}</text>
    `;

    const wGrid = yTicks.map(v => {
      const y = Y(v).toFixed(1);
      const major = v % 400 === 0;
      return `<line x1="${wpad.l}" y1="${y}" x2="${WW - wpad.r}" y2="${y}" stroke="${major ? '#222836' : '#151922'}" stroke-width="1" ${major ? '' : 'stroke-dasharray="2,3"'}/>
        ${major ? `<text x="${wpad.l - 10}" y="${(+y + 4).toFixed(1)}" text-anchor="end" fill="#707A8E" font-size="11.5" font-weight="600">${tierAxisLabel(v)}</text>` : ''}`;
    }).join('\n');

    const wXAxis = (payload.wk_ticks || []).map(t => {
      const x = X(t.ts).toFixed(1);
      return `<line x1="${x}" y1="${wpad.t}" x2="${x}" y2="${WH - wpad.b}" stroke="#151922" stroke-width="1"/>
        <text x="${x}" y="${WH - 8}" text-anchor="middle" fill="#636B7D" font-size="11.5" font-weight="500">${esc(t.lbl)}</text>`;
    }).join('\n');

    const wLines = series.map(s => {
      // 계단형(step-after): 게임을 안 한 기간은 LP가 그대로이므로 수평 직선 유지, 판이 끝난 시각에만 수직 변동
      const d = s.pts.map((q, i) => {
        const x = X(q[0]).toFixed(1), y = Y(q[1]).toFixed(1);
        return i === 0 ? `M${x},${y}` : `H${x} V${y}`;
      }).join(' ');
      const last = s.pts[s.pts.length - 1];
      const wkAct = (s.p.wk_games || 0) > 0;
      return `<path d="${d}" fill="none" stroke="${s.col}" stroke-width="${wkAct ? 2.2 : 1.5}" ${wkAct ? '' : 'stroke-dasharray="4,3"'} stroke-linejoin="round" stroke-linecap="round" opacity="${wkAct ? '0.92' : '0.45'}"/>
        <circle cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="${wkAct ? 3.4 : 2.6}" fill="${s.col}" opacity="${wkAct ? '1' : '0.55'}"/>`;
    }).join('\n');

    const lpColW = Math.max(
      33,
      ...labels.map(l => {
        const sp = fmtShortParts(l.lastV, l.s.p.league && l.s.p.league.tier);
        return Math.ceil(textW(sp.lp, 12)) + 5;
      })
    );
    const nameMaxW = (W_COL_T - lpColW - 26) - (W_TX + 9);
    const wLabels = labels.map(l => {
      const lx = WW - wpad.r;
      const p = l.s.p;
      const dl = p.wk_delta;
      const wkAct = (p.wk_games || 0) > 0;
      let dlTxt = '—', dlCol = '#454D5E', dlW = 400;
      if (dl != null && dl !== 0) {
        dlTxt = (dl > 0 ? '+' : '') + dl + 'LP';
        dlCol = dl > 0 ? '#48BF82' : '#E25E62';
        dlW = 600;
      } else if (wkAct) {
        dlTxt = '0LP';
        dlCol = '#858E9F';
        dlW = 500;
      }
      const leader = Math.abs(l.y - l.rawY) > 2
        ? `<path d="M${(lx + 4).toFixed(1)},${l.rawY.toFixed(1)} L${(lx + 9).toFixed(1)},${l.rawY.toFixed(1)} L${(lx + 13).toFixed(1)},${l.y.toFixed(1)}" fill="none" stroke="${l.s.col}" stroke-opacity="0.48" stroke-width="1.1"/>`
        : `<line x1="${(lx + 4).toFixed(1)}" y1="${l.y.toFixed(1)}" x2="${(lx + 12).toFixed(1)}" y2="${l.y.toFixed(1)}" stroke="${l.s.col}" stroke-opacity="0.38" stroke-width="1"/>`;
      const fullId = p.id || p.name || '';
      const hi = fullId.indexOf('#');
      const baseName = hi >= 0 ? fullId.slice(0, hi) : (p.name || fullId);
      const tagStr = hi >= 0 ? fullId.slice(hi) : '';
      const tagW = tagStr ? textW(' ' + tagStr, 10.5) : 0;
      const dispName = truncName(baseName, Math.max(48, nameMaxW - tagW), 12.5);
      const sp = fmtShortParts(l.lastV, p.league && p.league.tier);
      return `${leader}
        <circle cx="${W_TX}" cy="${l.y.toFixed(1)}" r="3.2" fill="${l.s.col}" opacity="${wkAct ? '1' : '0.55'}"/>
        <text x="${W_TX + 9}" y="${(l.y + 4.3).toFixed(1)}" fill="${wkAct ? '#ECEFF4' : '#9AA2B2'}" font-size="12.5" font-weight="${wkAct ? 600 : 500}">${esc(dispName)}${tagStr ? `<tspan fill="${wkAct ? '#636D82' : '#4C5466'}" font-size="10.5" font-weight="500"> ${esc(tagStr)}</tspan>` : ''}</text>
        <text x="${W_COL_T - lpColW}" y="${(l.y + 4.3).toFixed(1)}" text-anchor="end" fill="#8E96A7" font-size="12" font-weight="500">${esc(sp.tier)}</text>
        <text x="${W_COL_T}" y="${(l.y + 4.3).toFixed(1)}" text-anchor="end" fill="#8E96A7" font-size="12" font-weight="500">${esc(sp.lp)}</text>
        <text x="${W_COL_D}" y="${(l.y + 4.3).toFixed(1)}" text-anchor="end" fill="${dlCol}" font-size="12" font-weight="${dlW}">${dlTxt}</text>
        <text x="${W_COL_G}" y="${(l.y + 4.3).toFixed(1)}" text-anchor="end" fill="${wkAct ? '#AEB5C4' : '#555E70'}" font-size="12" font-weight="500">${wkAct ? p.wk_games + '판' : '—'}</text>`;
    }).join('\n');

    chartBlock = `<div class="chart"><svg viewBox="0 0 ${WW} ${WH}" width="${WW}" height="${WH}">${wXAxis}${wGrid}${wHeaders}${wLines}${wLabels}</svg></div>`;
  } else {
    chartBlock = `<p class="empty">최근 7일간 랭크 LP 기록이 없어요</p>`;
  }

  const totWk = ranked.reduce((a, p) => a + (p.wk_games || 0), 0);
  const activeWk = ranked.filter(p => (p.wk_games || 0) > 0).length;
  const bestWk = ranked.filter(p => p.wk_delta != null).sort((a, b) => b.wk_delta - a.wk_delta)[0];
  const mostWk = ranked.filter(p => (p.wk_games || 0) > 0).sort((a, b) => b.wk_games - a.wk_games)[0];

  const trendTitle = payload.trend_title || `TFT 시즌 ${payload.set_num} 7일 티어 변동`;
  const trendSumPrefix = payload.trend_sum_prefix || '7일 랭크';
  const trendBestLbl = payload.trend_best_label || '7일 상승';

  const ftParts = [];
  if (bestWk) ftParts.push(`${esc(trendBestLbl)} <b>${esc(bestWk.name)}</b> ${bestWk.wk_delta >= 0 ? '+' : ''}${bestWk.wk_delta}LP`);
  if (mostWk) ftParts.push(`최다 플레이 <b>${esc(mostWk.name)}</b> ${mostWk.wk_games}판`);

  const metaSeason = trendTitle.includes('시즌') ? '' : ` · 시즌 ${esc(payload.set_num)}`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><style>
${assets.fontCss}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: #101217; color: #ECEFF4; font-family: 'Pretendard', sans-serif; -webkit-font-smoothing: antialiased; width: ${CARD_W}px; }
.card { background: #101217; border: 1px solid #1E232E; border-radius: 10px; padding: 24px 30px 20px; }
.hd { display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 14px; border-bottom: 1px solid #1C202A; }
.hd-l { display: flex; align-items: baseline; gap: 10px; }
.hd h1 { font-size: 19px; font-weight: 700; letter-spacing: -0.025em; color: #F2F4F8; }
.hd .meta { font-size: 13.5px; font-weight: 500; color: #7C8496; }
.hd .sum { font-size: 13.5px; font-weight: 600; color: #AEB5C4; font-variant-numeric: tabular-nums; }
.hd .sum b { color: #ECEFF4; font-weight: 700; }
.chart { padding: 12px 0 4px; }
svg { display: block; width: ${INNER_W}px; font-family: 'Pretendard', sans-serif; font-variant-numeric: tabular-nums; font-feature-settings: "tnum"; text-rendering: geometricPrecision; }
.empty { padding: 36px 0; text-align: center; font-size: 13.5px; color: #7C8496; }
.sep { margin: 0 9px; color: #353C4B; }
.ft { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; padding-top: 13px; border-top: 1px solid #1C202A; font-size: 12.5px; color: #7C8496; font-variant-numeric: tabular-nums; }
.ft b { color: #CFD6E2; font-weight: 600; }
.ft .src { color: #586071; }
</style></head><body>
<div class="card">
  <div class="hd">
    <div class="hd-l"><h1>${esc(trendTitle)}</h1><span class="meta">${esc(payload.wk_range_label)}${metaSeason} · ${countLbl}</span></div>
    <div class="sum">${esc(trendSumPrefix)} <b>${totWk}판</b> · ${activeWk}명 플레이</div>
  </div>
  ${chartBlock}
  <div class="ft">
    <div>${ftParts.join('<span class="sep">·</span>')}</div>
    <div class="src">${esc(payload.time_label)} 기준 · 출처 롤체지지</div>
  </div>
</div>
</body></html>`;
}

async function main() {
  const payloadPath = process.argv[2];
  const outDir = process.argv[3];
  const mode = process.argv[4] || 'daily';
  if (!payloadPath || !outDir) {
    console.error('Usage: node scripts/render_discord_card.js <payload.json> <out_dir> [daily|weekly|both]');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const payload = JSON.parse(fs.readFileSync(payloadPath, 'utf8'));
  const assets = loadAssets();

  const jobs = [];
  if (mode === 'daily' || mode === 'both') jobs.push(['daily.png', renderDailyHtml(payload, assets)]);
  if (mode === 'weekly' || mode === 'both') jobs.push(['weekly.png', renderWeeklyHtml(payload, assets)]);

  const launchOpt = { args: ['--disable-dev-shm-usage', '--font-render-hinting=none'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    launchOpt.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const browser = await chromium.launch(launchOpt);
  try {
    for (const [fname, html] of jobs) {
      const pg = await browser.newPage({ viewport: { width: CARD_W, height: 1100 }, deviceScaleFactor: 2 });
      await pg.setContent(html, { waitUntil: 'load' });
      await pg.evaluate(() => document.fonts.ready);
      const card = await pg.$('.card');
      const outPath = path.join(outDir, fname);
      await card.screenshot({ path: outPath, omitBackground: true });
      await pg.close();
      console.log('Rendered:', outPath);
    }
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
