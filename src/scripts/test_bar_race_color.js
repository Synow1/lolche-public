#!/usr/bin/env node
// 바 차트 레이스 승급 색 전환 검사: 전환이 이어져도 이전 티어 색에서 시작해야 한다 (검정으로 꺼지면 실패).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'bar_race_template.html'), 'utf-8');
const pick = re => (html.match(re) || [])[0] || '';
const code = pick(/const TIER_COL = \{[\s\S]*?\};/) + pick(/function hexToRgb\([\s\S]*?\n\}/) + pick(/function lerpColor\([\s\S]*?\n\}/);
const { TIER_COL, lerpColor } = vm.runInNewContext(`${code};({ TIER_COL, lerpColor })`);
const nums = c => lerpColor(c, c, 0).match(/\d+/g).map(Number);
let failed = 0;
const tiers = Object.keys(TIER_COL);
for (let i = 1; i < tiers.length; i++) {
  // applyEvent와 같은 순서: 앞 전환의 결과를 시작색으로 저장한 뒤 새 티어 색으로 섞는다.
  const from = lerpColor(TIER_COL[tiers[i - 1]], TIER_COL[tiers[i - 1]], 1);
  const start = lerpColor(from, TIER_COL[tiers[i]], 0).match(/\d+/g).map(Number);
  const want = nums(TIER_COL[tiers[i - 1]]);
  if (start.some((v, k) => v !== want[k])) {
    failed++;
    console.error(`실패: ${tiers[i - 1]} → ${tiers[i]} 전환이 ${start}에서 시작 (기대 ${want})`);
  }
}
if (tiers.length < 10) { failed++; console.error('실패: TIER_COL을 읽지 못했어요'); }
if (failed) process.exit(1);
console.log(`승급 색 전환 ${tiers.length - 1}개 정상`);
