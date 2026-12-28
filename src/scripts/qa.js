// 앱 자동 점검 (올리기 전에 반드시). 사용자가 직접 찾아내던 종류의 문제를 기계가 먼저 잡는다.
//   node scripts/qa.js            -> 문제가 있으면 목록을 찍고 종료 코드 1 (publish_app.sh가 올리지 않음)
//   node scripts/qa.js --all      -> 바뀐 것과 상관없이 전부
// 바뀐 곳만 (2026-11-21 사용자: "모든 탭 확인하는 게 뭔 소리여, 업뎃한 쪽만 보는 식으로"): 지난번 통과 때 파일 지문(data/qa_base.json)과
// 비교해 바뀐 조각·데이터가 쓰이는 탭과 검사 묶음만 돌린다. 공통 조각(스타일·핵심 스크립트·셸)이나 qa.js 자체가 바뀌면 전부.
// 검사 묶음은 동시에 3개씩 돌린다.
// 무엇을 보나
//  1. 모든 탭 × 폭 360·412: 페이지 오류, 화면보다 넓어짐(가로 밀림), 깨진 이미지, hidden인데 보이는 요소
//  2. 탭마다 '내용이 실제로 있는지' (조합표 칸에 템 그림, 덱 줄 수, 증강 카드 수 ...): 비어도 오류가 안 나는 고장을 잡는다
//  3. 기능 동작: TFT 아카데미 전환·상세, 재료 → 덱 계산, 조합표 칸 누르기, 아이템 새로고침·랭킹 새로고침 버튼(앱 모드)
//  4. 데이터 신선도: 덱·아이템·TFT 아카데미·DB 48시간, 월즈 3주 안이면 명단 48시간
// 지난 실수 목록: guide/kb/corrections.md (각 항목이 여기 검사 하나씩)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), cp = require('child_process'), http = require('http');
const SITE = path.join(__dirname, '..', 'site');
const fails = [], notes = [];
const fail = (m) => fails.push(m);
// 새 세트 첫 2주 (data/patch_state.json set_started, check_patch.py가 적음): 판·랭킹·덱파워·아카데미 티어표가 아직 없을 수 있어
// 그 데이터가 있어야 하는 검사는 실패 대신 참고로 (화면 밀림·오류 검사는 그대로). 세트 19 대비, 2026-11-16
const FRESH = (() => { try { const st = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'patch_state.json'), 'utf8')); return st.set_started && (Date.now() - Date.parse(st.set_started)) / 864e5 < 14; } catch (e) { return false; } })() || process.env.QA_FRESH === '1';
const soft = (m) => FRESH ? notes.push('새 시즌 초기라 참고: ' + m) : fail(m);
// 외부 자료 받기는 기다리지 않는 방식으로 (동기 curl은 qa 전체를 멈춰 동시에 도는 다른 검사의 1초 간격 측정이 밀린다, 2026-11-21)
const execA = (cmd, opt) => new Promise((res, rej) => cp.exec(cmd, Object.assign({ encoding: 'buffer', maxBuffer: 1 << 28 }, opt), (e, out) => e ? rej(e) : res(out)));
const FAST = process.argv.includes('--fast') || process.env.QA_FAST === '1';
const proxyCache = new Map();
const proxyGet = (targetUrl) => {
  if (FAST) return Promise.resolve(Buffer.from('{}'));
  const noCache = /dcinside|summoner-sync|comps_stats|items_stats/.test(targetUrl);
  if (!noCache && proxyCache.has(targetUrl)) return proxyCache.get(targetUrl);
  const p = execA('curl -s --compressed -H "User-Agent: Mozilla/5.0" -H "Origin: https://www.metatft.com" ' + JSON.stringify(targetUrl), { maxBuffer: 1 << 28, timeout: 60000 }).catch(() => Buffer.alloc(0));
  if (!noCache) proxyCache.set(targetUrl, p);
  return p;
};

// ---- 검사 범위: 지난번 통과 때와 비교해 바뀐 파일 -> 탭 (2026-11-21)
const crypto = require('crypto');
const BASE = path.join(__dirname, '..', 'data', 'qa_base.json');
// 모든 탭에 걸리는 조각: 바뀌면 전부
const CORE = ['000_head.html', '010_base.css', '013_theme_v2.css', '020_shell.html', '200_script_open.html', '300_core.js', '399_v2_hub.js', '400_app.js', '900_script_close.html'];
const CSS_TAGS = {
  '015_lab.css': ['lab','items','meta','builder','web'],
  '011_decks.css': ['meta', 'units', 'tfa', 'parts', 'builder', 'items', 'augments', 'traits', 'emb', 'home', 'overlay'],
  '012_rank_esports.css': ['rank', 'friends', 'power', 'esports', 'home'],
  '014_desktop.css': ['web'],
};
const JS_TAGS = {
  '396_lab.js': ['lab','items','meta','builder','web'],
  '310_parts.js': ['parts'], '320_tfa.js': ['tfa'], '330_meta_items.js': ['meta', 'items', 'home', 'overlay'],
  '335_units.js': ['units', 's19', 'meta', 'find'],
  '337_traits.js': ['traits', 's19', 'meta', 'units', 'home'],
  '338_tools.js': ['augments', 'numbers'],
  '340_emb_builder_lists.js': ['emb', 'builder', 'traits', 'find', 'flow', 'wisps', 'numbers', 'scout', 'patch', 'augments'],
  '350_rank.js': ['rank', 'friends'], '360_power.js': ['power', 'rank', 'meta', 'tfa'], '370_profile.js': ['rank', 'friends'], '380_friends.js': ['friends'],
  '390_esports.js': ['esports', 'home'], '395_dc.js': ['dc'], '397_whatsnew.js': ['whatsnew'], '398_s19.js': ['s19', 'home', 'units'],
};
const DATA_TAGS = {
  'lab.json': ['lab'],
  'meta.json': ['meta', 'home', 'parts', 'emb', 'overlay', 'units'], 'guides.json': ['meta', 'home', 'parts', 'emb'], 'tfa.json': ['tfa', 'augments'],
  'items.json': ['items'], 'db.json': ['find', 'builder', 'items', 'traits', 'meta', 'rank', 'augments', 'units', 's19'], 'esports.json': ['esports', 'home'],
  'friends.json': ['friends'], 'rank.json': ['rank'], 'rank_hist.json': ['rank'], 'dist.json': ['rank'], 'cutoffs.json': ['rank'],
  'power.json': ['power', 'rank', 'friends'], 'power_top.json': ['power'], 'power_s19.json': ['power', 'rank'], 'power_top_s19.json': ['power'], 'deck_power.json': ['meta', 'tfa'], 's19.json': ['s19', 'home', 'units'], 'oldsets.json': ['rank'],
  'changes.json': ['whatsnew'], 'version.json': ['whatsnew', 'more'],
};
const SCOPE = (() => {
  const now = {};
  for (const f of fs.readdirSync(path.join(SITE, 'src'))) if (!f.startsWith('.')) now['src/' + f] = path.join(SITE, 'src', f);
  for (const f of fs.readdirSync(SITE)) if (f.endsWith('.json')) now[f] = path.join(SITE, f);
  now['qa.js'] = __filename;
  for (const k of Object.keys(now)) now[k] = crypto.createHash('sha1').update(fs.readFileSync(now[k])).digest('hex').slice(0, 12);
  let base = null; try { base = JSON.parse(fs.readFileSync(BASE, 'utf8')); } catch (e) {}
  let all = !base || process.argv.includes('--all') || process.env.QA_ALL === '1';
  let webAll = false;
  const tags = new Set(), changed = Object.keys(now).filter(k => !base || base[k] !== now[k]);
  for (const k of changed) {
    const f = k.replace(/^src\//, ''), m = /^\d{3}_(\w+)\.html$/.exec(f);
    if (k === 'qa.js' || CORE.includes(f)) all = true;
    else if (k.startsWith('src/') && m) tags.add(m[1]);
    else if (k.startsWith('src/') && CSS_TAGS[f]) {
      CSS_TAGS[f].forEach(t => tags.add(t));
      if (f === '014_desktop.css') webAll = true;
    }
    else if (JS_TAGS[f] || DATA_TAGS[f]) (k.startsWith('src/') ? JS_TAGS[f] : DATA_TAGS[f]).forEach(t => tags.add(t));
    else all = true;  // 모르는 파일이면 안전하게 전부
  }
  return { all, webAll, tags, now, changed };
})();
const need = (t) => SCOPE.all || SCOPE.tags.has(t);
const needWeb = (t) => SCOPE.all || SCOPE.webAll || SCOPE.tags.has(t);
const saveBase = () => { if (FAST) return; try { fs.writeFileSync(BASE, JSON.stringify(SCOPE.now, null, 0)); } catch (e) {} };
const T0 = Date.now();

// 띄어쓰기 없는 짧은 글(S18, 21.2%, 하이퍼팝 등)이 두 줄로 꺾이면 실패 (2026-11-22 사용자 폰 스크린샷: 전적 시즌 배지 'S1 / 8').
// root 안 보이는 요소 중 자기 글이 공백 없이 2~12자인데 높이가 줄 높이의 1.6배를 넘는 것. 반환: ['클래스:글', ...]
const WRAP_FN = `(root) => { const out = []; (root || document).querySelectorAll('*').forEach(e => {
  if (!e.offsetParent || e.closest('svg, input, textarea, select, .sr-title, [aria-hidden=true]') || e.children.length) return;
  const tn = [...e.childNodes].filter(n => n.nodeType === 3), t = tn.map(n => n.textContent).join('').trim();
  if (t.length < 2 || t.length > 12 || /\\s/.test(t)) return;
  // 글자가 실제로 그려진 줄 수: 글 조각의 줄마다 사각형이 하나씩 (높이·여백과 무관)
  const tops = new Set(); tn.forEach(n => { const r = document.createRange(); r.selectNodeContents(n); [...r.getClientRects()].forEach(c => { if (c.width > 0.5) tops.add(Math.round(c.top)); }); });
  if (tops.size > 1) out.push((String(e.className || e.tagName).split(' ')[0]) + ':' + t);
}); return out; }`;
function fresh(file, key, hours) {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(SITE, file), 'utf8'));
    const t = Date.parse(String(d[key]).length <= 10 ? d[key] + 'T00:00:00Z' : d[key]);
    const h = (Date.now() - t) / 36e5;
    if (!(h < hours)) fail(`${file} 데이터가 ${Math.round(h)}시간 묵음 (기준 ${hours}시간)`);
    return d;
  } catch (e) { fail(`${file} 못 읽음: ${e.message}`); return null; }
}

(async () => {
  // ---- 4. 데이터 신선도
  // 덱 배치판 유닛 이름이 영어로 남으면 그림 없이 'Lillia'처럼 보인다 (2026-11-21 사용자 스크린샷: PBE 판의 지난 세트 이름표 DA_18_*)
  { const m = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')), bad = new Set();
    for (const d of m.decks || []) { for (const b of [d.board || [], ...Object.values(d.lvb || {})]) for (const u of b) if (/^[\x00-\x7f]+$/.test(u.u)) bad.add(u.u); }
    if (bad.size) fail('덱 자료: 한국어로 안 바뀐 유닛 이름 ' + [...bad].slice(0, 6).join(', ')); }
  // 추천 덱이 같은 덱의 '잡다한 묶음'에 연결되면 같은 덱이 S·C로 갈려 보인다 (2026-11-21 사용자: 고밸류 제리 C 5.69 vs 신속타격대 제리 S 3.98).
  // 추천 덱이 붙은 묶음은 같은 이름의 덱 목록에 있어야 한다 (build_meta가 잡다한 묶음을 빼므로 목록에 없으면 잘못 연결된 것)
  { const m = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')), g = JSON.parse(fs.readFileSync(path.join(SITE, 'guides.json'), 'utf8')), ids = new Set((m.decks || []).map(d => String(d.id)));
    const orphan = (g.decks || []).filter(x => x.cluster && !ids.has(String(x.cluster))).map(x => x.name);
    if (m.pbe && orphan.length) fail('추천 덱: 덱 목록에 없는 묶음(잡다한 묶음일 수 있음)에 연결됨 ' + orphan.slice(0, 4).join(', ')); }
  // PBE 추천 증강: 시너지로 채운 증강은 덱마다 거의 같아 넣지 않는다 (2026-11-21 사용자: "추천 증강 다 똑같다, 정보 없으면 지워라")
  { const m = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    if (m.pbe && (m.decks || []).some(d => d.augs && d.augsrc !== 'pro')) fail('덱 자료: PBE인데 근거 없는(시너지로 채운) 추천 증강이 들어 있음'); }
  // 월즈 진출자 명단에 같은 이름이 두 번 들어가면 안 됨 (2026-11-15: Liquipedia가 CSFX를 CangShan으로 바꿔 두 번 들어가고 HangHang이 빠졌음)
  { const c = (JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).crown || {}).players || [], seen = {};
    c.forEach(p => { const k = p.n.toLowerCase(); if (seen[k]) fail('이스포츠: 월즈 진출자 명단에 ' + p.n + '가 두 번 들어감'); seen[k] = 1; }); }
  // 역대 월즈에 아직 안 끝난 월즈가 들어가면 안 됨 (2026-11-14: 진행 중 상금표의 33위가 '우승'으로 나왔었음)
  { const e = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')), t = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
    const catalog = JSON.parse(fs.readFileSync(path.join(SITE, '..', 'data', 'esports', 'events_catalog.json'), 'utf8'));
    for (const [key, days] of Object.entries(e.circuitSchedule || {})) {
      if (days.length !== 3 || days.some((at, i) => !at.endsWith('+09:00') || !Number.isFinite(Date.parse(at)) || (i && at <= days[i-1])))
        fail('프로 서킷 ' + key + ' 한국 시간 순서 또는 형식 오류');
    }
    const eventIds = new Set((e.events_all || []).map(x => x.id));
    if (!catalog.length || catalog.some(x => !eventIds.has(x.id)) || catalog.concat(e.events_all || []).some(x => !['S', 'A'].includes(x.tier)))
      fail('이스포츠 S/A급 공식 카탈로그 누락 또는 다른 등급 혼입');
    const vegas = (e.events_all || []).find(x => x.id === 'vegas-open-2026');
    // 2026-12-14: 결승 시작이 04:00 KST로 적혀 있었음. CompeteTFT 공식 Grand Final은 2:30 PM PT = 12/14 07:30 KST
    { const html = fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8');
      if (/12\/14(\(월\))? 04:00/.test(JSON.stringify(vegas || {}) + html)) fail('베이거스 오픈 결승 시각이 04:00 KST로 남아 있음 (공식 2:30 PM PT = 07:30 KST)'); }
    for (const [stage, groups] of Object.entries(vegas?.progress?.groups || {})) {
      const seen = new Set();
      for (const g of groups) {
        const id = (g.heat || '') + '/' + g.station;
        if (seen.has(id) || g.rows.length !== 8) fail('베이거스 오픈 조 편성 오류 ' + stage + ' ' + id);
        seen.add(id);
        for (const row of g.rows) {
          if (row.places.length && !row.places.includes(null) && row.pts != null &&
              row.places.reduce((sum, place) => sum + 9 - place, 0) !== row.pts)
            fail('베이거스 오픈 조별 점수 오류 ' + stage + ' ' + row.name);
        }
      }
    }
    for (const row of vegas?.progress?.standings || []) {
      for (const g of row.games || []) {
        const played = g.places.filter(x => x != null);
        if (played.some(x => !Number.isInteger(x) || x < 1 || x > 8) ||
            (played.length === g.places.length && g.pts != null && played.reduce((a, x) => a + 9 - x, 0) !== g.pts))
          fail('베이거스 오픈 판별 순위·점수 불일치 ' + row.name + ' ' + g.label);
      }
    }
    (e.worlds || []).filter(w => w.top && w.top.length && (w.end || '9999') >= t).forEach(w => fail(`이스포츠: 역대 월즈에 안 끝난 S${w.set}가 들어감 (우승 ${w.top[0][0]})`)); }
  fresh('meta.json', 'updated', 48); fresh('items.json', 'updated', 48); fresh('tfa.json', 'updated', 48); fresh('db.json', 'updated', 48);
  // TFT 아카데미 미번역 검사 (2026-12-03): 새 덱 제목·팁이 data/tfa_ko.json에 빠져 영어 그대로 나가는 문제 차단
  {
    const tf = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
    const koPath = path.join(SITE, '..', 'data', 'tfa_ko.json');
    const ko = fs.existsSync(koPath) ? JSON.parse(fs.readFileSync(koPath, 'utf8')) : {};
    const untr = [];
    for (const c of (tf.comps || [])) {
      const en = (c.en || '').trim(), ti = (c.title || '').trim();
      if (en && ti === en && !(en in ko) && /[A-Za-z]{2,}/.test(en)) untr.push('제목:' + en);
      const texts = [['증강팁', c.augTip || ''], ...((c.tips || []).map(([st, tx]) => [st, tx || '']))];
      for (const [lbl, tx] of texts) {
        const s = String(tx).trim();
        if (s && !/[가-힣]/.test(s) && (s.match(/[A-Za-z]/g) || []).length >= 12) untr.push(`${en} ${lbl}:${s.slice(0, 35)}`);
      }
    }
    if (untr.length) fail(`TFT 아카데미 미번역 ${untr.length}건 (python3 scripts/build_tfa.py --missing 확인 · 예: ${untr[0]})`);
    // 덱·아카데미 유닛/소환물 아이콘 누락 검사 (2026-12-04: 록 아이돌 '지옥의 우상' 빈 회색 육각형)
    const idxU = (JSON.parse(fs.readFileSync(path.join(SITE, 'icons', 'index.json'), 'utf8')).units) || {};
    const mt = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    const needU = new Set();
    for (const c of (tf.comps || [])) {
      if (c.main) needU.add(c.main);
      for (const k of ['board', 'early', 'cap', 'alt']) for (const b of (c[k] || [])) if (b && b.u) needU.add(b.u);
    }
    for (const d of (mt.decks || [])) for (const b of (d.board || [])) if (b && b.u) needU.add(b.u);
    const missU = [...needU].filter(u => !idxU[u] || !fs.existsSync(path.join(SITE, idxU[u].icon)));
    if (missU.length) fail(`덱·아카데미 유닛 아이콘 누락 ${missU.length}개 (예: ${missU.slice(0, 5).join(', ')})`);
  }
  const esp = fresh('esports.json', 'updated', 30 * 24);
  if (esp && esp.crown && esp.crown.start) {
    const days = (Date.parse(esp.crown.start) - Date.now()) / 864e5;
    if (days >= 0 && days <= 21 && (Date.now() - Date.parse(esp.crown.updated)) / 36e5 > 48) fail(`월즈 ${Math.round(days)}일 전인데 진출자 명단이 ${esp.crown.updated} 그대로`);
  }
  try { const h = JSON.parse(fs.readFileSync(path.join(SITE, 'rank_hist.json'), 'utf8')); const dd = (Date.now() - Date.parse(h.date + 'T12:00:00+09:00')) / 864e5; if (dd < 3 || dd > 10) notes.push('랭킹 변동 기준일이 ' + Math.round(dd) + '일 전 (' + h.date + ')'); } catch (e) { fail('rank_hist.json 못 읽음'); }
  try { const r = JSON.parse(fs.readFileSync(path.join(SITE, 'icons', 'radiant.json'), 'utf8')); if (Object.keys(r).length < 30) fail('찬란한 템 원본 그림이 ' + Object.keys(r).length + '개뿐'); } catch (e) { fail('icons/radiant.json 없음 (찬란한 템 원본 그림)'); }
  try { cp.execSync('python3 ' + JSON.stringify(path.join(__dirname, 'lint_page.py')), { stdio: 'pipe' }); } catch (e) { fail('lint_page: ' + String(e.stdout)); }
  // CSS 미정의 변수 검사 (2026-11-20: var(--text) 5곳 오타가 숨어 있었음): CSS 조각 전체를 합쳐 폴백 없는 미정의 var(--*) 잡기
  {
    const srcDir = path.join(SITE, 'src');
    const css = fs.readdirSync(srcDir).filter(f => f.endsWith('.css')).sort().map(f => fs.readFileSync(path.join(srcDir, f), 'utf8')).join('\n');
    const jsAll = fs.readdirSync(srcDir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(srcDir, f), 'utf8')).join('\n');
    const defined = new Set([...css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(m => m[1]));
    for (const m of jsAll.matchAll(/setProperty\(\s*['"](--[a-zA-Z0-9_-]+)['"]/g)) defined.add(m[1]);
    const badVars = new Set();
    for (const m of css.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)(\s*,[^)]+)?\)/g)) {
      if (!defined.has(m[1]) && !m[2]) badVars.add(m[1]);
    }
    if (badVars.size) fail('CSS 미정의 변수: ' + [...badVars].join(', '));
  }

  const b = await chromium.launch(Object.assign({ args: ['--disable-dev-shm-usage'] }, process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}));
  const tasks = []; const task = (tags, fn) => { if (tags.some(need)) tasks.push(fn); };
  const TABS = ['home', 'lab', 's19', 'meta', 'units', 'tfa', 'dc', 'rank', 'augments', 'items', 'more', 'traits', 'find', 'builder', 'esports', 'friends', 'power', 'parts', 'emb', 'flow', 'wisps', 'numbers', 'scout', 'patch'];
  for (const [W, scheme] of [[360, 'dark'], [412, 'light']]) task(TABS, async () => {
    const pg = await b.newPage({ viewport: { width: W, height: 860 }, colorScheme: scheme, reducedMotion: 'reduce' });  // 탭 들어올 때 움직임(v2in)이 끝나기 전에 재면 여백이 5px 커 보임
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/proxy') { const body = await proxyGet(u.searchParams.get('u') || ''); return r.fulfill({ status: 200, contentType: 'application/json', body }); }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ body: fs.readFileSync(f) });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(FAST ? 1200 : 3500);
    const go = (t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); window.scrollTo(0, 0); }, t);
    const tag = `[${W}/${scheme}]`;
    // 기본 패치로 집계되는 통계와 본섭 추가 패치 표기를 분리한다.
    if (need('home')) {
      const meta = JSON.parse(fs.readFileSync(path.join(SITE,'meta.json')));
      if (!meta.pbe && /^19\.2b?$/.test(meta.patch)) {
        await pg.waitForFunction(() => document.querySelector('#hm-meta-sub')?.textContent && document.querySelector('#hm-s19-upd')?.textContent, null, { timeout: 10000 });
        for (const sel of ['#patch-badge', '#about', '#hm-meta-sub', '#hm-dday']) {
          if (!/19\.2[b-z]/.test(await pg.locator(sel).textContent())) fail(tag + ' 19.2 추가 패치 표시 누락 ' + sel);
        }
      }
    }
    // ---- 1. 모든 탭 공통
    for (const t of TABS.filter(need)) {
      errs.length = 0;
      await go(t); await pg.waitForTimeout(FAST ? 300 : (['rank', 'friends', 'esports', 'power'].includes(t) ? 3500 : 1000));
      if (t === 'lab') await pg.locator('#lab-out .lab-chooser').waitFor({timeout:15000});
      const r = await pg.evaluate((W) => {
        const sec = document.querySelector('section:not([hidden])'), o = { sw: document.documentElement.scrollWidth, broken: [], hid: [], text: sec ? sec.innerText.length : 0 };
        if (!sec) return o;
        // 화면에 undefined·NaN 글자 금지 (v3.0.0: PBE 가이드 시너지 형식이 달라 메타 덱 줄에 'undefined'가 떴음)
        o.bad = (sec.innerText.match(/\bundefined\b|\bNaN\b/g) || []).length;
        sec.querySelectorAll('*').forEach(e => { if (e.hasAttribute('hidden') && getComputedStyle(e).display !== 'none') o.hid.push(e.id || e.className); });
        sec.querySelectorAll('img').forEach(i => { if (i.complete && i.naturalWidth === 0 && i.getBoundingClientRect().width) o.broken.push(i.getAttribute('src')); });
        // 화면 맨 위 여백: 첫 내용이 앱 바 아래 14px에서 시작 (탭마다 10~38px로 달랐음, 2026-11-13)
        const bar = document.getElementById('appbar').getBoundingClientRect().bottom;
        const first = [...sec.children].find(c => !c.classList.contains('sr-title') && c.getBoundingClientRect().height > 0);
        if (first) o.gap = Math.round(first.getBoundingClientRect().top - bar);
        return o;
      }, W);
      if (r.gap != null && Math.abs(r.gap - 14) > 1) fail(`${tag} ${t}: 맨 위 여백이 ${r.gap}px (14px이어야 함)`);
      if (r.sw > W) fail(`${tag} ${t}: 화면보다 넓음 ${r.sw}px (가로 밀림)`);
      if (r.broken.length) fail(`${tag} ${t}: 깨진 이미지 ${[...new Set(r.broken)].slice(0, 3).join(', ')}`);
      if (r.hid.length) fail(`${tag} ${t}: 숨겼는데 보임 ${r.hid.slice(0, 3).join(', ')}`);
      { const wr = await pg.evaluate(new Function('return ' + WRAP_FN)()); if (wr.length) fail(`${tag} ${t}: 짧은 글이 두 줄로 꺾임 ${[...new Set(wr)].slice(0, 4).join(', ')}`); }
      if (r.bad) fail(`${tag} ${t}: 화면에 undefined·NaN 글자 ${r.bad}개`);
      // 세트가 바뀌어 지난 세트 공략(data-set)을 숨긴 탭은 '준비 중' 한 줄: 실패 대신 참고로 남겨 새 시즌 글을 쓰게 (세트 19 대비)
      if (r.text < 40 && await pg.evaluate((t) => /새 시즌 내용은 준비 중/.test((document.getElementById(t) || {}).textContent || ''), t)) notes.push(`${tag} ${t}: 새 시즌 공략을 아직 안 씀 (지난 세트 글 숨김)`);
      else if (r.text < 40 && !(FAST && ['dc', 'friends', 'rank'].includes(t))) fail(`${tag} ${t}: 내용이 거의 없음 (${r.text}자)`);
      if (errs.length) fail(`${tag} ${t}: 페이지 오류 ${errs.slice(0, 2).join(' ; ')}`);
    }
    if (W !== 360) { await pg.close(); return; }  // 내용·기능 검사는 한 번만
    if (need('lab')) {
      // 다른 탭의 지연 렌더링과 스크롤 복구가 끝나는 시각에 의존하지 않는다.
      await pg.goto('https://lolche.local/index.html?qa=lab#lab');
      await pg.locator('#lab-out .lab-chooser').waitFor({timeout:15000});
      const lab = pg.locator('#lab');
      // 사다리 결과로 이동한 뒤에는 상단 앱 바·하단 메뉴에 가리지 않게 버튼을 가운데로 스크롤한다.
      const press = async (name, target = lab.getByRole('button',{name,exact:true}).first()) => {
        try {
          await target.waitFor({state:'visible', timeout:8000});
          // 선택 목록이 접히며 스크롤 위치가 바뀐다. 실제 클릭 지점이 버튼 위인지 확인한다.
          const handle = await target.elementHandle();
          const point = await pg.waitForFunction(node => {
            delete node.dataset.qaClicked;
            node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
            const r = node.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
            if (node.disabled || !node.contains(document.elementFromPoint(x, y))) return false;
            node.addEventListener('click', () => { node.dataset.qaClicked = '1'; }, {capture:true, once:true});
            return {x,y};
          }, handle, {timeout:8000});
          const {x,y} = await point.jsonValue();
          await point.dispose();
          // 클릭과 동시에 DOM이 교체돼도 실제로 눌린 원래 버튼에서 이벤트를 검증한다.
          await pg.mouse.click(x, y);
          if (!await handle.evaluate(node => node.dataset.qaClicked === '1')) throw Error('버튼 클릭 이벤트 미수신');
          await handle.dispose();
        } catch (e) {
          const hit = await target.evaluate(node => {
            const rect = node.getBoundingClientRect();
            const top = document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2);
            return [rect.y, top?.tagName, top?.className, top?.id, location.hash].join('/');
          }, null, {timeout:1000}).catch(() => '버튼 없음');
          const visible = await lab.locator('button:visible').allTextContents();
          throw Error('연구실 ' + name + ' 클릭 실패 · ' + hit + ' · ' + e.message.slice(-650) + ' · ' + visible.slice(0,10).join('/'));
        }
      };
      // 첫 렌더 중 버튼이 교체될 수 있어 Locator로 실제 클릭하고 열린 선택기의 그룹을 확인한다.
      await lab.getByRole('button', {name:'찬란한', exact:true}).first().click({timeout:15000});
      await lab.locator('.lab-chooser[open] > summary').filter({hasText:'아이템 선택 · 찬란한'}).waitFor({timeout:8000});
      await press('찬란한 아이템', lab.locator('.lab-grid button').first());
      await lab.locator('.lab-grid').waitFor({state:'hidden',timeout:8000});
      // v3.24.0: 통합 템 궁합(2~3템 조합·같이 쓴 시너지) + 인라인 조건 추가(즉시 재계산) + 에메+ 티어 필터
      await press('2~3템 조합');
      await press('같이 쓴 시너지');
      await press('궁합 순위');
      await press('+ 조건 추가');
      await lab.locator('.lab-cond input[type=search]').waitFor({timeout:8000});
      await press('초기화');
      const sample = JSON.parse(fs.readFileSync(path.join(SITE,'lab.json'),'utf8'));
      // 2026-12-16: 19.2 첫날 이번 패치 판이 0이라 연구실이 비었음. 지난 패치 표본으로 대신하고 그 패치를 밝혀야 함
      if (!sample.boards || sample.boards.length < 1000) fail('연구실 표본 보드가 비어 있음 (lab.json boards)');
      if (!sample.tiers || sample.tiers.length < 100) fail('연구실 로비 티어 스트림 누락 (lab.json tiers)');
      if (sample.boards && !(await lab.locator('.lab-kpis').count())) fail('연구실 전체 보드 통계 누락');
      // 2026-12-17: 19.2에서 R&B가 고유 특성이 됐는데 덱 상세 스미치 루트(db.json)는 빼고 연구실·도감(s19.json)은 셌음. 두 데이터의 고유 판정이 같아야 함
      {
        const s19u = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8')).traits.map(t => [t.n, !!t.uniq]));
        const dbT = JSON.parse(fs.readFileSync(path.join(SITE, 'db.json'), 'utf8')).info.t;
        const diff = Object.keys(dbT).filter(n => n in s19u && s19u[n] !== (dbT[n].type === 'unique'));
        if (diff.length) fail('고유 특성 판정이 도감·연구실(s19.json)과 덱 상세(db.json)에서 다름: ' + diff.join(', '));
        // v3.21.13: 19.2b 핫픽스로 R&B는 다시 일반 특성 (원문 type만 unique로 남음, setinfo.NOT_UNIQUE)
        if (s19u['R&B'] || (dbT['R&B'] && dbT['R&B'].type === 'unique')) fail('R&B가 고유 특성으로 잡힘 (19.2b 핫픽스 뒤엔 스미치 해금에 셈)');
      }
      if (sample.src && sample.src !== sample.patch && !(await lab.innerText()).includes(sample.src + ' (새 패치 판이 모일 때까지')) fail('연구실 지난 패치 표본 안내 누락 (' + sample.src + ')');
      await press('사다리');
      await press('조합 찾기');
      if (!(await lab.locator('.lab-box .lab-icon').count())) fail('연구실 스미치 조합 누락');
      await press('리롤');
      await press('새로고침 · 2골드');
      if (!(await lab.innerText()).includes('48골드') || await lab.locator('.lab-shop button').count() !== 5) fail('연구실 리롤 비용 또는 상점 칸 오류');
      await press('팁');
      await lab.locator('.lab-box').first().waitFor({timeout:8000});
      // v3.24.0: 7레벨 3코 43% 확률 · 메타 덱 유틸/고정 바/티어 갭 · 재료->덱 슬램/초밥 요약 검증
      const v324 = await pg.evaluate(async () => {
        const lv7 = [...document.querySelectorAll('#odds .row .bar')].find(b => (b.getAttribute('aria-label') || '').startsWith('7레벨'));
        const lv7Ok = !!(lv7 && /3코 43%/.test(lv7.getAttribute('aria-label') || ''));
        const go = (t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); };
        go('meta');
        await new Promise(r => setTimeout(r, 250));
        const row = document.querySelector('#mt-rows .mt-row.dk');
        if (row) row.click();
        await new Promise(r => setTimeout(r, 250));
        const hasUtil = !!document.querySelector('#mt-detail .dk-util .dk-upill');
        const hasGap = !!document.querySelector('#mt-detail .dk-tgap');
        const pinBtn = document.querySelector('#mt-detail .dk-pin-btn');
        let pinBarOk = false;
        if (pinBtn) {
          pinBtn.click();
          await new Promise(r => setTimeout(r, 150));
          pinBarOk = !document.getElementById('pin-bar').hidden && !!document.querySelector('#pin-bar .pin-nm');
          const unpin = document.querySelector('#pin-bar .pin-x');
          if (unpin) unpin.click();
        }
        const bk = document.querySelector('#mt-detail .back');
        if (bk) bk.click();
        go('parts');
        await new Promise(r => setTimeout(r, 200));
        const ps = document.querySelectorAll('#pt-pick .pt-p');
        if (ps.length >= 2) { ps[0].click(); ps[1].click(); }
        await new Promise(r => setTimeout(r, 150));
        const hasQuick = !!document.querySelector('#pt-out .pt-quick .pt-qk-c');
        const clr = document.querySelector('#pt-tray .pt-clear');
        if (clr) clr.click();
        return { lv7Ok, hasUtil, hasGap, pinBarOk, hasQuick };
      });
      if (!v324.lv7Ok) fail('7레벨 상점 확률이 19.2 기준(3코 43%)으로 반영되지 않음');
      if (!v324.hasUtil) fail('덱 상세 유틸 자동 진단(.dk-util) 누락');
      if (!v324.hasGap) fail('덱 상세 티어별 갭 한 줄 해석(.dk-tgap) 누락');
      if (!v324.pinBarOk) fail('이번 판 덱 고정 바(#pin-bar) 동작 실패');
      if (!v324.hasQuick) fail('재료->덱 즉시 슬램·다음 초밥 1순위 카드(.pt-quick) 누락');
      if (errs.length) fail('연구실 동작 오류 '+errs[0]);
    }
    // ---- 2·3. 탭별 내용과 기능
    // 버튼이 없어서 누르기가 실패해도 멈추지 말고 실패로 적고 계속 (있어야 할 버튼이 없는 것도 고장)
    const q = async (fn, arg) => { try { return await pg.evaluate(fn, arg); } catch (e) { fail('동작 실패: ' + String(e.message).split('\n')[0].slice(0, 120)); return null; } };
    if (['home', 'more'].some(need)) {
    // v2.0.0 홈 허브 + 통합 스포트라이트 검색 + 5탭(홈·19시즌·덱·전적·더보기)
    await go('home'); await pg.waitForTimeout(800);
    if (await q(() => document.querySelectorAll('#hm-s19-kpi .hm-k').length) !== 4) fail('홈: 19시즌 KPI 4칸이 안 보임');
    if (await q(() => document.querySelectorAll('#hm-decks .mt-row.dk').length) < 3) fail('홈: 18시즌 상위 덱 카드가 안 보임');
    {
      const hmEsp = await q(() => ({ vis: !document.getElementById('hm-esp-wrap').hidden, n: document.querySelectorAll('#hm-esp .hm-esp-row').length }));
      const espData = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8'));
      const todayIso = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
      const hasSoon = (espData.events_all || []).some(e => (e.end || e.start || '') >= todayIso && ((new Date(e.start + 'T00:00:00') - new Date(todayIso + 'T00:00:00')) / 864e5) <= 30);
      if (hasSoon && (!hmEsp || !hmEsp.vis || hmEsp.n < 1)) fail('홈(v3.9.0): 진행 중·예정 이스포츠 배너(#hm-esp-wrap)가 안 보임 ' + JSON.stringify(hmEsp));
    }
    {
      const compact = await q(() => {
        const toggle = document.querySelector('#home .hm-expand'), first = document.querySelector('#hm-decks .mt-row');
        const shortcuts = document.getElementById('hm-s19-pills');
        const folded = !shortcuts.offsetHeight;
        toggle.click();
        const expanded = shortcuts.offsetHeight > 0 && toggle.getAttribute('aria-expanded') === 'true';
        toggle.click();
        return folded && expanded && !shortcuts.offsetHeight && first && first.getBoundingClientRect().bottom < document.querySelector('.bnav').getBoundingClientRect().top;
      });
      if (!compact) fail('홈: 바로가기 접기·펼치기 또는 첫 덱 표시 오류');
      const navs = await q(() => [...document.querySelectorAll('.bnav a')].map(a => a.dataset.nav));
      if (!navs || navs.join(',') !== 'home,decks,stats,rank,more') fail('아래 메뉴: 5탭(home,decks,stats,rank,more)이 아님 (' + (navs || []).join(',') + ')');
      // 통계 묶음 (2026-12-05 사용자: "증강 티어를 도감보다 많이 보니까 통계 탭을 거기, 아이템 챔피언 증강"): 아래 메뉴 통계 → 증강부터, 위 탭 아이템·챔피언·증강·시너지
      await q(() => document.querySelector('.bnav a[data-nav="stats"]').click()); await pg.waitForTimeout(500);
      const st = await q(() => ({ vis: ['items', 'units', 'augments', 'traits'].filter(id => !document.getElementById(id).hidden), seg: [...document.querySelectorAll('section:not([hidden]) .stats-seg a')].map(a => a.textContent.trim()), on: !!document.querySelector('.bnav a[data-nav="stats"].on') }));
      if (!st || st.seg.join(',') !== '아이템,챔피언,증강,시너지' || !st.on || !st.vis.length) fail('아래 메뉴 통계: 통계 묶음(아이템·챔피언·증강·시너지)이 안 열림 ' + JSON.stringify(st));
      await q(() => { const a = document.querySelector('section:not([hidden]) .stats-seg a[href="#units"]'); a && a.click(); }); await pg.waitForTimeout(400);
      if (await q(() => document.getElementById('units').hidden || !document.querySelector('.bnav a[data-nav="stats"].on'))) fail('통계 묶음: 챔피언 탭으로 안 넘어가거나 아래 메뉴 통계가 꺼짐');
      // 통합 스포트라이트 검색 (초성 포함)
      await q(() => document.getElementById('spot-btn').click()); await pg.waitForTimeout(300);
      await q(() => { const i = document.getElementById('spot-q'); i.value = 'ㅌㅁ'; i.dispatchEvent(new Event('input')); }); await pg.waitForTimeout(300);
      if (await q(() => document.querySelectorAll('#spot-res .spot-row').length) < 2) fail('통합 검색: 초성("ㅌㅁ") 검색 결과가 안 나옴');
      await q(() => document.getElementById('spot-x').click()); await pg.waitForTimeout(300);
      if (await q(() => !document.getElementById('spot-ov').hidden)) fail('통합 검색: 닫기 버튼으로 안 닫힘');
      // 테마 전환 확인
      await go('more'); await pg.waitForTimeout(300);
      await q(() => document.querySelector('#theme-seg [data-th=light]').click()); await pg.waitForTimeout(150);
      if (await q(() => document.documentElement.getAttribute('data-theme')) !== 'light') fail('테마 전환: 라이트 모드 미반영');
      await q(() => document.querySelector('#theme-seg [data-th=auto]').click()); await pg.waitForTimeout(150);
    }
    }
    if (['meta', 'tfa'].some(need)) {
    await go('meta'); await pg.waitForTimeout(800);
    if (await q(() => !!document.getElementById('mt-src'))) fail('덱 탭: 추천 덱/전체 통계 분리 토글(#mt-src)이 남아 있음');
    {
      const n = await q(() => [...document.querySelectorAll('#mt-rows .mt-row')].filter(x => x.offsetParent).length);
      if (n < 15) fail(`덱 탭: 덱 줄 ${n}개`);
      const bad = await q(() => [...document.querySelectorAll('#meta .mt-row.dk')].filter(x => x.offsetParent && !x.querySelector('.dk-hex img')).length);
      if (bad) fail(`덱 탭: 메인 캐리 그림 없는 줄 ${bad}개`);
      // MetaTFT 그대로 (2026-11-22 사용자: "왜 평균을 내냐, MetaTFT 그대로"): MetaTFT 묶음 하나 = 줄 하나, 비슷한 묶음을 합치지 않는다. 가이드 연결 덱엔 '가이드' 표시
      const mtFilterAll = await q(() => (document.querySelector('#mt-filter button.on') || {}).dataset?.f === 'all' && !document.getElementById('mt-q').value);
      const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
      const G = JSON.parse(fs.readFileSync(path.join(SITE, 'guides.json'), 'utf8'));
      const byId = Object.fromEntries((M.decks || []).map(d => [String(d.id), d]));
      const gLinked = new Set((G.decks || []).map(g => g.cluster && String(g.cluster)).filter(Boolean));
      const rows = await q(() => [...document.querySelectorAll('#mt-rows .mt-row.dk')].map(r => ({
        id: r.dataset.id || '', subs: (r.dataset.subs || '').split(',').filter(Boolean),
        gd: [...r.querySelectorAll('.gd-badge')].some(x => x.textContent.trim() === '가이드')
      })));
      const metaRows = (rows || []).filter(r => byId[r.id]);
      if (mtFilterAll && metaRows.length !== (M.decks || []).length) fail(`덱 탭: MetaTFT 덱 묶음 ${(M.decks || []).length}개인데 줄은 ${metaRows.length}개 (합치거나 빠짐)`);
      if (metaRows.some(r => r.subs.length > 1)) fail('덱 탭: 비슷한 덱 묶음을 한 줄로 합침 (MetaTFT 그대로 따로 보여야 함)');
      const badTier = (M.decks || []).filter(d => d.tier !== (d.avg < 4.25 ? 'S' : d.avg < 4.5 ? 'A' : d.avg < 4.75 ? 'B' : d.avg < 5 ? 'C' : 'D')).map(d => d.name);
      if (badTier.length) fail('덱 자료: 티어가 MetaTFT 표(S<4.25·A<4.5·B<4.75·C<5·D)와 다름 ' + badTier.slice(0, 3).join(', '));
      const missGd = metaRows.filter(r => (r.subs.length ? r.subs : [r.id]).some(id => gLinked.has(id)) && !r.gd);
      if (missGd.length) fail(`덱 탭: 가이드 연결 덱 ${missGd.length}개에 '가이드' 표시가 없음 (${missGd.slice(0, 3).map(x => x.id).join(', ')})`);
      if (!metaRows.some(r => r.gd)) fail('덱 탭: 가이드 표시(.gd-badge)가 하나도 없음');
    }
    // 덱 탭: 선택률(로비 평균 인원) + 상단 메타 줄(.dk-meta .dk-tbadge) + 2단 KPI(.dk-kpi2 평균/순방)
    await go('meta'); await pg.waitForTimeout(600);
    if (await q(() => [...document.querySelectorAll('#mt-rows .mt-row')].filter(r => /선택률 [\d.]+/.test(r.textContent)).length) < 10) fail('덱: 줄마다 "선택률"이 안 보임');
    if (await q(() => document.querySelectorAll('#mt-rows .mt-row.dk .dk-meta .dk-tbadge').length) < 10) fail('덱: 상단 메타 줄에 티어 배지(.dk-tbadge)가 안 보임');
    if (await q(() => [...document.querySelectorAll('#mt-rows .mt-row.dk .dk-kpi2')].filter(k => /승률 \d+(\.\d+)?%/.test(k.textContent)).length) < 10) fail('덱: 오른쪽 2단 KPI에 승률이 안 보임');
    // 덱 통합 서브탭(메타·아카데미·재료·상징) 및 아래 메뉴 활성 표시
    await go('tfa'); await pg.waitForTimeout(600);
    if (await q(() => document.querySelectorAll('#tfa-out .mt-row').length) < 15) soft('TFT 아카데미: 덱 줄 15개 미만');
    if (await q(() => !document.querySelector('.bnav a[data-nav=decks]').classList.contains('on'))) soft('TFT 아카데미: 아래 메뉴 덱 표시가 안 켜짐');
    await q(() => document.querySelector('#tfa-out .mt-row')?.click()); await pg.waitForTimeout(500);
    if (await q(() => document.querySelectorAll('#tfa-detail .hx[data-c]').length) < 6) soft('TFT 아카데미 상세: 배치판 유닛 6개 미만');
    await q(() => document.querySelector('#tfa-detail .back')?.click()); await pg.waitForTimeout(400);
    // 제재 위험 템 조합 주의 문구 (2026-12-28 사용자): 19.2 동안 레넥톤+정의의 손길을 추천하는 덱에만 보인다
    {
      const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')), F = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
      if (/^19\.2(?!\d)/.test(M.patch || '')) {
        const hasI = l => (l || []).some(x => /정의의 손길$/.test(x));
        const risky = d => (d.board || []).some(b => b.u === '레넥톤' && hasI(b.i)) || ((d.builds || {})['레넥톤'] || []).some(x => hasI(x[0]));
        const seen = async (list, attr, id, det) => {
          await q(([l, a, i]) => { const r = [...document.querySelectorAll(l + ' .mt-row')].find(e => e.dataset[a] === String(i)); if (r) r.click(); return !!r; }, [list, attr, id]);
          await pg.waitForTimeout(350);
          const r = await q(s => ({ n: document.querySelectorAll(s + ' .item-warn').length, over: document.documentElement.scrollWidth > innerWidth }), det);
          await q(s => document.querySelector(s + ' .back')?.click(), det); await pg.waitForTimeout(250);
          return r;
        };
        for (const [tab, list, attr, det, bad, ok] of [
          ['meta', '#mt-rows', 'id', '#mt-detail', M.decks.find(risky), M.decks.find(d => !risky(d))],
          ['tfa', '#tfa-out', 'slug', '#tfa-detail', F.comps.find(c => !c.var && risky(c)), F.comps.find(c => !c.var && !risky(c))]]) {
          await go(tab); await pg.waitForTimeout(500);
          const key = d => d[attr];
          if (bad) { const r = await seen(list, attr, key(bad), det); if (r.n !== 1) fail(`${tab}: 제재 위험 템 조합 덱에 주의 문구 ${r.n}개 (1개여야)`); if (r.over) fail(`${tab}: 주의 문구 가로 밀림`); }
          if (ok) { const r = await seen(list, attr, key(ok), det); if (r.n) fail(`${tab}: 상관없는 덱에 제재 주의 문구가 보임`); }
        }
        await go('tfa'); await pg.waitForTimeout(400);
      }
    }
    // 비슷한 덱 탭 (사이트 카드 안 탭, 2026-11-14 사용자: "아리 자이라 말고도 뒤에 다른 탭으로 아리 모르가나 … 반영 안 했나"): 묶인 카드가 있고, 상세에서 탭을 누르면 그 덱으로 바뀐다
    {
      const tf = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
      const vars = tf.comps.filter(c => c.var), slugs = new Set(tf.comps.map(c => c.slug));
      if (!vars.length) soft('TFT 아카데미: 비슷한 덱(탭) 데이터가 없음');
      if (vars.some(c => !slugs.has(c.parent))) soft('TFT 아카데미: 붙을 카드가 없는 탭 덱이 있음');
      const n = await q(() => document.querySelectorAll('#tfa-out .mt-row.tfa-stack').length);
      if (vars.length && !n) soft('TFT 아카데미: 비슷한 덱이 묶인 카드 표시가 없음');
      if (n) {
        await q(() => document.querySelector('#tfa-out .mt-row.tfa-stack').click()); await pg.waitForTimeout(500);
        const t0 = await q(() => (document.querySelector('#tfa-detail .dk-hero h3') || {}).textContent || '');
        const tabs = await q(() => document.querySelectorAll('#tfa-detail .tfa-tab').length);
        if (tabs < 2) soft('TFT 아카데미 상세: 비슷한 덱 탭이 없음');
        await q(() => document.querySelectorAll('#tfa-detail .tfa-tab')[1].click()); await pg.waitForTimeout(500);
        const t1 = await q(() => (document.querySelector('#tfa-detail .dk-hero h3') || {}).textContent || '');
        if (!t1 || t1 === t0) soft('TFT 아카데미 상세: 탭을 눌러도 덱이 안 바뀜');
        if (await q(() => document.querySelectorAll('#tfa-detail .hx[data-c]').length) < 5) soft('TFT 아카데미 상세(탭 덱): 배치판이 비어 있음');
        // 'Flex Units'는 '유연한 교체' (2026-11-14 사용자: "고점 교체가 아니라 유연한 교체 아니냐")
        if (await q(() => /고점 교체/.test(document.getElementById('tfa-detail').textContent))) soft('TFT 아카데미 상세: 아직 "고점 교체"라고 나옴 (사이트 이름은 Flex Units = 유연한 교체)');
        await q(() => document.querySelector('#tfa-detail .back')?.click()); await pg.waitForTimeout(400);
        if (await q(() => document.getElementById('tfa-list').hidden)) soft('TFT 아카데미: 탭을 바꾼 뒤 목록으로 한 번에 안 돌아감');
      }
    }
    await go('meta'); await pg.waitForTimeout(400);
    await q(() => document.querySelector('#mt-rows .mt-row').click()); await pg.waitForTimeout(500);
    if (!await q(() => !!document.querySelector('#mt-detail .hexboard'))) fail('덱 상세: 배치도가 보이지 않음');
    const kpi = await q(() => [...document.querySelectorAll('#mt-detail .dk-kpi > div')].map(x => x.textContent));
    if (kpi.length !== 4) notes.push('덱 상세: 숫자 칸이 4개가 아님 (통계 없는 추천 덱일 수 있음)');
    else if (!/선택률/.test(kpi[3])) fail('덱 상세: 넷째 칸이 선택률이 아님');
    if (await q(() => { const k = document.querySelector('#mt-detail .dk-kpi'); return k && k.scrollWidth > k.clientWidth + 1; })) fail('덱 상세: 숫자 칸이 화면 밖으로 넘침');
    // 숫자·이름표가 두 줄로 꺾이면 안 됨 (2026-11-21 사용자 폰 스크린샷: "21.2 / %", "에메+ 평균 / 등수")
    if (JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).pbe && await q(() => /티어별 평균|에메\+ 평균|플래\+ /.test(document.getElementById('mt-detail').innerText))) fail('덱 상세: PBE인데 티어 기준(에메+·플래+·티어별 평균)이 나옴 (PBE는 티어 구분 없음)');
    { const wrap = await q(() => [...document.querySelectorAll('#mt-detail .dk-kpi > div')].filter(x => { const b = x.querySelector('b'), sp = x.querySelector('span'); const lh = (e) => parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.3; return (b && b.getBoundingClientRect().height > lh(b) * 1.5) || (sp && sp.getBoundingClientRect().height > lh(sp) * 1.5); }).map(x => x.textContent));
      if (wrap && wrap.length) fail(`[${W}] 덱 상세: 숫자 칸 글자가 두 줄로 꺾임 (${wrap.join(' / ')})`); }
    // 해금 챔피언 자물쇠 + 누르면 해금 조건 (2026-11-21 사용자: "덱에 해금 챔 있으면 자물쇠, 누르면 해금 조건도 챔 정보에")
    if (JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8')).units.some(u => u.unl) && JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).pbe) {
      await go('meta'); await pg.waitForTimeout(500);
      const lkRow = await q(() => [...document.querySelectorAll('#mt-rows .mt-row')].findIndex(r => r.querySelector('.lk')));
      if (lkRow < 0) fail('덱 줄: 해금 챔피언 자물쇠가 하나도 없음');
      else {
        await q((i) => document.querySelectorAll('#mt-rows .mt-row')[i].click(), lkRow); await pg.waitForTimeout(600);
        await q(() => { const c = [...document.querySelectorAll('#mt-detail .hexboard .hxwrap')].find(w => w.querySelector('.lk')); if (c) c.click(); }); await pg.waitForTimeout(600);
        const unl = await q(() => (document.querySelector('.sh-unl') || {}).innerText || '');
        if (!/해금 조건/.test(unl || '')) fail('덱 상세: 자물쇠 챔피언을 눌러도 챔피언 정보에 해금 조건이 없음');
        await q(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))); await pg.waitForTimeout(300);
        await q(() => document.querySelector('#mt-detail .back')?.click()); await pg.waitForTimeout(300);
      }
    }
    // v3.10.0: 메타 덱 ↔ TFT 아카데미 1탭 즉시 전환(상단 스위치·하단 플로팅 버튼·인접 탭) + 같은 덱 교차 비교 + 아카데미 목록 실시간 통계
    {
      await go('meta'); await pg.waitForTimeout(400);
      await q(() => { if (!document.getElementById('mt-detail').hidden) document.querySelector('#mt-detail .back')?.click(); }); await pg.waitForTimeout(200);
      const mSw = await q(() => ({
        seg: [...document.querySelectorAll('#meta .deck-seg a')].map(a => a.textContent.trim()),
        dswVis: !document.getElementById('ab-deck-sw').hidden,
        dswOn: (document.querySelector('#ab-deck-sw button.on') || {}).dataset?.to || '',
        fabVis: !document.getElementById('deck-tfa-fab').hidden,
        fabTxt: (document.getElementById('deck-tfa-fab') || {}).textContent.trim(),
        sw: document.documentElement.scrollWidth,
      }));
      if (!mSw || mSw.seg[0] !== '덱' || mSw.seg[1] !== '아카데미') fail(`[${W}] v3.10.0 서브탭 순서 이상 (${JSON.stringify(mSw && mSw.seg)})`);
      if (!mSw || !mSw.dswVis || mSw.dswOn !== 'meta') fail(`[${W}] v3.10.0 상단 덱/아카데미 스위치 이상 (${JSON.stringify(mSw)})`);
      if (!mSw || !mSw.fabVis || mSw.fabTxt !== '아카데미') fail(`[${W}] v3.10.0 모바일 빠른 전환 버튼(#deck-tfa-fab) 이상 (${JSON.stringify(mSw)})`);
      if (mSw && mSw.sw > W) fail(`[${W}] v3.10.0 메타 덱 가로 밀림 ${mSw.sw}px`);
      await q(() => document.getElementById('deck-tfa-fab').click()); await pg.waitForTimeout(500);
      const tSw = await q(() => ({
        tfaVis: !document.getElementById('tfa').hidden,
        dswOn: (document.querySelector('#ab-deck-sw button.on') || {}).dataset?.to || '',
        fabTxt: (document.getElementById('deck-tfa-fab') || {}).textContent.trim(),
        mstats: document.querySelectorAll('#tfa-out .tfa-mstat').length,
        sw: document.documentElement.scrollWidth,
      }));
      if (!tSw || !tSw.tfaVis || tSw.dswOn !== 'tfa' || tSw.fabTxt !== '메타 덱') fail(`[${W}] v3.10.0 플로팅 전환 버튼 클릭 시 아카데미 전환 실패 (${JSON.stringify(tSw)})`);
      if (tSw.mstats < 10) soft(`[${W}] v3.10.0 아카데미 목록 실시간 MetaTFT 통계(.tfa-mstat) ${tSw.mstats}개`);
      if (tSw.sw > W) fail(`[${W}] v3.10.0 아카데미 가로 밀림 ${tSw.sw}px`);
      // 아카데미 상세 -> 같은 메타 덱 통계 점프 -> 다시 아카데미 공략 점프
      await q(() => (document.querySelector('#tfa-out .mt-row:has(.tfa-mstat)') || document.querySelector('#tfa-out .mt-row'))?.click()); await pg.waitForTimeout(450);
      const tDet = await q(() => {
        const xl = document.querySelector('#tfa-detail .dk-xlink');
        return {
          xsw: !!document.querySelector('#tfa-detail .dk-toprow .dk-xsw'),
          xlink: (xl || {}).textContent || '',
          afterHero: !!(xl && xl.previousElementSibling && xl.previousElementSibling.classList.contains('dk-hero')),
          sw: document.documentElement.scrollWidth,
        };
      });
      if (!tDet || !tDet.xsw || !/메타 덱 통계/.test(tDet.xlink) || !tDet.afterHero) fail(`[${W}] v3.10.0 아카데미 상세 교차 점프 카드 누락 또는 위치 불일치 (${JSON.stringify(tDet)})`);
      if (tDet && tDet.sw > W) fail(`[${W}] v3.10.0 아카데미 상세 가로 밀림 ${tDet.sw}px`);
      await q(() => document.querySelector('#tfa-detail .dk-xlink')?.click()); await pg.waitForTimeout(450);
      const mDet = await q(() => {
        const xl = document.querySelector('#mt-detail .dk-xlink');
        return {
          metaVis: !document.getElementById('meta').hidden,
          detVis: !document.getElementById('mt-detail').hidden,
          xsw: !!document.querySelector('#mt-detail .dk-toprow .dk-xsw'),
          xlink: (xl || {}).textContent || '',
          afterHero: !!(xl && xl.previousElementSibling && xl.previousElementSibling.classList.contains('dk-hero')),
          sw: document.documentElement.scrollWidth,
        };
      });
      if (!mDet || !mDet.metaVis || !mDet.detVis || !mDet.xsw || !/아카데미 공략/.test(mDet.xlink) || !mDet.afterHero) fail(`[${W}] v3.10.0 메타 덱 교차 점프/복귀 카드 이상 또는 위치 불일치 (${JSON.stringify(mDet)})`);
      if (mDet && mDet.sw > W) fail(`[${W}] v3.10.0 메타 덱 상세(교차 카드) 가로 밀림 ${mDet.sw}px`);
      await q(() => document.querySelector('#mt-detail .dk-xlink')?.click()); await pg.waitForTimeout(400);
      const backTfa = await q(() => ({ tfaVis: !document.getElementById('tfa').hidden, detVis: !document.getElementById('tfa-detail').hidden }));
      if (!backTfa || !backTfa.tfaVis || !backTfa.detVis) fail(`[${W}] v3.10.0 메타 덱 → 아카데미 공략 점프 실패 (${JSON.stringify(backTfa)})`);
      await q(() => document.querySelector('#tfa-detail .back')?.click()); await pg.waitForTimeout(250);
      await q(() => document.querySelector('#ab-deck-sw button[data-to="meta"]')?.click()); await pg.waitForTimeout(300);
      if (await q(() => document.getElementById('meta').hidden)) fail(`[${W}] v3.10.0 상단 스위치(덱) 클릭 전환 실패`);
      await q(() => { if (!document.getElementById('mt-detail').hidden) document.querySelector('#mt-detail .back')?.click(); }); await pg.waitForTimeout(200);
      await go('home'); await pg.waitForTimeout(300);
      const homeHid = await q(() => ({ dswHid: document.getElementById('ab-deck-sw').hidden, fabHid: document.getElementById('deck-tfa-fab').hidden }));
      if (!homeHid || !homeHid.dswHid || !homeHid.fabHid) fail(`[${W}] v3.10.0 홈에서 덱/아카데미 전환 버튼이 숨겨지지 않음 (${JSON.stringify(homeHid)})`);
    }
    }
    if (['items'].some(need)) {
    await go('items'); await pg.waitForTimeout(600);
    if (await q(() => document.querySelectorAll('#it-rows .it-row').length) < 30) fail('아이템 티어표: 줄 30개 미만');
    const noIcon = await q(() => [...document.querySelectorAll('#it-rows .it-row')].filter(r => !r.querySelector('.it-main > img')).map(r => r.innerText.split('\n')[1]).slice(0, 5));
    if (noIcon.length) fail('아이템 티어표: 그림 없는 템 ' + noIcon.join(', '));
    for (const g of ['찬란한', '유물', '상징']) {
      await q((g) => document.querySelector('#it-grp [data-g="' + g + '"]').click(), g); await pg.waitForTimeout(300);
      const ni = await q(() => [...document.querySelectorAll('#it-rows .it-row')].filter(r => !r.querySelector('.it-main > img')).length);
      if (ni) fail(`아이템 ${g}: 그림 없는 템 ${ni}개`);
    }
    await q(() => document.querySelector('#it-seg [data-v=guide]').click()); await pg.waitForTimeout(500);
    const grid = await q(() => document.querySelectorAll('#rgrid button img').length);
    if (grid < 60) fail(`조합표: 칸 그림 ${grid}개 (64개 이상이어야)`);
    const emb = await q(() => document.querySelectorAll('#emblems img').length);
    if (emb < 16) fail(`상징 조합표: 그림 ${emb}개`);
    await q(() => document.querySelectorAll('#rgrid button')[10].click()); await pg.waitForTimeout(200);
    if (await q(() => /\?/.test(document.getElementById('picked').innerText))) fail('조합표: 칸을 누르면 결과가 "?"');
    if (await q(() => { const g = document.getElementById('rgrid'); return g.scrollWidth > g.clientWidth + 1 || g.getBoundingClientRect().right > innerWidth; })) fail('조합표: 오른쪽이 잘림');
    }
    if (['augments'].some(need)) {
    await go('augments'); await pg.waitForTimeout(500);
    if (await q(() => document.querySelectorAll('#ag-list .ag-card').length) < 80) fail('증강 탭: 카드 80개 미만');
    }
    if (['parts'].some(need)) {
    await go('parts'); await pg.waitForTimeout(500);
    await q(() => { const c = document.querySelector('#pt-tray .pt-clear'); if (c) c.click(); });
    for (const n of ['지팡이', '여눈', '장갑']) await q((n) => [...document.querySelectorAll('.pt-p')].find(x => x.textContent.startsWith(n)).click(), n);
    await pg.waitForTimeout(300);
    if (await q(() => document.querySelectorAll('#pt-out .mt-row').length) < 5) fail('재료 → 덱: 추천 덱 5개 미만');
    await q(() => document.querySelector('#pt-tray .pt-clear').click());
    }
    if (['esports'].some(need)) {
    await go('esports'); await pg.waitForTimeout(800);
    if (await q(() => /\?/.test((document.querySelector('.cr-sum') || {}).innerText || ''))) fail('이스포츠: 월즈 요약에 ?');
    }
    const _oldS18 = JSON.parse(fs.readFileSync(path.join(SITE, 'oldsets.json'), 'utf8'));
    const _s19Data = JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8'));
    const _s18U = new Set(Object.entries(_oldS18.u || {}).filter(([k]) => /18/.test(k)).map(([, v]) => v[0]));
    const _s18T = new Set(Object.entries(_oldS18.t || {}).filter(([k]) => /18/.test(k)).map(([, v]) => v[0]));
    const S19_ONLY_U = (_s19Data.units || []).map(u => u.n).filter(n => !_s18U.has(n));
    const S19_ONLY_T = (_s19Data.traits || []).map(t => t.n).filter(n => !_s18T.has(n));
    const _isPbe = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).pbe;
    if (!FAST && ['rank'].some(need)) {
    await go('rank'); await pg.waitForTimeout(3000);
    if (await q(() => document.querySelectorAll('#rk-rows .rk-row').length) < 30) soft('한국 랭킹: 줄 30개 미만');
    if (await q(() => document.getElementById('rk-upd-btn').hidden)) fail('한국 랭킹: 앱인데 새로고침 버튼이 숨어 있음');
    if (_isPbe) {
      const rkLeak = await q(() => ({
        locks: document.querySelectorAll('#rk-rows .rk-row .mt-strip .lk').length,
        s19img: [...document.querySelectorAll('#rk-rows .rk-row .mt-strip img')].filter(i => /icons\/s19\//.test(i.getAttribute('src') || '')).length,
      }));
      if (rkLeak && (rkLeak.locks || rkLeak.s19img)) fail(`한국 랭킹: 18시즌 본섭 캐리에 19시즌 해금 자물쇠(${rkLeak.locks})·아이콘(${rkLeak.s19img})이 섞임`);
    }
    }
    if (['power'].some(need)) {
    await go('power'); await pg.waitForTimeout(1500);
    if (await q(() => document.querySelectorAll('#pw-list .pwc').length) < 5) soft('덱파워: 카드 5개 미만');
    if (_isPbe) {
      const pwChk = await q(({ u19, t19 }) => {
        const uSet = new Set(u19), tSet = new Set(t19);
        const badU = [...document.querySelectorAll('#pw-list .mu .nm')].map(e => e.textContent.trim()).filter(n => uSet.has(n));
        const badT = [...document.querySelectorAll('#pw-list .trx')].map(e => e.dataset.trait || '').filter(n => tSet.has(n));
        const badDk = [...document.querySelectorAll('#pw-list .gm-dk b')].map(e => e.textContent.trim()).filter(tx => t19.some(t => tx.includes(t)) || u19.some(u => tx.split(/\s+/).includes(u)));
        const badCh = [...document.querySelectorAll('#pw-list .trx.s-chromatic')].map(e => [e.dataset.trait || '', (e.querySelector('b') || {}).textContent || '']).filter(x => !((x[0] === '나무정령' || x[0] === '개화') && +x[1] >= 11));
        const emptyHx = [...document.querySelectorAll('#pw-list .trx .hx2')].filter(h => !h.querySelector('img')).length;
        const s19img = [...document.querySelectorAll('#pw-list img')].filter(i => /icons\/s19\//.test(i.getAttribute('src') || '')).length;
        return { bad: [...new Set([...badU, ...badT, ...badDk])], badCh, emptyHx, s19img };
      }, { u19: S19_ONLY_U, t19: S19_ONLY_T });
      if (pwChk && (pwChk.bad.length || pwChk.s19img)) fail(`덱파워: 18시즌 보드에 19시즌 기물·시너지(${pwChk.bad.slice(0, 4).join(', ')})·아이콘(${pwChk.s19img})이 섞임`);
      if (pwChk && pwChk.badCh.length) fail(`덱파워: 프리즘이 아닌 시너지에 프리즘 색(.s-chromatic)이 붙음 (${JSON.stringify(pwChk.badCh.slice(0, 4))})`);
      if (pwChk && pwChk.emptyHx) fail(`덱파워: 18시즌 시너지 그림 빈칸 ${pwChk.emptyHx}개`);
    }
    // 19시즌 PBE 덱파워 탭 점검 (PBE 기간엔 노출, 본섭 19 전환 후 live power 활성 시 자동 숨김)
    if (_isPbe) {
      await q(() => { const b = document.querySelector('#pw-src [data-s=s19]'); if (b) b.click(); });
      await pg.waitForTimeout(800);
      const pw19 = await q(() => ({
        n: document.querySelectorAll('#pw-list .pwc').length,
        scores: [...document.querySelectorAll('#pw-list .pwc-big')].map(e => +e.textContent.trim()),
        emptyHx: [...document.querySelectorAll('#pw-list .trx .hx2')].filter(h => !h.querySelector('img')).length,
        sw: document.documentElement.scrollWidth,
      }));
      if (!pw19 || pw19.n < 5) fail('덱파워 19시즌 PBE: 카드 5개 미만');
      else {
        if (pw19.scores.some(x => isNaN(x) || x <= 0)) fail('덱파워 19시즌 PBE: 점수가 비정상');
        if (pw19.emptyHx) fail(`덱파워 19시즌 PBE: 시너지 그림 빈칸 ${pw19.emptyHx}개`);
        if (pw19.sw > W) fail(`덱파워 19시즌 PBE: 화면보다 넓음 ${pw19.sw}px (가로 밀림)`);
        const wr19 = await pg.evaluate(new Function('return ' + WRAP_FN)());
        if (wr19 && wr19.length) fail(`[${W}] 덱파워 19시즌 PBE: 짧은 글이 두 줄로 꺾임 ${[...new Set(wr19)].slice(0, 4).join(', ')}`);
      }
      await q(() => { const b = document.querySelector('#pw-src [data-s=top]'); if (b) b.click(); });
    }
    }
    if (!FAST && ['friends'].some(need)) {
    await go('friends'); await pg.waitForTimeout(6000);
    if (await q(() => document.querySelectorAll('#fr-cards .fr-card').length) < 2) soft('친구: 카드 2개 미만');
    else {
      // 티어순 기본 정렬 + 1, 2, 3... 등수 배지 확인
      const frChk = await q(() => {
        const cards = [...document.querySelectorAll('#fr-cards .fr-card')];
        const rks = cards.map(c => (c.querySelector('.fr-rk') || {}).textContent || '');
        const vals = cards.map(c => {
          const t = (c.querySelector('.tierpill b') || {}).textContent || '';
          const m = /^(챌린저|그랜드마스터|마스터|다이아몬드|에메랄드|플래티넘|골드|실버|브론즈|아이언)\s*(\d)?\s*(\d+)LP/.exec(t);
          if (!m) return -1;
          const B = { '아이언': 0, '브론즈': 400, '실버': 800, '골드': 1200, '플래티넘': 1600, '에메랄드': 2000, '다이아몬드': 2400, '마스터': 2800, '그랜드마스터': 2800, '챌린저': 2800 };
          const d = m[2] ? (4 - (+m[2])) * 100 : 0;
          return B[m[1]] + d + (+m[3]);
        });
        return { rks, vals, sw: document.documentElement.scrollWidth };
      });
      if (frChk) {
        const exp = frChk.rks.map((_, i) => String(i + 1));
        if (JSON.stringify(frChk.rks) !== JSON.stringify(exp)) fail(`친구: 등수 배지 불일치 (${frChk.rks.join(', ')})`);
        for (let i = 1; i < frChk.vals.length; i++) if (frChk.vals[i] > frChk.vals[i - 1]) fail(`친구: 티어 내림차순 정렬 깨짐 (${frChk.vals.join(' -> ')})`);
        if (frChk.sw > W) fail(`친구: 화면보다 넓음 ${frChk.sw}px (가로 밀림)`);
      }
    }
    }
    if (!FAST && need('rank')) {
    // 전적 검색 (좁은 폭에서 판 카드가 화면을 밀던 문제, 덱 이름·LP 그래프·많이 한 덱)
    await go('rank'); await pg.waitForTimeout(500);
    await q(() => { document.querySelector('#rk-seg [data-v=search]').click(); const i = document.getElementById('rk-q'); i.value = 'Synow#KR1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    await pg.waitForSelector('.rk-gm', { timeout: 90000 }).catch(() => soft('전적 검색: 판 카드가 안 나옴'));
    await pg.waitForTimeout(2500);
    if (await q(() => document.documentElement.scrollWidth) > W) fail('전적 검색: 화면보다 넓음 (가로 밀림)');
    if (await q(() => document.querySelectorAll('.rk-gm .gm-dk').length) < 5) soft('전적 검색: 판 덱 이름이 안 붙음');
    if (!(await q(() => !!document.querySelector('#rk-prof svg')))) soft('전적 검색: LP 그래프 없음');
    if (await q(() => document.querySelectorAll('.rk-dk').length) < 2) soft('전적 검색: 많이 한 덱 없음');
    // 덱파워 옆 확률 (2026-11-14 사용자: "표준편차 늘리고 확률도 같이 적고"): 판 카드마다 "1등 N% · 순방 N%", 0 아래 점수 없음
    const pwt = await q(() => [...document.querySelectorAll('.rk-gm .pw-p')].map(p => [p.querySelector('b').textContent, p.querySelector('small').textContent]));
    if (!pwt.length) soft('전적 검색: 판 카드에 덱파워가 없음');
    else {
      if (pwt.some(x => !/1등 (\d+%|1% 미만) · 순방 (\d+%|1% 미만)/.test(x[1]))) soft('전적 검색: 덱파워 옆에 1등·순방 확률이 없음 (' + pwt[0][1] + ')');
      if (pwt.some(x => +x[0] < 0 || isNaN(+x[0]))) fail('전적 검색: 덱파워가 음수이거나 숫자가 아님');
    }
    // 로비 8명 줄을 연 상태에서도 화면이 넓어지면 안 됨 (2026-11-14: 로비 줄 덱파워 옆 확률 글자 때문에 360 폭이 412로 넓어졌음, 사용자 "또 이런다")
    await q(() => [...document.querySelectorAll('.rk-gm button')].filter(b => /로비 8명/.test(b.textContent)).slice(0, 6).forEach(b => b.click()));
    await pg.waitForTimeout(5000);
    if (await q(() => document.querySelectorAll('.lb-row').length) < 8) notes.push('전적 검색: 로비 줄을 못 열어 넓이 검사 일부 건너뜀');
    else {
      const cmp = await q(() => {
        const b = document.querySelector('.lb-cmpbtn');
        if (!b) return { btn: 0 };
        b.click();
        return { btn: 1, rows: document.querySelectorAll('.lb-cmpbox .lb-cmpr').length, sw: document.documentElement.scrollWidth };
      });
      if (cmp && cmp.btn && cmp.rows !== 5) fail(`전적 검색: 로비 1:1 덱파워 비교 축이 5개가 아님 (${cmp.rows})`);
      if (cmp && cmp.sw > W) fail(`전적 검색: 로비 1:1 비교를 열면 화면보다 넓어짐 ${cmp.sw}px`);
    }
    if (await q(() => document.querySelectorAll('#rk-prof .rk-rep').length) < 1) soft('전적 검색: 심층 리포트 카드가 없음');
    if (await q(() => !document.getElementById('rk-gf-q'))) soft('전적 검색: 전적 판 필터 검색창이 없음');
    { const sw2 = await q(() => document.documentElement.scrollWidth); if (sw2 > W) fail(`전적 검색: 로비 8명을 열면 화면보다 넓어짐 ${sw2}px (가로 밀림)`); }
    // 판 카드 머리: 덱 이름·평균 등수가 팀 코드 버튼과 겹치지 않게 (2026-11-14 사용자 스크린샷)
    const ov = await q(() => [...document.querySelectorAll('.rk-gm .gm-head')].filter(h => { const dk = h.querySelector('.gm-dk'), cb = h.querySelector('.codebtn'); if (!dk || !cb) return false; const L = cb.getBoundingClientRect().left; return [...dk.children].some(c => c.getBoundingClientRect().right > L + 1) || dk.getBoundingClientRect().right > L + 1; }).length);
    if (ov) fail(`전적 검색: 판 카드 ${ov}개에서 덱 이름·평균이 팀 코드 버튼과 겹침`);
    if (await q(() => !/S\d+/.test((document.querySelector('.rk-sb') || {}).textContent || ''))) fail('전적 검색: 시즌 배지(S18) 없음');
    { const wr = await pg.evaluate(new Function('return ' + WRAP_FN)()); if (wr && wr.length) fail(`[${W}] 전적 검색: 짧은 글이 두 줄로 꺾임 ${[...new Set(wr)].slice(0, 4).join(', ')}`); }
    // 본섭(지난 세트) 판의 시너지 그림 (2026-11-22: PBE 기간 18시즌 판 시너지가 19시즌 그림표에 없어 빈 육각형으로 나왔음)
    { const tr = await q(() => { const hx = [...document.querySelectorAll('#rk-prof .trx .hx2')]; return [hx.length, hx.filter(h => !h.querySelector('img')).length]; });
      if (tr && tr[0] && tr[1] > tr[0] * 0.05) fail(`전적 검색: 시너지 그림이 빈칸 ${tr[1]}/${tr[0]}개`); }
    // 18시즌 본섭 전적: 19시즌 전용 이름·아이콘 금지 + 비프리즘·고유 시너지에 프리즘 색 금지
    if (_isPbe) {
      const rk18 = await q(({ u19, t19 }) => {
        const uSet = new Set(u19), tSet = new Set(t19);
        const badU = [...document.querySelectorAll('#rk-prof .mu .nm, #rk-prof .pchips .u')].map(e => e.textContent.trim()).filter(n => uSet.has(n));
        const badT = [...document.querySelectorAll('#rk-prof .trx')].map(e => e.dataset.trait || '').filter(n => tSet.has(n));
        const badDk = [...document.querySelectorAll('#rk-prof .gm-dk b, #rk-prof .rk-dk b')].map(e => e.textContent.trim()).filter(tx => t19.some(t => tx.includes(t)) || u19.some(u => tx.split(/\s+/).includes(u)));
        const badCh = [...document.querySelectorAll('#rk-prof .trx.s-chromatic')].map(e => [e.dataset.trait || '', (e.querySelector('b') || {}).textContent || '']).filter(x => !((x[0] === '나무정령' || x[0] === '개화') && +x[1] >= 11));
        const s19img = [...document.querySelectorAll('#rk-prof img')].filter(i => /icons\/s19\//.test(i.getAttribute('src') || '')).length;
        return { bad: [...new Set([...badU, ...badT, ...badDk])], badCh, s19img };
      }, { u19: S19_ONLY_U, t19: S19_ONLY_T });
      if (rk18 && (rk18.bad.length || rk18.s19img)) fail(`전적 검색: 18시즌 본섭 전적에 19시즌 전용 기물·시너지(${rk18.bad.slice(0, 4).join(', ')})·아이콘(${rk18.s19img})이 섞임`);
      if (rk18 && rk18.badCh.length) fail(`전적 검색: 비프리즘·고유 시너지에 프리즘 색(.s-chromatic)이 붙음 (${JSON.stringify(rk18.badCh.slice(0, 4))})`);
    }
    // 기본 범위 50판, 등수 줄은 최근 20판까지 (2026-11-11 사용자)
    if (await q(() => ((document.querySelector('.rk-range .mt-chips button.on') || {}).textContent || '')) !== '50판') soft('전적 검색: 기본 범위가 50판이 아님');
    if (await q(() => document.querySelectorAll('.rk-sum .plstr span').length) > 20) fail('전적 검색: 등수 줄이 20판 넘게 보임');

    // PBE 19시즌 전적 검색 + 19시즌 덱파워 점검 (PBE 기간)
    if (_isPbe) {
      const pbeSample = (() => { try { const t = JSON.parse(fs.readFileSync(path.join(SITE, 'power_top_s19.json'), 'utf8')); return (t.top && t.top.all && t.top.all[0] && t.top.all[0].who) || 'TimTorte#8338'; } catch (e) { return 'TimTorte#8338'; } })();
      await q((who) => {
        const b = document.querySelector('#rk-regchips [data-reg=pbe1]'); if (b) b.click();
        const i = document.getElementById('rk-q'); i.value = who; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      }, pbeSample);
      await pg.waitForSelector('#rk-prof .rk-gm', { timeout: 60000 }).catch(() => soft('PBE 전적 검색: 판 카드가 안 나옴'));
      await pg.waitForTimeout(2500);
      const pbeChk = await q(() => ({
        sb: (document.querySelector('#rk-prof .rk-sb') || {}).textContent || '',
        gms: document.querySelectorAll('#rk-prof .rk-gm').length,
        pws: [...document.querySelectorAll('#rk-prof .rk-gm .pw-p')].map(p => [p.querySelector('b').textContent, p.querySelector('small').textContent]),
        hasLpErr: /LP 기록이/.test((document.getElementById('rk-prof') || {}).innerText || ''),
        sw: document.documentElement.scrollWidth,
      }));
      if (!pbeChk || !/PBE/.test(pbeChk.sb)) fail(`PBE 전적 검색: PBE 배지 없음 (${pbeChk && pbeChk.sb})`);
      if (!pbeChk || pbeChk.gms < 3) soft('PBE 전적 검색: 19시즌 판 카드 3개 미만');
      if (!pbeChk || !pbeChk.pws.length) fail('PBE 전적 검색: 19시즌 판 카드에 19시즌 덱파워가 없음');
      else if (pbeChk.pws.some(x => +x[0] < 0 || isNaN(+x[0]))) fail('PBE 전적 검색: 19시즌 덱파워 점수가 비정상');
      if (pbeChk && pbeChk.hasLpErr) fail('PBE 전적 검색: 일반 서버인데 랭크 LP 그래프 안내 문구가 보임');
      if (pbeChk && pbeChk.sw > W) fail(`PBE 전적 검색: 화면보다 넓음 ${pbeChk.sw}px (가로 밀림)`);
      { const wrp = await pg.evaluate(new Function('return ' + WRAP_FN)()); if (wrp && wrp.length) fail(`[${W}] PBE 전적 검색: 짧은 글이 두 줄로 꺾임 ${[...new Set(wrp)].slice(0, 4).join(', ')}`); }
      await q(() => { const b = document.querySelector('#rk-regchips [data-reg=kr]'); if (b) b.click(); });
    }
    }
    await pg.close();
  });
  // 롤체갤 실시간 (2026-11-13 사용자: "1초에 한 번씩 목록 리로딩"): 목록이 차는지, 1초마다 다시 받는지, 탭을 떠나면 멈추는지
  if (!FAST) task(['dc'], async () => {
    const ctx = await b.newContext({ viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; localStorage.removeItem('tft-guide-dc'); });
    let dcReq = 0, dcPost = 0, dcPage = '', dcInject = false; const dcCache = {};
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/proxy') {
        const t = u.searchParams.get('u');
        if (/dcinside\.co\.kr|dcimg\d*\.dcinside\.com/.test(t)) {  // 글 속 사진 (앱 proxy처럼 디시 주소로 받아 그대로)
          let buf = Buffer.alloc(0); try { buf = (await execA('curl -s -H "User-Agent: Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile" -H "Referer: https://m.dcinside.com/" ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 30000 })); } catch (e) {}
          return r.fulfill({ status: 200, contentType: 'image/jpeg', body: buf });  // 앱은 octet-stream을 image/jpeg로 바꿔 준다
        }
        if (/gall\.dcinside\.com/.test(t)) { let body = ''; try { body = (await execA('curl -s --compressed -H "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36" ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 30000 })).toString(); } catch (e) {} return r.fulfill({ status: 200, contentType: 'text/html', body }); }
        if (/m\.dcinside\.com\/board\/tft\/\d+/.test(t)) { dcPost++; let body = ''; try { body = (await execA('curl -s --compressed -H "User-Agent: Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36" -H "Referer: https://m.dcinside.com/board/tft" ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 30000 })).toString(); } catch (e) {} return r.fulfill({ status: 200, contentType: 'text/html', body }); }
        if (/m\.dcinside\.com/.test(t)) {
          dcReq++;
          if (dcCache[t] == null) { try { dcCache[t] = (await execA('curl -s --compressed -H "User-Agent: Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36" -H "Referer: https://m.dcinside.com/board/tft" ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 30000 })).toString(); } catch (e) { dcCache[t] = ''; } }
          let body = dcCache[t];
          if (!/page=/.test(t)) dcPage = body;
          // 새 글이 올라온 상황 흉내: 1쪽 맨 위에 글 하나를 더 끼운다 (읽던 자리가 그대로인지 보려고)
          if (dcInject && !/page=/.test(t)) body = body.replace(/<li\s*>\s*<div class="gall-detail-lnktb">/, '<li> <div class="gall-detail-lnktb"> <a href="https://m.dcinside.com/board/tft/9999999" class="lt"> <span class="subject-add"> <span class="subjectin">QA 새 글</span> </span> <ul class="ginfo "> <li>일반</li> <li class="list-nick">qa</li> <li>00:00</li> <li>조회 1</li> <li>추천 <span>0</span></li> </ul> </a> </div> </li> <li> <div class="gall-detail-lnktb">');  // 디시 마크업 공백이 바뀌어도(2026-12-04 '<li   >') 붙게 정규식
          return r.fulfill({ status: 200, contentType: 'text/html', body });
        }
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ body: fs.readFileSync(f) });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(2500);
    const go = (t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); }, t);
    await go('dc'); await pg.waitForTimeout(3000);
    const n0 = dcReq;
    await pg.waitForTimeout(4000);
    const r = await pg.evaluate(() => ({ rows: document.querySelectorAll('#dc-list li a').length, on: (document.querySelector('#dc-iv button.on') || {}).textContent, stat: document.getElementById('dc-stat').textContent, sw: document.documentElement.scrollWidth }));
    const per = dcReq - n0;
    if (!dcPage) notes.push('롤체갤: 디시 목록을 못 받아 검사 일부 건너뜀');
    else if (r.rows < 10) fail(`롤체갤: 글 ${r.rows}개 (10개 이상이어야 함)`);
    if (r.on !== '1초') fail('롤체갤: 기본 새로고침이 1초가 아님');
    if (per < 3) fail(`롤체갤: 4초 동안 ${per}번만 다시 받음 (1초마다여야 함)`);
    if (!/갱신/.test(r.stat)) fail('롤체갤: 갱신 시각이 안 보임 (' + r.stat + ')');
    if (r.sw > 360) fail(`롤체갤: 화면보다 넓음 ${r.sw}px`);
    // 아래로 내리면 이전 글을 더 받아 붙이는지 (사용자: "글 목록 더 아래로 못 내리냐")
    if (dcPage) {
      const before = r.rows;
      for (let k = 0; k < 4; k++) { await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(2500); }
      const after = await pg.evaluate(() => document.querySelectorAll('#dc-list li a').length);
      if (after < before + 15) fail(`롤체갤: 아래로 내려도 이전 글이 안 붙음 (${before} → ${after}줄)`);
      // 중간을 읽는 중에 새 글이 올라와도 보던 글이 제자리에 있는지
      await pg.evaluate(() => window.scrollTo(0, 900)); await pg.waitForTimeout(1500);
      const a0 = await pg.evaluate(() => { const hdr = document.querySelector('.dc-bar').getBoundingClientRect().bottom; const li = [...document.querySelectorAll('#dc-list li[data-no]')].find(x => x.getBoundingClientRect().bottom > hdr + 40); return li ? [li.dataset.no, li.getBoundingClientRect().top] : null; });
      dcInject = true; await pg.waitForTimeout(3000);
      const a1 = await pg.evaluate((no) => { const li = document.querySelector('#dc-list li[data-no="' + no + '"]'); return [li ? li.getBoundingClientRect().top : null, !!document.querySelector('#dc-list li[data-no="9999999"]')]; }, a0 && a0[0]);
      if (!a1[1]) fail('롤체갤: 새 글이 목록에 안 붙음');
      if (a0 && (a1[0] == null || Math.abs(a1[0] - a0[1]) > 3)) fail(`롤체갤: 새 글이 붙으면서 읽던 자리가 밀림 (${a0[1]} → ${a1[0]})`);
    }
    // 글을 누르면 앱 안에서 본문·사진·댓글 (사용자: "글 누르면 내용이랑 댓글 다 앱 안에서")
    if (dcPage) {
      await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(500);
      const pick = await pg.evaluate(() => { const ls = [...document.querySelectorAll('#dc-list li[data-no]')].filter(x => x.dataset.no !== '9999999'); const c = ls.find(x => x.querySelector('.dc-cmt')) || ls[0]; c.querySelector('a').click(); return c.dataset.no; });
      // 디시가 느린 때가 있어 제목이 뜰 때까지 최대 15초 (2026-12-01·12-03 '불러오는 중'으로 두 번 실패)
      for (let k = 0; k < 15; k++) { await pg.waitForTimeout(1000); if (k >= 3 && await pg.evaluate(() => !!((document.querySelector('.dc-view .dc-vt') || {}).textContent || '').trim())) break; }
      const v = await pg.evaluate(() => { const v = document.querySelector('.dc-view'); if (!v) return null; return { t: (v.querySelector('.dc-vt') || {}).textContent || '', body: (v.querySelector('.dc-vtext') || {}).textContent || '', imgs: v.querySelectorAll('.dc-vtext img').length, cm: v.querySelectorAll('.dc-cm li:not(.dc-cnone)').length, cmh: (v.querySelector('.dc-ch b') || {}).textContent || '', err: (v.querySelector('.dc-empty') || {}).textContent || '', sw: v.scrollWidth, w: v.clientWidth }; });
      if (!v) fail('롤체갤 글: 눌러도 앱 안에서 안 열림');
      else {
        if (v.err) fail('롤체갤 글: ' + v.err + ' (' + pick + ')');
        if (!v.t) fail('롤체갤 글: 제목이 비어 있음');
        if (!/^댓글 \d+/.test(v.cmh)) fail('롤체갤 글: 댓글 수 줄이 없음');
        if (+v.cmh.replace(/\D/g, '') > 0 && !v.cm) fail('롤체갤 글: 댓글이 있는데 목록이 비어 있음');
        if (v.sw > v.w + 1) fail('롤체갤 글: 화면보다 넓음');
      }
      if (await pg.evaluate(() => !!document.querySelector('.dc-view script, .dc-view iframe, .dc-view [onclick], .dc-view [onerror]'))) fail('롤체갤 글: 스크립트·광고 틀이 그대로 들어옴');
      // 글을 보는 동안은 목록을 안 받는다
      const n2 = dcReq; await pg.waitForTimeout(2500); if (dcReq - n2 > 0) fail('롤체갤 글: 글을 보는 중에도 목록을 계속 받음');
      // 사진 글: 사진이 실제로 뜨는지 (디시는 다른 곳에서 바로 부르면 막아서 앱이 대신 받음)
      await pg.evaluate(() => document.querySelector('.dc-back').click()); await pg.waitForTimeout(1500);
      if (await pg.evaluate(() => !!document.querySelector('.dc-view'))) fail('롤체갤 글: 목록 버튼을 눌러도 안 닫힘');
      // 사진 글 최대 3개를 열어 하나라도 사진이 뜨면 통과 (지워진 사진처럼 디시 쪽에서 안 주는 사진도 있어서 글 하나로는 판단 안 함)
      const imgNos = await pg.evaluate(() => [...document.querySelectorAll('#dc-list li[data-no]')].filter(x => x.querySelector('.dc-img')).slice(0, 3).map(x => x.dataset.no));
      let imgOk = 0, imgTried = 0, imgSeen = 0, imgUrl = '';
      for (const no of imgNos) {
        await pg.evaluate((no) => document.querySelector('#dc-list li[data-no="' + no + '"] a').click(), no);
        await pg.waitForTimeout(3000);
        await pg.evaluate(() => { const i = document.querySelector('.dc-view .dc-vtext img'); if (i) i.scrollIntoView(); });
        for (let k = 0; k < 15; k++) { if (await pg.evaluate(() => [...document.querySelectorAll('.dc-view .dc-vtext img')].some(i => i.complete && i.naturalWidth > 0))) break; await pg.waitForTimeout(1000); }
        const im = await pg.evaluate(() => { const ims = [...document.querySelectorAll('.dc-view .dc-vtext img')]; return { n: ims.length, ok: ims.filter(i => i.complete && i.naturalWidth > 0).length, x: document.querySelectorAll('.dc-view .dc-picx').length }; });
        imgTried++; if (im.n + im.x) imgSeen++; if (im.ok) imgOk++;
        if (!imgUrl) imgUrl = await pg.evaluate(() => { const i = document.querySelector('.dc-view .dc-vtext img[src*="proxy"]'), x = document.querySelector('.dc-view .dc-picx[data-u]'); return i ? new URL(i.src).searchParams.get('u') : x ? x.dataset.u : ''; });
        await pg.goBack(); await pg.waitForTimeout(1200);
        if (await pg.evaluate(() => !!document.querySelector('.dc-view'))) { fail('롤체갤 글: 휴대폰 뒤로가기로 안 닫힘'); break; }
        if (imgOk) break;
      }
      if (imgSeen && !imgOk) {
        // 디시 사진 서버가 그 순간 안 주는 건지(서버 쪽), 앱이 못 그리는 건지 가른다: 같은 주소를 직접 받아 본다
        let direct = 0; try { direct = cp.execSync('curl -s -o /dev/null -w "%{size_download}" --max-time 30 -H "User-Agent: Mozilla/5.0" -H "Referer: https://m.dcinside.com/" ' + JSON.stringify(imgUrl)).toString() | 0; } catch (e) {}
        if (imgUrl && direct > 1000) fail(`롤체갤 글: 사진 글 ${imgTried}개를 열었는데 사진이 하나도 안 뜸 (디시는 사진을 주는데 앱이 못 그림)`);
        else notes.push(`롤체갤 글: 사진 ${imgTried}개가 안 떴지만 디시 사진 서버도 그때 응답이 없음 (${imgUrl ? direct + '바이트' : '주소 없음'})`);
      }
      else if (imgTried && !imgSeen) notes.push('롤체갤 글: 사진 글인데 본문에 사진이 없음 (동영상·외부 링크일 수 있음)');
      // 디시가 느리면 앞 요청이 끝나야 다음 요청이라 2.5초로는 모자랄 때가 있다 (2026-12-04 두 번 실패) → 최대 10초
      { const n3 = dcReq; let ok = false; for (let k = 0; k < 10 && !ok; k++) { await pg.waitForTimeout(1000); ok = dcReq - n3 >= 1; } if (!ok) fail('롤체갤 글: 닫은 뒤 목록 새로고침이 다시 안 돎'); }
    }
    await go('meta'); await pg.waitForTimeout(1500); const n1 = dcReq; await pg.waitForTimeout(3000);
    if (dcReq - n1 > 0) fail('롤체갤: 다른 탭으로 가도 계속 받음');
    if (errs.length) fail('롤체갤: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await ctx.close();
  });
  // 월즈 실시간 순위 (2026-11-13 사용자: "월즈 시작했는데 실시간 현황판 바로 안 넣어놓냐"): 일정을 오늘로, MetaTFT 대회 목록에
  // 지난 세트 월즈(TCROWN S17) 게임을 이번 세트 이름으로 넣어 보여주고, 순위표·단계 칩·한국 선수 줄·프로 포인트 접힘을 본다
  if (!FAST) task(['esports'], async () => {
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
    const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    const curl = (u) => { try { return cp.execSync('curl -s --compressed -H "User-Agent: Mozilla/5.0" -H "Origin: https://www.metatft.com" ' + JSON.stringify(u), { maxBuffer: 1 << 28, timeout: 90000 }).toString(); } catch (e) { return ''; } };
    const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
    let tours = [], set = 18, sheetOn = false;
    try { tours = JSON.parse(curl('https://api.metatft.com/public/esports/tournaments')).data || []; } catch (e) {}
    const old = tours.filter(t => /TCROWN/i.test(t.competition_name)).sort((a, b) => a.date_start < b.date_start ? 1 : -1)[0];
    const oldMatches = old ? curl('https://api.metatft.com/public/esports/tournaments/' + encodeURIComponent(old.competition_name) + '/matches') : '';
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/proxy') {
        const t = u.searchParams.get('u');
        // 시트 검사 땐 대회 페이지에 구글 시트 링크가 걸린 상황을 흉내 (지난 월즈 공식 시트). 2026-12-02 competetft가 지난 AMER 지역 결승 페이지에서 시트 링크를 빼서 실제 페이지로는 시험할 수 없게 됨
        if (/competetft\.com/.test(t)) { const sh0 = ((JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).schedule || [])[0] || {}).sheet || '2PACX-1vRjPKpos2s15MKQaq3XFvlOAgMsmB1yaqd5UNaRCguwNZdoF71LNMfmGFOAD1sFNgUPEj-_g2uAiqMf'; return r.fulfill({ status: 200, contentType: 'text/html', body: sheetOn ? '<html><a href="https://docs.google.com/spreadsheets/d/e/' + sh0 + '/pubhtml">결과</a></html>' : '<html></html>' }); }
        if (/docs\.google\.com/.test(t)) { let b2 = ''; try { b2 = (await execA('curl -s -L ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 60000 })).toString(); } catch (e) {} return r.fulfill({ status: 200, contentType: 'text/plain', body: b2 }); }
        if (/esports\/tournaments$/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [{ competition_name: 'TCROWN S' + set, stages: [], date_start: today, date_end: today }] }) });
        if (/esports\/tournaments\/.*matches/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: oldMatches || '{"data":[]}' });
        return r.fulfill({ status: 200, contentType: 'application/json', body: curl(t) || '{}' });
      }
      if (u.pathname === '/esports.json') {
        const d = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8'));
        set = (d.schedule[0] || {}).set || set;
        d.schedule = [{ ...(d.schedule[0] || {}), start: today, end: today }];
        delete d.schedule[0].sheet;  // 고정 시트 주소는 빼고: MetaTFT 단계 → 대회 페이지에서 시트 찾기 순서로 시험
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(d) });
      }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ body: fs.readFileSync(f) });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(3000);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#esports'; document.body.appendChild(a); a.click(); a.remove(); });
    await pg.waitForTimeout(2500);
    // 월즈는 대회 목록 맨 위 금색 카드 (2026-11-15 사용자: "대회로 치는데 그냥 월즈인 것처럼 강조만 해")
    const top0 = await pg.evaluate(() => { const f = document.querySelector('#esp-list > *'); return { view: (document.querySelector('#esp-view button.on') || { dataset: {} }).dataset.v || '', firstWd: !!f && f.classList.contains('wd-card'), pastWd: document.querySelectorAll('#esp-list article.wd').length }; });
    await pg.evaluate(() => { const h = document.querySelector('#esp-list .wd-card .esp-head'); if (h) h.click(); });
    await pg.waitForTimeout(8000);
    const r = await pg.evaluate(() => {
      const lv = document.getElementById('esp-live');
      return { shown: !!lv && !lv.hidden, rows: lv ? lv.querySelectorAll('tbody tr').length : 0, chips: lv ? lv.querySelectorAll('.mt-chips button').length : 0,
        pl: lv ? lv.querySelectorAll('.sht .pv').length : 0,
        // 시트 표: 표는 좌우로 밀리되(안에서 스크롤) 화면 전체는 안 넓어지고, 앞 세 칸(순위·선수·점수)은 고정
        clip: lv && lv.querySelector('.sht') ? (lv.querySelector('.sht').scrollWidth > lv.querySelector('.sht').clientWidth ? (() => { const sh = lv.querySelector('.sht'); sh.scrollIntoView({ block: 'center' }); sh.scrollLeft = 400; const row = sh.querySelector('tbody tr'), pt = row.querySelector('.c-pt').getBoundingClientRect(), rb = row.getBoundingClientRect(), y = rb.top + rb.height / 2, x0 = sh.getBoundingClientRect().left; let leak = 0; for (let x = Math.max(0, x0) + 1; x < pt.right - 1; x += 4) { const e = document.elementFromPoint(x, y); if (e && e.closest('.gc')) leak++; } sh.scrollLeft = 0; window.scrollTo(0, 0); return leak ? 1 : 0; })() : 0) : 1, ptOpen: !document.querySelector('#esports .esp-pane[data-v=points]').hidden, view: (document.querySelector('#esp-view button.on') || {}).dataset ? document.querySelector('#esp-view button.on').dataset.v : '', vis: [...document.querySelectorAll('#esp-live tbody tr')].filter(t => !t.hidden).length, sw: document.documentElement.scrollWidth };
    });
    if (!old) notes.push('월즈 실시간 순위: MetaTFT에 지난 월즈 기록이 없어 검사 못 함');
    else {
      if (!r.shown) fail('월즈 실시간 순위: 대회 기간인데 안 보임');
      if (r.rows < 8) fail(`월즈 실시간 순위: 순위 줄 ${r.rows}개 (8개 이상이어야 함)`);
      if (r.pl < r.rows) fail('월즈 실시간 순위: 게임별 등수가 비어 있음');
      if (r.chips < 2) fail('월즈 실시간 순위: 단계(결승·누적·일차) 칩이 없음');
      if (r.clip) fail('월즈 실시간 순위: 시트 표가 없거나, 옆으로 밀면 고정 칸 옆·뒤로 게임 칸이 비침');
      // 칩을 눌러도 오류 없이 다시 그려지는지
      const n = await pg.evaluate(() => { const bs = document.querySelectorAll('#esp-live .mt-chips button'); if (bs.length) bs[bs.length - 1].click(); return document.querySelectorAll('#esp-live tbody tr').length; });
      if (n < 8) fail('월즈 실시간 순위: 다른 단계를 누르니 표가 빔');
    }
    if (r.ptOpen) fail('이스포츠: 프로 포인트가 처음부터 보임 (월즈 기간엔 월즈 보기가 먼저)');
    // 이스포츠 탭 구조 (2026-11-14 사용자: "월즈라고 해도 너무 탭을 길게 차지하고 줄일 수도 없잖아"): 월즈·대회·포인트·안내 전환, 순위판 16줄까지
    if (top0.view !== 'events') fail('이스포츠: 처음 보기가 대회 목록이 아님 (' + top0.view + ')');
    if (!top0.firstWd) fail('이스포츠: 월즈 기간인데 대회 목록 맨 위가 월즈 카드가 아님');
    if (top0.pastWd > 3) fail('이스포츠: 최근 결과가 3개를 넘음');
    if (!(await pg.evaluate(() => { const v = document.querySelector('.fs-view'); return !!v && !!v.querySelector('#esp-live') && !!v.querySelector('#esp-crown'); }))) fail('이스포츠: 월즈 카드를 눌러도 실시간 순위·명단 화면이 안 열림');
    if (r.vis > 18) fail(`이스포츠: 실시간 순위판이 ${r.vis}줄 펼쳐져 있음 (16줄까지만, 나머지는 버튼)`);
    await pg.evaluate(() => { const b = document.querySelector('.fs-view .dc-back'); if (b) b.click(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => document.querySelector('#esp-view [data-v=records]').click());
    if (await pg.evaluate(() => !!document.querySelector('.fs-view') || !document.querySelector('#esp-stash #esp-live') || document.querySelectorAll('#esp-list .esp-card').length < 3)) fail('이스포츠: 월즈 화면에서 뒤로가 안 닫히거나, 순위판이 제자리로 안 돌아가거나, 대회 목록이 비어 있음');
    // 대회 카드도 시트 표 (2026-11-15 사용자: "다른 대회들도 그렇게")
    await pg.evaluate(() => { const h = document.querySelector('#esp-list .esp-card .esp-head'); if (h) h.click(); }); await pg.waitForTimeout(600);
    // 대회를 누르면 전체 화면으로 (2026-11-15 사용자: "다른 화면으로 이동해서 크게 보는 식")
    { const ev = await pg.evaluate(() => { const c = document.querySelector('.fs-view');
        c?.querySelector('.tpc-mode button:last-child')?.click();
        return c ? { sht: c.querySelectorAll('.sht, .tpc-table.games').length, pv: c.querySelectorAll('.sht .pv, .tpc-place').length, sw: document.documentElement.scrollWidth, vw: c.scrollWidth } : null; });
      if (!ev) fail('이스포츠: 대회를 눌러도 전체 화면으로 안 열림');
      else if (!ev.sht || ev.pv < 8) fail('이스포츠: 대회 화면에 시트 표(게임별 칸)가 없음');
      else if (ev.sw > 360 || ev.vw > 360) fail(`이스포츠: 대회 화면이 화면보다 넓어짐 ${Math.max(ev.sw, ev.vw)}px`);
      await pg.evaluate(() => { const b = document.querySelector('.fs-view .dc-back'); if (b) b.click(); }); await pg.waitForTimeout(500);
      if (await pg.evaluate(() => !!document.querySelector('.fs-view'))) fail('이스포츠: 대회 화면에서 뒤로가 안 닫힘'); }
    // 지역 칩 줄과 첫 카드 사이 (2026-11-15 사용자: "전체랑 저거 겹치는 거 불편")
    { const gap = await pg.evaluate(() => { const a = document.getElementById('esp-reg'), b = document.querySelector('#esp-list > *'); if (!a || !b || a.offsetParent === null) return null; const bs = [...a.querySelectorAll('button')].map(x => x.getBoundingClientRect().bottom); return b.getBoundingClientRect().top - Math.max(...bs); });
      if (gap != null && gap < 8) fail(`이스포츠: 지역 칩과 첫 대회 카드 사이가 ${Math.round(gap)}px (붙어서 겹쳐 보임)`); }
    // 게임 수가 다른 칸 (2026-11-15 사용자: "게임을 하다 만 거여?"): 빈 칸이 탈락이면 '탈락', MetaTFT 기록이 빠진 단계면 경고
    { const E = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8'));
      const pick = (want) => { for (const t of E.tournaments.filter(t => t.kind === 'finals' || t.kind === 'tpc')) for (const e of t.events) for (const st of e.stages) { const gs = st.table.map(r => r.g || 0), mx = Math.max(...gs), tot = gs.reduce((a, b) => a + b, 0), kinds = new Set(gs).size;
        const gaps = t.source !== 'apactft' && !st.lq && !st.lqg && (tot % 8 !== 0 || kinds > 4);
        if (want === 'gaps' ? gaps : !gaps && st.table.some(r => (r.p || []).length && (r.p || []).length < mx && !r.adv)) return { name: t.name, ev: e.ev, st: st.name, many: e.stages.length > 1 }; } return null; };
      for (const want of ['gaps', 'clean']) {
        const x = pick(want); if (!x) continue;
        const ok = await pg.evaluate(async (x) => {
          const c = [...document.querySelectorAll('#esp-list .esp-card')].find(c => c.dataset.name === x.name); if (!c) return 'nocard';
          c.querySelector('.esp-head').click(); await new Promise(r => setTimeout(r, 500));
          const v = document.querySelector('.fs-view'); if (!v) return 'noview';
          const cs = [...v.querySelectorAll('.mt-chips')];
          const evb = cs.length ? [...cs[0].querySelectorAll('button')].find(b => b.textContent.trim().startsWith(x.ev)) : null; if (evb) { evb.click(); await new Promise(r => setTimeout(r, 300)); }
          const cs2 = [...v.querySelectorAll('.mt-chips')]; const stb = cs2.length > 1 ? [...cs2[cs2.length - 1].querySelectorAll('button')].find(b => b.textContent.trim() === x.st) : null; if (stb) { stb.click(); await new Promise(r => setTimeout(r, 300)); }
          v.querySelector('.tpc-controls button')?.click();
          v.querySelector('.tpc-mode button:first-child')?.click();
          const res = { warn: !!v.querySelector('.esp-cm.warn'), end: v.querySelectorAll('.gend, .tpc-tag.out').length };
          v.querySelector('.dc-back').click(); await new Promise(r => setTimeout(r, 300));
          return res;
        }, x);
        if (typeof ok === 'string') notes.push('게임 수 다른 칸: ' + x.name + ' 화면을 못 엶 (' + ok + ')');
        else if (want === 'gaps' && !ok.warn) fail(`이스포츠: ${x.name} ${x.ev} ${x.st}는 MetaTFT 기록이 빠졌는데 경고가 없음`);
        else if (want === 'clean' && (!ok.end || ok.warn)) fail(`이스포츠: ${x.name} ${x.ev} ${x.st}에서 먼저 끝난 선수 뒤 칸에 '탈락'이 없음 (빈 칸이 게임을 하다 만 것처럼 보임)`);
      }
    }
    // 역대 월즈도 전체 화면 + 단계별 기록
    { const hasSt = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).worlds.some(w => w.stages && w.stages.length);
      // 역대 월즈 전부 단계별 기록 (2026-11-15 사용자: "역대 월즈들도 다 기록해서 넣어 줘"): 시즌마다 Liquipedia 형식이 달라 빠지기 쉽다
      { const ws = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).worlds;
        const bad = ws.filter(w => !(w.stages || []).length || !(w.stages || []).some(x => x.name === '결승' && x.rows.length === 8) || (w.stages || []).some(x => !/[가-힣]/.test(x.name)));
        // 점수가 이어지는 단계(40강~8강, 1·2일차)는 시트 하나로 (2026-11-15 사용자: 16강만 따로 보니 그 단계 점수뿐이라 순위가 엉망)
        const split = ws.filter(w => (w.stages || []).filter(x => /^\d+강$|^\d일차$/.test(x.name)).length >= 2);
        if (split.length) fail('역대 월즈: 이어지는 단계가 따로 나뉨 ' + split.map(w => 'S' + w.set).join(', '));
        if (bad.length) fail('역대 월즈: 단계별 기록이 없거나 결승 8명이 없거나 단계 이름이 안 바뀐 시즌 ' + bad.map(w => 'S' + w.set).join(', ')); }
      await pg.evaluate(() => { const hs = document.querySelectorAll('#esp-list article.wd .wd-head'); const h = hs[hs.length - 1]; if (h) h.click(); }); await pg.waitForTimeout(600);
      const wv = await pg.evaluate(() => { const c = document.querySelector('.fs-view'); return c ? { top: c.querySelectorAll('.wd-top li').length, pv: c.querySelectorAll('.sht .pv').length, nan: /NaN|undefined/.test(c.textContent) } : null; });
      if (!wv || wv.top < 8) fail('이스포츠: 역대 월즈를 눌러도 화면이 안 열리거나 상위 8명이 없음');
      if (wv && wv.nan) fail('이스포츠: 역대 월즈 화면에 NaN·undefined 글자 (상금 "200,000"처럼 쉼표 든 값)');
      await pg.evaluate(() => { const b = document.querySelector('.fs-view .dc-back'); if (b) b.click(); }); await pg.waitForTimeout(400);
      if (hasSt) { const n = await pg.evaluate(() => { const hs = [...document.querySelectorAll('#esp-list article.wd .wd-head')]; return hs.length; }); if (!n) fail('이스포츠: 역대 월즈 목록이 비어 있음'); } }
    await pg.evaluate(() => document.querySelector('#esp-view [data-v=events]').click()); await pg.waitForTimeout(300);
    // v3.18.10 메이저 이스포츠 전용 필터 · S급 외 대회 차단 · 베이거스 오픈 진행 현황/순위표 검사
    {
      const evCheck = await pg.evaluate(async () => {
        const nowN = document.querySelectorAll('#esp-list .wd-card, #esp-list .ev-live, #esp-list .soon').length;
        const newsBox = document.querySelector('#esp-news-wrap .esp-news-box');
        const newsN = newsBox ? newsBox.querySelectorAll('.esp-news-item').length : 0;
        const counts = {}, cards = new Map();
        const select = document.querySelector('#esp-type');
        for (const r of ['OPEN', 'APAC', 'WORLD', '']) {
          const ids = new Set();
          select.value = r === 'OPEN' ? 'open' : '';
          select.dispatchEvent(new Event('change'));
          document.querySelector('#esp-reg button[data-r="' + (r === 'OPEN' ? '' : r) + '"]').click();
          for (const mode of ['records', 'events']) {
            document.querySelector('#esp-view [data-v=' + mode + ']').click();
            // 2026-12-17 사용자 결정 갱신(v3.21.12): 전략가의 시험(trials)도 공식 시트 카드로 표시
            if (document.querySelector('#esp-list .esp-card[data-name]:not([data-kind="finals"]):not([data-kind="tpc"]):not([data-kind="trials"])')) throw Error('지역 결승·프로 서킷·전략가의 시험 외 공식 시트가 대회 목록에 표시됨');
            const list = [...document.querySelectorAll('#esp-list .ev-card')];
            if (new Set(list.map(c => c.dataset.evid)).size !== list.length) throw Error('중복 대회');
            list.forEach(c => { ids.add(c.dataset.evid); cards.set(c.dataset.evid, c.dataset.tier); });
          }
          counts[r || 'ALL'] = ids.size;
        }
        const badTiers = [...cards.values()].filter(t => !['S', 'A'].includes(t));
        const vegas = () => document.querySelector('#esp-list .ev-card[data-evid="vegas-open-2026"] .ev-head');
        if (!vegas()) document.querySelector('#esp-view [data-v=records]').click();
        const vg = vegas();
        let detail = null;
        if (vg) {
          vg.click();
          await new Promise(ok => setTimeout(ok, 300));
          const v = document.querySelector('.fs-view');
          if (v) {
            const groupBar = v.querySelector('.ev-group-bar');
            if (groupBar) {
              const select = groupBar.querySelector('select');
              if (Array.from(select.options).some(o => o.value === '64강')) {
                select.value = '64강';
                select.dispatchEvent(new Event('change'));
                if (v.querySelectorAll('.ev-lobby tbody tr').length !== 64) throw Error('64강 조별 순위 누락');
                const filter = groupBar.querySelector('button');
                filter.click();
                if ([...v.querySelectorAll('.ev-lobby')].some(g => !g.querySelector('.is-kr') || g.querySelectorAll('tbody tr').length !== 8))
                  throw Error('한국 선수 조 필터 오류');
                filter.click();
              }
            }
            const toggle = v.querySelector('.esp-toggle');
            if (toggle) {
              const kr = v.querySelector('tr.kr');
              const rank = kr.cells[0].textContent;
              toggle.click();
              if (kr.hidden || kr.cells[0].textContent !== rank || v.querySelector('.ev-stbl tbody tr:not(.kr):not([hidden])')) throw Error('한국 선수 필터 오류');
              toggle.click();
            }
            for (const btn of v.querySelectorAll('.ev-switch button')) {
              btn.click();
              if (v.scrollWidth > 360) throw Error('상세 화면 가로 넘침 ' + btn.textContent);
            }
            detail = {
              kpis: v.querySelectorAll('.ev-kpis > div').length,
              sched: v.querySelectorAll('.ev-sched li').length,
              fmt: v.querySelectorAll('.ev-fmt li').length,
              links: v.querySelectorAll('.ev-links a').length,
              prog: !!v.querySelector('.ev-prog'),
              stRows: v.querySelectorAll('.ev-stbl tbody tr').length,
              nan: /NaN|undefined/.test(v.textContent),
              sw: Math.max(document.documentElement.scrollWidth, v.scrollWidth)
            };
            const bk = v.querySelector('.dc-back'); if (bk) bk.click();
            await new Promise(ok => setTimeout(ok, 200));
          }
        }
        return { nowN, newsN, counts, badTiers, detail, stillOpen: !!document.querySelector('.fs-view') };
      });
      if (evCheck.nowN < 1) fail('이스포츠(v3.18.10): 진행 중·예정 대회가 비어 있음');
      if (evCheck.newsN < 3) fail(`이스포츠(v3.18.10): 라이엇 공식 소식이 ${evCheck.newsN}건뿐 (3건 이상이어야 함)`);
      const majors = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).events_all;
      if (evCheck.counts.ALL !== majors.length || evCheck.counts.OPEN !== majors.filter(x => ['open','ewc'].includes(x.cat)).length)
        fail('이스포츠 S급 목록과 유형 필터 결과 불일치 ' + JSON.stringify(evCheck.counts));
      if (evCheck.badTiers.length) fail('이스포츠(v3.18.10): S급 외 대회가 섞여 있음 ' + JSON.stringify(evCheck.badTiers));
      if (!evCheck.detail || evCheck.detail.kpis < 3 || evCheck.detail.sched < 3 || evCheck.detail.links < 3) fail('이스포츠(v3.18.10): 베이거스 오픈 상세(지표·KST 일정·링크)가 누락됨 ' + JSON.stringify(evCheck.detail));
      if (!evCheck.detail.prog || evCheck.detail.stRows < 6) fail('이스포츠(v3.18.10): 베이거스 오픈 진행 현황/순위표(.ev-prog)가 비어 있음 ' + JSON.stringify(evCheck.detail));
      if (evCheck.detail && evCheck.detail.nan) fail('이스포츠(v3.18.10): 이벤트 상세에 NaN/undefined 글자');
      if (evCheck.detail && evCheck.detail.sw > 360) fail(`이스포츠(v3.18.10): 이벤트 상세가 화면보다 넓음 ${evCheck.detail.sw}px`);
      if (evCheck.stillOpen) fail('이스포츠(v3.18.10): 이벤트 상세에서 뒤로가 안 닫힘');
    }
    await pg.evaluate(() => document.querySelector('#esp-view [data-v=points]').click()); await pg.waitForTimeout(400);
    if (!await pg.evaluate(() => document.querySelector('#esp-pts .tpc-wait') || document.querySelectorAll('#esp-pts tr').length >= 5 ? true : false)) fail('이스포츠: 시즌 포인트 또는 집계 대기 안내 없음');
    const circuitError = await pg.evaluate(() => {
      const b = document.querySelector('#esp-pts .tpc-board');
      if (!b || !b.querySelector('tbody')) return '';
      const schedule = b.querySelector('.tpc-schedule');
      if (schedule && !schedule.hidden) {
        if (!schedule.querySelector('summary').textContent.includes('KST') || schedule.querySelectorAll('time').length !== 3) return '일차별 한국 시각 누락';
        schedule.querySelector('summary').click();
        if (!schedule.open || schedule.scrollWidth > schedule.clientWidth + 1) return '일정 펼치기 또는 너비 오류';
        schedule.open = false;
      }
      // APAC 스위스 종료 직후에는 결승 표가 비어 있고 직행 4명만 별도 표시된다.
      const saved = b._event.stages;
      const table = Array.from({length: 32}, (_, i) => {
        const g = i < 4 ? 11 : i < 12 ? 13 : i < 16 ? 11 : i < 24 ? 9 : 6;
        return {rank: i + 1, n: 'P' + i, r: 'kr', pts: 90 - i, g, out: i >= 8,
          adv: i < 4 ? 'direct_advance' : '', p: Array(g).fill(i % 8 + 1)};
      });
      try {
        b._event.stages = [{name: '스위스', table}];
        b._draw();
        const count = () => Array.from(b.querySelectorAll('.tpc-controls button')).find(x => /^진출 /.test(x.textContent))?.textContent;
        if (count() !== '진출 8' || b.querySelector('tbody tr:nth-child(5) .tpc-tag')?.textContent !== '결승 진출') return '결승 전 일반 진출자 누락';
        table[11].p[12] = 0;
        b._draw();
        if (count() !== '진출 4') return '마지막 경기 미완료 상태에서 결승 진출 확정';
      } finally {
        b._event.stages = saved;
        b._draw();
      }
      const filter = Array.from(b.querySelectorAll('.tpc-controls button')).find(x => /^한국 /.test(x.textContent));
      if (!filter) return '한국 필터 없음';
      filter.click();
      if (b.querySelectorAll('tbody tr.kr').length !== Number(filter.textContent.split(' ')[1])) return '한국 필터 인원 불일치';
      b.querySelector('.tpc-mode button:last-child').click();
      if (b.querySelector('tbody tr') && !b.querySelector('.tpc-place')) return '경기별 등수 없음';
      return document.documentElement.scrollWidth > innerWidth ? '순위표 화면 넘침' : '';
    });
    if (circuitError) fail('이스포츠 프로 서킷 ' + circuitError);
    await pg.evaluate(() => { localStorage.removeItem('tft-guide-espview'); });
    // 월즈 진행 방식 (2026-11-14 사용자: "1일차는 하위 8명 탈락, 몇 판 해야 되는지 … 그게 보여야지"): 공식 시트로 단계 막대·규칙·탈락 표시
    {
      const p2 = await b.newPage({ viewport: { width: 360, height: 900 }, colorScheme: 'dark' });
      await p2.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
      await p2.route('https://lolche.local/**', async (r2) => {
        const u = new URL(r2.request().url());
        if (u.pathname === '/proxy') { const t = u.searchParams.get('u'); if (/metatft/.test(t)) return r2.fulfill({ status: 200, contentType: 'application/json', body: '{"data":[]}' }); let b2 = ''; try { b2 = (await execA('curl -s -L ' + JSON.stringify(t), { maxBuffer: 1 << 26, timeout: 60000 })).toString(); } catch (e) {} return r2.fulfill({ status: 200, contentType: 'text/plain', body: b2 }); }
        if (u.pathname === '/esports.json') { const d = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')); d.schedule = [{ ...(d.schedule[0] || {}), start: today, end: today }]; return r2.fulfill({ contentType: 'application/json', body: JSON.stringify(d) }); }
        if (u.pathname === '/index.html') return r2.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        const f = path.join(SITE, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return r2.fulfill({ status: 404, body: '' }); return r2.fulfill({ body: fs.readFileSync(f) });
      });
      await p2.goto('https://lolche.local/index.html'); await p2.waitForTimeout(2500);
      await p2.evaluate(() => { const a = document.createElement('a'); a.href = '#esports'; document.body.appendChild(a); a.click(); a.remove(); });
      await p2.waitForTimeout(1500); await p2.evaluate(() => { const h = document.querySelector('#esp-list .wd-card .esp-head'); if (h) h.click(); });
      // 결승 날엔 기본 탭이 결승이라 단계 막대가 없다 → 1·2일차 탭(진행 방식이 붙는 탭)을 눌러 본다
      for (let k = 0; k < 40; k++) { if (await p2.evaluate(() => { if (document.querySelector('#esp-live .lv-steps')) return true; const bs = [...document.querySelectorAll('#esp-live .mt-chips button')]; const b = bs.find(x => !x.classList.contains('on') && !/결승|3일차/.test(x.textContent)); if (b) b.click(); return !!document.querySelector('#esp-live .lv-steps'); })) break; await p2.waitForTimeout(1000); }
      const fm = await p2.evaluate(() => ({ crOut: [...document.querySelectorAll('#esp-crown .cr-p .lv-st')].filter(x => x.textContent === '40강 탈락').length, crN: document.querySelectorAll('#esp-crown .cr-p').length, steps: document.querySelectorAll('#esp-live .lv-step').length, rule: (document.querySelector('#esp-live .lv-rule') || {}).textContent || '', out40: [...document.querySelectorAll('#esp-live .lv-st')].filter(x => x.textContent === '40강 탈락').length, rows: document.querySelectorAll('#esp-live tbody tr').length, sw: document.documentElement.scrollWidth }));
      const sched = JSON.parse(fs.readFileSync(path.join(SITE, 'esports.json'), 'utf8')).schedule[0] || {};
      if (sched.fmt && sched.sheet) {
        if (fm.steps !== sched.fmt.rounds.length + 1) fail(`월즈 진행 방식: 단계 막대 ${fm.steps}칸 (${sched.fmt.rounds.length + 1}칸이어야 함)`);
        if (!fm.rule) fail('월즈 진행 방식: 지금 단계 규칙 줄이 없음');
        if (fm.rows >= 40 && /40강 6\/6|32강|24강|16강|8강|결승 8명/.test(fm.rule) && fm.out40 !== 8) fail(`월즈 진행 방식: 1일차가 끝났는데 40강 탈락 표시가 ${fm.out40}명 (8명이어야 함)`);
        if (fm.sw > 360) fail('월즈 진행 방식: 화면보다 넓음');
        // 진출자 명단도 같은 상태 (2026-11-14 사용자: "명단도 그렇고"): 이름이 공식 시트와 맞아야 붙는다 (CSFX = Cangshan)
        if (fm.out40 === 8 && fm.crN >= 40 && fm.crOut !== 8) fail(`월즈 진출자 명단: 40강 탈락 표시가 ${fm.crOut}명 (순위판은 8명) — 명단 이름이 공식 시트와 안 맞음`);
      }
      await p2.close();
    }
    // 공식 결과 시트가 걸리면 그걸로 (2026-11-14 사용자: "월즈 실시간 점수표 못 찾겠음?"): 대회 페이지에 구글 시트가 있으면 순위표 탭을 CSV로 읽는다
    sheetOn = true;
    await pg.reload(); await pg.waitForTimeout(2500);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#esports'; document.body.appendChild(a); a.click(); a.remove(); });
    await pg.waitForTimeout(1500); await pg.evaluate(() => { const h = document.querySelector('#esp-list .wd-card .esp-head'); if (h) h.click(); });
    for (let k = 0; k < 30; k++) { if (await pg.evaluate(() => /공식 결과 시트/.test((document.querySelector('#esp-live .lv-sub') || {}).textContent || ''))) break; await pg.waitForTimeout(1000); }
    const sh = await pg.evaluate(() => ({ sub: (document.querySelector('#esp-live .lv-sub') || {}).textContent || '', rows: document.querySelectorAll('#esp-live tbody tr').length, chips: document.querySelectorAll('#esp-live .mt-chips button').length, pl: document.querySelectorAll('#esp-live .sht .pv').length }));
    if (!/공식 결과 시트/.test(sh.sub)) fail('월즈 실시간 순위: 대회 페이지에 결과 시트가 있는데 안 읽음 (' + sh.sub.slice(0, 40) + ')');
    else {
      if (sh.rows < 8) fail(`월즈 실시간 순위(시트): 순위 줄 ${sh.rows}개`);
      if (sh.chips < 2) fail('월즈 실시간 순위(시트): 탭(단계) 칩이 없음');
      if (sh.pl < sh.rows) fail('월즈 실시간 순위(시트): 게임별 등수가 비어 있음');
    }
    if (r.sw > 360) fail(`월즈 실시간 순위: 화면보다 넓음 ${r.sw}px`);
    if (errs.length) fail('월즈 실시간 순위: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.screenshot({ path: path.join(__dirname, '..', 'android', 'out', 'qa_live.png'), fullPage: false });
    await pg.close();
  });
  // 휴면 감소 (2026-11-14 사용자: "막판이 -222가 된 게 아니라 휴면 강등"): 마지막 판 뒤에 판 수는 그대로인 LP 기록(휴면 감소)을 끼워 넣어도
  // 그 판 LP는 판 결과대로, 감소는 '이후 휴면'으로 따로 나와야 한다
  if (!FAST) task(['rank'], async () => {
    const pg = await b.newPage({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    let inj = null, base = null;
    await pg.route('https://lolche.local/**', async (r) => { const u = new URL(r.request().url());
      if (u.pathname === '/proxy') { const t = u.searchParams.get('u'); let body = (await proxyGet(t || '')).toString();
        if (/Synow-KR1\/league-logs/.test(t) && /page=1\b/.test(t)) { try { const d = JSON.parse(body), L = d.summonerLeagueLogs; if (L && L.length >= 2) { base = L[0].slice(); inj = [L[0][0] + 3 * 864e5, L[0][1], L[0][2], Math.max(0, L[0][3] - 20), L[0][4], L[0][5]]; L.unshift(inj); body = JSON.stringify(d); } } catch (e) {} }
        return r.fulfill({ status: 200, contentType: 'application/json', body }); }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(2500);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#rank'; document.body.appendChild(a); a.click(); }); await pg.waitForTimeout(800);
    await pg.evaluate(() => { document.querySelector('#rk-seg [data-v=search]').click(); const i = document.getElementById('rk-q'); i.value = 'Synow#KR1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    await pg.waitForSelector('.rk-gm', { timeout: 90000 }).catch(() => {}); await pg.waitForTimeout(2500);
    const g = await pg.evaluate(() => { const c = [...document.querySelectorAll('.rk-gm')].find(x => /랭크/.test((x.querySelector('.gm-l1 b') || {}).textContent || '')); return c ? [c.querySelector('.gm-pl').textContent, [...c.querySelectorAll('.gm-l1 .lpd')].map(x => x.textContent), !!document.querySelector('.rk-pend')] : null; });
    if (!inj || !g) notes.push('휴면 감소: 랭크 판이 모자라거나 전적을 못 받아 검사 건너뜀');
    else if (g[2]) notes.push('휴면 감소: 마지막 LP 기록의 판이 아직 판 목록에 없어(기록 대기 중) 검사 건너뜀');
    else if (inj[3] < base[3]) {
      const pl = +g[0].replace('#', ''), lp = g[1][0] || '';
      if (!g[1].some(x => /휴면/.test(x))) fail('휴면 감소: 판 없이 깎인 LP가 "이후 휴면"으로 따로 안 나옴 (' + g[1].join(' / ') + ')');
      if ((pl <= 4 && /^-/.test(lp)) || (pl >= 5 && /^\+[1-9]/.test(lp))) fail(`휴면 감소: ${pl}등 판 LP가 ${lp} (휴면 감소가 판 LP에 섞임)`);
    }
    await pg.close();
  });
  // 판 목록에 빠진 판 (2026-11-15 사용자: 앙기모링딩둉 15시즌 '시즌 전체'에서 8등 판에 +23LP, 마지막 판이 '기록 대기 중'):
  // 롤체지지 판 목록은 가끔 판이 빠져서, offset 하나로 맞추면 빠진 판 뒤(최근) 판들이 한 판씩 밀린다. 4번째 랭크 판을 빼고 최근 판 LP가 등수와 맞는지
  if (!FAST) task(['rank'], async () => {
    const pg = await b.newPage({ viewport: { width: 390, height: 900 }, colorScheme: 'dark' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    let dropped = null;
    await pg.route('https://lolche.local/**', async (r) => { const u = new URL(r.request().url());
      if (u.pathname === '/proxy') { const t = u.searchParams.get('u'); let body = (await proxyGet(t || '')).toString();
        if (/Synow-KR1\/matches/.test(t) && /page=1\b/.test(t)) { try { const d = JSON.parse(body), rk = d.matches.filter(m => m.queueId === 1100); if (rk.length >= 12) { dropped = rk[3].matchId; d.matches = d.matches.filter(m => m.matchId !== dropped); body = JSON.stringify(d); } } catch (e) {} }
        return r.fulfill({ status: 200, contentType: 'application/json', body }); }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(2500);
    await pg.evaluate(() => { localStorage.setItem('tft-guide-rkrange2', JSON.stringify({ n: 20, q: '1100' })); const a = document.createElement('a'); a.href = '#rank'; document.body.appendChild(a); a.click(); }); await pg.waitForTimeout(800);
    await pg.evaluate(() => { document.querySelector('#rk-seg [data-v=search]').click(); const i = document.getElementById('rk-q'); i.value = 'Synow#KR1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    await pg.waitForSelector('.rk-gm', { timeout: 90000 }).catch(() => {}); await pg.waitForTimeout(3000);
    const g = await pg.evaluate(() => [...document.querySelectorAll('.rk-gm')].slice(0, 3).map(c => [+(c.querySelector('.gm-pl') || {}).textContent.replace('#', ''), ((c.querySelector('.gm-l1 .lpd') || {}).textContent || '')]));
    if (!dropped || !g.length) notes.push('빠진 판: 랭크 판이 모자라거나 전적을 못 받아 검사 건너뜀');
    // 에메랄드 4 0LP처럼 강등 보호 중이면 5~8등도 +0LP가 맞다 (2026-12-28)
    else { const bad = g.filter(([pl, lp]) => (pl <= 4 && /^-/.test(lp)) || (pl >= 5 && /^\+[1-9]/.test(lp)));
      if (bad.length) fail('빠진 판: 판 목록에 판이 하나 빠지면 최근 판 LP가 한 판씩 밀림 (' + bad.map(x => '#' + x[0] + ' ' + x[1]).join(', ') + ')'); }
    await pg.close();
  });
  // 19시즌 미리보기 탭 (2026-11-18 사용자: "19시즌 탭을 새로 만들어, 공부하기 쉽게"): 보기마다 내용, 챔피언·시너지 상세가 열리는지, 영어 틀·남은 자리표시
  task(['s19', 'home'], async () => {
    const S = JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8'));
    if (S.units.length < 60 || S.traits.length < 20) fail(`19시즌: 챔피언 ${S.units.length} · 시너지 ${S.traits.length} (너무 적음)`);
    const raw = JSON.stringify(S);
    if (/\{Set19|%i:|<TFT|TFTCurveTable/.test(raw)) fail('19시즌: 원문 틀(<TFT…>·{Set19…}·%i:)이 글에 그대로 남음');
    if (S.units.some(u => !u.img)) fail('19시즌: 아이콘 없는 챔피언 ' + S.units.filter(u => !u.img).map(u => u.n).slice(0, 3).join(', '));
    const dup = S.units.map(u => u.n).filter((n, i, a) => a.indexOf(n) !== i); if (dup.length) fail('19시즌: 같은 이름 챔피언이 둘 ' + dup.join(', '));
    const tps = S.units.map(u => u.tp).filter(Boolean), tpDup = tps.filter((c, i) => tps.indexOf(c) !== i);
    if (tps.length < S.units.length * 0.8) fail(`19시즌: 팀 플래너 코드 있는 챔피언이 적음 (${tps.length}/${S.units.length})`);
    if (tpDup.length) fail('19시즌: 팀 플래너 코드가 겹침 ' + tpDup.join(', '));
    // PBE 덱 통계 (MetaTFT queue=PBE, 2026-11-21~): 묶음 번호(새로고침용)와 배치판 자리가 다 있어야
    if ((S.decks || []).length < 15) fail(`19시즌: PBE 덱 통계 ${(S.decks || []).length}개 (너무 적음)`);
    if (!S.decksCid || (S.decks || []).some(d => !d.id)) fail('19시즌: PBE 덱에 묶음 번호(id/decksCid)가 없어 새로고침이 안 됨');
    // 운영 방식 (2026-11-21 사용자: "리롤 그런 거, 18시즌 덱처럼"): PBE 덱마다 MetaTFT levelling이 있어야
    if ((S.decks || []).filter(d => !d.style).length > 3) fail(`19시즌: 운영 방식(리롤·운영)이 없는 PBE 덱 ${(S.decks || []).filter(d => !d.style).length}개`);
    const noPos = (S.decks || []).filter(d => d.u.some(c => !c.pos)).map(d => d.n);
    if (noPos.length) fail('19시즌: 배치판에 자리 없는 챔피언이 있는 PBE 덱 ' + noPos.slice(0, 3).join(', '));
    const s19Small = S.units.filter(u => { try { const f = path.join(SITE, u.img); return fs.existsSync(f) && fs.statSync(f).size < 2500; } catch (e) { return false; } }).map(u => u.n);
    if (s19Small.length > 10) notes.push('19시즌: 챔피언 그림이 작은(흐린) 파일이 많음 ' + s19Small.slice(0, 5).join(', '));
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => { const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      // 19시즌 통계 새로고침: 첫 덱을 1등만 한 덱으로 바꾼 가짜 MetaTFT 응답 (s19Apply가 숫자를 바꾸는지)
      if (u.pathname === '/proxy' && /comps_stats\?queue=(PBE|1100)/.test(u.searchParams.get('u') || '') && S.decks[0]) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cluster_id: S.decksCid, updated: Date.now(), results: [{ cluster: '', places: [8000000] }, { cluster: S.decks[0].id, places: [9000, 0, 0, 0, 0, 0, 0, 0, 9000], count: 9000 }] }) });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(2500);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#s19'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(1200);
    // v3.0.0: #s19는 '도감' 탭 (덱·개요는 #home·#meta로 옮김)
    for (const [v, sel, min] of [['traits', '.s19-tc', 20], ['units', '.s19-uc', 60], ['unlock', '.s19-ul', 5], ['guide', '.s19-gcard', 3], ['builder', '.s19-bpick', 60], ['augs', '.s19-ar', 50], ['items', '.s19-ar', 10]]) {
      await pg.evaluate((v) => document.querySelector('#s19-view [data-v=' + v + ']').click(), v); await pg.waitForTimeout(500);
      const r = await pg.evaluate((sel) => ({ n: document.querySelectorAll('#s19-out ' + sel).length, sw: document.documentElement.scrollWidth, seg: [...document.querySelectorAll('#s19-view button')].some(b => b.getBoundingClientRect().height > 44) }), sel);
      if (r.n < min) fail(`19시즌 ${v}: 항목 ${r.n}개 (최소 ${min})`);
      if (r.sw > 360) fail(`19시즌 ${v}: 화면보다 넓음 ${r.sw}px`);
      if (r.seg) fail('19시즌: 보기 버튼 글자가 두 줄로 꺾임');
    }
    if (await pg.evaluate(() => !!document.querySelector('#s19-view [data-v=decks], #s19-view [data-v=home]'))) fail('도감 탭: 덱·개요 보기가 남아 있음 (v3.0.0에서 #meta·#home으로 옮김)');
    // 검색창이 입력 중에 새로 만들어지면 한글 조합이 끊겨 "ㅈㅔㄹㅣ"가 된다 (2026-11-21 사용자 스크린샷): 입력 뒤에도 같은 검색창이어야
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=units]').click()); await pg.waitForTimeout(400);
    const ime = await pg.evaluate(() => { const i = document.querySelector('#s19-tools .s19-q'); if (!i) return 'none'; window.__q = i; i.value = '자'; i.dispatchEvent(new Event('input', { bubbles: true }));
      const same = document.querySelector('#s19-tools .s19-q') === window.__q; i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return same ? 'ok' : 'replaced'; });
    if (ime !== 'ok') fail(`도감 검색: 입력할 때 검색창이 새로 만들어짐 (한글이 낱자로 끊김) (${ime})`);
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=builder]').click()); await pg.waitForTimeout(350);
    await pg.evaluate(() => document.querySelector('#s19-out .s19-bclr')?.click()); await pg.waitForTimeout(250);
    // 19시즌 스쿼드 빌더: 챔피언 2명 추가 → 시너지 계산 칩 표시 → 비우기
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=builder]').click()); await pg.waitForTimeout(400);
    await pg.evaluate(() => { const p = document.querySelectorAll('#s19-out .s19-bpick'); if (p[0]) p[0].click(); if (p[1]) p[1].click(); }); await pg.waitForTimeout(400);
    const bld = await pg.evaluate(() => ({ slots: document.querySelectorAll('#s19-out .s19-bslot.full').length, pills: document.querySelectorAll('#s19-out .s19-bspill').length }));
    if (bld.slots < 2 || !bld.pills) fail(`19시즌 빌더: 챔피언 추가(${bld.slots}) 또는 시너지 계산(${bld.pills}) 실패`);
    await pg.evaluate(() => document.querySelector('#s19-out .s19-bclr')?.click()); await pg.waitForTimeout(300);
    // 19시즌 해금 체크리스트: 체크 토글 → 진척도 증가 → 해제
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=unlock]').click()); await pg.waitForTimeout(350);
    await pg.evaluate(() => document.querySelector('#s19-out .s19-ul-chk')?.click()); await pg.waitForTimeout(300);
    const ulDone = await pg.evaluate(() => (document.querySelector('#s19-out .s19-prog-h b') || {}).textContent || '');
    if (!/^1\s*\//.test(ulDone)) fail('19시즌 해금 체크: 진척도 갱신 안 됨 (' + ulDone + ')');
    await pg.evaluate(() => document.querySelector('#s19-out .s19-ul-chk')?.click()); await pg.waitForTimeout(250);
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=units]').click()); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.querySelector('#s19-out .s19-uc').click()); await pg.waitForTimeout(500);
    const un = await pg.evaluate(() => { const v = document.querySelector('.fs-view'); return v ? { kv: v.querySelectorAll('.s19-kv b').length, tc: v.querySelectorAll('.s19-tchip').length } : null; });
    if (!un || un.kv < 6 || !un.tc) fail('19시즌: 챔피언을 눌러도 스킬·능력치·시너지 화면이 안 열림');
    await pg.evaluate(() => document.querySelector('.fs-view .s19-tchip')?.click()); await pg.waitForTimeout(500);
    if (!(await pg.evaluate(() => [...document.querySelectorAll('.fs-view')].some(v => v.querySelector('.s19-tc.open'))))) fail('19시즌: 챔피언 화면에서 시너지를 눌러도 시너지 설명이 안 열림');
    if (errs.length) fail('19시즌: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();
  });
  // 아카데미 카드 대표 탭 = 가장 높은 티어 탭 (2026-12-05 사용자: "행운 케일이 A로 올라왔는데 왜 B가 먼저": 사이트는 A 탭을 앞세워 A티어 줄에 둠)
  task(['tfa'], async () => {
    const T = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
    const by = {}; (T.comps || []).forEach(c => { by[c.slug] = c; });
    const bad = [];
    (T.comps || []).filter(c => !c.var).forEach(c => {
      const tabs = (c.tabs || [c.slug]).map(s => by[s]).filter(Boolean);
      const best = tabs.reduce((m, x) => 'SABCX'.indexOf(x.tier) < 'SABCX'.indexOf(m.tier) ? x : m, tabs[0] || c);
      if ('SABCX'.indexOf(best.tier) < 'SABCX'.indexOf(c.tier) || (c.tabs && c.tabs[0] !== c.slug)) bad.push(`${c.title}(${c.tier}) < ${best.title}(${best.tier})`);
    });
    if (bad.length) fail('아카데미: 카드가 가장 높은 티어 탭을 앞세우지 않음 ' + bad.slice(0, 3).join(', '));
  });
  // 상징 탭: 플래+에만 있고 에메+엔 없는 상징이 있어도 페이지가 멈추지 않아야 (2026-12-05 '하이퍼팝 상징' null[1] 오류로 배포가 막힘)
  task(['emb', 'meta'], async () => {
    const IT = JSON.parse(fs.readFileSync(path.join(SITE, 'items.json'), 'utf8'));
    const all = IT.tiers && IT.tiers.all && IT.tiers.all.items, emer = IT.tiers && IT.tiers.emer && IT.tiers.emer.items;
    if (!all || !emer) return;
    const k = Object.keys(emer).find(n => / 상징$/.test(n)); if (!k) return;
    delete emer[k];  // 에메+에서만 빠진 상징
    const errs = [];
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/items.json') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(IT) });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1500);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#emb'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(800);
    const n = await pg.evaluate(() => document.querySelectorAll('#emb-pick button, #emb-pick .emb-b, #emb-pick > *').length);
    if (errs.length) fail('상징 탭: 에메+에 없는 상징이 있으면 페이지 오류 ' + errs[0].slice(0, 80));
    if (!n) fail('상징 탭: 상징 목록이 비어 있음');
    await pg.close();
  });
  // 챔피언 상세가 버튼 없이 갱신되고, 복귀 시 만료된 통계만 다시 받는지 확인
  task(['units', 'items'], async () => {
    const pg = await b.newPage({ viewport: { width: 320, height: 348 }, reducedMotion: 'reduce' });
    const db = JSON.parse(fs.readFileSync(path.join(SITE, 'db.json')));
    const name = db.units['라칸'] ? '라칸' : Object.keys(db.units).find(n => db.units[n].api);
    const codes = Object.keys(db.names.i).filter(k => db.info.i[db.names.i[k]]?.g === '조합템').slice(0, 3);
    const places = [0, 50, 0, 0, 0, 0, 0, 0];
    const detail = {
      levels: [{ lvl_items: ['1', '0'], places: [0, 0, 0, 50, 0, 0, 0, 0] }, { lvl_items: ['2', '3'], places }],
      items: codes.map(itemName => ({ itemName, places })), builds: [{ buildNames: codes.join('|'), places }],
      item_games: [{ count: 1000 }], build_games: [{ count: 1000 }]
    };
    let calls = 0;
    await pg.addInitScript(() => {
      window.LolcheApp = { version: () => 'qa', canOverlay: () => true, hidePanel() {}, copy() {} };
      const now = Date.now;
      window.shiftMs = 0;
      Date.now = () => now() + window.shiftMs;
    });
    await pg.route('**/*', r => {
      const url = new URL(r.request().url());
      if (url.hostname !== 'lolche.local') return r.abort();
      if (url.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (url.pathname === '/proxy') return r.fulfill({ json: /\/unit_detail\?/.test(url.searchParams.get('u')) && ++calls === 1 ? detail : {} });
      const file = path.join(SITE, decodeURIComponent(url.pathname));
      return fs.existsSync(file) ? r.fulfill({ path: file }) : r.abort();
    });
    try {
      await pg.goto('https://lolche.local/index.html?overlay=1#units');
      const row = pg.locator('.un-row').filter({ hasText: name }).first();
      const before = await row.innerText();
      await row.click();
      const sheet = pg.locator('#sheet .ust-wrap');
      await sheet.locator('.ust-src').filter({ hasText: '100판' }).waitFor();
      const txt = await sheet.innerText();
      if (!txt.includes('3.00') || !txt.includes('2.00') || txt.includes('NaN') ||
          await sheet.locator('.ust-st').count() !== 2 || !(await sheet.locator('.ust-pairs .ust-row').count()))
        fail('챔피언 상세 자동 갱신 후 평균·삼신기·성급·2템 조합 확인 필요');
      if (await row.innerText() !== before) fail('챔피언 상세 통계가 목록을 덮어씀');
      await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await pg.waitForTimeout(200);
      if (calls !== 1) fail('캐시 만료 전 챔피언 통계 중복 요청');
      await pg.evaluate(() => { window.shiftMs += 16 * 60000; document.dispatchEvent(new Event('visibilitychange')); });
      await sheet.locator('.ust-src').filter({ hasText: '갱신 실패' }).waitFor();
      if (calls !== 2 || !(await sheet.innerText()).includes('100판')) fail('복귀 후 통신 실패 시 직전 통계 유지 실패');
    } finally { await pg.close(); }
  });

  // 친구 순서 (2026-12-04 사용자: "다 언랭이면 판수순, 랭겜 한 판도 안 했어도 일반 판수순, 랭크 생기면 랭크 값만"): 가짜 롤체지지 응답
  task(['friends'], async () => {
    const D0 = Date.parse(new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10) + 'T00:00:00+09:00');  // 오늘 0시(KST)
    const F = { 'Ww#KR1': { tier: 'GOLD', rank: 'II', lp: 40, rk: 5, all: 9, logs: [[D0 - 86400000 + 60000, 'GOLD', 'III', 80, 3, 1], [D0 + 60000, 'GOLD', 'II', 40, 5, 2]] }, 'Zz#KR1': { rk: 3, all: 3 }, 'Yy#KR1': { rk: 0, all: 5 }, 'Xx#KR1': { rk: 0, all: 2 }, 'Vv#KR1': { rk: 0, rkm: [2, 3], all: 2 }, 'Uu#KR1': { rk: 0, rkm: Array.from({ length: 25 }, (_, i) => (i % 8) + 1), all: 25 } };  // Uu: 랭크 25판(판 목록 2쪽)  // Vv: 시즌 성적은 비었는데 랭크 판 2개 (2026-12-05 다흰 가막새)  // 이름 가나다순(Ww,Xx,Yy,Zz)과 기대 순서가 달라야 검사가 의미 있음
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript((ids) => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
      try { localStorage.setItem('tft-guide-friends', JSON.stringify(ids)); } catch (e) {}
      // 어제 판을 하기 전에 친구 탭을 열어 둔 기록 (2026-12-07 사용자: 위 '오늘 랭크 3판'인데 일별 기록 오늘은 8판)
      try { const yk = new Date(Date.now() - 864e5 + 9 * 36e5).toISOString().slice(0, 10); ['set19', 'set20', 'set21'].forEach(sn => localStorage.setItem('tft-guide-frlog-' + sn, JSON.stringify({ 'Uu#KR1': { [yk]: { r: null, rk: 0, nm: 0, s: 'snap' } } }))); } catch (e) {} }, ['Xx#KR1', 'Yy#KR1', 'Zz#KR1', 'Ww#KR1', 'Vv#KR1', 'Uu#KR1']);
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') {
        const t = decodeURIComponent(u.searchParams.get('u') || ''), m = /summoners\/kr\/([^/]+)-KR1\/(\w[\w-]*)/.exec(t);
        const k = m && (m[1] + '#KR1'), f = k && F[k];
        if (f) {
          const pu = 'p-' + m[1], body = m[2] === 'profile' ? { summoner: { puuid: pu, gameName: m[1], tagLine: 'KR1', syncedAt: new Date().toISOString() }, summonerLeagues: f.tier ? [{ queueId: 1100, tier: f.tier, rank: f.rank, leaguePoints: f.lp }] : [], summonerSeasonPlacements: f.rk ? [{ queueId: 1100, values: [1, 1, 1, 0, 0, 0, 0, f.rk - 3] }] : [], summonerSeasons: [] }
            : m[2] === 'overviews' ? { summonerSeasonOverviews: f.all ? [{ queueId: 0, plays: f.all }] : [] }
            : m[2] === 'league-logs' ? { summonerLeagueLogs: f.logs || [], meta: { totalCount: (f.logs || []).length } }
            : { matches: (f.rkm || []).map((pl, i) => ({ pl, i })).slice(((+(new URL(t).searchParams.get('page') || 1)) - 1) * 20, (+(new URL(t).searchParams.get('page') || 1)) * 20).map(({ pl, i }) => ({ season: 'set19', shard: 'kr', matchId: 7000 + i, gameCreatedAt: Date.now() - (i + 1) * 3600000, gameLength: 2000, gameVersion: '19.1', patchVersion: '19.1', queueId: 1100, participants: [{ puuid: pu, placement: pl, level: 8, timeEliminated: 2000, units: [], traits: [] }] })), summoners: [{ puuid: pu, gameName: m[1], tagLine: 'KR1' }], meta: { totalCount: (f.rkm || []).length } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        }
        if (/summoner-sync/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"done":true}' });
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1200);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#friends'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(2500);
    const got = await pg.evaluate(() => [...document.querySelectorAll('#fr-cards .fr-card')].map(c => ({ n: (c.querySelector('.fr-name') || {}).textContent, plays: (c.querySelector('.fr-plays') || {}).textContent || '', st: ((c.querySelector('.fr-st:not(.fr-plays)') || {}).textContent || ''), act: !!c.querySelector('.fr-act') })));
    const order = got.map(x => x.n).join(',');
    if (order !== 'Ww,Uu,Zz,Vv,Yy,Xx') fail(`친구 순서: 랭크 있는 사람 → 언랭 랭크 판수 → 일반 판수 순이 아님 (${order})`);
    const a0 = got.find(x => x.n === 'Ww'), c0 = got.find(x => x.n === 'Yy');
    if (a0 && a0.plays) fail('친구 카드: 랭크가 있는데 판수 줄(랭크·일반 판수)이 나옴 (랭크 값만 보여야)');
    if (c0 && c0.plays !== '랭크 0판 · 일반 5판') fail(`친구 카드: 언랭 판수 줄이 틀림 (${c0 && c0.plays})`);
    // 언랭이어도 랭크 판이 있으면 판 성적(판수·평균·순방·승률)과 활동 줄은 그대로 (2026-12-04 사용자: "원래 있던 거 다 날렸냐, 복구해")
    const z0 = got.find(x => x.n === 'Zz');
    if (z0 && !/3판 · 평균 [\d.]+ · 순방 \d+% · 승률 \d+%/.test(z0.st)) fail(`친구 카드: 언랭이어도 랭크 판 성적 줄이 있어야 함 (${z0 && z0.st})`);
    if (z0 && !z0.act) fail('친구 카드: 언랭이어도 활동 줄(최근 7일)이 있어야 함');
    if (z0 && z0.plays !== '일반 0판') fail(`친구 카드: 랭크 판이 있는 언랭은 판수 줄에 일반 판수만 (${z0 && z0.plays})`);
    if (a0 && !/5판 · 평균/.test(a0.st)) fail(`친구 카드: 랭크 있는 친구 판 성적 줄이 없음 (${a0 && a0.st})`);
    // 맨 위 합계 (2026-12-05 사용자: "맨 위에 합쳐서 총 판수, 최근 게임 판수"): 랭크 5+3+0+0+2=10, 일반 4+0+5+2+0=11
    const sum = await pg.evaluate(() => { const b = document.getElementById('fr-sum'); return b && !b.hidden ? [...b.querySelectorAll('.fr-sum-t')].map(t => t.textContent) : null; });
    if (!sum || sum.length < 4) fail('친구 합계: 맨 위 합계 칸이 없음');
    else {
      if (!/46판/.test(sum[0]) || !/랭크 35 · 일반 11/.test(sum[0])) fail(`친구 합계: 총 판수가 틀림 (${sum[0]}, 46판 · 랭크 35 · 일반 11이어야)`);
      // 판 목록 첫 쪽(20판)만 세면 7일 랭크가 시즌 랭크보다 적게 나온다 (2026-12-05 사용자: 시즌 7일도 안 됐는데 88판+ vs 108판)
      if (!/^최근 7일 랭크27판2명 플레이/.test(sum[2])) fail(`친구 합계: 최근 7일 랭크 판수가 틀림 (${sum[2]}, 27판이어야 · 다음 쪽까지 받아서 다시 세야)`);
      if (!/Vv|Uu/.test(sum[3])) fail(`친구 합계: 가장 최근 판 친구가 틀림 (${sum[3]})`);
    }
    { const sw = await pg.evaluate(() => document.documentElement.scrollWidth); if (sw > 360) fail(`친구 합계: 화면보다 넓음 ${sw}px`); }
    // 일별 기록 (2026-12-05 사용자: "애들 티어 기록 매일 기록해 놓고, 판수도"): Ww 어제 골드3 80LP 3판 → 오늘 골드2 40LP 5판
    await pg.evaluate(() => document.querySelector('#fr-view [data-v="day"]').click()); await pg.waitForTimeout(400);
    const day = await pg.evaluate(() => [...document.querySelectorAll('#fr-day .fr-day-d')].slice(0, 2).map(d => ({ h: (d.querySelector('h4') || {}).textContent, rows: [...d.querySelectorAll('.fr-day-r')].map(r => r.textContent) })));
    const ww0 = day[0] && day[0].rows.find(r => /^Ww/.test(r)), ww1 = day[1] && day[1].rows.find(r => /^Ww/.test(r));
    if (!ww0 || !/\+60LP/.test(ww0) || !/랭크 2판/.test(ww0)) fail(`친구 일별 기록: 오늘 Ww 줄이 틀림 (${ww0}, +60LP · 랭크 2판이어야)`);
    if (!ww1 || !/랭크 3판/.test(ww1)) fail(`친구 일별 기록: 어제 Ww 줄이 틀림 (${ww1}, LP 기록으로 랭크 3판이어야)`);
    // 어제 탭을 연 뒤 한 판이 오늘로 넘어오면 안 된다: Uu 판 25개는 1시간 간격, 오늘(KST 0시 뒤) 판만 오늘 칸에
    { const nU = Array.from({ length: 25 }, (_, i) => Date.now() - (i + 1) * 3600000).filter(t => t >= D0).length;
      const uu0 = day[0] && day[0].rows.find(r => /^Uu/.test(r)) || '';
      if (nU ? !new RegExp('랭크 ' + nU + '판').test(uu0) : /랭크/.test(uu0)) fail(`친구 일별 기록: 오늘 Uu 랭크 판수가 판 시각과 다름 (${uu0 || '줄 없음'}, 오늘 판 ${nU}판이어야 · 어제 저장 기록과의 차이로 세면 25판)`);
      const rkSum = (day[0] ? day[0].rows : []).reduce((a, r) => a + (+((/랭크 (\d+)판/.exec(r) || [])[1] || 0)), 0), top = +((/(\d+)판/.exec((sum || [])[1] || '') || [])[1]);
      if (sum && top !== rkSum) fail(`친구 일별 기록: 맨 위 '오늘 랭크' ${top}판과 일별 기록 오늘 랭크 합 ${rkSum}판이 다름`); }
    { const sw = await pg.evaluate(() => document.documentElement.scrollWidth); if (sw > 360) fail(`친구 일별 기록: 화면보다 넓음 ${sw}px`); }
    await pg.evaluate(() => document.querySelector('#fr-view [data-v="lp"]').click());
    const v0 = got.find(x => x.n === 'Vv');
    if (v0 && v0.plays !== '일반 0판') fail(`친구 카드: 시즌 성적이 비어도 랭크 판 목록으로 랭크 판수를 세야 함 (${v0 && v0.plays}, 랭크 2판·전체 2판)`);
    if (v0 && !/2판 · 평균 2\.50/.test(v0.st)) fail(`친구 카드: 시즌 성적이 비면 랭크 판으로 성적 줄을 만들어야 함 (${v0 && v0.st})`);
    // 12/12 밤에 탭을 닫은 뒤 45→35LP. 13일 휴식, 14일 승급. 저장된 일반 판수는 보존한다.
    F['Ww#KR1'] = { tier: 'PLATINUM', rank: 'IV', lp: 14, rk: 48, all: 52, logs: [
      [D0 - 3 * 864e5 + 60000, 'GOLD', 'III', 28, 34, 0],
      [D0 - 864e5 - 58 * 60000, 'GOLD', 'II', 45, 42, 0],
      [D0 - 864e5 - 26 * 60000, 'GOLD', 'II', 35, 43, 0],
      [D0 + 60000, 'PLATINUM', 'IV', 14, 48, 0]
    ] };
    const dates = [2, 1].map(n => new Date(D0 - n * 864e5 + 9 * 36e5).toISOString().slice(0, 10));
    await pg.evaluate(([played, idle]) => {
      for (const key of Object.keys(localStorage).filter(k => k.startsWith('tft-guide-frlog-'))) {
        const log = JSON.parse(localStorage.getItem(key));
        log['Ww#KR1'] = {
          [played]: { r: 1445, rk: 42, nm: 4, s: 'snap' },
          [idle]: { r: 1435, rk: 43, nm: 4, s: 'snap' }
        };
        localStorage.setItem(key, JSON.stringify(log));
      }
      document.querySelector('#fr-view [data-v="day"]').click();
    }, dates);
    await pg.locator('#fr-refresh').click();
    await pg.waitForFunction(() => document.querySelector('#fr-day .fr-day-d')?.textContent.includes('+179LP'), null, {timeout: 8000});
    const history = await pg.evaluate(played => ({
      rows: [...document.querySelectorAll('#fr-day .fr-day-d')].slice(0, 3).map(d =>
        [...d.querySelectorAll('.fr-day-r')].find(r => r.querySelector('.fr-day-nm').textContent === 'Ww')?.textContent || ''),
      saved: Object.keys(localStorage).filter(k => k.startsWith('tft-guide-frlog-')).map(k =>
        JSON.parse(localStorage.getItem(k))['Ww#KR1']?.[played]).find(x => x?.rk === 43)
    }), dates[0]);
    if (history.rows[1] || !/\+107LP.*랭크 9판/.test(history.rows[2]) || !/\+179LP.*랭크 5판/.test(history.rows[0]) ||
        history.saved?.r !== 1435 || history.saved?.nm !== 4) fail('친구 일별 LP 중복 또는 기록 보정 실패 ' + JSON.stringify(history));
    await pg.close();
  });
  // 친구 닉변 by-puuid 자동 동기화·목록 이전 + 배치 여러 날 분산 시 일별 판수 + 404 친구 안내 (2026-12-09 8MILER0AD 사건)
  task(['friends', 'rank'], async () => {
    const D0 = Date.parse(new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10) + 'T00:00:00+09:00');
    let synced = false, puuidSyncHit = 0;
    const mkM = (pu, id, t, pl) => ({ season: 'set19', shard: 'kr', matchId: id, gameCreatedAt: t, gameLength: 2000, gameVersion: '19.1', patchVersion: '19.1c', queueId: 1100, participants: [{ puuid: pu, placement: pl, level: 8, timeEliminated: 2000, units: [], traits: [] }] });
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript((ids) => {
      window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
      try { localStorage.clear(); localStorage.setItem('tft-guide-friends', JSON.stringify(ids)); } catch (e) {}
    }, ['OldName#KR1', 'Place#KR1', 'Gone#KR1']);
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') {
        const t = decodeURIComponent(u.searchParams.get('u') || '');
        if (/rpc\/summoner-sync\/by-name\/kr\/OldName-KR1/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"error":{"status_code":404,"message":"Data not found"}}' });
        if (/rpc\/summoner-sync\/by-puuid\/kr\/p-renamed/.test(t)) { synced = true; puuidSyncHit++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"done":true}' }); }
        if (/rpc\/summoner-sync/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"done":true}' });
        if (/summoners\/kr\/Gone-KR1\//.test(t)) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"status_code":404}}' });
        if (/summoners\/kr\/OldName-KR1\//.test(t) && synced) return r.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"status_code":404}}' });
        if (/summoners\/kr\/(OldName-KR1|p-renamed|NewName-Tag1)\/(\w[\w-]*)/.test(t)) {
          const ep = /\/(\w[\w-]*)(?:\?|$)/.exec(t)[1], pu = 'p-renamed';
          const nm = synced ? 'NewName' : 'OldName', tg = synced ? 'Tag1' : 'KR1';
          const ms = synced ? Array.from({ length: 8 }, (_, i) => mkM(pu, 9100 + i, D0 + (i + 1) * 1800000, (i % 4) + 1)) : [mkM(pu, 9100, D0 + 1800000, 3), mkM(pu, 9101, D0 + 3600000, 6)];
          const body = ep === 'profile' ? { summoner: { puuid: pu, gameName: nm, tagLine: tg, syncedAt: new Date().toISOString() }, summonerLeagues: [{ queueId: 1100, tier: 'BRONZE', rank: 'IV', leaguePoints: 75, plays: 8, wins: 0, tops: 4, avgPlacement: '0.00' }], summonerSeasonPlacements: synced ? [{ queueId: 1100, values: [2, 2, 2, 2, 0, 0, 0, 0] }] : [], summonerSeasons: [] }
            : ep === 'league-logs' ? { summonerLeagueLogs: [[D0 + 14400000, 'BRONZE', 'IV', 75, 8, 4], [D0 + 10800000, 'BRONZE', 'IV', 31, 5, 3]], meta: { totalCount: 2 } }
            : ep === 'overviews' ? { summonerSeasonOverviews: synced ? [{ queueId: 0, plays: 8 }] : [] }
            : { matches: ms, summoners: [{ puuid: pu, gameName: nm, tagLine: tg }], meta: { totalCount: ms.length } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        }
        if (/summoners\/kr\/(Place-KR1|p-place)\/(\w[\w-]*)/.test(t)) {
          const ep = /\/(\w[\w-]*)(?:\?|$)/.exec(t)[1], pu = 'p-place';
          // 어제 배치 3판 + 오늘 2판(5번째 배치 완료) → LP 로그는 오늘 처음 생김(plays=5, bef=[])
          const ms = [mkM(pu, 9201, D0 - 7200000, 2), mkM(pu, 9202, D0 - 5400000, 4), mkM(pu, 9203, D0 - 3600000, 5), mkM(pu, 9204, D0 + 3600000, 1), mkM(pu, 9205, D0 + 7200000, 3)];
          const body = ep === 'profile' ? { summoner: { puuid: pu, gameName: 'Place', tagLine: 'KR1', syncedAt: new Date().toISOString() }, summonerLeagues: [{ queueId: 1100, tier: 'SILVER', rank: 'IV', leaguePoints: 20, plays: 5, wins: 1, tops: 4 }], summonerSeasonPlacements: [{ queueId: 1100, values: [1, 1, 1, 1, 1, 0, 0, 0] }], summonerSeasons: [] }
            : ep === 'league-logs' ? { summonerLeagueLogs: [[D0 + 7200000, 'SILVER', 'IV', 20, 5, 4]], meta: { totalCount: 1 } }
            : ep === 'overviews' ? { summonerSeasonOverviews: [{ queueId: 0, plays: 5 }] }
            : { matches: ms, summoners: [{ puuid: pu, gameName: 'Place', tagLine: 'KR1' }], meta: { totalCount: 5 } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        }
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1000);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#friends'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(2200);
    const st = await pg.evaluate(() => ({
      list: JSON.parse(localStorage.getItem('tft-guide-friends') || '[]'),
      cards: [...document.querySelectorAll('#fr-cards .fr-card:not(.fr-miss)')].map(c => ({ n: (c.querySelector('.fr-name') || {}).textContent, st: (c.querySelector('.fr-st') || {}).textContent })),
      miss: [...document.querySelectorAll('#fr-cards .fr-card.fr-miss')].map(c => c.textContent),
      sw: document.documentElement.scrollWidth
    }));
    if (!puuidSyncHit) fail('친구 닉변 동기화: by-name 404 뒤 by-puuid 동기화를 시도하지 않음');
    if (!st.list.includes('NewName#Tag1') || st.list.includes('OldName#KR1')) fail(`친구 닉변 이전: 친구 목록이 새 닉네임으로 바뀌지 않음 (${st.list.join(', ')})`);
    const nc = st.cards.find(x => x.n === 'NewName');
    if (!nc || !/8판/.test(nc.st || '')) fail(`친구 닉변 동기화: 새 닉네임 카드가 8판으로 갱신되지 않음 (${JSON.stringify(nc)})`);
    if (!st.miss.some(t => /Gone#KR1/.test(t) && /찾을 수 없어요/.test(t))) fail(`친구 404 안내: 못 찾은 친구 카드가 안 보임 (${st.miss.join(' | ')})`);
    if (st.sw > 360) fail(`친구 닉변/404 화면: 가로 넘침 ${st.sw}px`);
    await pg.evaluate(() => document.querySelector('#fr-view [data-v="day"]').click()); await pg.waitForTimeout(400);
    const day = await pg.evaluate(() => [...document.querySelectorAll('#fr-day .fr-day-d')].slice(0, 2).map(d => [...d.querySelectorAll('.fr-day-r')].map(r => r.textContent)));
    const pToday = (day[0] || []).find(r => /^Place/.test(r)) || '', pYest = (day[1] || []).find(r => /^Place/.test(r)) || '';
    if (!/랭크 2판/.test(pToday)) fail(`친구 일별 배치 판수: 어제 3판+오늘 2판(배치 완료)인데 오늘이 2판이 아님 (${pToday})`);
    if (!/랭크 3판/.test(pYest)) fail(`친구 일별 배치 판수: 어제 배치 3판이 어제 칸에 없음 (${pYest})`);
    await pg.close();
  });
  // 친구 일별 기록 일반 -1판 방지 (2026-12-10 이렐꼴1픽 사건: 랭크 탈락 직후 profile=43, overviews=44(42+2) 시차 + 기존 저장 기록 딥/반등 방어)
  task(['friends'], async () => {
    const D0 = Date.parse(new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10) + 'T00:00:00+09:00');
    const dayKey = (t) => new Date(t + 9 * 36e5).toISOString().slice(0, 10);
    const kYest = dayKey(D0 - 86400000), k2Ago = dayKey(D0 - 2 * 86400000);
    const mkM = (pu, id, t, pl) => ({ season: 'set19', shard: 'kr', matchId: id, gameCreatedAt: t, gameLength: 2000, gameVersion: '19.1', patchVersion: '19.1c', queueId: 1100, participants: [{ puuid: pu, placement: pl, level: 8, timeEliminated: 2000, units: [], traits: [] }] });
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript(({ ids, kYest, k2Ago }) => {
      window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
      try {
        localStorage.clear();
        localStorage.setItem('tft-guide-friends', JSON.stringify(ids));
        const seed = {
          // Lag: 어제 nm=2, 오늘 profile 랭크 43판인데 overviews는 아직 44(1100:42, 1090:1, 1160:1)
          'Lag#KR1': { [kYest]: { r: 1186, rk: 39, nm: 2, s: 'snap' } },
          // Dip: 2일 전 nm=2, 어제 구버전 버그로 nm=1로 꺾여 저장됨, 오늘 정상 nm=2 (어제 -1판도, 오늘 +1판 반등도 없어야 함)
          'Dip#KR1': { [k2Ago]: { r: 1000, rk: 8, nm: 2, s: 'snap' }, [kYest]: { r: 1020, rk: 9, nm: 1, s: 'snap' } }
        };
        ['set19', 'set20', 'set21'].forEach(sn => localStorage.setItem('tft-guide-frlog-' + sn, JSON.stringify(seed)));
      } catch (e) {}
    }, { ids: ['Lag#KR1', 'Dip#KR1'], kYest, k2Ago });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') {
        const t = decodeURIComponent(u.searchParams.get('u') || '');
        if (/rpc\/summoner-sync/.test(t)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"done":true}' });
        if (/summoners\/kr\/Lag-KR1\/(\w[\w-]*)/.test(t)) {
          const ep = /\/(\w[\w-]*)(?:\?|$)/.exec(t)[1], pu = 'p-lag';
          const ms = [mkM(pu, 9301, D0 + 3600000, 4), mkM(pu, 9302, D0 + 7200000, 2), mkM(pu, 9303, D0 + 10800000, 6)];
          const body = ep === 'profile' ? { summoner: { puuid: pu, gameName: 'Lag', tagLine: 'KR1', syncedAt: new Date().toISOString() }, summonerLeagues: [{ queueId: 1100, tier: 'SILVER', rank: 'I', leaguePoints: 59, plays: 43, wins: 2, tops: 24, avgPlacement: '4.30' }], summonerSeasonPlacements: [{ queueId: 1100, values: [2, 7, 5, 10, 8, 5, 4, 2] }], summonerSeasons: [] }
            : ep === 'league-logs' ? { summonerLeagueLogs: [[D0 + 14400000, 'SILVER', 'I', 59, 43, 24], [D0 - 3600000, 'SILVER', 'I', 86, 39, 22], [D0 - 90000000, 'SILVER', 'I', 19, 35, 19]], meta: { totalCount: 3 } }
            : ep === 'overviews' ? { summonerSeasonOverviews: [{ queueId: 0, plays: 44 }, { queueId: 1090, plays: 1 }, { queueId: 1100, plays: 42 }, { queueId: 1160, plays: 1 }] }
            : { matches: ms, summoners: [{ puuid: pu, gameName: 'Lag', tagLine: 'KR1' }], meta: { totalCount: 42 } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        }
        if (/summoners\/kr\/Dip-KR1\/(\w[\w-]*)/.test(t)) {
          const ep = /\/(\w[\w-]*)(?:\?|$)/.exec(t)[1], pu = 'p-dip';
          const ms = [mkM(pu, 9401, D0 + 3600000, 3)];
          const body = ep === 'profile' ? { summoner: { puuid: pu, gameName: 'Dip', tagLine: 'KR1', syncedAt: new Date().toISOString() }, summonerLeagues: [{ queueId: 1100, tier: 'SILVER', rank: 'II', leaguePoints: 50, plays: 10, wins: 1, tops: 5 }], summonerSeasonPlacements: [{ queueId: 1100, values: [1, 1, 1, 2, 2, 1, 1, 1] }], summonerSeasons: [] }
            : ep === 'league-logs' ? { summonerLeagueLogs: [[D0 + 3600000, 'SILVER', 'II', 50, 10, 5], [D0 - 3600000, 'SILVER', 'II', 20, 9, 4], [D0 - 90000000, 'SILVER', 'II', 0, 8, 3]], meta: { totalCount: 3 } }
            : ep === 'overviews' ? { summonerSeasonOverviews: [{ queueId: 0, plays: 12 }, { queueId: 1090, plays: 2 }, { queueId: 1100, plays: 10 }] }
            : { matches: ms, summoners: [{ puuid: pu, gameName: 'Dip', tagLine: 'KR1' }], meta: { totalCount: 10 } };
          return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
        }
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1000);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#friends'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(2000);
    await pg.waitForFunction(() => document.querySelector('#fr-sum .fr-sum-t')?.textContent, null, {timeout:8000});
    const sum0 = await pg.evaluate(() => (document.querySelector('#fr-sum .fr-sum-t') || {}).textContent || '');
    if (!/57판/.test(sum0) || !/랭크 53 · 일반 4/.test(sum0)) fail(`친구 합계 시차 보정: overviews 지연 시 일반 판수가 줄어듦 (${sum0}, 57판 · 랭크 53 · 일반 4여야)`);
    await pg.evaluate(() => document.querySelector('#fr-view [data-v="day"]').click()); await pg.waitForTimeout(400);
    const dayRes = await pg.evaluate(() => ({
      all: (document.getElementById('fr-day') || {}).textContent || '',
      secs: [...document.querySelectorAll('#fr-day .fr-day-d')].slice(0, 2).map(d => ({ h: (d.querySelector('h4') || {}).textContent || '', rows: [...d.querySelectorAll('.fr-day-r')].map(r => r.textContent || '') }))
    }));
    if (/일반\s*-|랭크\s*-/.test(dayRes.all)) fail(`친구 일별 기록: 음수 판수가 표시됨 (${dayRes.all.slice(0, 160)})`);
    const todayH = dayRes.secs[0] && dayRes.secs[0].h || '';
    const yestH = dayRes.secs[1] && dayRes.secs[1].h || '';
    const lagRow = (dayRes.secs[0] && dayRes.secs[0].rows || []).find(r => /^Lag/.test(r)) || '';
    const dipRow = (dayRes.secs[0] && dayRes.secs[0].rows || []).find(r => /^Dip/.test(r)) || '';
    const dipYest = (dayRes.secs[1] && dayRes.secs[1].rows || []).find(r => /^Dip/.test(r)) || '';
    if (!/· 5판$/.test(todayH)) fail(`친구 일별 기록: 오늘 총 판수가 틀림 (${todayH}, 5판이어야)`);
    if (!/· 5판$/.test(yestH)) fail(`친구 일별 기록: 어제 총 판수가 음수 일반 판수로 줄어듦 (${yestH}, 5판이어야)`);
    if (!/랭크 4판/.test(lagRow) || /일반/.test(lagRow)) fail(`친구 일별 기록 Lag: overviews 지연 시 일반 판수가 표시되면 안 됨 (${lagRow})`);
    if (!/랭크 1판/.test(dipRow) || /일반/.test(dipRow)) fail(`친구 일별 기록 Dip: 어제 꺾인 기록 뒤 오늘 일반 +1판으로 반등하면 안 됨 (${dipRow})`);
    if (!/랭크 1판/.test(dipYest) || /일반/.test(dipYest)) fail(`친구 일별 기록 Dip 어제: 꺾인 기록이 음수 일반 판수로 나오면 안 됨 (${dipYest})`);
    await pg.close();
  });
  // 친구 합계: 가장 많이 한 친구는 랭크 판수 기준 + 'N시간 전'은 새로고침 없이 현재 시각 기준 (2026-12-26 사용자)
  task(['friends'], async () => {
    const T0 = Date.now(), LAST = T0 - 100 * 60000;
    const P = { Aa: { rk: 100, all: 102, tier: 'PLATINUM', t: LAST - 86400000 }, Bb: { rk: 102, all: 102, tier: 'GOLD', t: LAST } };  // 전체 판수는 102로 같다
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce', timezoneId: 'Asia/Seoul' });
    await pg.clock.install({ time: T0 });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
      try { localStorage.setItem('tft-guide-friends', JSON.stringify(['Aa#KR1', 'Bb#KR1'])); } catch (e) {} });
    let syncs = 0;
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') {
        const t = decodeURIComponent(u.searchParams.get('u') || ''), m = /summoners\/kr\/(Aa|Bb)-KR1\/(\w[\w-]*)/.exec(t);
        if (/summoner-sync/.test(t)) { syncs++; return r.fulfill({ contentType: 'application/json', body: '{"done":true}' }); }
        if (!m) return r.fulfill({ contentType: 'application/json', body: '{}' });
        const f = P[m[1]], pu = 'p-' + m[1];
        const body = m[2] === 'profile' ? { summoner: { puuid: pu, gameName: m[1], tagLine: 'KR1', syncedAt: new Date(T0).toISOString() }, summonerLeagues: [{ queueId: 1100, tier: f.tier, rank: 'II', leaguePoints: 10, plays: f.rk, wins: 9, tops: 50 }], summonerSeasonPlacements: [{ queueId: 1100, values: [9, 9, 9, 9, 9, 9, 9, f.rk - 63] }], summonerSeasons: [] }
          : m[2] === 'overviews' ? { summonerSeasonOverviews: [{ queueId: 0, plays: f.all }, { queueId: 1100, plays: f.rk }] }
          : m[2] === 'league-logs' ? { summonerLeagueLogs: [], meta: { totalCount: 0 } }
          : { matches: [{ season: 'set19', shard: 'kr', matchId: 9500, gameCreatedAt: f.t, gameLength: 2000, gameVersion: '19.1', patchVersion: '19.1', queueId: 1100, participants: [{ puuid: pu, placement: 3, level: 8, timeEliminated: 2000, units: [], traits: [] }] }], summoners: [{ puuid: pu, gameName: m[1], tagLine: 'KR1' }], meta: { totalCount: 1 } };
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      }
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    try {
      await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1000);
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#friends'; document.body.appendChild(a); a.click(); a.remove(); });
      const read = () => pg.evaluate(() => ({ most: (document.querySelector('#fr-sum .fr-sum-n') || {}).textContent || '', last: [...document.querySelectorAll('#fr-sum .fr-sum-t')].map(x => x.textContent)[3] || '', act: [...document.querySelectorAll('#fr-cards .fr-act')].map(x => x.textContent).join('|') }));
      await pg.waitForFunction(() => document.querySelector('#fr-sum .fr-sum-n'), null, { timeout: 8000 }); await pg.waitForTimeout(800);
      const s0 = await read(), k = new Date(LAST + 9 * 36e5), hm = (k.getUTCMonth() + 1) + '/' + k.getUTCDate() + ' ' + String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0');
      if (!/랭크를 가장 많이 한 친구 Bb · 102판$/.test(s0.most)) fail(`친구 합계: 가장 많이 한 친구가 랭크 판수 기준이 아님 (${s0.most})`);
      if (!s0.last.includes('1시간 전') || !s0.last.includes(hm)) fail(`친구 합계: 가장 최근 판에 현재 기준 시간·날짜가 없음 (${s0.last}, 1시간 전 · ${hm}이어야)`);
      if (!s0.act.includes(hm)) fail(`친구 카드: 마지막 판 날짜·시각이 없음 (${s0.act})`);
      const n0 = syncs;
      await pg.clock.fastForward(5 * 60000); await pg.waitForTimeout(200);
      await pg.clock.runFor(1000);
      if (syncs !== n0) fail('친구 탭: 5분 만에 자동으로 다시 받음 (10분 간격이어야)');
      await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.clock.runFor(1000); await pg.waitForTimeout(500);
      if (syncs <= n0) fail('친구 탭: 앱으로 돌아왔을 때 새 판을 받지 않음');
      await pg.waitForTimeout(800);
      const n1 = syncs;
      await pg.route('**/proxy**', (r) => r.abort());  // 통신이 끊겨도 시간 글자는 현재 시각을 따라가야 한다
      await pg.clock.fastForward(8 * 60000); await pg.clock.fastForward(8 * 60000); await pg.waitForTimeout(300);
      const s1 = await read();
      if (!s1.last.includes('2시간 전') || !s1.act.includes('2시간 전')) fail(`친구: 'N시간 전'이 현재 시각을 따라가지 않음 (${s1.last} / ${s1.act})`);
      const sw = await pg.evaluate(() => document.documentElement.scrollWidth); if (sw > 360) fail(`친구 합계: 화면보다 넓음 ${sw}px`);
    } finally { await pg.close(); }
  });
  // 덱 자동 새로고침 + 시즌 초 티어 분리 + 기간 기본 3일 (2026-12-02 사용자: "3일 전인 거 보고 내가 눌러야 하는 게 이해가 안 됨", "3일치 기본값")
  task(['meta'], async () => {
    const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    if (M.pbe || !(M.decks || []).length) return;  // 본섭 통계일 때만 (PBE는 기간·티어 구분 없음)
    const old = Object.assign({}, M, { updated: new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 16) + '+00:00', early: true });
    const csUrls = [];
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
      try { if (!sessionStorage.getItem('qa-once')) { sessionStorage.setItem('qa-once', '1'); localStorage.clear(); localStorage.setItem('tft-guide-meta-days', '7'); } } catch (e) {} });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/meta.json') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(old) });
      if (u.pathname === '/proxy' && /comps_stats/.test(u.searchParams.get('u') || '')) { csUrls.push(u.searchParams.get('u')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cluster_id: M.cluster_id, updated: Date.now(), results: [{ cluster: '', places: [u.searchParams.get('u').includes('rank=') ? 8000 : 80000] }].concat(M.decks.map(d => ({ cluster: d.id, places: u.searchParams.get('u').includes('rank=') ? [100, 100, 100, 100, 100, 100, 100, 100, 800] : [0, 800, 0, 0, 0, 0, 0, 0, 800], count: 800 }))) }) }); }
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1500);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(2500);
    if (!csUrls.length) fail('덱 자동 새로고침: 이틀 지난 통계인데 새로고침을 누르기 전까지 MetaTFT 숫자를 안 받음');
    else if (!csUrls.some(u => !/rank=/.test(u))) fail('전체 티어 요청 누락');
    const st = await pg.evaluate(() => ({ days: (document.getElementById('mt-days') || {}).value, basis: (document.querySelector('#mt-basis option[value="emer"]') || {}).textContent, lbl: (document.getElementById('mt-upd-t') || {}).textContent }));
    if (st.days !== '3') fail(`덱 통계 기간 기본값이 3일이 아님 (${st.days}, 전에 7일을 골랐던 사용자도 한 번은 3일로)`);
    if (!csUrls.some(url => {
      const q = new URL(url).searchParams;
      return q.get('rank') === 'CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER' && q.get('permit_filter_adjustment') === 'false';
    })) fail('에메+ 전용 요청 누락');
    const ranks = await pg.evaluate(() => {
      const sel = document.getElementById('mt-basis');
      function read() {
        return [sel.value, sel.selectedOptions[0].textContent, document.querySelector('#mt-rows .dk-avg')?.textContent, document.getElementById('mt-sample').hidden];
      }
      const result = [read()];
      for (const key of ['overall','emer']) {
        sel.value = key;
        sel.dispatchEvent(new Event('change'));
        result.push(read());
      }
      return result;
    });
    const emer = ['emer','에메+','4.50',false];
    if (JSON.stringify(ranks) !== JSON.stringify([emer,['overall','전체 티어','2.00',true],emer])) fail('시즌 초 티어 선택·표본 안내 오류 ' + JSON.stringify(ranks));
    if (/일 전/.test(st.lbl || '')) fail(`덱 자동 새로고침 뒤에도 업데이트 시각이 'N일 전' (${st.lbl})`);
    await pg.close();
  });
  // 메타 덱 새로고침 뒤 줄 숫자가 MetaTFT comps_stats 그대로인지 + 티어가 MetaTFT 표대로인지 (가짜 응답, fast에서도 동작)
  task(['meta'], async () => {
    const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    const ds = M.decks || [];
    const pair = ds.length >= 2 ? [ds[0], ds[1]] : null;
    if (!pair) return;
    // pair[0]: 6000판 전원 2등(평균 2.00 -> S), pair[1]: 4000판 4등 2000 + 5등 2000(평균 4.50 -> B). 합치지 않고 각자 그대로
    const mockRes = [{ cluster: '', places: [1000000] }];
    ds.forEach(d => {
      if (d.id === pair[0].id) mockRes.push({ cluster: d.id, places: [0, 6000, 0, 0, 0, 0, 0, 0, 6000], count: 6000 });
      else if (d.id === pair[1].id) mockRes.push({ cluster: d.id, places: [0, 0, 0, 2000, 2000, 0, 0, 0, 4000], count: 4000 });
      else mockRes.push({ cluster: d.id, places: [0, 0, 0, 500, 500, 0, 0, 0, 1000], count: 1000 });
    });
    const csUrls = [];
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy' && /comps_stats/.test(u.searchParams.get('u') || '')) { csUrls.push(u.searchParams.get('u')); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cluster_id: M.cluster_id, updated: Date.now(), results: mockRes }) }); }
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1800);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(600);
    await pg.evaluate(() => document.getElementById('mt-upd-btn')?.click()); await pg.waitForTimeout(800);
    const got = await pg.evaluate((ids) => ids.map(id => { const row = document.querySelector('#mt-rows .mt-row.dk[data-id="' + id + '"]');
      return row ? { avg: (row.querySelector('.dk-avg') || {}).textContent?.trim(), tier: (row.querySelector('.dk-tbadge') || {}).textContent?.trim() } : null; }), [String(pair[0].id), String(pair[1].id)]);
    if (!got[0] || got[0].avg !== '2.00' || got[0].tier !== 'S' || !got[1] || got[1].avg !== '4.50' || got[1].tier !== 'B') fail(`덱 새로고침: MetaTFT 숫자 그대로·티어 표대로가 아님 (기대 2.00 S / 4.50 B, 실제 ${JSON.stringify(got)})`);
    // 운영 방식 색 (2026-11-22 사용자: "모바일도 9렙 운영·8렙 리롤 이런 거 색깔로 구분"): 폰 덱 줄에 색 칩, 리롤·운영 색이 서로 다름
    const stc = await pg.evaluate(() => { const m = {}; document.querySelectorAll('#mt-rows .mt-row .dk-sub .stc').forEach(e => { const c = [...e.classList].find(x => /^st-/.test(x)); m[c] = getComputedStyle(e).backgroundColor; }); return m; });
    // 완성 덱파워·추세 칩은 오른쪽 숫자 칸에 (2026-11-29 사용자: "완성 덱파워를 저기 놓으니 다른 게 잘려, 오른쪽으로")
    const chipPos = await pg.evaluate(() => { const rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')];
      return { inMeta: rows.filter(x => x.querySelector('.dk-meta .dk-pwchip, .dk-meta .dk-trd')).length,
        clip: rows.filter(x => { const s = x.querySelector('.dk-sub'); return s && !x.querySelector('.aug-sub') && s.scrollWidth > s.clientWidth + 1; }).length, n: rows.length }; });
    if (chipPos.inMeta) fail(`덱 줄: 완성 덱파워·추세 칩이 윗줄에 있어 운영·선택률 글을 자름 (${chipPos.inMeta}줄)`);
    if (chipPos.clip > Math.max(2, chipPos.n * 0.05)) fail(`덱 줄: 윗줄(운영·난이도·선택률) 글이 잘린 줄이 많음 (${chipPos.clip}/${chipPos.n})`);
    const stKeys = Object.keys(stc);
    if (stKeys.length < 2) fail(`덱 운영 방식: 폰 덱 줄에 색 칩이 없음 (${JSON.stringify(stc)})`);
    else if (new Set(Object.values(stc)).size < stKeys.length) fail(`덱 운영 방식: 운영 방식마다 색이 다르지 않음 (${JSON.stringify(stc)})`);
    // 통계 기간 (2026-11-22 사용자: "MetaTFT처럼 최근 3일 등등 선택 가능하게"): 최근 1~7일을 고르면 그 기간으로 받고, 다시 켜도 기억
    const dd0 = await pg.evaluate(() => { const s = document.getElementById('mt-days'), box = s && s.parentNode; return box && box.classList.contains('dd') ? { n: box.querySelectorAll('li').length, txt: box.querySelector('button').textContent.trim(), sw: document.documentElement.scrollWidth } : null; });
    if (!dd0 || dd0.n !== 7 || dd0.txt !== '최근 3일') fail(`덱 통계 기간: 최근 1~7일 고르기 칸이 없음 (${JSON.stringify(dd0)})`);
    else {
      if (dd0.sw > 360) fail(`덱 통계 기간: 360px 폰에서 가로로 넘침 (${dd0.sw}px)`);
      csUrls.length = 0;
      await pg.evaluate(() => { const box = document.getElementById('mt-days').parentNode; box.querySelector('button').click(); box.querySelector('li[data-v="1"]').click(); }); await pg.waitForTimeout(800);
      const d1 = await pg.evaluate(() => ({ txt: document.getElementById('mt-days').parentNode.querySelector('button').textContent.trim(), saved: localStorage.getItem('tft-guide-meta-days') }));
      if (!csUrls.length || !csUrls.every(x => /[?&]days=1(&|$)/.test(x))) fail(`덱 통계 기간: 최근 1일을 골라도 days=1로 받지 않음 (${csUrls.slice(0, 2).join(' ; ')})`);
      if (d1.txt !== '최근 1일' || d1.saved !== '1') fail(`덱 통계 기간: 고른 기간이 표시·저장되지 않음 (${JSON.stringify(d1)})`);
      csUrls.length = 0;
      await pg.reload(); await pg.waitForTimeout(1800);
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(800);
      const d2 = await pg.evaluate(() => document.getElementById('mt-days').parentNode.querySelector('button').textContent.trim());
      if (d2 !== '최근 1일') fail(`덱 통계 기간: 다시 켜면 고른 기간을 잊음 (${d2})`);
      await pg.evaluate(() => localStorage.removeItem('tft-guide-meta-days'));
    }
    // 레벨별 보드 위 시너지 줄이 켜진 시너지를 빠뜨리지 않는지 (2026-11-22 사용자: "하트스틸이 위에만 있고 배치판엔 왜 없냐" — 7개 제한에 잘렸음)
    const DBJ = JSON.parse(fs.readFileSync(path.join(SITE, 'db.json'), 'utf8')), STY = JSON.parse(fs.readFileSync(path.join(SITE, 'guides.json'), 'utf8')).styles || {};
    const lvRows = await pg.evaluate(async () => {
      const out = [], codeGap = [], rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')].slice(0, 25);
      for (const r of rows) {
        r.click(); await new Promise(f => setTimeout(f, 60));
        // 팀 코드: 배치판 챔피언이 코드에 들었거나 '빠진 챔피언'으로 알린다 (2026-11-24 사용자: "팀 코드 복사했는데 나서스가 없던데")
        const cb = document.querySelector('#mt-detail .codebtn.big');
        if (cb) {
          const n = (cb.title.slice(2, 32).match(/.{3}/g) || []).filter(x => x !== '000').length, miss = (cb.dataset.miss || '').split(',').filter(Boolean).length;
          const lw = document.querySelector('#mt-detail .lvwrap'), units = new Set([...(lw || document.getElementById('mt-detail')).querySelectorAll('[data-unit]')].map(e => e.dataset.unit));
          if (n + miss < Math.min(units.size, 10)) codeGap.push(`${(r.querySelector('.mt-name') || {}).textContent} 보드 ${units.size} · 코드 ${n} · 알림 ${miss}`);
        }
        const tabs = [...document.querySelectorAll('#mt-detail .lvtabs button')];
        for (const t of tabs) {
          t.click(); await new Promise(f => setTimeout(f, 10));
          const w = t.closest('.lvwrap');
          out.push({ deck: (document.querySelector('#mt-detail h3, #mt-detail .mt-name') || {}).textContent, lv: t.dataset.lv,
            units: [...w.querySelectorAll('[data-unit]')].map(e => e.dataset.unit), traits: [...w.querySelectorAll('.lvbar [data-trait]')].map(e => e.dataset.trait) });
        }
      }
      return { out, codeGap };
    }).then(x => { if (x.codeGap.length) fail(`덱 상세: 팀 코드에서 말없이 빠진 챔피언 (${x.codeGap.slice(0, 3).join(' ; ')})`); return x.out; });
    const lvMiss = [];
    lvRows.forEach(x => {
      const c = {}; [...new Set(x.units)].forEach(u => ((DBJ.units[u] || {}).traits || []).forEach(t => { c[t] = (c[t] || 0) + 1; }));
      Object.keys(c).forEach(t => { const st = (STY[t] || []).filter(y => y[0] != null && c[t] >= y[0]); if (st.length && !x.traits.includes(t)) lvMiss.push(`${(x.deck || '').trim().slice(0, 12)} ${x.lv}렙 ${t}`); });
    });
    if (!lvRows.length) soft('덱 상세: 레벨별 보드가 있는 덱을 못 찾음');
    if (lvMiss.length) fail(`덱 상세: 레벨별 보드 시너지 줄에 켜진 시너지가 빠짐 (${lvMiss.length}곳, 예: ${lvMiss.slice(0, 3).join(', ')})`);
    await pg.close();
  });
  // 업데이트 소식 (2026-11-16 사용자: "업뎃되면 뭐가 업뎃됐는지 한번 띄워"): 새 버전이면 창이 뜨고, 확인을 누르면 닫히고 다시 안 뜬다
  task(['whatsnew'], async () => {
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => { const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
    await pg.goto('https://lolche.local/index.html?whatsnew=1'); await pg.waitForSelector('#wn', { timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(300);  // 동시에 돌면 느려서 시간 대신 창을 기다린다
    const w = await pg.evaluate(() => { const x = document.getElementById('wn'); if (!x) return null; const c = x.querySelector('.wn-card').getBoundingClientRect(); return { li: x.querySelectorAll('li').length, fits: c.bottom <= innerHeight + 1 && c.right <= innerWidth + 1, sw: document.documentElement.scrollWidth }; });
    if (!w) fail('업데이트 소식: 창이 안 뜸');
    else {
      if (!w.li) fail('업데이트 소식: 내용이 비어 있음');
      if (!w.fits || w.sw > 360) fail('업데이트 소식: 창이 화면 밖으로 넘침');
      await pg.evaluate(() => document.querySelector('#wn .wn-ok').click()); await pg.waitForTimeout(300);
      const after = await pg.evaluate(() => [!!document.getElementById('wn'), localStorage.getItem('tft-guide-seen')]);
      if (after[0] || !after[1]) fail('업데이트 소식: 확인을 눌러도 안 닫히거나 본 것을 기억 못 함');
    }
    if (!fs.existsSync(path.join(SITE, 'changes.json'))) fail('업데이트 소식: site/changes.json 없음 (build.sh의 data_changes.py)');
    // 다시 보기 (2026-11-16 사용자: "실수로 끄면 다시 보고 싶은데"): 더보기 탭 버튼으로 다시 열림
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#more'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => document.getElementById('wn-again')?.click()); await pg.waitForTimeout(1500);
    if (!(await pg.evaluate(() => !!document.querySelector('#wn li')))) fail('업데이트 소식: 더보기의 다시 보기 버튼을 눌러도 안 열림');
    // 줄이지 않고 다 (2026-11-24 사용자: "외 10개 이러지 말고 다 알려줘"): 기록·창에 '외 N건'이 없고, 탭마다 줄 수가 기록과 같다
    const CH = JSON.parse(fs.readFileSync(path.join(SITE, 'changes.json'), 'utf8'));
    const chLines = JSON.stringify(CH).match(/외 \d+건/g) || [];
    if (chLines.length) fail(`업데이트 소식: changes.json에 '외 N건'으로 줄인 줄 ${chLines.length}곳`);
    const wnCut = await pg.evaluate(() => [...document.querySelectorAll('#wn li')].filter(l => /^외 \d+(건|개)$/.test(l.textContent.trim())).length);
    if (wnCut) fail(`업데이트 소식: 창에 '외 N건' 줄 ${wnCut}곳`);
    await pg.close();
  });
  // 게임 위 창(?overlay=1): 앱 바가 숨는데 붙는 머리가 앱 바 높이만큼 내려와 목록 중간에 떠 있던 문제 (2026-11-13)
  task(['meta', 'overlay', 'lab'], async () => {
    const pg = await b.newPage({ viewport: { width: 540, height: 400 }, hasTouch: true, colorScheme: 'dark' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => true, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/proxy') { const body = await proxyGet(u.searchParams.get('u') || ''); return r.fulfill({ status: 200, contentType: 'application/json', body }); }
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      const f = path.join(SITE, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
      return r.fulfill({ body: fs.readFileSync(f) });
    });
    await pg.goto('https://lolche.local/index.html?overlay=1'); await pg.waitForTimeout(3000);
    for (const t of ['meta', 'rank']) {
      await pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); }, t);
      await pg.waitForTimeout(3000);
      const bad = await pg.evaluate(() => {
        const ab = document.getElementById('appbar'), abh = getComputedStyle(ab).display === 'none' ? 0 : ab.getBoundingClientRect().height;
        const sec = document.querySelector('section:not([hidden])'), out = [];
        sec.querySelectorAll('*').forEach(e => { const cs = getComputedStyle(e); if (cs.position === 'sticky' && e.getBoundingClientRect().height && parseFloat(cs.top) > abh + 1) out.push((e.className || e.tagName) + ' top ' + cs.top); });
        return out;
      });
      if (bad.length) fail(`[게임 위 창] ${t}: 붙는 머리가 맨 위가 아니라 중간에 붙음 (${bad.slice(0, 3).join(', ')})`);
    }
    // 좌우 스크롤바·뒤로 가기 위아래 무빙 (2026-11-25 사용자): 화면 전체는 옆으로 안 밀리고, 스크롤 이동은 애니메이션 없이 바로
    const ovx = await pg.evaluate(() => { const cs = getComputedStyle(document.documentElement); return { ox: cs.overflowX, sb: cs.scrollBehavior }; });
    if (!/hidden|clip/.test(ovx.ox)) fail(`[게임 위 창] 화면 전체가 옆으로 밀릴 수 있음 (html overflow-x=${ovx.ox})`);
    if (ovx.sb === 'smooth') fail('[게임 위 창] 스크롤 이동에 애니메이션이 있음 (뒤로 가기 때 위아래로 움직임)');
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#tfa'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(800);
    await pg.evaluate(() => (document.querySelector('#tfa-list [data-slug]') || document.querySelector('#tfa-rows > *'))?.click()); await pg.waitForTimeout(800);
    const tfaW = await pg.evaluate(() => { window.scrollTo(400, 0); return { x: window.scrollX, det: !document.getElementById('tfa-detail').hidden }; });
    if (tfaW.det && tfaW.x > 0) fail(`[게임 위 창] 아카데미 상세가 옆으로 ${tfaW.x}px 밀림`);
    // 게임 위 창에서 상세를 오가도 각 화면의 위치를 유지하고 메뉴는 위에 남는다.
    const jump = async (to) => {
      await pg.locator('section:not([hidden]) > .deck-seg a[href="#' + to + '"]').click({ timeout: 3000 });
      await pg.waitForTimeout(250);
    };
    // 스크롤한 뒤 그림·글자가 늦게 자리 잡으면 브라우저가 몇 px 보정한다(스크롤 고정). 떠나기 직전 위치를 기준으로 본다 (2026-12-19: 390→394로 실패)
    const remember = async (y) => { await pg.evaluate(y => window.scrollTo(0, y), y); await pg.waitForTimeout(400); return pg.evaluate(() => window.scrollY); };
    const checkPosition = async (id, y) => {
      const r = await pg.evaluate(({ id, y }) => {
        const menu = document.querySelector('#' + id + ' > .deck-seg');
        const d = { want: y, sy: Math.round(window.scrollY), menuH: menu ? menu.offsetHeight : -1, menuTop: menu ? Math.round(menu.getBoundingClientRect().top) : null, fab: document.getElementById('deck-tfa-fab').offsetHeight };
        d.ok = y > 0 && Math.abs(window.scrollY - y) < 2 && d.menuH > 0 && Math.abs(d.menuTop) < 2 && !d.fab;
        return d;
      }, { id, y });
      if (!r.ok) fail('[게임 위 창] ' + id + ' 전환 시 상단 메뉴 또는 스크롤 복원 오류 ' + JSON.stringify(r));
    };
    const academyY = await remember(220);
    await jump('meta');
    await pg.setViewportSize({ width: 320, height: 348 });
    await pg.locator('#mt-rows .mt-row').first().click({ timeout: 3000 });
    const detail = pg.locator('#mt-detail');
    if (await detail.locator('.hexboard').count() !== 1 || await pg.locator('.ol-quick, .lv-pick, .ol-jumps, [data-f=collab]').count())
      fail('[게임 위 창] 기존 덱 상세 및 기본 배치 복원 확인 필요');
    const level = detail.locator('.lvtabs button:not(.on)').first();
    if (await level.count()) {
      await level.evaluate(b => b.scrollIntoView({block:'center'}));
      await level.tap({timeout:4000});
    }
    const state = () => detail.evaluate(q => [q.querySelector('.dk-hero h3')?.textContent,
      q.querySelector('.lvtabs .on')?.dataset.lv, q.querySelector('.lvbar .codebtn')?.title].join('|'));
    const beforeStats = await state();
    await pg.locator('.bnav [data-nav=stats]').tap({timeout:4000});
    await pg.locator('.bnav [data-nav=stats].on').waitFor({timeout:4000});
    await pg.locator('.bnav [data-nav=decks]').tap({timeout:4000});
    await detail.waitFor({timeout:4000});
    if (await state() !== beforeStats) fail('[게임 위 창] 통계에서 돌아온 뒤 덱·레벨·팀 코드가 달라짐');
    for (const width of [320, 388, 506]) {
      await pg.setViewportSize({ width, height: 348 });
      const fits = await detail.locator('.hexboard').evaluate(field => {
        field.scrollIntoView({block:'center', behavior:'instant'});
        const board = field.getBoundingClientRect();
        const units = [...field.querySelectorAll('.hxwrap[data-unit]')];
        return board.top >= document.querySelector('#meta > .deck-seg').getBoundingClientRect().bottom &&
          board.bottom <= document.querySelector('.bnav').getBoundingClientRect().top &&
          board.width >= Math.min(innerWidth - 40, 380) && units.length > 0 &&
          units.every(u => u.querySelector('.hxn')?.offsetHeight && u.querySelector('.hxn').textContent.trim()) &&
          document.documentElement.scrollWidth <= innerWidth;
      });
      if (!fits) fail('[게임 위 창] ' + width + 'px 배치 크기·챔피언 이름·메뉴 가림 확인 필요');
    }
    await pg.setViewportSize({ width: 540, height: 400 });
    const deckY = await remember(390);
    await jump('tfa'); await checkPosition('tfa', academyY);
    await jump('meta'); await checkPosition('meta', deckY);
    // 게임 창은 안드로이드 기본 선택창을 띄울 수 없어 창 안에서 터치로 고른다.
    await pg.setViewportSize({ width: 320, height: 348 });
    await pg.evaluate(() => { location.hash = "lab"; });
    const tapLab = async loc => {
      await loc.evaluate(x => x.scrollIntoView({block:'center'}));
      await loc.tap({timeout:5000});
    };
    await tapLab(pg.locator('#lab-out .lab-settings > summary'));
    const minSample = pg.locator('#lab-out .lab-select[aria-label^="최소 표본"]');
    await tapLab(minSample);
    const picker = pg.locator('dialog.ol-picker[open]');
    if (await picker.locator('[aria-pressed=true]').innerText() !== '30개 이상') fail('[게임 위 창] 최소 표본 기본값 표시 오류');
    await tapLab(picker.getByRole('button', {name:'300개 이상', exact:true}));
    if (await minSample.innerText() !== '300개 이상' || await picker.count()) fail('[게임 위 창] 최소 표본 변경 실패');
    await tapLab(minSample);
    await pg.goBack();
    await picker.waitFor({state:'detached', timeout:3000});
    if (await minSample.innerText() !== '300개 이상') fail('[게임 위 창] 선택 취소 후 표본 기준이 달라짐');
    await tapLab(pg.locator('#lab-nav button').filter({hasText:'리롤'}));
    const targetUnit = pg.locator('#lab-out .lab-select[aria-label^="목표 챔피언"]');
    await tapLab(targetUnit);
    const lastUnit = picker.locator('.ol-picker-list button').last();
    const lastName = await lastUnit.innerText();
    await tapLab(lastUnit);
    if (await targetUnit.innerText() !== lastName) fail('[게임 위 창] 긴 선택 목록의 마지막 항목 터치 실패');
    await pg.close();
  });
  // PC 웹 모드 (1280px): 왼쪽 사이드 메뉴, 앱 전용 UI 숨김, 덱 목록·상세, 프록시 없이 직접 CORS fetch(덱 새로고침·랭킹·전적 검색), #dc 링크 전용, 개인 친구/계정 미노출
  task([...TABS, 'web'], async () => {
    const WEB_ROOT = fs.existsSync(path.join(__dirname, '..', 'build', 'web', 'index.html')) ? path.join(__dirname, '..', 'build', 'web') : SITE;
    const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      let p = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
      if (p === '/index.html' && WEB_ROOT === SITE) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8'));
        return;
      }
      const f = path.join(WEB_ROOT, p);
      if (!f.startsWith(WEB_ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark', ignoreHTTPSErrors: true });
    const pg = await ctx.newPage();
    const errs = [], proxyHits = [], directHosts = new Set();
    pg.on('pageerror', e => errs.push(e.message));
    pg.on('request', r => {
      const u = r.url();
      if (/\/proxy(\?|$)/.test(u)) proxyHits.push(u);
      if (u.startsWith('https://')) { try { directHosts.add(new URL(u).hostname); } catch (e) {} }
    });
    if (FAST) await pg.route('https://**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    try {
      await pg.goto(`http://127.0.0.1:${port}/`); await pg.waitForTimeout(FAST ? 1200 : 3500);
      const go = (t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); window.scrollTo(0, 0); }, t);
      const init = await pg.evaluate(() => ({
        web: document.body.classList.contains('web'),
        bubHid: document.getElementById('ab-bubble').hidden,
        moreAppHid: document.getElementById('more-app').hidden,
        mtBtnHid: document.getElementById('mt-upd-btn').hidden,
        mtBtnTxt: document.getElementById('mt-upd-btn').textContent.trim(),
        nav: document.querySelector('.bnav').getBoundingClientRect().toJSON(),
        extra: document.querySelector('.pc-side-extra').getBoundingClientRect().toJSON(),
      }));
      if (!init.web) fail('[WEB/1280] body.web 클래스가 안 붙음');
      if (!init.bubHid || !init.moreAppHid) fail('[WEB/1280] 앱 전용 버튼(떠 있는 버튼·앱 기능)이 숨겨지지 않음');
      if (init.mtBtnHid || !/^(새로고침|불러오는 중)$/.test(init.mtBtnTxt)) fail(`[WEB/1280] 덱 새로고침 버튼 이상 (hidden=${init.mtBtnHid}, text=${init.mtBtnTxt})`);
      if (init.nav.left > 1 || init.nav.width > 260 || init.nav.height < 400) fail(`[WEB/1280] 왼쪽 사이드 메뉴 배치 이상 (${Math.round(init.nav.width)}x${Math.round(init.nav.height)})`);
      if (init.extra.width < 150 || init.extra.height < 100) fail('[WEB/1280] 사이드바 도감·도구 바로가기가 안 보임');

      for (const t of TABS.filter(needWeb)) {
        errs.length = 0;
        await go(t); await pg.waitForTimeout(FAST ? 300 : (['rank', 'esports', 'power'].includes(t) ? 2500 : 700));
        if (t === 'lab') await pg.locator('#lab-out .lab-chooser').waitFor({timeout:15000});
        const r = await pg.evaluate(() => {
          const sec = document.querySelector('section:not([hidden])'), o = { sw: document.documentElement.scrollWidth, broken: [], hid: [], tiny: [], text: sec ? sec.innerText.length : 0 };
          if (!sec) return o;
          const SKIP_FS = '.sr-title, .st, .dk-st, .pcdk-st, .tfa-u3 b, .s19-lock, .s19-bslot .x, svg, svg *';
          sec.querySelectorAll('*').forEach(e => {
            if (e.hasAttribute('hidden') && getComputedStyle(e).display !== 'none') o.hid.push(e.id || e.className);
            if (!e.closest('[hidden]') && !e.matches(SKIP_FS) && !e.closest(SKIP_FS)) {
              const rc = e.getBoundingClientRect();
              if (rc.width > 0 && rc.height > 0 && [...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 0)) {
                const fs = parseFloat(getComputedStyle(e).fontSize);
                if (fs < 12) o.tiny.push(`${e.tagName.toLowerCase()}.${String(e.className || '').trim().replace(/\s+/g, '.')}(${fs}px)`);
              }
            }
          });
          sec.querySelectorAll('img').forEach(i => { const rc = i.getBoundingClientRect(); if (i.complete && i.naturalWidth === 0 && rc.width && (i.loading !== 'lazy' || rc.top < window.innerHeight)) o.broken.push(i.getAttribute('src')); });
          o.bad = (sec.innerText.match(/\bundefined\b|\bNaN\b/g) || []).length;
          return o;
        });
        if (r.bad) fail(`[WEB/1280] ${t}: 화면에 undefined·NaN 글자 ${r.bad}개`);
        if (r.sw > 1280) fail(`[WEB/1280] ${t}: 화면보다 넓음 ${r.sw}px (가로 밀림)`);
        if (r.broken.length) fail(`[WEB/1280] ${t}: 깨진 이미지 ${[...new Set(r.broken)].slice(0, 3).join(', ')}`);
        if (r.hid.length) fail(`[WEB/1280] ${t}: 숨겼는데 보임 ${r.hid.slice(0, 3).join(', ')}`);
        if (r.tiny.length) fail(`[WEB/1280] ${t}: 12px 미만 글자 ${[...new Set(r.tiny)].slice(0, 4).join(', ')}`);
        if (r.text < 40 && await pg.evaluate((t) => /새 시즌 내용은 준비 중/.test((document.getElementById(t) || {}).textContent || ''), t)) notes.push(`[WEB/1280] ${t}: 새 시즌 공략 미작성`);
        else if (r.text < 40) fail(`[WEB/1280] ${t}: 내용이 거의 없음 (${r.text}자)`);
        if (errs.length) fail(`[WEB/1280] ${t}: 페이지 오류 ${errs.slice(0, 2).join(' ; ')}`);
      }

      if (['items'].some(needWeb)) {
      // 아이템 티어표 머리줄 정렬 확인 (넓은 화면에서 머리줄이 왼쪽 절반에 쏠리지 않아야 함)
      await go('items'); await pg.waitForTimeout(500);
      const itAl = await pg.evaluate(() => {
        const h = document.querySelector('#items .it-head'), r = document.querySelector('#items .it-row');
        return h && r ? { hw: Math.round(h.getBoundingClientRect().width), rw: Math.round(r.getBoundingClientRect().width) } : null;
      });
      if (!itAl || Math.abs(itAl.hw - itAl.rw) > 12) fail(`[WEB/1280] 아이템 티어표 머리줄 폭 어긋남 (head=${itAl && itAl.hw}px, row=${itAl && itAl.rw}px)`);

      }
      if (['s19'].some(needWeb)) {
      // v3.0.0 도감 탭 (PC): 챔피언 카드가 넓게 깔리고 가로 밀림이 없어야 (덱 PC 줄 검사는 #meta로 옮김)
      await go('s19'); await pg.waitForTimeout(500);
      const dx = await pg.evaluate(() => ({ n: document.querySelectorAll('#s19-out .s19-uc').length, sw: document.documentElement.scrollWidth }));
      if (dx.n < 60 || dx.sw > 1280) fail(`[WEB/1280] 도감: 챔피언 ${dx.n}개, 폭 ${dx.sw}px`);
      }
      if (['units'].some(needWeb)) {
      await go('units'); await pg.waitForTimeout(500);
      const unW = await pg.evaluate(() => {
        const h = document.querySelector('#units .un-head'), r = document.querySelector('#units .un-row');
        const visCols = h ? [...h.children].filter(x => getComputedStyle(x).display !== 'none').length : 0;
        const pcIts = r ? r.querySelectorAll('.un-its-pc img').length : 0;
        return { n: document.querySelectorAll('#un-rows .un-row').length, visCols, pcIts, sw: document.documentElement.scrollWidth };
      });
      if (unW.n < 60 || unW.visCols !== 6 || unW.pcIts < 1 || unW.sw > 1280) fail(`[WEB/1280] 챔피언 통계(#units): 표 레이아웃 이상 (${JSON.stringify(unW)})`);
      }
      if (['meta'].some(needWeb)) {
      // 메타 덱 PC 줄 + 펼치기 + 직접 fetch 새로고침 (2026-11-21: 오른쪽 상세 칸 대신 MetaTFT처럼 줄 아래로 펼침)
      await go('meta'); await pg.waitForTimeout(800);
      // PC 덱 줄 안의 챔피언(.pcdk-u)을 누르면 덱 아코디언 대신 챔피언 통계·삼신기 시트가 열려야 함
      const pcuClick = await pg.evaluate(() => {
        const u = document.querySelector('#mt-rows .pcdk .pcdk-u[data-unit]');
        if (!u) return null;
        u.click();
        const sh = document.getElementById('sheet');
        const res = { open: !!(sh && !sh.hidden), trios: sh ? sh.querySelectorAll('.ust-gt.ust-row').length : 0, dkOpen: document.querySelectorAll('#mt-rows .pcdk-open').length };
        document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click();
        return res;
      });
      if (!pcuClick || !pcuClick.open || pcuClick.trios < 1 || pcuClick.dkOpen) fail(`[WEB/1280] 메타 덱 PC 줄 챔피언 클릭: 시트/삼신기 이상 (${JSON.stringify(pcuClick)})`);
      const mt2 = await pg.evaluate(() => { const r = [...document.querySelectorAll('#mt-rows .pcdk')], f = r[0]; return { n: r.length, units: f ? f.querySelectorAll('.pcdk-u img').length : 0, stats: f ? [...f.querySelectorAll('.pcdk-stats small')].map(x => x.textContent).join(',') : '', sw: document.documentElement.scrollWidth,
        clip: r.filter(x => { const b = x.querySelector('.pcdk-units'), l = b && b.lastElementChild; return l && l.getBoundingClientRect().right > b.getBoundingClientRect().right + 1; }).length }; });
      if (mt2.n < 15 || mt2.units < 5 || mt2.stats !== '평균 등수,선택률,승률,순방률') fail(`[WEB/1280] 메타 덱: PC 줄 모양이 아님 (${JSON.stringify(mt2)})`);
      if (mt2.clip) fail(`[WEB/1280] 메타 덱: 챔피언이 줄 밖으로 잘린 줄 ${mt2.clip}개`);
      if (!(await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk .gd-badge').length))) fail('[WEB/1280] 메타 덱: PC 줄에 가이드 표시(.gd-badge)가 없음');
      if (JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).pbe && !(await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk .lk').length))) fail('[WEB/1280] 메타 덱: PC 줄에 해금 챔피언 자물쇠가 없음');
      // 숫자 4칸 색 (2026-11-21 사용자: "덱탭 색깔도 칠해줘, 평등이랑"): 값마다 색이 달라야 (흰 글자 그대로면 실패)
      const mtCol = await pg.evaluate(() => { const f = document.querySelector('#mt-rows .pcdk'); if (!f) return null; const bs = [...f.querySelectorAll('.pcdk-stats b')], ink = getComputedStyle(f.querySelector('.pcdk-name .mt-name')).color;
        return { graded: bs.filter(x => x.classList.contains('dk-grad')).length, plain: bs.filter(x => getComputedStyle(x).color === ink).length }; });
      if (!mtCol || mtCol.graded < 4 || mtCol.plain) fail(`[WEB/1280] 메타 덱: 평균 등수·선택률·승률·순방률 숫자에 색이 안 칠해짐 (${JSON.stringify(mtCol)})`);
      // 운영 칩·글자 가독성 (2026-11-21 사용자: "5렙 리롤 같은 표시 강조, 색깔", "폰트 가독성"): 칩에 색, PC는 자간을 안 좁히고 글자 복사 가능
      const mtTy = await pg.evaluate(() => { const c = [...document.querySelectorAll('#mt-rows .pcdk-chip')], bs = getComputedStyle(document.body);
        return { chips: c.length, styled: c.filter(x => /\bst-(r5|r6|r7|f8|f9|std)\b/.test(x.className)).length, bg: c[0] ? getComputedStyle(c[0]).backgroundColor : '', ls: bs.letterSpacing, sel: bs.userSelect || bs.webkitUserSelect }; });
      if (mtTy.chips < 20 || mtTy.styled < 10 || /rgba\(0, 0, 0, 0\)|transparent/.test(mtTy.bg)) fail(`[WEB/1280] 메타 덱: 운영 방식 칩(리롤·운영)이 안 보이거나 색이 없음 (${JSON.stringify(mtTy)})`);
      if (mtTy.ls !== 'normal' && mtTy.ls !== '0px') fail(`[WEB/1280] PC 글자 자간이 좁혀져 있음 (${mtTy.ls})`);
      if (mtTy.sel === 'none') fail('[WEB/1280] PC에서 글자를 선택·복사할 수 없음 (user-select: none)');
      await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk')[1]?.click()); await pg.waitForTimeout(500);
      const mt2b = await pg.evaluate(() => { const o = document.querySelector('#mt-rows .pcdk-open'); return { open: document.querySelectorAll('#mt-rows .pcdk-open').length, after: !!(o && o.previousElementSibling === document.querySelectorAll('#mt-rows .pcdk')[1]), hex: o ? o.querySelectorAll('#mt-detail .hexboard .hx').length : 0, code: !!(o && o.querySelector('.codebtn')) }; });
      if (mt2b.open !== 1 || !mt2b.after || mt2b.hex < 20 || !mt2b.code) fail(`[WEB/1280] 메타 덱: 누른 줄 아래로 상세(배치판·팀 코드)가 안 펼쳐짐 (${JSON.stringify(mt2b)})`);
      await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk')[1]?.click()); await pg.waitForTimeout(300);
      if (await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk-open').length)) fail('[WEB/1280] 메타 덱: 펼친 줄을 다시 눌러도 안 접힘');
      // 정렬을 바꿔 목록을 다시 그려도 상세(#mt-detail)가 사라지지 않아야 (펼친 칸에 옮겨 둔 채 지우면 같이 지워짐)
      await pg.evaluate(() => document.querySelectorAll('#mt-rows .pcdk')[0]?.click()); await pg.waitForTimeout(300);
      await pg.evaluate(() => { const s = document.getElementById('mt-sort'); s.value = 'win'; s.dispatchEvent(new Event('change')); }); await pg.waitForTimeout(400);
      if (!(await pg.evaluate(() => !!document.getElementById('mt-detail')))) fail('[WEB/1280] 메타 덱: 정렬을 바꾸면 상세 칸이 사라짐');
      await pg.evaluate(() => { const s = document.getElementById('mt-sort'); s.value = 'avg'; s.dispatchEvent(new Event('change')); }); await pg.waitForTimeout(300);
      // v2.3.2 PC 가독성: 덱 줄 챔피언 아이콘이 줄 밖으로 잘리지 않는지(8명 덱), 배치판 이름 12px·별 11px 이상, 스크롤바가 얇은 막대인지
      const pcr = await pg.evaluate(() => {
        const clip = [], small = [];
        document.querySelectorAll('#meta .dk .mt-strip').forEach(s => { const r = s.getBoundingClientRect(), l = s.lastElementChild; if (r.width && l && l.getBoundingClientRect().right > r.right + 0.5) clip.push((s.closest('.dk').querySelector('.mt-name') || {}).textContent); });
        document.querySelectorAll('#meta .hxn, #meta .hxwrap .st, #meta .dk-st, #meta .tfa-u3 b').forEach(e => { const f = parseFloat(getComputedStyle(e).fontSize), min = e.classList.contains('hxn') ? 12 : 11; if (e.offsetParent && f < min) small.push(e.className + ' ' + f + 'px'); });
        return { clip, small, sb: getComputedStyle(document.documentElement).scrollbarWidth };
      });
      if (pcr.clip.length) fail(`[WEB/1280] 덱 줄 챔피언 아이콘이 잘림: ${pcr.clip.slice(0, 3).join(', ')}`);
      if (pcr.small.length) fail(`[WEB/1280] 배치판 이름·별 글자가 작음: ${[...new Set(pcr.small)].slice(0, 3).join(', ')}`);
      if (pcr.sb !== 'thin') fail(`[WEB/1280] 스크롤바가 기본 굵은 막대 (scrollbar-width=${pcr.sb})`);
      if (!FAST) {
        await pg.evaluate(() => document.getElementById('mt-upd-btn')?.click()); await pg.waitForTimeout(3500);
        if (!directHosts.has('api-hc.metatft.com')) fail('[WEB/1280] 덱 새로고침: api-hc.metatft.com 직접 fetch가 일어나지 않음');
      }

      }
      if (['meta', 'tfa'].some(needWeb)) {
      // TFT 아카데미 2단 보기 + v3.10.0 PC 상단 전환·교차 점프(아코디언 펼치기)·모바일 플로팅 버튼 숨김
      await go('tfa'); await pg.waitForTimeout(700);
      const tf2 = await pg.evaluate(() => ({
        lVis: !document.getElementById('tfa-list').hidden,
        dVis: !document.getElementById('tfa-detail').hidden,
        hex: document.querySelectorAll('#tfa-detail .hexboard .hx').length,
        dswVis: !document.getElementById('ab-deck-sw').hidden,
        dswOn: (document.querySelector('#ab-deck-sw button.on') || {}).dataset?.to || '',
        fabDisp: getComputedStyle(document.getElementById('deck-tfa-fab')).display,
        mstats: document.querySelectorAll('#tfa-out .tfa-mstat').length,
        xlink: (document.querySelector('#tfa-detail .dk-xlink') || {}).textContent || '',
      }));
      if (!tf2.lVis || !tf2.dVis || tf2.hex < 20) soft(`[WEB/1280] TFT 아카데미 2단 레이아웃 이상 (list=${tf2.lVis}, det=${tf2.dVis}, hex=${tf2.hex})`);
      if (!tf2.dswVis || tf2.dswOn !== 'tfa') fail(`[WEB/1280] v3.10.0 상단 스위치 이상 (${JSON.stringify(tf2)})`);
      if (tf2.fabDisp !== 'none') fail(`[WEB/1280] v3.10.0 PC에서 모바일 플로팅 버튼이 숨겨지지 않음 (display=${tf2.fabDisp})`);
      if (tf2.mstats < 10 || !/메타 덱 통계/.test(tf2.xlink)) fail(`[WEB/1280] v3.10.0 아카데미 실시간 통계/교차 링크 누락 (${JSON.stringify(tf2)})`);
      await pg.evaluate(() => document.querySelector('#tfa-detail .dk-xlink')?.click()); await pg.waitForTimeout(500);
      const pcX = await pg.evaluate(() => ({
        metaVis: !document.getElementById('meta').hidden,
        openAcc: document.querySelectorAll('#mt-rows .pcdk-open #mt-detail').length,
        xlink: (document.querySelector('#mt-detail .dk-xlink') || {}).textContent || '',
        dswOn: (document.querySelector('#ab-deck-sw button.on') || {}).dataset?.to || '',
      }));
      if (!pcX.metaVis || pcX.openAcc !== 1 || !/아카데미 공략/.test(pcX.xlink) || pcX.dswOn !== 'meta') fail(`[WEB/1280] v3.10.0 아카데미→메타 덱 PC 아코디언 교차 점프 실패 (${JSON.stringify(pcX)})`);
      await pg.evaluate(() => document.querySelector('#mt-detail .dk-xlink')?.click()); await pg.waitForTimeout(450);
      const pcBack = await pg.evaluate(() => ({ tfaVis: !document.getElementById('tfa').hidden, dVis: !document.getElementById('tfa-detail').hidden }));
      if (!pcBack.tfaVis || !pcBack.dVis) fail(`[WEB/1280] v3.10.0 메타 덱→아카데미 PC 교차 점프 실패 (${JSON.stringify(pcBack)})`);
      await pg.evaluate(() => document.querySelector('#ab-deck-sw button[data-to="meta"]')?.click()); await pg.waitForTimeout(350);
      if (await pg.evaluate(() => document.getElementById('meta').hidden)) fail('[WEB/1280] v3.10.0 PC 상단 스위치(덱) 전환 실패');
      }
      if (!FAST && ['rank'].some(needWeb)) {
      // 직접 fetch로 한국 랭킹 + 전적 검색 + 개인 계정/친구 미노출 확인
      await go('rank'); await pg.waitForTimeout(4000);
      if (await pg.evaluate(() => document.querySelectorAll('#rk-rows .rk-row').length) < 30) soft('[WEB/1280] 한국 랭킹: 직접 fetch로 30줄 미만');
      if (!directHosts.has('api.metatft.com') || !directHosts.has('tft.dakgg.io')) fail('[WEB/1280] 한국 랭킹: MetaTFT/롤체지지 직접 fetch가 일어나지 않음');
      await pg.evaluate(() => { document.querySelector('#rk-seg [data-v=search]').click(); }); await pg.waitForTimeout(400);
      if (await pg.evaluate(() => /내 계정|Synow#KR1/.test(document.getElementById('rk-sug').textContent))) fail('[WEB/1280] 전적 검색: 공개 웹인데 개인 "내 계정(Synow#KR1)"이 노출됨');
      await pg.evaluate(() => { const i = document.getElementById('rk-q'); i.value = 'Synow#KR1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
      await pg.waitForSelector('.rk-gm', { timeout: 45000 }).catch(() => soft('[WEB/1280] 전적 검색: 직접 fetch로 판 카드가 안 나옴'));
      await pg.waitForTimeout(2000);
      if (await pg.evaluate(() => document.documentElement.scrollWidth) > 1280) fail('[WEB/1280] 전적 검색: 화면보다 넓음 (가로 밀림)');

      }
      if (['friends'].some(needWeb)) {
      // 친구 탭: 공개 웹에서 개인 기본 친구 목록이 보이지 않아야 함
      await go('friends'); await pg.waitForTimeout(600);
      if (await pg.evaluate(() => document.querySelectorAll('#fr-cards .fr-card').length) > 0) fail('[WEB/1280] 친구 탭: 공개 웹인데 기본 친구 목록이 노출됨');

      }
      if (['dc'].some(needWeb)) {
      // #dc: CORS 차단으로 목록 대신 m.dcinside.com/board/tft 링크만 노출
      await go('dc'); await pg.waitForTimeout(500);
      const dcw = await pg.evaluate(() => ({
        barHid: document.querySelector('#dc .dc-bar').hidden,
        rows: document.querySelectorAll('#dc-list li a').length,
        link: (document.querySelector('#dc a[href="https://m.dcinside.com/board/tft"]') || {}).href || '',
      }));
      if (!dcw.barHid || dcw.rows > 0 || !dcw.link) fail(`[WEB/1280] 롤체갤: 링크 전용 화면이 아님 (barHid=${dcw.barHid}, rows=${dcw.rows}, link=${dcw.link})`);
      }

      if (proxyHits.length) fail(`[WEB/1280] 프록시(/proxy)를 ${proxyHits.length}번 호출함 (${proxyHits[0]})`);
    } finally {
      await ctx.close();
      srv.close();
    }
  });
  // 회귀 검사 (2026-11-26): ① 18시즌 본섭 전적·덱파워·랭킹에 19시즌 전용 이름·덱·아이콘 혼입 금지, ② 비프리즘·고유 시너지에 프리즘 색(.s-chromatic/.st5/.lv4) 금지
  task(['rank', 'power', 'friends', 'meta', 's19', 'builder'], async () => {
    const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    const G = JSON.parse(fs.readFileSync(path.join(SITE, 'guides.json'), 'utf8'));
    const S = JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8'));
    // 정적 데이터 검사: 19시즌 퀘스트 프리즘(HEARTSTEEL 7·True Damage 5·펜타킬 7)과 고유 특성은 보드만으로 프리즘(chromatic/5)이 되면 안 됨
    const badGuideCh = [];
    for (const d of G.decks || []) {
      for (const s of d.syn || []) if (s.style === 'chromatic' && /^(HEARTSTEEL|True Damage|펜타킬)$/.test(s.t)) badGuideCh.push(`${d.name}:${s.t}${s.n}`);
      for (const lv of Object.values(d.levels || {})) for (const s of lv.syn || []) if (s.style === 'chromatic' && /^(HEARTSTEEL|True Damage|펜타킬)$/.test(s.t)) badGuideCh.push(`${d.name}:${s.t}${s.n}`);
    }
    if (badGuideCh.length) fail('guides.json: 퀘스트 프리즘 조건 없는 보드에 chromatic 지정 ' + badGuideCh.slice(0, 4).join(', '));
    const uniqNames = new Set((S.traits || []).filter(t => t.uniq).map(t => t.n));
    const badS19Ch = [];
    for (const sec of ['decks', 'guides']) {
      for (const d of S[sec] || []) {
        for (const t of d.t || []) {
          if (t[2] === 5 && (/^(HEARTSTEEL|True Damage|펜타킬)$/.test(t[0]) || uniqNames.has(t[0]))) badS19Ch.push(`${d.n}:${t[0]}${t[1]}`);
        }
      }
    }
    if (badS19Ch.length) fail('s19.json: 비프리즘·고유 시너지에 프리즘(5) 지정 ' + badS19Ch.slice(0, 4).join(', '));

    const _old18 = JSON.parse(fs.readFileSync(path.join(SITE, 'oldsets.json'), 'utf8'));
    const _u18Set = new Set(Object.entries(_old18.u || {}).filter(([k]) => /18/.test(k)).map(([, v]) => v[0]));
    const _t18Set = new Set(Object.entries(_old18.t || {}).filter(([k]) => /18/.test(k)).map(([, v]) => v[0]));
    const _u19Only = (S.units || []).map(u => u.n).filter(n => !_u18Set.has(n));
    const _t19Only = (S.traits || []).map(t => t.n).filter(n => !_t18Set.has(n));

    // 브라우저 모의 테스트 (네트워크 없이 --fast에서도 항상 실행)
    const now = Date.now();
    const mockUnits = [
      { character_id: 'DA_18_Yunara', tier: 2, items: ['DA_GuinsoosRageblade', 'DA_InfinityEdge'] },
      { character_id: 'DA_18_Ahri', tier: 2, items: ['DA_JeweledGauntlet', 'DA_SpearOfShojin'] },
      { character_id: 'DA_18_Akali_AP', tier: 2, items: ['DA_HextechGunblade'] },
      { character_id: 'DA_18_Lux', tier: 2, items: [] },
      { character_id: 'DA_18_Ashe', tier: 2, items: [] },
      { character_id: 'DA_18_Riven', tier: 2, items: [] },
      { character_id: 'DA_18_Kindred', tier: 2, items: [] },
      { character_id: 'DA_18_Maokai', tier: 2, items: [] },
    ];
    const mockMatches = {
      summoners: [{ puuid: 'p1', gameName: 'TestS18', tagLine: 'KR1' }],
      summonerLeagues: [{ puuid: 'p1', queueId: 1100, tier: 'DIAMOND', rank: 'I', leaguePoints: 50 }],
      matches: [
        {
          season: 'set18', shard: 'kr', matchId: 900001, gameCreatedAt: now - 3600000, gameLength: 2000,
          gameVersion: '18.7', patchVersion: '18.7', queueId: 1100,
          participants: [{
            puuid: 'p1', placement: 2, level: 8, timeEliminated: 2000, units: mockUnits,
            // Riot Match-v1 / dak.gg 실제 style: 1 동 · 2 은 · 3 고유 · 4 금 · 5 프리즘 · 6 특수(일월식)
            traits: [
              { name: 'DA_18_Brawler', num_units: 6, tier_current: 3, tier_total: 3, style: 4 },
              { name: 'DA_18_Elderwood', num_units: 7, tier_current: 3, tier_total: 5, style: 4 },
              { name: 'DA_18_Spellweaver', num_units: 4, tier_current: 2, tier_total: 3, style: 2 },
              { name: 'DA_18_LuxUniqueTrait', num_units: 1, tier_current: 1, tier_total: 1, style: 3 },
              { name: 'DA_18_Maokai_UniqueTrait', num_units: 1, tier_current: 1, tier_total: 1, style: 3 },
              { name: 'DA_18_Eclipse', num_units: 0, tier_current: 1, tier_total: 1, style: 6 },
            ],
          }],
        },
        {
          season: 'set18', shard: 'kr', matchId: 900002, gameCreatedAt: now - 7200000, gameLength: 2100,
          gameVersion: '18.7', patchVersion: '18.7', queueId: 1100,
          participants: [{
            puuid: 'p1', placement: 1, level: 9, timeEliminated: 2100, units: mockUnits,
            traits: [
              { name: 'DA_18_Elderwood', num_units: 11, tier_current: 5, tier_total: 5, style: 5 },
              { name: 'DA_18_Greenfather', num_units: 1, tier_current: 1, tier_total: 1, style: 3 },
            ],
          }],
        },
        // 19.1 클라이언트·season set19로 기록됐지만 유닛은 18시즌인 일반 판 (2026-12-05 사용자 화면: '18_Rek…' 빈 아이콘 · '19.1 판 · 지금 패치 기준')
        {
          season: 'set19', shard: 'kr', matchId: 900003, gameCreatedAt: now - 10800000, gameLength: 2100,
          gameVersion: '19.1', patchVersion: '19.1', queueId: 1100,
          participants: [{ puuid: 'p1', placement: 8, level: 5, timeEliminated: 2100,
            units: [{ character_id: 'DA_18_RekSai', tier: 3, items: [] }, { character_id: 'DA_18_Akali_AP', tier: 2, items: [] }, { character_id: 'DA_18_Ashe', tier: 1, items: [] }],
            traits: [{ name: 'DA_18_Brawler', num_units: 2, tier_current: 1, tier_total: 3, style: 1 }] }],
        },
      ],
      meta: { totalCount: 3 },
    };
    const mockProfile = {
      summoner: { puuid: 'p1', gameName: 'TestS18', tagLine: 'KR1', summonerLevel: 100, syncedAt: new Date().toISOString() },
      summonerLeagues: [{ queueId: 1100, tier: 'DIAMOND', rank: 'I', leaguePoints: 50 }],
      summonerSeasonPlacements: [{ queueId: 1100, values: [1, 1, 0, 0, 0, 0, 0, 0] }],
      summonerSeasons: [],
    };
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') {
        const tu = u.searchParams.get('u') || '';
        if (/\/profile\?/.test(tu)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockProfile) });
        if (/\/matches\?/.test(tu)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockMatches) });
        if (/\/league-logs\?/.test(tu)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summonerLeagueLogs: [], meta: { totalCount: 0 } }) });
        return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1600);

    // ① 18시즌 모의 전적 검색: 19시즌 이름 금지 + style=4(금)·style=3(고유)·style=6(일월식)에 s-chromatic 금지 + style=5(나무정령 11)는 s-chromatic 허용
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#rank'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(400);
    await pg.evaluate(() => { document.querySelector('#rk-seg [data-v=search]').click(); const i = document.getElementById('rk-q'); i.value = 'TestS18#KR1'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); });
    await pg.waitForSelector('.rk-gm', { timeout: 10000 }).catch(() => fail('회귀 검사: 모의 18시즌 전적 카드가 안 그려짐'));
    await pg.waitForTimeout(500);
    const s18res = await pg.evaluate(({ u19, t19 }) => {
      const uSet = new Set(u19), tSet = new Set(t19);
      const prof = document.getElementById('rk-prof');
      const badU = [...prof.querySelectorAll('.mu .nm, .pchips .u')].map(e => e.textContent.trim()).filter(n => uSet.has(n));
      const badT = [...prof.querySelectorAll('.trx')].map(e => e.dataset.trait || '').filter(n => tSet.has(n));
      const badDk = [...prof.querySelectorAll('.gm-dk b, .rk-dk b')].map(e => e.textContent.trim()).filter(tx => t19.some(t => tx.includes(t)) || u19.some(u => tx.split(/\s+/).includes(u)));
      const cards = [...document.querySelectorAll('#rk-prof .rk-gm')];
      const c0 = cards[0] ? [...cards[0].querySelectorAll('.trx')].map(e => ({ t: e.dataset.trait, n: (e.querySelector('b') || {}).textContent, cls: e.className })) : [];
      const c1 = cards[1] ? [...cards[1].querySelectorAll('.trx')].map(e => ({ t: e.dataset.trait, n: (e.querySelector('b') || {}).textContent, cls: e.className })) : [];
      const s19imgs = [...prof.querySelectorAll('img')].filter(i => /icons\/s19\//.test(i.getAttribute('src') || '')).length;
      return { bad: [...new Set([...badU, ...badT, ...badDk])], c0, c1, s19imgs };
    }, { u19: _u19Only, t19: _t19Only });
    if (s18res.bad.length) fail('회귀 검사 ①: 18시즌 모의 전적에 19시즌 전용 이름이 섞임 ' + s18res.bad.slice(0, 4).join(', '));
    { const c3 = await pg.evaluate(() => { const c = [...document.querySelectorAll('#rk-prof .rk-gm')][2]; return c ? { t: c.textContent, raw: [...c.querySelectorAll('.mu .nm')].map(e => e.textContent.trim()).filter(n => /^\d+_|^DA_/.test(n)) } : null; });
      if (!c3) fail('회귀 검사 ①: 19.1로 기록된 18시즌 유닛 판 카드가 안 그려짐');
      else { if (/지금 패치 기준/.test(c3.t)) fail('회귀 검사 ①: 유닛이 18시즌인 판을 지금 시즌 판으로 그림 (19.1·season set19 기록만 보고 판단)');
        if (c3.raw.length) fail('회귀 검사 ①: 18시즌 유닛 판에 ID 그대로 이름이 나옴 ' + c3.raw.slice(0, 3).join(', ')); } }
    if (s18res.s19imgs) fail(`회귀 검사 ①: 18시즌 모의 전적에 19시즌 아이콘(${s18res.s19imgs}개)이 섞임`);
    if (s18res.c0.some(x => /s-chromatic/.test(x.cls))) fail('회귀 검사 ②: 18시즌 비프리즘(style=4 금·style=3 고유·style=6 일월식)에 s-chromatic이 붙음 ' + JSON.stringify(s18res.c0));
    if (!s18res.c0.some(x => x.t === '싸움꾼' && /s-gold/.test(x.cls)) || !s18res.c0.some(x => x.t === '나무정령' && x.n === '7' && /s-gold/.test(x.cls))) fail('회귀 검사 ②: 18시즌 style=4 시너지가 s-gold로 표시되지 않음 ' + JSON.stringify(s18res.c0));
    if (s18res.c0.some(x => x.t === '화신' || x.t === '고목')) fail('회귀 검사 ②: 18시즌 style=3 고유 특성이 unique로 분류되지 않음 ' + JSON.stringify(s18res.c0));
    if (!s18res.c1.some(x => x.t === '나무정령' && x.n === '11' && /s-chromatic/.test(x.cls))) fail('회귀 검사 ②: 18시즌 진짜 프리즘(style=5 나무정령 11)에 s-chromatic이 안 붙음 ' + JSON.stringify(s18res.c1));

    // ② 덱 탭(#meta): HEARTSTEEL 7·True Damage 5·펜타킬 7 및 고유 특성에 s-chromatic 금지
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    const metaCh = await pg.evaluate(() => {
      const bad = [];
      const rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')].filter(r => /HEARTSTEEL|True Damage|펜타킬/.test(r.innerText || '')).slice(0, 4);
      rows.forEach(r => {
        r.click();
        document.querySelectorAll('#mt-detail .trx.s-chromatic').forEach(e => {
          const t = e.dataset.trait || '', n = (e.querySelector('b') || {}).textContent || '';
          if (/^(HEARTSTEEL|True Damage|펜타킬)$/.test(t)) bad.push(t + n);
        });
      });
      return bad;
    });
    if (metaCh.length) fail('회귀 검사 ②: 덱 상세에서 퀘스트 프리즘(HEARTSTEEL 7·True Damage 5·펜타킬 7)에 s-chromatic이 붙음 ' + metaCh.join(', '));

    // ③ 19시즌 도감 스쿼드 빌더(#s19 builder): 고유 특성은 st6(비프리즘), 7 HEARTSTEEL/5 True Damage/7 펜타킬은 st4(골드, st5 금지)
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#s19'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => { document.querySelector('#s19-view [data-v=builder]').click(); }); await pg.waitForTimeout(350);
    await pg.evaluate(() => { document.querySelector('#s19-out .s19-bclr')?.click(); }); await pg.waitForTimeout(200);
    const bldCh = await pg.evaluate((S19data) => {
      const uniq = new Set((S19data.traits || []).filter(t => t.uniq).map(t => t.n));
      // HEARTSTEEL 챔피언 7명(또는 최대) + 고유 특성 챔피언 담기
      const picks = (S19data.units || []).filter(u => (u.t || []).includes('HEARTSTEEL')).slice(0, 7);
      const uniqU = (S19data.units || []).find(u => (u.t || []).some(t => uniq.has(t)));
      if (uniqU && !picks.some(x => x.k === uniqU.k)) picks.push(uniqU);
      const btns = [...document.querySelectorAll('#s19-out .s19-bpick')];
      picks.forEach(u => { const b = btns.find(x => (x.textContent || '').trim() === u.n); if (b) b.click(); });
      const pills = [...document.querySelectorAll('#s19-out .s19-bspill')].map(p => ({ n: (p.querySelector('span:not(.s19-ti)') || {}).textContent || '', cls: p.className }));
      const badSt5 = pills.filter(p => /\bst5\b/.test(p.cls) && (p.n === 'HEARTSTEEL' || uniq.has(p.n)));
      const badUniq = pills.filter(p => uniq.has(p.n) && !/\bst6\b/.test(p.cls));
      document.querySelector('#s19-out .s19-bclr')?.click();
      return { pills, badSt5, badUniq };
    }, S);
    if (bldCh.badSt5.length) fail('회귀 검사 ②: 도감 빌더에서 비프리즘·고유 시너지에 st5(프리즘)가 붙음 ' + JSON.stringify(bldCh.badSt5));
    if (bldCh.badUniq.length) fail('회귀 검사 ②: 도감 빌더에서 고유 시너지가 st6이 아님 ' + JSON.stringify(bldCh.badUniq));

    // ④ 챔피언 통계(#units) 및 삼신기·아이템 통계 검사 (2026-11-26)
    const dbNow = JSON.parse(fs.readFileSync(path.join(SITE, 'db.json'), 'utf8'));
    const s19Names = new Set((S.units || []).map(u => u.n));
    const qualU = Object.entries(dbNow.units || {})
      .filter(([n, v]) => s19Names.has(n) && (v.trios || []).length >= 3 && (v.items || []).length >= 5)
      .sort((a, b) => (b[1].trios || []).length - (a[1].trios || []).length);
    const testUnit = (qualU.find(([n]) => n === '스미치') || qualU[0] || ['스미치'])[0];
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#units'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    const unStat = await pg.evaluate((tu) => {
      const rows = [...document.querySelectorAll('#un-rows .un-row')];
      const hasU = rows.some(r => (r.querySelector('.un-nm b') || {}).textContent === tu);
      return { total: rows.length, hasU, sw: document.documentElement.scrollWidth };
    }, testUnit);
    if (unStat.total < 60 || !unStat.hasU) fail(`챔피언 통계(#units): 목록 이상 (rows=${unStat.total}, ${testUnit}=${unStat.hasU})`);
    if (unStat.sw > 360) fail(`챔피언 통계(#units): 화면보다 넓음 ${unStat.sw}px`);
    // 대표 챔피언 클릭 -> 시트에 KPI 4칸 + 삼신기 3개 이상 + 추천 아이템 5개 이상 + 인기순/평균순 전환
    await pg.evaluate((tu) => {
      const r = [...document.querySelectorAll('#un-rows .un-row')].find(x => (x.querySelector('.un-nm b') || {}).textContent === tu);
      if (r) r.click();
    }, testUnit); await pg.waitForTimeout(400);
    const shRes = await pg.evaluate(() => {
      const sh = document.getElementById('sheet');
      if (!sh || sh.hidden) return null;
      const trios = sh.querySelectorAll('.ust-gt.ust-row').length;
      const items = sh.querySelectorAll('.ust-gi.ust-row').length;
      const kpi = sh.querySelectorAll('.ust-kpi .ust-k').length;
      const firstTrio = (sh.querySelector('.ust-gt.ust-row .ust-tnm') || {}).textContent || '';
      const avgBtn = [...sh.querySelectorAll('.ust-tog button')].find(b => b.textContent === '평균순');
      if (avgBtn) avgBtn.click();
      const afterSort = (sh.querySelector('.ust-gt.ust-row .ust-tnm') || {}).textContent || '';
      return { kpi, trios, items, firstTrio, afterSort, sw: sh.scrollWidth, cw: sh.clientWidth };
    });
    if (!shRes || shRes.kpi !== 4 || shRes.trios < 3 || shRes.items < 5) fail(`챔피언 시트(${testUnit}): 통계·삼신기 누락 ` + JSON.stringify(shRes));
    if (shRes && shRes.sw > shRes.cw + 2) fail(`챔피언 시트(${testUnit}): 가로 밀림 ${shRes.sw}>${shRes.cw}`);
    await pg.evaluate(() => { document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click(); }); await pg.waitForTimeout(250);

    // ⑤ 도감(#s19)에서 대표 챔피언 클릭 -> s19OpenUnit 안에도 삼신기·아이템 통계 노출 + 아이템 탭 시 시트가 위에 열림
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#s19'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(400);
    await pg.evaluate(() => { document.querySelector('#s19-view [data-v=units]')?.click(); }); await pg.waitForTimeout(350);
    await pg.evaluate((tu) => {
      const c = [...document.querySelectorAll('#s19-out .s19-uc')].find(x => (x.querySelector('.s19-ucn b') || {}).textContent === tu);
      if (c) c.click();
    }, testUnit); await pg.waitForTimeout(400);
    const fsRes = await pg.evaluate(() => {
      const fv = document.querySelector('.fs-view');
      if (!fv) return null;
      const trios = fv.querySelectorAll('.ust-gt.ust-row').length;
      const items = fv.querySelectorAll('.ust-gi.ust-row').length;
      const kpi = fv.querySelectorAll('.ust-kpi .ust-k').length;
      const firstIt = fv.querySelector('.ust-tics img[data-item]');
      if (firstIt) firstIt.click();
      const sh = document.getElementById('sheet');
      const shZ = sh ? +getComputedStyle(sh).zIndex : 0;
      const fvZ = +getComputedStyle(fv).zIndex;
      return { kpi, trios, items, shOpen: !!(sh && !sh.hidden), above: shZ > fvZ };
    });
    if (!fsRes || fsRes.kpi !== 4 || fsRes.trios < 3 || fsRes.items < 5) fail(`도감 챔피언 상세(${testUnit}): 통계·삼신기 누락 ` + JSON.stringify(fsRes));
    if (fsRes && (!fsRes.shOpen || !fsRes.above)) fail('도감 챔피언 상세: 삼신기 아이템 클릭 시 아이템 시트가 위에 안 열림 ' + JSON.stringify(fsRes));

    // ⑥ 영웅 증강 덱 구분 검사 (2026-11-26): 비치 팝 레넥톤 등 req_aug 덱은 .aug-req 배지 + 상세 안내 + 영웅 증강 필터, 홈 TOP 4에서 제외
    await pg.evaluate(() => { document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click(); document.querySelector('.fs-view .dc-back')?.click(); }); await pg.waitForTimeout(250);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#home'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(400);
    const reqAugIds = new Set((M.decks || []).filter(d => d.req_aug).map(d => String(d.id)));
    if (reqAugIds.size) {
      const hmBad = await pg.evaluate((names) => {
        const set = new Set(names);
        return [...document.querySelectorAll('#hm-decks .mt-row .mt-name')].map(e => e.textContent.trim()).filter(t => set.has(t));
      }, (M.decks || []).filter(d => d.req_aug).map(d => d.name));
      if (hmBad.length) fail('회귀 검사 ⑥: 홈 상위 덱 TOP 4에 영웅 증강 덱이 일반 덱처럼 노출됨 ' + hmBad.join(', '));
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(400);
      const heroCheck = await pg.evaluate((ids) => {
        const set = new Set(ids);
        const rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')].filter(r => set.has(r.dataset.id));
        const missBadge = rows.filter(r => !r.querySelector('.aug-req')).map(r => r.dataset.id);
        const first = rows[0];
        if (first) first.click();
        const detLine = !!document.querySelector('#mt-detail .aug-reqline .aug-req');
        document.querySelector('#mt-detail .back')?.click();
        document.querySelector('#mt-filter [data-f=hero]')?.click();
        const heroOnly = document.querySelectorAll('#mt-rows .mt-row.dk').length;
        document.querySelector('#mt-filter [data-f=all]')?.click();
        return { matched: rows.length, missBadge, detLine, heroOnly };
      }, [...reqAugIds]);
      if (!heroCheck.matched || heroCheck.missBadge.length || !heroCheck.detLine || heroCheck.heroOnly !== reqAugIds.size) {
        fail('회귀 검사 ⑥: 영웅 증강 덱 표시/필터 이상 ' + JSON.stringify(heroCheck));
      }
    }

    // ⑦ 18시즌 잔재 차단 & 7코·#find·아카데미 무결성 & 19시즌 본섭(12/2) 자동 전환 모의 검증
    {
      const idx = JSON.parse(fs.readFileSync(path.join(SITE, 'icons', 'index.json'), 'utf8'));
      const x18 = Object.keys(idx.units || {}).filter(k => /\/x_/.test((idx.units[k] || {}).icon || ''));
      if (x18.length) fail('회귀 검사 ⑦: icons/index.json에 18시즌 잔재 유닛이 남음 ' + x18.join(', '));
      // 아카데미(tfa.json) 미매핑 영문 증강 코드(DA_/TFT*) 잔존 금지
      const tfa = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
      const rawTfaAugs = [];
      for (const c of (tfa.comps || [])) for (const a of (c.augs || []).concat(c.mainAug ? [c.mainAug] : [])) if (/^(DA_|TFT)/.test(a)) rawTfaAugs.push(a);
      for (const st of Object.values(tfa.augs || {})) for (const td of Object.values(st || {})) for (const arr of Object.values(td || {})) for (const a of (arr || [])) if (/^(DA_|TFT)/.test(a)) rawTfaAugs.push(a);
      if (rawTfaAugs.length) fail('회귀 검사 ⑦: tfa.json에 번역/매핑 누락 영문 증강 코드 잔존 ' + [...new Set(rawTfaAugs)].slice(0, 6).join(', '));
      for (const tab of ['flow', 'scout']) {
        await pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); }, tab);
        await pg.waitForTimeout(200);
        const rem = await pg.evaluate((t) => {
          const sec = document.getElementById(t);
          const txt = sec ? [...sec.querySelectorAll('*')].filter(e => !e.hidden && e.offsetParent !== null && !e.children.length).map(e => e.textContent).join(' ') : '';
          return (txt.match(/악의 여단|지옥불|돈 수호령|수금·소매치기|수호령 타이밍|덩굴정령/g) || []);
        }, tab);
        if (rem.length) fail(`회귀 검사 ⑦: #${tab}에 18시즌 잔재 문구가 남음 ${[...new Set(rem)].join(', ')}`);
      }
      // #items 가이드 탭에 18시즌 잔재 문구 노출 금지
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#items'; document.body.appendChild(a); a.click(); a.remove(); document.querySelector('#it-seg [data-v="guide"]')?.click(); });
      await pg.waitForTimeout(200);
      const itRem = await pg.evaluate(() => {
        const g = document.getElementById('it-guide');
        const txt = g ? [...g.querySelectorAll('*')].filter(e => !e.hidden && e.offsetParent !== null && !e.children.length).map(e => e.textContent).join(' ') : '';
        return (txt.match(/치명적인 꽃|조약돌|다이애나|덩굴정령/g) || []);
      });
      if (itRem.length) fail(`회귀 검사 ⑦: #items 가이드에 18시즌 잔재 문구 노출 ${[...new Set(itRem)].join(', ')}`);
      // #builder 팀 빌더에 7코스트 기물(스미치 등 4명) 포함 확인
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#builder'; document.body.appendChild(a); a.click(); a.remove(); });
      await pg.waitForTimeout(200);
      const tb7 = await pg.evaluate(() => [...document.querySelectorAll('#tb-pool .tb-unit[data-c="7"]')].map(b => b.dataset.name));
      if (tb7.length < 4 || !tb7.includes('스미치')) fail('회귀 검사 ⑦: #builder 팀 빌더에 7코스트 기물 누락 ' + JSON.stringify(tb7));
      // #find 첫 방문 시 빈 화면 금지 (18시즌 '덩굴정령' 기본값 회귀 방지)
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#find'; document.body.appendChild(a); a.click(); a.remove(); });
      await pg.waitForTimeout(200);
      const findH3 = await pg.evaluate(() => (document.querySelector('#find-out h3') || {}).textContent || '');
      if (!findH3) fail('회귀 검사 ⑦: #find 기본 화면이 비어 있음');

      // ⑦-b 시너지 통계(#traits) 단계별 통계·시너지별 요약·시트 상세 검증 (2026-11-27)
      await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#traits'; document.body.appendChild(a); a.click(); a.remove(); });
      await pg.waitForTimeout(400);
      const trChk = await pg.evaluate(() => {
        const rows = [...document.querySelectorAll('#tr-rows .tr-stat-row')];
        const names = new Set(rows.map(r => (r.querySelector('.tr-nm b') || {}).textContent || ''));
        return {
          total: rows.length,
          hasJazz: names.has('재즈'),
          hasKda: names.has('K/DA'),
          hasBeach: names.has('비치 팝'),
          sw: document.documentElement.scrollWidth,
        };
      });
      if (trChk.total < 80 || !trChk.hasJazz || !trChk.hasKda || !trChk.hasBeach) {
        fail('시너지 통계(#traits): 단계별 통계 목록 이상 ' + JSON.stringify(trChk));
      }
      if (trChk.sw > 360) fail(`시너지 통계(#traits): 화면보다 넓음 ${trChk.sw}px`);
      // 재즈 행 클릭 -> 시트에 단계별 통계 표(.tst-gt) + 소속 챔피언 + 추천 덱 확인
      await pg.evaluate(() => {
        const r = [...document.querySelectorAll('#tr-rows .tr-stat-row')].find(x => (x.querySelector('.tr-nm b') || {}).textContent === '재즈');
        if (r) r.click();
      });
      await pg.waitForTimeout(350);
      const trSh = await pg.evaluate(() => {
        const sh = document.getElementById('sheet');
        if (!sh || sh.hidden) return null;
        return {
          rows: sh.querySelectorAll('.tst-gt.ust-row').length,
          champs: sh.querySelectorAll('.sh-holder, .sh-items .u').length,
          sw: sh.scrollWidth, cw: sh.clientWidth,
        };
      });
      if (!trSh || trSh.rows < 2 || trSh.champs < 2) fail('시너지 시트(재즈): 단계별 통계·챔피언 누락 ' + JSON.stringify(trSh));
      if (trSh && trSh.sw > trSh.cw + 2) fail(`시너지 시트(재즈): 가로 밀림 ${trSh.sw}>${trSh.cw}`);
      await pg.evaluate(() => { document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click(); });
      await pg.waitForTimeout(200);
      // 시너지별 요약 보기에서 계열 14개 포함 전 분류 노출 확인
      await pg.evaluate(() => { document.querySelector('#tr-view [data-v="group"]')?.click(); });
      await pg.waitForTimeout(250);
      const trGrp = await pg.evaluate(() => ({
        heads: [...document.querySelectorAll('#tr-list .tr-group > h3')].map(h => h.textContent.trim()),
        cards: document.querySelectorAll('#tr-list .tr-gcard').length,
        pills: document.querySelectorAll('#tr-list .tr-pill').length,
      }));
      if (trGrp.heads.length < 3 || trGrp.cards < 40 || trGrp.pills < 60) {
        fail('시너지별 요약(#traits): 계열·직업·고유 요약 누락 ' + JSON.stringify(trGrp));
      }
      await pg.evaluate(() => { document.querySelector('#tr-view [data-v="tier"]')?.click(); });
    }

    if (errs.length) fail('회귀 검사: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();

    // ⑧ 19시즌 본섭 출시(LIVE_SET_ID=TFTSet19, pbe=false) 전환 모의 검증: PBE/18시즌 잔재 없이 자동 전환되는지
    const pgLive = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
    const errsLive = []; pgLive.on('pageerror', e => errsLive.push(String(e)));
    await pgLive.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pgLive.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') {
        const html = fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8')
          .replace(/var LIVE_SET_ID = "TFTSet\d+";/, 'var LIVE_SET_ID = "TFTSet19";');
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + html });
      }
      if (u.pathname === '/meta.json') {
        const m = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
        m.pbe = false; m.patch = '19.1'; m.pbe_build = null;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(m) });
      }
      if (u.pathname === '/power.json') {
        const p19 = JSON.parse(fs.readFileSync(path.join(SITE, 'power_s19.json'), 'utf8'));
        p19.pbe = false;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(p19) });
      }
      if (u.pathname === '/power_top.json') {
        const t19 = JSON.parse(fs.readFileSync(path.join(SITE, 'power_top_s19.json'), 'utf8'));
        t19.pbe = false;
        return r.fulfill({ contentType: 'application/json', body: JSON.stringify(t19) });
      }
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pgLive.goto('https://lolche.local/index.html'); await pgLive.waitForTimeout(2200);
    const liveChk = await pgLive.evaluate(() => {
      const go = (t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); };
      const hmTag = (document.getElementById('hm-dday') || {}).textContent || '';
      go('patch');
      const ptVis = [...document.querySelectorAll('#patch [data-set="19"] *')].filter(e => !e.hidden && e.offsetParent !== null && !e.children.length).map(e => e.textContent).join(' ');
      go('s19');
      const s19Tag = (document.getElementById('s19-dday') || {}).textContent || '';
      const s19Meta = (document.getElementById('s19-meta') || {}).textContent || '';
      go('power');
      const pwTopTxt = (document.querySelector('#pw-src [data-s="top"]') || {}).textContent || '';
      const pwS19Hidden = !!(document.querySelector('#pw-src [data-s="s19"]') || {}).hidden;
      go('rank');
      const rkPbeTxt = (document.querySelector('#rk-regchips [data-reg="pbe1"]') || {}).textContent || '';
      return { hmTag, ptVis, s19Tag, s19Meta, pwTopTxt, pwS19Hidden, rkPbeTxt };
    });
    if (/PBE/.test(liveChk.hmTag)) fail('19시즌 본섭 전환 모의: 홈 배지에 PBE가 남음 (' + liveChk.hmTag + ')');
    if (/12\/2 출시 예정|PBE 테스트 진행 중/.test(liveChk.ptVis)) fail('19시즌 본섭 전환 모의: 패치 노트에 PBE 예정 문구가 남음');
    if (/PBE|출시 예정/.test(liveChk.s19Meta) || liveChk.s19Tag === 'PBE') fail('19시즌 본섭 전환 모의: 도감 헤더에 PBE 문구가 남음 (' + liveChk.s19Tag + ' / ' + liveChk.s19Meta + ')');
    if (liveChk.pwTopTxt !== '19시즌 상위' || !liveChk.pwS19Hidden) fail('19시즌 본섭 전환 모의: 덱파워 탭이 19시즌 본섭으로 안 바뀜 ' + JSON.stringify(liveChk));
    if (liveChk.rkPbeTxt !== 'PBE') fail('19시즌 본섭 전환 모의: 전적 검색 PBE 칩에 19시즌 문구가 남음 (' + liveChk.rkPbeTxt + ')');
    if (errsLive.length) fail('19시즌 본섭 전환 모의: 페이지 오류 ' + errsLive.slice(0, 2).join(' ; '));
    await pgLive.close();
  });
  // v3.8.0 실전 도구·통계·편의 기능 종합 점검 (fast에서도 항상 동작, 360px 모바일 기준 가로 밀림·텍스트 꺾임까지 검증)
  task(['s19', 'augments', 'numbers', 'meta', 'parts', 'home'], async () => {
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(2200);
    const go = (t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); }, t);
    const wrapChk = (label) => pg.evaluate(new Function('return (' + WRAP_FN + ')()')).then(w => { if (w && w.length) fail(`v3.8.0 ${label}: 짧은 글 꺾임 ${[...new Set(w)].slice(0, 4).join(', ')}`); });

    // 1) 19시즌 보상·조우자·프리즘·유틸
    await go('s19'); await pg.waitForTimeout(700);
    await pg.evaluate(() => document.querySelector('#s19-view [data-v=guide]').click()); await pg.waitForTimeout(450);
    const gCash = await pg.evaluate(() => ({ n: document.querySelectorAll('#s19-out .s19-gcard').length, rows: document.querySelectorAll('#s19-out .s19-crow').length, sw: document.documentElement.scrollWidth }));
    if (gCash.n < 4 || gCash.rows < 25) fail(`v3.8.0 보상표: 카드(${gCash.n}) 또는 행(${gCash.rows}) 부족`);
    if (gCash.sw > 360) fail(`v3.8.0 보상표: 가로 밀림 ${gCash.sw}px`);
    await wrapChk('보상표');
    await pg.evaluate(() => [...document.querySelectorAll('#s19-tools .s19-chips button')].find(b => /조우자/.test(b.textContent)).click()); await pg.waitForTimeout(350);
    const gEnc = await pg.evaluate(() => ({ n: document.querySelectorAll('#s19-out .s19-erow').length, sw: document.documentElement.scrollWidth }));
    if (gEnc.n !== 25) fail(`v3.8.0 조우자: 25종이어야 하는데 ${gEnc.n}종`);
    if (gEnc.sw > 360) fail(`v3.8.0 조우자: 가로 밀림 ${gEnc.sw}px`);
    await wrapChk('조우자');
    await pg.evaluate(() => [...document.querySelectorAll('#s19-tools .s19-chips button')].find(b => /유틸/.test(b.textContent)).click()); await pg.waitForTimeout(350);
    const gUtil = await pg.evaluate(() => ({ n: document.querySelectorAll('#s19-out .s19-gcard').length, u: document.querySelectorAll('#s19-out .s19-urow').length, sw: document.documentElement.scrollWidth }));
    if (gUtil.n < 4 || gUtil.u < 5) fail(`v3.8.0 프리즘·유틸: 카드(${gUtil.n}) 또는 유틸(${gUtil.u}) 부족`);
    if (gUtil.sw > 360) fail(`v3.8.0 프리즘·유틸: 가로 밀림 ${gUtil.sw}px`);

    // 2) 증강 3택 비교기
    await go('augments'); await pg.waitForTimeout(600);
    await pg.evaluate(() => { const bs = document.querySelectorAll('#ag-list .ag-add'); if (bs[0]) bs[0].click(); if (bs[1]) bs[1].click(); }); await pg.waitForTimeout(350);
    await pg.evaluate(() => document.querySelector('#ag-cmp-st [data-s="2-1"]').click()); await pg.waitForTimeout(250);
    const agc = await pg.evaluate(() => ({ cards: document.querySelectorAll('#ag-cmp-out .ag-cmp-card').length, tiers: document.querySelectorAll('#ag-cmp-out .ag-cmp-t').length, sw: document.documentElement.scrollWidth }));
    if (agc.cards !== 2 || agc.tiers !== 10) fail(`v3.8.0 증강 3택 비교: 카드(${agc.cards})·티어칸(${agc.tiers}) 비정상`);
    if (agc.sw > 360) fail(`v3.8.0 증강 3택 비교: 가로 밀림 ${agc.sw}px`);
    await wrapChk('증강 비교');
    await pg.evaluate(() => document.getElementById('ag-cmp-clr').click()); await pg.waitForTimeout(200);

    // 3) 리롤 확률·기대 골드 계산기
    await go('numbers'); await pg.waitForTimeout(500);
    await pg.evaluate(() => {
      [...document.querySelectorAll('#rr-calc .rr-row')[0].querySelectorAll('button')].find(b => b.textContent === '9렙').click();
      [...document.querySelectorAll('#rr-calc .rr-row')[1].querySelectorAll('button')].find(b => b.textContent === '7코').click();
    }); await pg.waitForTimeout(250);
    const rr = await pg.evaluate(() => ({ hd: (document.querySelector('#rr-calc .rr-head small') || {}).textContent || '', kpis: [...document.querySelectorAll('#rr-calc .rr-k b')].map(e => e.textContent), sw: document.documentElement.scrollWidth }));
    if (!/9렙 · 7코 15%/.test(rr.hd) || rr.kpis.length < 3 || rr.kpis.some(v => !/%/.test(v))) fail('v3.8.0 리롤 계산기: 9렙 7코 계산 오류 ' + JSON.stringify(rr));
    if (rr.sw > 360) fail(`v3.8.0 리롤 계산기: 가로 밀림 ${rr.sw}px`);
    await wrapChk('리롤 계산기');

    // 4) 메타 덱 7일 트렌드 + 즐겨찾기 ★ + 나만의 메모
    await go('meta'); await pg.waitForTimeout(600);
    const trCnt = await pg.evaluate(() => document.querySelectorAll('#mt-rows .dk-trd').length);
    // 패치 막바지엔 0.12등 넘게 움직인 덱이 5개보다 적을 수 있어(2026-12-28 4개) 데이터의 개수와 맞춘다
    const trWant = Math.min(5, JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).decks.filter(d => d.trd != null && Math.abs(d.trd) >= 0.12).length);
    if (trCnt < trWant) soft(`v3.8.0 7일 트렌드: 덱 목록 추세 배지 ${trCnt}개 (${trWant}개 이상이어야)`);  // 새 시즌 첫 주는 7일 기록이 없음
    await pg.evaluate(() => document.querySelector('#mt-rows .mt-row').click()); await pg.waitForTimeout(500);
    const dtl = await pg.evaluate(() => {
      const svg = document.querySelector('#mt-detail .dk-trsvg');
      const fb = document.querySelector('#mt-detail .dk-fav-btn');
      const mi = document.querySelector('#mt-detail .dk-memo-inp');
      if (fb && !fb.classList.contains('on')) fb.click();
      if (mi) { mi.value = '8렙 리롤 테스트'; mi.dispatchEvent(new Event('blur')); }
      return { hasSvg: !!svg, favOn: !!(fb && fb.classList.contains('on')), detVis: !document.getElementById('mt-detail').hidden, sw: document.documentElement.scrollWidth };
    });
    if (!dtl.hasSvg) soft('v3.8.0 7일 트렌드: 덱 상세에 추세 SVG 그래프가 없음');
    if (!dtl.favOn) fail('v3.8.0 즐겨찾기: 덱 상세 ★ 토글이 작동하지 않음');
    if (!dtl.detVis) fail('v3.10.1 회귀: 모바일 덱 상세에서 ★ 즐겨찾기 클릭 후 상세 화면이 사라짐');
    if (dtl.sw > 360) fail(`v3.8.0 덱 상세(트렌드·메모): 가로 밀림 ${dtl.sw}px`);
    await pg.evaluate(() => document.querySelector('#mt-detail .back').click()); await pg.waitForTimeout(300);
    await pg.evaluate(() => document.querySelector('#mt-filter [data-f=fav]').click()); await pg.waitForTimeout(300);
    const favRows = await pg.evaluate(() => document.querySelectorAll('#mt-rows .mt-row').length);
    if (favRows < 1) fail('v3.8.0 즐겨찾기: ★ 즐겨찾기 필터에서 저장한 덱이 안 보임');
    await go('home'); await pg.waitForTimeout(400);
    const hmFav = await pg.evaluate(() => ({ vis: !document.getElementById('hm-fav-wrap').hidden, n: document.querySelectorAll('#hm-fav .mt-row').length, memo: (document.querySelector('#hm-fav .hm-fav-memo') || {}).textContent || '' }));
    if (!hmFav.vis || hmFav.n < 1 || hmFav.memo !== '8렙 리롤 테스트') fail('v3.8.0 홈 즐겨찾기: 저장한 덱 또는 메모가 홈에 안 보임 ' + JSON.stringify(hmFav));
    // 테스트 후 즐겨찾기·메모 정리
    await go('meta'); await pg.waitForTimeout(300);
    await pg.evaluate(() => { document.querySelector('#mt-rows .mt-row').click(); }); await pg.waitForTimeout(300);
    await pg.evaluate(() => {
      const fb = document.querySelector('#mt-detail .dk-fav-btn'); if (fb && fb.classList.contains('on')) fb.click();
      const mi = document.querySelector('#mt-detail .dk-memo-inp'); if (mi) { mi.value = ''; mi.dispatchEvent(new Event('blur')); }
      document.querySelector('#mt-detail .back').click();
      document.querySelector('#mt-filter [data-f=all]').click();
    });

    // 5) 재료 + 기물 + 상징 통합 추천 & 최적 완성템 분배 시뮬레이터
    await go('parts'); await pg.waitForTimeout(500);
    await pg.evaluate(() => { const c = document.querySelector('#pt-tray .pt-clear'); if (c) c.click(); });
    for (const n of ['대검', '지팡이', '여눈', '장갑']) await pg.evaluate((n) => [...document.querySelectorAll('.pt-p')].find(x => x.textContent.startsWith(n)).click(), n);
    await pg.waitForTimeout(350);
    const sim1 = await pg.evaluate(() => ({ rows: document.querySelectorAll('#pt-out .pt-sim-row').length, chips: document.querySelectorAll('#pt-out .pt-sim-ch button').length, sw: document.documentElement.scrollWidth }));
    if (sim1.rows < 2 || sim1.chips < 2) fail(`v3.8.0 아이템 분배 시뮬레이터: 조합(${sim1.rows}) 또는 챔피언 칩(${sim1.chips}) 부족`);
    if (sim1.sw > 360) fail(`v3.8.0 재료·시뮬레이터: 가로 밀림 ${sim1.sw}px`);
    await pg.evaluate(() => { const bs = document.querySelectorAll('#pt-out .pt-sim-ch button'); if (bs[1]) bs[1].click(); }); await pg.waitForTimeout(250);
    const sim2 = await pg.evaluate(() => document.querySelectorAll('#pt-out .pt-sim-row').length);
    if (sim2 < 2) fail('v3.8.0 아이템 분배 시뮬레이터: 챔피언 기준 전환 후 조합이 사라짐');
    // 기물 함께 넣기 테스트
    await pg.evaluate(() => { const i = document.getElementById('pt-uq'); i.value = '애니'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await pg.waitForTimeout(200);
    await pg.evaluate(() => { const b = document.querySelector('#pt-usug .pt-sug-b'); if (b) b.click(); }); await pg.waitForTimeout(300);
    const uAdd = await pg.evaluate(() => ({ chips: document.querySelectorAll('#pt-uchips .pt-uchip').length, decks: document.querySelectorAll('#pt-out .mt-row').length, sw: document.documentElement.scrollWidth }));
    if (uAdd.chips < 1 || uAdd.decks < 1) fail('v3.8.0 보유 기물 통합 추천: 기물 칩 또는 추천 덱 없음 ' + JSON.stringify(uAdd));
    if (uAdd.sw > 360) fail(`v3.8.0 보유 기물 통합 추천: 가로 밀림 ${uAdd.sw}px`);
    await wrapChk('재료·시뮬레이터');
    await pg.evaluate(() => document.querySelector('#pt-tray .pt-clear').click());

    if (errs.length) fail('v3.8.0 종합 점검: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();
  });
  // v3.10.1 회귀 검사: 이전 세션 saved.id + 비동기(db/s19/guides) 지연 도착 시 덱 탭 빈 화면 방지
  task(['meta', 'home'], async () => {
    const firstId = String((JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).decks || [])[0]?.id || '');
    if (!firstId) return;
    for (const startTab of ['home', 'meta']) {
      const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
      const errs = []; pg.on('pageerror', e => errs.push(String(e)));
      await pg.addInitScript(({ firstId, startTab }) => {
        window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} };
        try {
          localStorage.setItem('tft-guide-tab', startTab);
          localStorage.setItem('tft-guide-decktab', 'meta');
          localStorage.setItem('tft-guide-meta', JSON.stringify({ id: firstId, f: 'all', b: 'emer', o: 'avg' }));
        } catch (e) {}
      }, { firstId, startTab });
      await pg.route('https://lolche.local/**', async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        if (['/db.json', '/s19.json', '/guides.json'].includes(u.pathname)) await new Promise(res => setTimeout(res, 250));
        const f = path.join(SITE, decodeURIComponent(u.pathname));
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
      });
      await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1400);
      if (startTab === 'home') {
        await pg.evaluate(() => document.querySelector('.bnav a[data-nav="decks"]').click()); await pg.waitForTimeout(400);
        const st = await pg.evaluate(() => ({
          secVis: !document.getElementById('meta').hidden,
          listVis: !document.getElementById('mt-list-view').hidden,
          detVis: !document.getElementById('mt-detail').hidden,
          rows: document.querySelectorAll('#mt-rows .mt-row').length,
        }));
        if (!st.secVis || !st.listVis || st.rows < 15) fail(`v3.10.1 회귀(홈→덱탭): 덱 목록이 안 보임 ${JSON.stringify(st)}`);
      } else {
        const st = await pg.evaluate(() => ({
          secVis: !document.getElementById('meta').hidden,
          listVis: !document.getElementById('mt-list-view').hidden,
          detVis: !document.getElementById('mt-detail').hidden,
          detTxt: (document.getElementById('mt-detail').textContent || '').trim().length,
        }));
        if (!st.secVis || (!st.listVis && !st.detVis) || (st.detVis && st.detTxt < 40)) fail(`v3.10.1 회귀(덱탭 직행+지연 로딩): 빈 화면 발생 ${JSON.stringify(st)}`);
        if (st.detVis) {
          await pg.evaluate(() => document.querySelector('#mt-detail .back')?.click()); await pg.waitForTimeout(300);
          const bk = await pg.evaluate(() => ({ listVis: !document.getElementById('mt-list-view').hidden, rows: document.querySelectorAll('#mt-rows .mt-row').length }));
          if (!bk.listVis || bk.rows < 15) fail(`v3.10.1 회귀(덱 상세→목록): 목록 복귀 실패 ${JSON.stringify(bk)}`);
        }
      }
      if (errs.length) fail(`v3.10.1 회귀(${startTab}): 페이지 오류 ` + errs.slice(0, 2).join(' ; '));
      await pg.close();
    }
  });
  // v3.10.2 회귀 검사: 리롤 덱 3성 목표(meta.json·guides.json·#meta/#tfa 상세 3성 목표 카드·배치판 금색 별·캐리 템 성급)
  task(['meta', 'tfa'], async () => {
    const M = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8'));
    const G = JSON.parse(fs.readFileSync(path.join(SITE, 'guides.json'), 'utf8'));
    const rrDecks = (M.decks || []).filter(d => /5|6|7|roll/i.test(d.style || ''));
    const missRr = rrDecks.filter(d => !(d.board || []).some(b => (b.s || 0) >= 3) || !(d.stars || []).length);
    if (missRr.length) fail('v3.10.2 meta.json: 3성 목표 빠진 리롤 덱 ' + missRr.slice(0, 4).map(d => d.name).join(', '));
    const gStarKey = (G.decks || []).some(g => (g.board || []).some(b => b.star != null && b.s == null));
    if (gStarKey) fail('v3.10.2 guides.json: 보드에 "s" 대신 "star" 키가 남아 있음');
    const gHas3 = (G.decks || []).filter(g => (g.board || []).some(b => (b.s || 0) >= 3)).length;
    if (gHas3 < 5) fail(`v3.10.2 guides.json: 3성 목표가 있는 가이드 덱이 너무 적음 (${gHas3}개)`);

    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1600);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#meta'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => document.querySelector('#mt-filter [data-f="reroll"]')?.click()); await pg.waitForTimeout(350);
    const rrList = await pg.evaluate(() => {
      const rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')];
      const withStar = rows.filter(r => r.querySelector('.dk-st, .tfa-u3 b')).length;
      const gRowIdx = rows.findIndex(r => r.querySelector('.gd-badge'));
      return { total: rows.length, withStar, gRowIdx };
    });
    if (rrList.total < 5 || rrList.withStar < rrList.total) fail(`v3.10.2 리롤 목록: 별 표시 누락 (${rrList.withStar}/${rrList.total})`);
    // 가이드가 붙은 리롤 덱 상세에서도 3성 목표 카드·배치판 금색 별·캐리 성급이 모두 보여야 함
    await pg.evaluate((i) => document.querySelectorAll('#mt-rows .mt-row.dk')[i >= 0 ? i : 0]?.click(), rrList.gRowIdx); await pg.waitForTimeout(450);
    const rrDet = await pg.evaluate(() => ({
      starsBox: !!document.querySelector('#mt-detail .dk-stars'),
      chips: document.querySelectorAll('#mt-detail .dk-stchip').length,
      hexS3: document.querySelectorAll('#mt-detail .hxwrap .st.s3').length,
      carryStar: document.querySelectorAll('#mt-detail .mt-build .tfa-star, #mt-detail .mt-build .mt-s2').length,
      sw: document.documentElement.scrollWidth,
    }));
    if (!rrDet.starsBox || rrDet.chips < 1 || rrDet.hexS3 < 1 || rrDet.carryStar < 1) fail('v3.10.2 리롤 덱 상세(가이드 포함): 3성 목표/배치판 별/캐리 성급 누락 ' + JSON.stringify(rrDet));
    if (rrDet.sw > 360) fail(`v3.10.2 리롤 덱 상세: 가로 밀림 ${rrDet.sw}px`);
    const wrapRr = await pg.evaluate(new Function('return (' + WRAP_FN + ')()'));
    if (wrapRr && wrapRr.length) fail('v3.10.2 리롤 덱 상세: 짧은 글 꺾임 ' + [...new Set(wrapRr)].slice(0, 4).join(', '));
    // 3성 목표 칩 클릭 -> 챔피언 시트 열림
    await pg.evaluate(() => document.querySelector('#mt-detail .dk-stchip')?.click()); await pg.waitForTimeout(300);
    if (await pg.evaluate(() => document.getElementById('sheet').hidden)) fail('v3.10.2 리롤 3성 목표 칩 클릭 시 챔피언 시트가 안 열림');
    await pg.evaluate(() => document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click()); await pg.waitForTimeout(200);
    // TFA 리롤 덱 상세에도 3성 목표 카드 확인
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#tfa'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(500);
    await pg.evaluate(() => [...document.querySelectorAll('#tfa-tools .mt-chips button')].find(b => b.textContent.trim() === '리롤')?.click()); await pg.waitForTimeout(300);
    await pg.evaluate(() => document.querySelector('#tfa-out .mt-row')?.click()); await pg.waitForTimeout(450);
    const tfaRr = await pg.evaluate(() => ({
      starsBox: !!document.querySelector('#tfa-detail .dk-stars'),
      chips: document.querySelectorAll('#tfa-detail .dk-stchip').length,
      sw: document.documentElement.scrollWidth,
    }));
    if (!tfaRr.starsBox || tfaRr.chips < 1) fail('v3.10.2 아카데미 리롤 덱 상세: 3성 목표 카드 누락 ' + JSON.stringify(tfaRr));
    if (tfaRr.sw > 360) fail(`v3.10.2 아카데미 리롤 덱 상세: 가로 밀림 ${tfaRr.sw}px`);
    if (errs.length) fail('v3.10.2 회귀 검사: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();
  });
  // v3.11.0 덱파워 전면 재검토(세트별 사전지식 격리·7코/4성 단조성·퀘스트 프리즘·5코3성 경계·최신 가중 학습) 회귀 검사
  task(['power', 'rank'], async () => {
    const isPbe = !!JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).pbe;
    const checkModel = (fname, expectPbe) => {
      const p = path.join(SITE, fname);
      if (!fs.existsSync(p)) return null;
      const M = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (M.off) return M;
      if (M.model !== 'plackett-luce-weighted') fail(`v3.11.0 ${fname}: model=${M.model} (가중 Plackett-Luce 아님)`);
      if (!M.score_recent || M.score_recent.spearman == null) fail(`v3.11.0 ${fname}: 최신 20% 전향 검증(score_recent) 누락`);
      if (expectPbe && M.pbe !== true) fail(`v3.11.0 ${fname}: pbe=${M.pbe} (true여야 함)`);
      if (M.f5 != null && (M.f5 < 220 || M.f5 > 280)) fail(`v3.11.0 ${fname}: f5=${M.f5} (220~280 범위 이탈)`);
      const W = M.w || {};
      const zeroW = Object.keys(W).filter(k => /^(c|kc):0:/.test(k));
      if (zeroW.length) fail(`v3.11.0 ${fname}: 0코스트 소환물 코스트 가중치 잔존 (${zeroW.join(', ')})`);
      for (const pre of ['c', 'kc']) {
        for (const c of [1, 2, 3, 4, 5, 7]) {
          for (const st of [2, 3, 4]) {
            const lo = W[`${pre}:${c}:${st - 1}`], hi = W[`${pre}:${c}:${st}`];
            if (lo != null && hi != null && hi > lo + 1e-4) fail(`v3.11.0 ${fname}: 성급 역전 ${pre}:${c}:${st}(${hi}) > ${pre}:${c}:${st - 1}(${lo})`);
          }
        }
        for (const [loC, hiC] of [[4, 5], [5, 7]]) {
          const lo = W[`${pre}:${loC}:3`], hi = W[`${pre}:${hiC}:3`];
          if (lo != null && hi != null && hi > lo + 1e-4) fail(`v3.11.0 ${fname}: 고코 3성 역전 ${pre}:${hiC}:3(${hi}) > ${pre}:${loC}:3(${lo})`);
        }
      }
      const adj = M.adj || {};
      for (const ak of ['a4:1', 'a4:2', 'ap']) {
        if ((adj[ak] || []).some(pt => pt[1] < -1e-6)) fail(`v3.11.0 ${fname}: 압도 보정 ${ak}에 음수 페널티 존재`);
      }
      if (String(M.set) === '18') {
        const badTa = Object.keys(M.ta || {}).filter(k => /19/.test(k));
        const badCh = Object.keys(M.chroma || {}).filter(k => /19/.test(k));
        if (badTa.length || badCh.length) fail(`v3.11.0 ${fname}: 18시즌 모델에 19시즌 사전 지식 혼입 (ta=${badTa.slice(0, 3)}, chroma=${badCh.slice(0, 3)})`);
        if (Object.keys(M.ta || {}).length < 50 || Object.keys(M.sk || {}).length < 50) fail(`v3.11.0 ${fname}: 18시즌 사전 지식 비어 있음`);
      }
      if (String(M.set) === '19') {
        for (const [ck, cv] of Object.entries(M.chroma || {})) {
          if (!Array.isArray(cv) || cv.length < 2 || cv[0] < 1) fail(`v3.11.0 ${fname}: 19시즌 프리즘 chroma[${ck}]에 tier_current 조건 누락 (${JSON.stringify(cv)})`);
        }
      }
      return M;
    };
    checkModel('power.json', false);
    const p19 = isPbe ? checkModel('power_s19.json', true) : null;
    if (p19 && !p19.off) {
      const top19 = JSON.parse(fs.readFileSync(path.join(SITE, 'power_top_s19.json'), 'utf8'));
      const rows19 = (top19.top && top19.top.all) || [];
      if (rows19.length < 10) fail(`v3.11.0 power_top_s19.json: 상위 보드 ${rows19.length}개뿐`);
      // K/DA 21★면 K/DA 전원이 4성이 된다(set19.md). 4성 5명 이상인 실제 1등 보드는 450을 넘을 수 있어(2026-12-01 454·444) 520까지 허용
      const asc = r => (r.u || []).filter(u => u[1] >= 4).length >= 5;
      const over19 = rows19.filter(r => r.pw > (asc(r) ? 600 : 450));  // 2026-12-03 본섭: 9명 전원 4성 K/DA 1등 보드 524
      if (over19.length) fail(`v3.11.0 power_top_s19.json: 덱파워 폭주 보드 존재 (${over19.map(r => r.pw + (asc(r) ? '·4성' : '')).join(', ')})`);
    }
    const top18 = JSON.parse(fs.readFileSync(path.join(SITE, 'power_top.json'), 'utf8'));
    const all18 = (top18.top && top18.top.all) || [];
    { const asc4 = r => (r.u || []).filter(u => u[1] >= 4).length >= 5;  // K/DA 21★ 승천(전원 4성) 실제 1등 보드는 600까지
      // 2026-12-15: K/DA 15·10렙·14명 전원 3성(5코 3성 4명, 남은 골드 1350) 실제 1등 보드 702 (롤체지지 8504361002 확인).
      // 3성 이상 10명 넘는 '전부 3성' 보드는 모델 폭주가 아니라 실제 극단 보드라 800까지 허용
      const full3 = r => (r.u || []).filter(u => u[1] >= 3).length >= 10;
      const over = all18.filter(r => r.pw > (full3(r) ? 800 : asc4(r) ? 600 : 450));
      if (over.length) fail(`v3.11.0 power_top.json: 덱파워 폭주 보드 존재 (${over.slice(0, 5).map(r => r.pw + (asc4(r) ? '·4성' : '')).join(', ')})`); }

    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1600);
    await pg.evaluate(() => { const a = document.createElement('a'); a.href = '#power'; document.body.appendChild(a); a.click(); a.remove(); }); await pg.waitForTimeout(800);
    const liveUi = await pg.evaluate(() => ({
      cap: (document.querySelector('#pw-chart .pwd-cap') || {}).textContent || '',
      note: (document.getElementById('pw-note') || {}).textContent || '',
      cards: document.querySelectorAll('#pw-list .pwc').length,
      sw: document.documentElement.scrollWidth,
    }));
    if (!/\(\d+\.\d+/.test(liveUi.cap) || !/패치/.test(liveUi.note)) soft('v3.11.0 덱파워 본섭 UI: 패치 표시 누락 ' + JSON.stringify(liveUi));
    if (liveUi.sw > 360) fail(`v3.11.0 덱파워 본섭 UI: 가로 밀림 ${liveUi.sw}px`);
    // 덱파워 항목별 펼치기
    await pg.evaluate(() => document.querySelector('#pw-list .pwc .pw-p')?.click()); await pg.waitForTimeout(250);
    if (!await pg.evaluate(() => !!document.querySelector('#pw-list .pw-bd .pw-pt'))) fail('v3.11.0 덱파워 항목별 점수(.pw-bd)가 안 열림');
    if (isPbe) {
      await pg.evaluate(() => document.querySelector('#pw-src [data-s="s19"]')?.click()); await pg.waitForTimeout(600);
      const pbeUi = await pg.evaluate(() => ({
        cap: (document.querySelector('#pw-chart .pwd-cap') || {}).textContent || '',
        note: (document.getElementById('pw-note') || {}).textContent || '',
        cards: document.querySelectorAll('#pw-list .pwc').length,
        sw: document.documentElement.scrollWidth,
      }));
      if (!/PBE/.test(pbeUi.cap) || !/PBE/.test(pbeUi.note) || pbeUi.cards < 5) fail('v3.11.0 덱파워 PBE UI: PBE 표기/카드 누락 ' + JSON.stringify(pbeUi));
      if (pbeUi.sw > 360) fail(`v3.11.0 덱파워 PBE UI: 가로 밀림 ${pbeUi.sw}px`);
    }
    if (errs.length) fail('v3.11.0 회귀 검사: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();
  });
  // v3.12.0 추천 덱 일반 완성 덱파워·현실 고점 (4~7코 3성·찬템·유물·상징·프리즘 제외) 회귀 검사
  task(['meta', 'tfa', 'power'], async () => {
    const dpPath = path.join(SITE, 'deck_power.json');
    if (!fs.existsSync(dpPath)) { fail('v3.12.0 deck_power.json 없음'); return; }
    const DP = JSON.parse(fs.readFileSync(dpPath, 'utf8'));
    if (DP.off) return;
    const db = JSON.parse(fs.readFileSync(path.join(SITE, 'db.json'), 'utf8'));
    const ukCost = {};
    Object.entries(db.units || {}).forEach(([n, u]) => { if (u) ukCost[u.name || n] = u.cost; });
    const nMeta = Object.keys(DP.meta || {}).length, nTfa = Object.keys(DP.tfa || {}).length;
    { const nDeck = ((JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).decks) || []).length;  // 패치 직후엔 MetaTFT 덱 자체가 20개쯤일 수 있다 (2026-12-04 19.1b)
      if (nMeta < Math.min(30, Math.ceil(nDeck * 0.8))) fail(`v3.12.0 deck_power.json: 메타 덱 ${nMeta}개뿐 (덱 탭 ${nDeck}개)`); }
    if (nTfa < 20) fail(`v3.12.0 deck_power.json: 아카데미 덱 ${nTfa}개뿐`);
    const BAD_IT = /찬란한|유물|상징|왕관|광휘/;
    for (const kind of ['meta', 'tfa']) {
      for (const [k, v] of Object.entries(DP[kind] || {})) {
        const s = v.std || {}, c = v.cap;
        if (!(s.pw >= 60 && s.pw < 220)) fail(`v3.12.0 ${kind}/${k}: 일반 완성 ${s.pw} 범위 이탈`);
        if (c && !(c.pw >= s.pw && c.pw < 220)) fail(`v3.12.0 ${kind}/${k}: 현실 고점 ${c.pw} < 일반 완성 ${s.pw} 또는 폭주`);
        const hi3 = (s.stars3 || []).filter(n => (ukCost[n] || 0) >= 4);
        if (hi3.length) fail(`v3.12.0 ${kind}/${k}: 4코 이상 3성 포함 ${hi3.join(',')}`);
        const badIt = (s.holders || []).flatMap(h => h[2] || []).filter(n => BAD_IT.test(n));
        if (badIt.length) fail(`v3.12.0 ${kind}/${k}: 일반 조합템이 아닌 템 ${badIt.slice(0, 3).join(',')}`);
        if (s.ni !== 11 || (c && c.ni !== 12)) fail(`v3.12.0 ${kind}/${k}: 템 수 기준 이탈 (std ${s.ni}, cap ${c && c.ni})`);
      }
    }
    const route = async (pg) => pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    const go = (pg, t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); window.scrollTo(0, 0); }, t);
    const wrapOf = (pg) => pg.evaluate(new Function('return (' + WRAP_FN + ')()'));

    // 모바일 360px
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy() {}, hidePanel() {} }; });
    await route(pg);
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1800);
    await go(pg, 'meta'); await pg.waitForTimeout(600);
    const chipN = await pg.evaluate(() => document.querySelectorAll('#mt-rows .mt-row.dk .dk-pwchip').length);
    if (chipN < 5) fail(`v3.12.0 메타 목록: 완성 덱파워 칩 ${chipN}개뿐`);
    { const want = Object.values(DP.meta || {}).filter(v => v.emp && v.emp.g != null).length;
      const chips = await pg.evaluate(() => [...document.querySelectorAll('#mt-rows .mt-row.dk .dk-pwchip')].map(x => {
        const match = x.title.match(/^순방 판 덱파워 (\d+) /);
        return match && x.textContent.trim() === '덱파워 ' + match[1] ? x.textContent.trim() : '';
      }));
      if (want >= 5 && chips.filter(Boolean).length < 5) fail(`덱 목록: 대표 덱파워가 순방 판 기준이 아님 (${chips.slice(0, 4).join(', ')})`); }
    const hasOpt = await pg.evaluate(() => { const s = document.getElementById('mt-sort'); if (!s || ![...s.options].some(o => o.value === 'pw')) return false; s.value = 'pw'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; });
    if (!hasOpt) fail('v3.12.0 메타 정렬: 완성 덱파워순 옵션 없음');
    await pg.waitForTimeout(400);
    const srt = await pg.evaluate(() => ({
      rows: [...document.querySelectorAll('#mt-rows .mt-row.dk')].map(r => ({
        pw: +(r.querySelector('.dk-pwkpi') || {}).textContent || 0,
        lbl: ((r.querySelector('.dk-top4') || {}).textContent || '').trim(),
      })).filter(x => x.pw > 0),
      sw: document.documentElement.scrollWidth,
    }));
    if (srt.rows.length < 5) fail(`v3.12.0 덱파워순: 숫자 표시 ${srt.rows.length}개뿐`);
    if (srt.rows.some(r => r.lbl === '고점')) fail('v3.14.3 덱파워순: +1렙 고점(cap) 덱이 순방 판에 섞여 있음');
    const seenStd = srt.rows.findIndex(r => r.lbl !== '순방 판');
    if (seenStd >= 0 && srt.rows.slice(seenStd).some(r => r.lbl === '순방 판')) fail('v3.14.3 덱파워순: 순방 판과 완성 기준이 뒤섞여 있음');
    const gRows = seenStd < 0 ? srt.rows : srt.rows.slice(0, seenStd);
    const sRows = seenStd < 0 ? [] : srt.rows.slice(seenStd);
    if (gRows.some((r, i) => i && r.pw > gRows[i - 1].pw)) fail('v3.14.3 덱파워순(순방 판): 내림차순 아님 ' + gRows.slice(0, 8).map(r => r.pw).join(','));
    if (sRows.some((r, i) => i && r.pw > sRows[i - 1].pw)) fail('v3.14.3 덱파워순(완성): 내림차순 아님 ' + sRows.slice(0, 8).map(r => r.pw).join(','));
    if (srt.sw > 360) fail(`v3.12.0 완성 덱파워순: 가로 밀림 ${srt.sw}px`);
    { const w = await wrapOf(pg); if (w && w.length) fail('v3.12.0 메타 목록: 짧은 글 꺾임 ' + [...new Set(w)].slice(0, 4).join(', ')); }
    await pg.evaluate(() => document.querySelector('#mt-rows .mt-row.dk')?.click()); await pg.waitForTimeout(500);
    // 상세 덱파워는 한 줄에 숫자 두 개 (2026-12-02 사용자: "화면 차지를 너무 많이 해, 2개 정도로 작게")
    const md = await pg.evaluate(() => { const bx = document.querySelector('#mt-detail .dk-pwbox'); return { box: !!bx, h: bx ? Math.round(bx.getBoundingClientRect().height) : 0, k: [...document.querySelectorAll('#mt-detail .dk-pwbox .dk-pwv')].map(x => x.dataset.k), sw: document.documentElement.scrollWidth }; });
    if (!md.box || !md.k.length || md.k.length > 2) fail('v3.12.0 메타 덱 상세: 덱파워 한 줄(숫자 1~2개)이 아님 ' + JSON.stringify(md));
    if (md.h > 60) fail(`덱 상세: 덱파워 칸이 너무 큼 (${md.h}px, 접힌 상태 한 줄이어야)`);
    // 대표 덱파워 = 순방 판 (2026-11-29 사용자: "좀 잘 풀린 판 기준으로 다시 표기"): 실제 순방 판이 있는 덱은 상세 첫 칸이 '순방 판'
    { const firstId = await pg.evaluate(() => (document.querySelector('#mt-rows .mt-row.dk') || {}).dataset?.id);
      const fv = (DP.meta || {})[firstId]; if (fv && fv.emp && fv.emp.g != null && md.k[0] !== 'g') fail('덱 상세: 순방 판이 첫 숫자가 아님 ' + JSON.stringify(md.k)); }
    await pg.evaluate(() => document.querySelector('#mt-detail .dk-pwdet > summary')?.click()); await pg.waitForTimeout(250);
    const mdd = await pg.evaluate(() => ({ pt: document.querySelectorAll('#mt-detail .dk-pwdet[open] .pw-bd .pw-pt').length, h: document.querySelectorAll('#mt-detail .dk-pwdet[open] .dk-pwh').length, sw: document.documentElement.scrollWidth }));
    if (mdd.pt < 3 || mdd.h < 3) fail('v3.12.0 메타 덱 상세: 기준 보드·항목별 점수가 안 열림 ' + JSON.stringify(mdd));
    if (Math.max(md.sw, mdd.sw) > 360) fail(`v3.12.0 메타 덱 상세: 가로 밀림 ${Math.max(md.sw, mdd.sw)}px`);
    { const w = await wrapOf(pg); if (w && w.length) fail('v3.12.0 메타 덱 상세: 짧은 글 꺾임 ' + [...new Set(w)].slice(0, 4).join(', ')); }
    // 기준 보드 챔피언 누르면 챔피언 시트
    await pg.evaluate(() => document.querySelector('#mt-detail .dk-pwh-u')?.click()); await pg.waitForTimeout(300);
    if (await pg.evaluate(() => document.getElementById('sheet').hidden)) fail('v3.12.0 기준 보드 챔피언 클릭 시 시트가 안 열림');
    await pg.evaluate(() => document.querySelector('#sheet .sh-btn[aria-label="닫기"]')?.click()); await pg.waitForTimeout(200);
    await pg.evaluate(() => { const s = document.getElementById('mt-sort'); if (s) { s.value = s.options[0].value; s.dispatchEvent(new Event('change', { bubbles: true })); } });
    // 아카데미
    await go(pg, 'tfa'); await pg.waitForTimeout(600);
    const tChip = await pg.evaluate(() => document.querySelectorAll('#tfa-out .mt-row .dk-pwchip').length);
    if (tChip < 5) fail(`v3.12.0 아카데미 목록: 완성 덱파워 칩 ${tChip}개뿐`);
    await pg.evaluate(() => document.querySelector('#tfa-out .mt-row')?.click()); await pg.waitForTimeout(500);
    const td = await pg.evaluate(() => ({ box: !!document.querySelector('#tfa-detail .dk-pwbox'), cards: document.querySelectorAll('#tfa-detail .dk-pwbox .dk-pwv').length, sw: document.documentElement.scrollWidth }));
    if (!td.box || td.cards < 1 || td.cards > 2) fail('v3.12.0 아카데미 덱 상세: 덱파워 한 줄 누락 ' + JSON.stringify(td));
    if (td.sw > 360) fail(`v3.12.0 아카데미 덱 상세: 가로 밀림 ${td.sw}px`);
    { const w = await wrapOf(pg); if (w && w.length) fail('v3.12.0 아카데미 덱 상세: 짧은 글 꺾임 ' + [...new Set(w)].slice(0, 4).join(', ')); }
    if (errs.length) fail('v3.12.0 모바일: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();

    // PC 1280px (웹)
    const pw = await b.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errsW = []; pw.on('pageerror', e => errsW.push(String(e)));
    await route(pw);
    await pw.goto('https://lolche.local/index.html'); await pw.waitForTimeout(1800);
    await go(pw, 'meta'); await pw.waitForTimeout(600);
    const pcN = await pw.evaluate(() => ({ web: document.body.classList.contains('web'), n: document.querySelectorAll('#mt-rows .pcdk .pcdk-chip.ch-pw').length }));
    if (pcN.web && pcN.n < 5) fail(`v3.12.0 [WEB/1280] 메타 PC 줄: 완성·고점 칩 ${pcN.n}개뿐`);
    await pw.evaluate(() => document.querySelector('#mt-rows .pcdk')?.click()); await pw.waitForTimeout(500);
    await pw.evaluate(() => document.querySelector('#mt-detail .dk-pwdet > summary')?.click()); await pw.waitForTimeout(250);
    const pcd = await pw.evaluate(() => {
      const box = document.querySelector('#mt-detail .dk-pwbox');
      const small = box ? [...box.querySelectorAll('*')].filter(e => e.offsetParent && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => ({ t: e.textContent.trim().slice(0, 12), fs: parseFloat(getComputedStyle(e).fontSize) })).filter(x => x.fs < 12) : [];
      return { box: !!box, small, sw: document.documentElement.scrollWidth };
    });
    if (!pcd.box) fail('v3.12.0 [WEB/1280] 메타 덱 펼침: 완성 덱파워 카드 누락');
    if (pcd.small.length) fail('v3.12.0 [WEB/1280] 완성 덱파워 카드: 12px 미만 글자 ' + JSON.stringify(pcd.small.slice(0, 3)));
    if (pcd.sw > 1280) fail(`v3.12.0 [WEB/1280] 가로 밀림 ${pcd.sw}px`);
    { const w = await wrapOf(pw); if (w && w.length) fail('v3.12.0 [WEB/1280] 메타: 짧은 글 꺾임 ' + [...new Set(w)].slice(0, 4).join(', ')); }
    if (errsW.length) fail('v3.12.0 [WEB/1280]: 페이지 오류 ' + errsW.slice(0, 2).join(' ; '));
    await pw.close();
  });
  // v3.14.2 19.1b·본섭 전환 후속 정리 회귀 검사 (rank_hist 시즌 격리·8렙 60XP·도감 보상표/아칼리/야수의 두루마리·패치 탭 19.1b)
  task(['rank', 's19', 'numbers', 'patch', 'friends'], async () => {
    const pg = await b.newPage({ viewport: { width: 360, height: 800 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errs = []; pg.on('pageerror', e => errs.push(String(e)));
    await pg.addInitScript(() => { window.LolcheApp = { version: () => 'qa', canOverlay: () => false, startBubble() {}, stopBubble() {}, copy(t) { window.__qaCopy = t; }, hidePanel() {} }; });
    await pg.route('https://lolche.local/**', async (r) => {
      const u = new URL(r.request().url());
      if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
      if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      const f = path.join(SITE, decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
    });
    const go = (t) => pg.evaluate((t) => { const a = document.createElement('a'); a.href = '#' + t; document.body.appendChild(a); a.click(); a.remove(); window.scrollTo(0, 0); }, t);
    await pg.goto('https://lolche.local/index.html'); await pg.waitForTimeout(1600);
    // 1) 지난 시즌 rank_hist.json이 새 시즌 랭킹 안내에 섞이지 않아야 함
    const rkh = JSON.parse(fs.readFileSync(path.join(SITE, 'rank_hist.json'), 'utf8'));
    const curSet = 'set' + String((JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).patch || '19').split('.')[0]);
    if (rkh.season && rkh.season !== curSet) {
      await go('rank'); await pg.waitForTimeout(450);
      const rkNote = await pg.evaluate(() => (document.getElementById('rk-note') || {}).textContent || '');
      if (/변동은 \d+\/\d+ 대비/.test(rkNote)) fail('v3.14.2 랭킹: 지난 시즌 rank_hist 날짜가 표시됨 (' + rkNote + ')');
    }
    // 2) 외울 숫자: 19시즌 8렙 경험치 60
    await go('numbers'); await pg.waitForTimeout(300);
    const numTxt = await pg.evaluate(() => (document.getElementById('numbers') || {}).innerText || '');
    if (!/8렙\s*60/.test(numTxt)) fail('v3.14.2 외울 숫자: 8렙 필요 경험치가 60이 아님');
    // 3) 19시즌 도감 보상·조우자: 특성 사다리 10~12 삭제, 야수의 두루마리 +4/200, 아칼리 (K/DA) 버튼 동작
    await go('s19'); await pg.waitForTimeout(350);
    await pg.evaluate(() => document.querySelector('#s19-view [data-v="guide"]')?.click()); await pg.waitForTimeout(350);
    const gTxt = await pg.evaluate(() => (document.getElementById('s19-out') || {}).innerText || '');
    if (/\b10개\s*18골드|\b11개\s*전략가/.test(gTxt)) fail('v3.14.2 도감 보상표: 삭제된 특성 사다리 10·11·12 구간 잔존');
    await pg.evaluate(() => [...document.querySelectorAll('#s19-tools button')].find(b => b.textContent.includes('프리즘·유틸'))?.click()); await pg.waitForTimeout(300);
    const uTxt = await pg.evaluate(() => (document.getElementById('s19-out') || {}).innerText || '');
    if (/\+250/.test(uTxt) || !/\+200/.test(uTxt)) fail('v3.14.2 도감 야수의 두루마리: 10렙 +200 XP 반영 누락');
    const akBtn = await pg.evaluate(() => { const el = document.querySelector('#s19-out [data-unit="아칼리 (K/DA)"]'); return !!(el && el.querySelector('img')); });
    if (!akBtn) fail('v3.14.2 도감 유틸 기물표: 아칼리 (K/DA) 아이콘·링크 누락');
    // 4) 패치 탭: 19.1b 표시
    await go('patch'); await pg.waitForTimeout(300);
    const pTxt = await pg.evaluate(() => (document.getElementById('patch') || {}).innerText || '');
    if (!/19\.1b/.test(pTxt)) fail('v3.14.2 패치 탭: 19.1b 추가 패치 내용 누락');
    // 2026-12-16: 19.2 본섭 출시. 패치 탭에 19.2 공식 노트 요약이 있어야 함
    if (!/19\.2\s*12\/16 적용/.test(pTxt) || !/무대를 장악할 확률 100%/.test(pTxt)) fail('v3.21.1 패치 탭: 19.2 패치 노트 누락');
    if (!/19\.2b\s*12\/18 추가 패치/.test(pTxt) || !/잭스 강화 기본 공격 200\/300\/480/.test(pTxt)) fail('v3.21.13 패치 탭: 19.2b 패치 노트 누락');
    // 5) 덱파워 탭: 모든 상위 보드 카드에 초상화·시너지·한글 이름이 나와야 함 (v3.14.4 isGuideSet 문자열/숫자 불일치 + 구시즌 판 혼입 방지)
    const ptAll = JSON.parse(fs.readFileSync(path.join(SITE, 'power_top.json'), 'utf8'));
    const ptSet = String(ptAll.set || '');
    if (ptSet) {
      for (const [bk, rows] of Object.entries(ptAll.top || {})) {
        const bad = (rows || []).filter(r => (r.u || []).some(u => /(?:^|_)18(?:_|$)|18$/.test(u[0]) && ptSet !== '18'));
        if (bad.length) fail(`v3.14.4 power_top.json[${bk}]: 구시즌(18) 유닛 보드 ${bad.length}개 혼입`);
      }
    }
    await go('power'); await pg.waitForTimeout(600);
    const pwChk = await pg.evaluate(() => {
      const cards = [...document.querySelectorAll('#pw-list .pwc')].slice(0, 8);
      return cards.map(c => ({
        imgs: [...c.querySelectorAll('.mini img')].filter(i => i.complete && i.naturalWidth > 0).length,
        units: c.querySelectorAll('.mini .mu').length,
        syns: c.querySelectorAll('.synrow > *').length,
        raw: (c.innerText || '').match(/(?:AkaliKDA|19_Ahri|Seraphine19|MissFortune|TwistedFate|DA_18_|Neeko|Lillia)/),
      }));
    });
    if (!pwChk.length) fail('v3.14.4 덱파워 탭: 상위 보드 카드 없음');
    if (pwChk.some(x => x.units > 0 && x.imgs === 0)) fail('v3.14.4 덱파워 탭: 챔피언 초상화 깨짐/빈칸 ' + JSON.stringify(pwChk.slice(0, 2)));
    if (pwChk.some(x => x.raw)) fail('v3.14.4 덱파워 탭: 원문 영어 API 이름 노출 ' + JSON.stringify(pwChk.find(x => x.raw)));
    if (pwChk.filter(x => x.syns > 0).length < Math.min(3, pwChk.length)) fail('v3.14.4 덱파워 탭: 시너지 칩 누락 ' + JSON.stringify(pwChk.slice(0, 3)));
    // 5b) v3.14.8 라칸 분신(보이 밴드) 등 중복 유닛이 있는 아카데미 덱(소나 고점)의 덱파워 산출·아이템 중복 제거·메타 통계 오매칭 차단
    {
      const tf = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
      const dp = JSON.parse(fs.readFileSync(path.join(SITE, 'deck_power.json'), 'utf8'));
      const sona = (tf.comps || []).find(c => c.slug === 'set-19-sona-max-cap');
      if (sona) {
        const sdp = (dp.tfa || {})[sona.slug];
        if (!sdp || !sdp.std || sdp.std.pw < 150) fail('v3.14.8 소나 고점 덱파워 누락/저평가: ' + JSON.stringify(sdp));
        await go('tfa'); await pg.waitForTimeout(450);
        await pg.evaluate((slug) => { document.querySelector(`#tfa-out [data-slug="${slug}"]`)?.click(); }, sona.slug);
        await pg.waitForTimeout(400);
        const sRes = await pg.evaluate(() => {
          const det = document.getElementById('tfa-detail');
          const hexRak = [...det.querySelectorAll('.hxwrap')].filter(w => w.dataset.unit === '라칸').length;
          const itemRak = [...det.querySelectorAll('.mt-build .tfa-uh')].filter(l => (l.textContent || '').includes('라칸')).length;
          const xlink = (det.querySelector('.dk-xlink') || {}).textContent || '';
          const pwTxt = (det.querySelector('.dk-pwbox') || {}).textContent || '';
          const pwNum = +(pwTxt.match(/\d{3}/) || [0])[0];
          return { hexRak, itemRak, xlink, pwNum };
        });
        if (sRes.hexRak !== 3 || sRes.itemRak !== 1 || /아리 멜/.test(sRes.xlink) || sRes.pwNum < 150) {
          fail('v3.14.8 소나 고점 아카데미 상세 이상: ' + JSON.stringify(sRes));
        }
      }
    }
    // 5c) v3.15.0 전적 심층 리포트 로비 보정 + 로비 덱파워/바닥/추정 티어 검증 (약한 로비에서 저티어 착시 +1.0+ 차단)
    {
      const mkU = (n, star) => Array.from({ length: n }, (_, i) => ({ character_id: ['DA_Garen19', 'DA_Swain19', 'DA_Galio19', 'DA_Ahri19', 'DA_Leona19', 'DA_Lux19', 'DA_Jinx19', 'DA_Ekko19'][i % 8], tier: star, items: i === 0 ? ['DA_WarmogsArmor'] : [] }));
      const mkMatch = (id, myPl) => {
        const parts = [];
        for (let pl = 1; pl <= 8; pl++) {
          const isMe = pl === myPl;
          parts.push({ puuid: isMe ? 'p_me' : ('p_' + pl), placement: pl, level: 6, timeEliminated: 1500, units: mkU(6, 1), traits: [{ name: 'DA_Frontman19', num_units: 2, style: 1, tier_current: 1 }] });
        }
        return { matchId: id, season: 'set19', patchVersion: '19.1b', queueId: 1100, gameCreatedAt: Date.now() - 3600000, gameLength: 1600, participants: parts };
      };
      const dakMock = {
        summoner: { puuid: 'p_me', gameName: 'TestLob', tagLine: 'KR1' },
        summoners: Array.from({ length: 8 }, (_, i) => ({ puuid: i === 0 ? 'p_me' : ('p_' + (i + 1)), gameName: 'P' + i, tagLine: 'KR1' })),
        summonerLeagues: [{ puuid: 'p_me', queueId: 1100, tier: 'BRONZE', rank: 'II', leaguePoints: 20, wins: 1, losses: 5, plays: 6, tops: 3 }],
        matches: [mkMatch('M1', 4), mkMatch('M2', 5), mkMatch('M3', 4)],
      };
      await pg.unroute('https://lolche.local/**');
      await pg.route('https://lolche.local/**', async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        if (u.pathname === '/proxy') {
          const tgt = u.searchParams.get('u') || u.searchParams.get('url') || '';
          if (tgt.includes('dakgg.io')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(dakMock) });
          return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        }
        const f = path.join(SITE, decodeURIComponent(u.pathname));
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
      });
      await go('rank'); await pg.waitForTimeout(300);
      await pg.evaluate(() => {
        const inp = document.getElementById('rk-q'); if (inp) inp.value = 'TestLob#KR1';
        document.getElementById('rk-go')?.click();
      });
      await pg.waitForTimeout(900);
      await pg.evaluate(() => { document.querySelector('#rk-prof .rk-gm .gm-more')?.click(); });
      await pg.waitForTimeout(350);
      const lobChk = await pg.evaluate(() => {
        const rep = document.querySelector('#rk-prof .rk-rep');
        if (!rep) return null;
        const kvs = [...rep.querySelectorAll('.rk-stats > div')].map(s => s.textContent.trim());
        const lbar = (rep.querySelector('.rk-lobbar') || {}).textContent || '';
        const diag = (rep.querySelector('.rk-diag') || {}).textContent || '';
        const gml2 = (document.querySelector('#rk-prof .rk-gm .gm-l2') || {}).textContent || '';
        const lbsum = (document.querySelector('#rk-prof .rk-gm .lb-sum') || {}).textContent || '';
        const predSpan = kvs.find(x => x.includes('로비 예상')) || '';
        const luckSpan = kvs.find(x => x.includes('운영 지수')) || '';
        const predVal = parseFloat((predSpan.match(/\d+\.\d+/) || ['0'])[0]);
        const luckVal = parseFloat((luckSpan.match(/[+-]?\d+\.\d+/) || ['99'])[0]);
        return { kvs, lbar, diag, gml2, lbsum, predVal, luckVal, sw: document.documentElement.scrollWidth };
      });
      if (!lobChk || Math.abs(lobChk.predVal - 4.5) > 0.05 || Math.abs(lobChk.luckVal - 0.17) > 0.05 || !lobChk.lbar.includes('로비 덱파워') || !lobChk.lbar.includes('바닥') || !lobChk.lbar.includes('실제 로비 평균') || !lobChk.lbar.includes('브론즈 2') || lobChk.lbar.includes('추정 로비') || !lobChk.gml2.includes('로비 덱파워') || !lobChk.lbsum.includes('로비 평균')) {
        fail('v3.24.3 전적 심층 리포트 로비 보정·실제 로비 평균 이상: ' + JSON.stringify(lobChk));
      }
      if (lobChk && lobChk.sw > 360) fail(`v3.15.0 전적 로비 보정 가로 밀림 ${lobChk.sw}px`);
    }
    // 5d) v3.15.1 K/DA 시너지 별 합산 검증 (메타/아카데미 상세에서 고유 K/DA + K/DA 상징 장착 유닛의 별 합산, 도감 빌더 2성 기준)
    {
      await go('tfa'); await pg.waitForTimeout(450);
      const tfaKdaSlug = await pg.evaluate(() => {
        const rows = [...document.querySelectorAll('#tfa-out .mt-row[data-slug]')];
        const hit = rows.find(r => /K\/DA|릴리아|파이어/.test(r.textContent || ''));
        return hit ? hit.dataset.slug : '';
      });
      if (tfaKdaSlug) {
        await pg.evaluate((slug) => document.querySelector(`#tfa-out [data-slug="${slug}"]`)?.click(), tfaKdaSlug);
        await pg.waitForTimeout(400);
        const kdaChip = await pg.evaluate(() => {
          const c = [...document.querySelectorAll('#tfa-detail .trx')].find(e => e.dataset.trait === 'K/DA');
          return c ? { n: +(c.querySelector('b')?.textContent || 0), cls: c.className } : null;
        });
        if (!kdaChip || kdaChip.n < 12) fail('v3.15.1 아카데미 K/DA 별 합산 미반영: ' + JSON.stringify({ tfaKdaSlug, kdaChip }));
      }
      await go('meta'); await pg.waitForTimeout(450);
      const mtKda = await pg.evaluate(() => {
        const row = [...document.querySelectorAll('#mt-rows .mt-row.dk')].find(r => /K\/DA/.test((r.querySelector('.mt-name') || {}).textContent || ''));
        if (!row) return null;
        row.click();
        const c = [...document.querySelectorAll('#mt-detail .trx')].find(e => e.dataset.trait === 'K/DA');
        return { name: (row.querySelector('.mt-name') || {}).textContent || '', n: c ? +(c.querySelector('b')?.textContent || 0) : 0, cls: c ? c.className : '' };
      });
      if (mtKda && mtKda.n < 9) fail('v3.15.1 메타 덱 K/DA 별 합산 미반영: ' + JSON.stringify(mtKda));
    }
    // 5e) v3.15.2 라칸·내셔 남작 다중 해금 조건 '모두 달성'(AND) 표기 검증 ('또는' 금지)
    {
      await go('s19'); await pg.waitForTimeout(400);
      await pg.evaluate(() => document.querySelector('#s19-view [data-v=unlock]')?.click()); await pg.waitForTimeout(350);
      const unlChk = await pg.evaluate(() => {
        const cards = [...document.querySelectorAll('#s19-out .s19-ul')];
        return cards.filter(c => /라칸|내셔 남작/.test(c.textContent || '')).map(c => ({ txt: (c.textContent || '').trim() }));
      });
      if (unlChk.length < 2 || unlChk.some(x => x.txt.includes('또는') || !x.txt.includes('모두 달성'))) {
        fail('v3.15.2 다중 해금 조건(라칸·내셔 남작) 표기 이상: ' + JSON.stringify(unlChk));
      }
    }
    // 5f) v3.18.3 스미치 9특성 해금 루트 카드 검증 (#tfa 폭스트롯 아리 1라운드 교체 + #meta 스미치 덱)
    {
      await go('tfa'); await pg.waitForTimeout(450);
      await pg.evaluate(() => {
        const direct = document.querySelector('#tfa-out [data-slug="set-19-foxtrot-ahri"]');
        if (direct) { direct.click(); return; }
        const grp = [...document.querySelectorAll('#tfa-out .mt-row[data-slug]')].find(r => /아리|폭스트롯/.test(r.textContent || ''));
        if (grp) grp.click();
      });
      await pg.waitForTimeout(300);
      await pg.evaluate(() => {
        const tb = [...document.querySelectorAll('#tfa-detail .tfa-tabs button')].find(b => /폭스트롯/.test(b.textContent || ''));
        if (tb) tb.click();
      });
      await pg.waitForTimeout(300);
      const tfaSm = await pg.evaluate(() => {
        const b = document.querySelector('#tfa-detail .dk-sm');
        if (!b) return null;
        const pairs = [...b.querySelectorAll('.dk-sm-r')].map(row =>
          [...row.querySelectorAll('button.dk-sm-u')].map(btn => btn.dataset.unit));
        return { txt: b.innerText.trim(), pairs, sw: document.documentElement.scrollWidth };
      });
      // 폭스트롯 아리가 없으면 스미치가 든 다른 아카데미 덱에서 카드를 확인한다.
      const tfaJson = JSON.parse(fs.readFileSync(path.join(SITE, 'tfa.json'), 'utf8'));
      const fox = (tfaJson.comps || []).find(c => c.slug === 'set-19-foxtrot-ahri');
      if (fox) {
        // 1성 아리·레오나 배치에선 니코+루시안 한 쌍만 가능하다. 도감으로 유효한 쌍을 독립 계산한다.
        const season = JSON.parse(fs.readFileSync(path.join(SITE, 's19.json'), 'utf8'));
        const units = new Map(season.units.map(u => [u.n, u]));
        const traits = season.traits.filter(t => !t.uniq && t.steps.length);
        const core = fox.board.filter(b => !b.plant && !['비에고', '스미치'].includes(b.u));
        const pool = season.units.filter(u => u.c >= 1 && u.c <= 5 && !u.unl && !fox.board.some(b => b.u === u.n));
        const pairKey = names => [...names].sort().join('|');
        const valid = new Set();
        for (const [i, a] of pool.entries()) {
          for (const b of pool.slice(i + 1)) {
            const counts = new Map();
            for (const piece of [...core, {u: a.n, s: 1}, {u: b.n, s: 1}]) {
              for (const t of units.get(piece.u).t) {
                counts.set(t, (counts.get(t) || 0) + (t === 'K/DA' ? piece.s : 1));
              }
            }
            if (traits.filter(t => counts.get(t.n) >= t.steps[0].m).length >= 9) valid.add(pairKey([a.n, b.n]));
          }
        }
        const shown = tfaSm ? tfaSm.pairs.map(pairKey) : [];
        if (!tfaSm || !tfaSm.txt.includes('비에고 빼고') || !tfaSm.txt.includes('루시안') || tfaSm.sw > 360 ||
            core.length !== 7 || !valid.size || shown.length !== Math.min(3, valid.size) ||
            new Set(shown).size !== shown.length || shown.some(key => !valid.has(key))) {
          fail('v3.18.3 아카데미 폭스트롯 아리 스미치 해금 루트 이상: ' + JSON.stringify({ tfaSm, valid: [...valid] }));
        }
      } else {
        const smSlugs = (tfaJson.comps || []).filter(c => !c.var && (c.board || []).some(b => (b.u || b.name || b[0]) === '스미치')).map(c => c.slug);
        let okSm = null;
        for (const sl of smSlugs) {
          await go('tfa'); await pg.waitForTimeout(300);
          const r = await pg.evaluate((sl) => {
            const row = document.querySelector('#tfa-out [data-slug="' + sl + '"]');
            if (!row) return null;
            row.click();
            const b = document.querySelector('#tfa-detail .dk-sm');
            return { sl, has: !!b, sw: document.documentElement.scrollWidth };
          }, sl);
          await pg.waitForTimeout(200);
          if (r && r.has) { okSm = r; break; }
        }
        if (smSlugs.length && (!okSm || okSm.sw > 360)) fail('v3.18.3 아카데미 스미치 덱 해금 루트 카드 없음: ' + JSON.stringify({ smSlugs, okSm }));
      }
      await go('meta'); await pg.waitForTimeout(450);
      const smDecks = JSON.parse(fs.readFileSync(path.join(SITE, 'meta.json'), 'utf8')).decks;
      const hasSm = board => (board || []).some(b => b.u === '스미치');
      const lateIds = smDecks.filter(d => !hasSm(d.board) && d.lvb && (hasSm(d.lvb[9]) || hasSm(d.lvb[10]))).map(d => d.id);
      const missing = await pg.evaluate(ids => ids.filter(id => {
        const row = document.querySelector('#mt-rows [data-id="' + id + '"]');
        if (!row) return true;
        row.click();
        return document.querySelectorAll('#mt-detail .dk-sm').length !== 1 || document.documentElement.scrollWidth > 360;
      }), lateIds);
      if (missing.length) fail('9·10레벨 스미치 해금 카드 누락 또는 가로 넘침 ' + missing.join(', '));
      const smNames = smDecks.filter(d => (d.board || []).some(b => b.u === '스미치')).map(d => d.name);
      const mtSm = await pg.evaluate((smNames) => {
        const rows = [...document.querySelectorAll('#mt-rows .mt-row.dk')].filter(r => smNames.some(n => ((r.querySelector('.mt-name') || {}).textContent || '').startsWith(n)));
        const tried = [];
        for (const row of rows) {
          row.click();
          const det = document.getElementById('mt-detail');
          const b = det && det.querySelector('.dk-sm');
          const nm = (row.querySelector('.mt-name') || {}).textContent || '';
          const smOnBoard = !!(det && [...det.querySelectorAll('[data-unit="스미치"], img[alt="스미치"]')].length);
          tried.push({ nm, has: !!b, smOnBoard });
          if (b) return { name: nm, has: true, sw: document.documentElement.scrollWidth, tried };
        }
        return rows.length ? { has: false, tried, sw: document.documentElement.scrollWidth } : null;
      }, smNames);
      if (mtSm && (!mtSm.has || mtSm.sw > 360)) fail('v3.18.3 메타 덱 스미치 해금 루트 이상: ' + JSON.stringify(mtSm));
    }
    // 5g) v3.18.4 덱파워 배지 색깔 단조성 검증 (높은 덱파워가 낮은 덱파워보다 낮은 색 등급이 나오면 안 됨)
    {
      await go('power'); await pg.waitForTimeout(550);
      const mono = await pg.evaluate(() => {
        const rk = { q0: 6, q1: 5, r1: 4, r2: 3, r3: 2, r4: 1, r5: 0 };
        const cards = [...document.querySelectorAll('#pw-list .pwc-big')].map(b => ({
          pw: +b.textContent.trim(),
          cls: Object.keys(rk).find(k => b.classList.contains(k)) || 'r5',
        }));
        const inv = [];
        for (let i = 1; i < cards.length; i++) {
          if (cards[i - 1].pw > cards[i].pw && rk[cards[i - 1].cls] < rk[cards[i].cls]) inv.push([cards[i - 1], cards[i]]);
        }
        return { n: cards.length, inv };
      });
      if (!mono.n || mono.inv.length) fail('v3.18.4 덱파워 배지 색깔 서열 역전: ' + JSON.stringify(mono));
    }
    // 6) v3.14.5 MetaTFT cluster_id가 바뀌었을 때 comps_data까지 바로 받아 실시간 갱신되는지 검증
    const cdPath = path.join(SITE, '..', 'raw', 'comps_data.json');
    const cdRaw = fs.existsSync(cdPath) ? JSON.parse(fs.readFileSync(cdPath, 'utf8')) : null;
    if (cdRaw && cdRaw.results && cdRaw.results.data && cdRaw.results.data.cluster_details) {
      const cdMock = JSON.parse(JSON.stringify(cdRaw));
      cdMock.results.data.cluster_id = 999;
      const newDet = {}, statRows = [{ cluster: null, places: [80000, 0, 0, 0, 0, 0, 0, 0, 80000] }];
      let idx = 0;
      for (const [k, v] of Object.entries(cdMock.results.data.cluster_details)) {
        const nk = '999' + String(idx++).padStart(3, '0');
        v.Cluster = nk; newDet[nk] = v;
        statRows.push({ cluster: nk, places: [150, 140, 130, 120, 110, 100, 90, 80, 920] });
        if (idx >= 12) break;
      }
      cdMock.results.data.cluster_details = newDet;
      const statsMock = { cluster_id: 999, updated: Date.now(), results: statRows };
      await pg.unroute('https://lolche.local/**');
      await pg.route('https://lolche.local/**', async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        if (u.pathname === '/proxy') {
          const tgt = u.searchParams.get('u') || u.searchParams.get('url') || '';
          if (tgt.includes('comps_data')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cdMock) });
          if (tgt.includes('comps_stats')) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(statsMock) });
          return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        }
        const f = path.join(SITE, decodeURIComponent(u.pathname));
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
      });
      await go('meta'); await pg.waitForTimeout(300);
      await pg.evaluate(() => document.getElementById('mt-upd-btn')?.click());
      await pg.waitForTimeout(700);
      const rot = await pg.evaluate(() => ({
        lbl: (document.getElementById('mt-upd-t') || {}).textContent || '',
        rows: document.querySelectorAll('#mt-rows .mt-row.dk').length,
        has999: [...document.querySelectorAll('#mt-rows .mt-row.dk')].some(r => String(r.dataset.id || '').startsWith('999')),
      }));
      if (/다음 .*업데이트 때 반영/.test(rot.lbl) || rot.rows < 5 || !rot.has999) fail('v3.14.5 실시간 묶음 교체 실패: ' + JSON.stringify(rot));
    }
    // 7) v3.18.1 친구 목록 폰 ↔ PC 옮기기 (공유 링크 자동 불러오기 · 링크 복사 · 합치기/덮어쓰기)
    {
      await pg.unroute('https://lolche.local/**');
      await pg.route('https://lolche.local/**', async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        if (u.pathname === '/proxy') return r.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
        const f = path.join(SITE, decodeURIComponent(u.pathname));
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
      });
      await pg.goto('https://lolche.local/index.html?friends=Synow%23KR1,TestSync%23KR1');
      await pg.waitForTimeout(1500);
      const sync1 = await pg.evaluate(() => ({
        onFriends: !document.getElementById('friends')?.hidden,
        search: location.search,
        list: JSON.parse(localStorage.getItem('tft-guide-friends') || '[]'),
        shareVis: !document.getElementById('fr-share')?.hidden,
      }));
      if (!sync1.onFriends || sync1.search !== '' || !sync1.shareVis || !sync1.list.includes('TestSync#KR1')) {
        fail('v3.18.1 친구 공유 링크 자동 불러오기 이상: ' + JSON.stringify(sync1));
      }
      await pg.evaluate(() => document.getElementById('fr-share')?.click());
      await pg.waitForTimeout(150);
      const syncBox = await pg.evaluate(() => ({
        open: !document.getElementById('fr-sync')?.hidden,
        sw: document.documentElement.scrollWidth,
      }));
      if (!syncBox.open || syncBox.sw > 360) fail('v3.18.1 친구 옮기기 패널 열림/가로 밀림 이상: ' + JSON.stringify(syncBox));
      await pg.evaluate(() => document.getElementById('fr-copy-url')?.click());
      await pg.waitForTimeout(150);
      const copied = await pg.evaluate(() => window.__qaCopy || '');
      if (!copied.startsWith('https://synow1.github.io/lolche-public/?friends=') || !copied.includes('TestSync%23KR1') || !copied.endsWith('#friends')) {
        fail('v3.18.1 PC 공유 링크 복사 이상: ' + copied);
      }
      await pg.fill('#fr-imp-q', 'https://synow1.github.io/lolche-public/?friends=MergeOne%23KR1#friends');
      await pg.evaluate(() => document.getElementById('fr-imp-add')?.click());
      await pg.waitForTimeout(200);
      const merged = await pg.evaluate(() => JSON.parse(localStorage.getItem('tft-guide-friends') || '[]'));
      if (!merged.includes('TestSync#KR1') || !merged.includes('MergeOne#KR1')) {
        fail('v3.18.1 친구 목록 합치기 실패: ' + JSON.stringify(merged));
      }
      await pg.evaluate(() => document.getElementById('fr-share')?.click());
      await pg.fill('#fr-imp-q', 'OnlyA#KR1, OnlyB#KR1');
      await pg.evaluate(() => document.getElementById('fr-imp-rep')?.click());
      await pg.waitForTimeout(200);
      const replaced = await pg.evaluate(() => JSON.parse(localStorage.getItem('tft-guide-friends') || '[]'));
      if (replaced.length !== 2 || replaced[0] !== 'OnlyA#KR1' || replaced[1] !== 'OnlyB#KR1') {
        fail('v3.18.1 친구 목록 덮어쓰기 실패: ' + JSON.stringify(replaced));
      }
    }
    // 8) v3.18.2 PC(1920px) 친구 LP 그래프 과대 확대 방지 (높이 <= 320px, 축 글자 <= 22px)
    {
      const pgpc = await b.newPage({ viewport: { width: 1920, height: 1080 }, colorScheme: 'dark', reducedMotion: 'reduce' });
      const pcErrs = []; pgpc.on('pageerror', e => pcErrs.push(String(e)));
      await pgpc.addInitScript(() => { window.claude = { use() { return Promise.resolve(); } }; });
      await pgpc.route('https://lolche.local/**', async (r) => {
        const u = new URL(r.request().url());
        if (u.pathname === '/index.html') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body>' + fs.readFileSync(process.env.QA_HTML || path.join(SITE, 'tft-guide.html'), 'utf8') });
        const f = path.join(SITE, decodeURIComponent(u.pathname));
        return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' });
      });
      await pgpc.goto('https://lolche.local/index.html#friends');
      await pgpc.locator('#fr-chart svg.frchart text.ylab').first().waitFor({timeout:10000});
      const ch = await pgpc.evaluate(() => {
        const s = document.querySelector('#fr-chart svg.frchart');
        const y = s && s.querySelector('text.ylab');
        if (!s || !y) return null;
        return { vb: s.getAttribute('viewBox'), h: Math.round(s.getBoundingClientRect().height), yh: Math.round(y.getBoundingClientRect().height) };
      });
      if (!ch || !ch.vb.startsWith('0 0 960 ') || ch.h > 320 || ch.yh > 22) {
        fail('v3.18.2 PC 친구 LP 그래프 비율 이상: ' + JSON.stringify(ch));
      }
      if (pcErrs.length) fail('v3.18.2 PC 친구 탭 오류: ' + pcErrs.slice(0, 2).join(' ; '));
      await pgpc.close();
    }
    if (errs.length) fail('v3.14.2 회귀 검사: 페이지 오류 ' + errs.slice(0, 2).join(' ; '));
    await pg.close();
  });
  // 동시에 3개씩 (대부분 I/O·대기 시간이라 겹쳐 돌리면 빨라진다)
  { let next = 0; await Promise.all([0, 1, 2].map(async () => { while (next < tasks.length) { const fn = tasks[next++]; try { await fn(); } catch (e) { const at = (String(e.stack || '').match(/qa\.js:\d+/) || [''])[0]; fail('검사 중 오류' + (at ? `(${at})` : '') + ': ' + String(e.message || e).split('\n')[0].slice(0, 160)); } } })); }
  await b.close();
  console.log(`검사 범위: ${SCOPE.all ? '전부' : [...SCOPE.tags].join(', ') || '바뀐 것 없음'}${FAST ? ' (fast)' : ''} · ${Math.round((Date.now() - T0) / 1000)}초`);
  if (notes.length) console.log('참고:\n  ' + notes.join('\n  '));
  if (fails.length) { console.log('앱 점검 실패 ' + fails.length + '건:\n  ' + fails.join('\n  ')); process.exit(1); }
  saveBase();
  console.log('앱 점검 통과');
})();
