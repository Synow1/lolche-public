  function pwKey(s) { return String(s || "").replace(/^(DA|TFT\d*)_(\d+_)?(Item_)?/, ""); }
  // build_power.py feats()와 똑같이 계산 (바꾸면 둘 다)
  var PW_COMP = { BFSword: 1, RecurveBow: 1, NeedlesslyLargeRod: 1, TearOfTheGoddess: 1, ChainVest: 1, NegatronCloak: 1, GiantsBelt: 1, SparringGloves: 1, Spatula: 1, FryingPan: 1 };
  var PW_GRP = { sk3: "유닛", usum: "유닛", umax: "유닛", isum: "템", lv: "레벨", sl: "레벨", ls: "레벨", u: "유닛", c: "유닛", val: "유닛", i: "템", ic: "템", dup: "템", ni: "템", ui: "캐리 템", k: "캐리 템", kc: "캐리 템", t: "시너지", tn: "시너지", nt: "시너지", tsum: "시너지", tmax: "시너지" };
  function pwItemKind(k) {
    if (/Radiant/.test(k)) return "radiant";
    if (/Artifact/.test(k)) return "artifact";
    if (/Emblem/.test(k)) return "emblem";
    if (/^Component_/.test(k) || PW_COMP[k]) return "component";
    if (/^Tactician/.test(k)) return "tactician";
    return "normal";
  }
  function pwModel(setNum) {
    if (POWER && !POWER.off && (!setNum || String(POWER.set) === String(setNum))) return POWER;
    if (typeof POWER_S19 !== "undefined" && POWER_S19 && !POWER_S19.off && (!setNum || String(POWER_S19.set) === String(setNum))) return POWER_S19;
    return POWER;
  }
  function boardPower(units, traits, level, setNum) {
    if (!units || !units.length) return null;
    var M = pwModel(setNum);
    var nitem = 0, umax = 0, SKP = (M && M.sk) || {}, UPP = (M && M.up) || {}, IPP = (M && M.ip) || {};
    var W = M && !M.off ? M.w : null, C = (M && M.cost) || {}, val = 0, g = { "레벨": 0, "유닛": 0, "템": 0, "캐리 템": 0, "시너지": 0 };
    var LOGK = { "c:4:3": 0, "c:5:3": 0, "c:7:3": 0, "kc:4:3": 0, "kc:5:3": 0, "kc:7:3": 0 };  // 4·5·7코 3성+는 개수를 log2(1+n)로 (build_power.py와 같게)
    var UQ = {}; ((M && M.uq) || []).forEach(function (t) { UQ[t] = 1; });
    var grp = function (k) { var p = k.split(":"); return (p[0] === "t" || p[0] === "tn") && UQ[p[1]] ? "유닛" : PW_GRP[p[0]]; };  // 고유 특성은 '유닛'으로 (build_power.py group_of와 같게)
    var add = function (k, v) { if (k in LOGK) { LOGK[k] += v; return; } if (W && W[k] && v) g[grp(k)] += W[k] * v; };
    var realU = 0;
    units.forEach(function (u) {
      var id = pwKey(u.character_id), st = u.tier || 1, c = C[id] != null ? C[id] : ((apiUnit(u.character_id, setNum) || {}).cost || 1);
      var its = (u.itemNames || u.items || []).map(pwKey), seen = {}, uniq = 0;
      if (c > 0) val += c * Math.pow(3, st - 1);
      add("u:" + id + ":" + st, 1);
      if (st >= 3 && SKP[id]) add("sk3", SKP[id]);  // 3성 스킬 배율 (build_power.py feats와 같게)
      var pa = (UPP[id] || [])[Math.min(st, 3) - 1]; if (pa) { add("usum", 4.5 - pa); umax = Math.max(umax, 4.5 - pa); }
      var stC = c >= 4 ? Math.min(st, 3) : Math.min(st, 4);
      if (c > 0) { add("c:" + c + ":" + stC, 1); realU++; }
      its.forEach(function (it) {
        add("i:" + it, 1); add("ic:" + pwItemKind(it), 1); if (IPP[it]) add("isum", 4.5 - IPP[it]);
        if (!seen[it]) { seen[it] = 1; uniq++; add("ui:" + id + ":" + it, 1); }
      });
      add("dup", its.length - uniq);
      nitem += its.length;
      if (its.length >= 3) { add("k:" + id + ":" + st, 1); if (c > 0) add("kc:" + c + ":" + stC, 1); }
    });
    if (!W) return { val: val };
    Object.keys(LOGK).forEach(function (k) { var n = LOGK[k]; if (n && W && W[k]) g[PW_GRP[k.split(":")[0]]] += W[k] * Math.log2(1 + n); });
    add("umax", umax);
    add("ni:" + Math.min(nitem, 12), 1);
    var nt = 0, tsum = 0, tmax = 0, TA = M.ta || {};
    (traits || []).forEach(function (t) {
      var tc = t.tier_current != null ? t.tier_current : t.tierCurrent, n = t.num_units != null ? t.num_units : t.numUnits, tk = pwKey(t.name);
      if (tc > 0) {
        add("t:" + tk + ":" + tc, 1);
        if (n) add("tn:" + tk + ":" + n, 1);
        if (!/Unique/.test(t.name)) nt++;
        var a = TA[tk + ":" + tc]; if (a) { tsum += 4.5 - a; tmax = Math.max(tmax, 4.5 - a); }
      }
    });
    add("nt:" + Math.min(nt, 9), 1); add("tsum", tsum); add("tmax", tmax);
    // 라이엇 기록에 켜진 일반 시너지가 없는데 실제 유닛이 5명 이상인 판 (기록 오류): 시너지 점수는 평균으로 (build_power.py no_traits와 같게)
    if (nt === 0 && realU >= 5) g["시너지"] = (M.base || {})["시너지"] || 0;
    var lv = Math.min(10, Math.max(4, level || 0));
    var sd = Math.max(-2, Math.min(2, realU - lv));
    add("lv:" + lv, 1); add("sl:" + sd, 1); add("ls:" + lv + ":" + sd, 1); add("val", val / 10);
    // 압도적인 덱 보정 (build_power.py dominance·adj_shift와 같게): 4코 3성, 프리즘 시너지(tier_current·인원 동시 검사)
    var ADJ = M.adj || {}, CH = M.chroma || {}, n4 = 0, dom = [];
    units.forEach(function (u) { var id = pwKey(u.character_id), c = C[id] != null ? C[id] : ((apiUnit(u.character_id, setNum) || {}).cost || 1); if (c === 4 && (u.tier || 1) >= 3) n4++; });
    if (n4 === 1 && val - 36 * n4 < 45) dom.push(["a4w", "유닛"]);  // 4코 3성 1개 + 나머지 약함 (build_power.py dominance와 같게)
    else { if (n4) dom.push(["a4:1", "유닛"]); if (n4 >= 2) dom.push(["a4:2", "유닛"]); }
    if ((traits || []).some(function (t) {
      var tc = t.tier_current != null ? t.tier_current : t.tierCurrent, n = t.num_units != null ? t.num_units : t.numUnits, m = CH[pwKey(t.name)];
      if (!tc || tc <= 0 || !m) return false;
      var mt = Array.isArray(m) ? m[0] : 0, mn = Array.isArray(m) ? m[1] : m;
      return (!mt || tc >= mt) && (!mn || (n && n >= mn));
    })) dom.push(["ap", "시너지"]);
    if (dom.length && ADJ._sd) {
      var s0 = M.b0; Object.keys(g).forEach(function (k) { s0 += g[k]; });
      var pwb = 100 + (M.scale || 24) * (ADJ._mu - s0) / ADJ._sd, best = null;
      dom.forEach(function (d) {
        var t = ADJ[d[0]]; if (!t || !t.length) return;
        var sh = pwb <= t[0][0] ? t[0][1] : pwb >= t[t.length - 1][0] ? t[t.length - 1][1] : 0;
        for (var ti = 1; ti < t.length; ti++) if (pwb >= t[ti - 1][0] && pwb <= t[ti][0]) { sh = t[ti - 1][1] + (pwb - t[ti - 1][0]) / (t[ti][0] - t[ti - 1][0]) * (t[ti][1] - t[ti - 1][1]); break; }
        if (!best || sh > best[0]) best = [sh, d[1]];
      });
      if (best) g[best[1]] -= best[0] * ADJ._sd / (M.scale || 24);
    }
    var s = M.b0, parts = [];
    Object.keys(g).forEach(function (k) { s += g[k]; parts.push([k, Math.round(-(g[k] - ((M.base || {})[k] || 0)) * (M.scale || 24) / M.sd)]); });  // 평균 보드보다 덱파워 몇 점 +/-
    var q = M.q, k = 0; while (k < 100 && q[k + 1] <= s) k++;  // 학습 판 중 나보다 예상 등수가 좋은(작은) 보드 비율
    var top = Math.min(99, Math.max(1, k));
    if (k === 0 && M.qf) {  // 상위 1% 안: 0.01% 단위 (qf = 잘리지 않은 값의 0~1% 분위)
      var j = 0; while (j < M.qf.length && M.qf[j] <= s) j++;
      top = j === 0 ? 0.005 : Math.min(1, j / 100);
    }
    var big = [];  // 4코·5코·7코 3성+ (극고점)
    units.forEach(function (u) { var id = pwKey(u.character_id), c = C[id] != null ? C[id] : ((apiUnit(u.character_id, setNum) || {}).cost || 1); if (c >= 4 && (u.tier || 1) >= 3) big.push({ name: (apiUnit(u.character_id, setNum) || {}).name || id, cost: c, star: u.tier || 3 }); });
    var power = Math.round(Math.round((100 + (M.scale || 24) * (M.mu - s) / M.sd) * 1e6) / 1e6);  // build_power.py와 같게 (소수 6자리에서 자르고 반올림)
    if (M.f5 != null) power = big.some(function (b) { return b.cost >= 5; }) ? Math.max(power, M.f5) : pwCap5(power, M.f5, M);  // 5코+ 3성 덱은 항상 위
    power = Math.max(0, power);
    var sOut = M.f5 != null ? M.mu - (power - 100) * M.sd / (M.scale || 24) : s;
    var pred = pwPredOf(sOut, M);
    var pr = pwProbOf(sOut, M);
    return { val: val, pred: pred, power: power, top: top, big: big, parts: parts, p1: pr[0], p4: pr[1], s: sOut,
      vtop: Math.max(1, 100 - M.vq.filter(function (x) { return x <= val; }).length + 1) };
  }
  var LOB_TIER_SHORT = ["아이언", "브론즈", "실버", "골드", "플래", "에메", "다이아", "마스터", "그마", "챌린저"];
  function lobbyPctInfo(avgPw, M) {
    M = M || POWER;
    var q = M && M.lobby && M.lobby.q;
    if (!q || q.length < 101 || avgPw == null) return null;
    var k = 0; while (k < 100 && q[k + 1] <= avgPw) k++;
    var top = Math.min(99, Math.max(1, 100 - k));
    return { top: top, label: top <= 50 ? "상위 " + top + "%" : "하위 " + Math.max(1, 100 - top) + "%" };
  }
  function estLobbyTier(avgPw, avgBot4, avgStd, M) {
    M = M || POWER;
    var tm = M && M.lobby && M.lobby.tier;
    if (!tm || !tm.w || tm.w.length < 6 || avgPw == null || avgBot4 == null) return null;
    var za = (avgPw - 100) / 40, zb = (avgBot4 - 70) / 40, zs = ((avgStd != null ? avgStd : 30) - 30) / 20;
    var w = tm.w;
    var v = w[0] * za + w[1] * zb + w[2] * zs + w[3] * za * za + w[4] * zb * zb + w[5];
    var lo = tm.lo != null ? tm.lo : 0, hi = tm.hi != null ? tm.hi : 9;
    v = Math.max(lo, Math.min(hi, v));
    var f = Math.floor(v), frac = v - f;
    var lbl = frac < 0.25 ? LOB_TIER_SHORT[f] : frac > 0.75 ? LOB_TIER_SHORT[Math.min(9, f + 1)] : LOB_TIER_SHORT[f] + "~" + LOB_TIER_SHORT[Math.min(9, f + 1)];
    return { val: v, label: lbl };
  }
  // v3.15.0: 판 내 로비 8명 보드로 로비 평균·바닥(하위 4명)·Plackett-Luce 로비 상대 예상 등수 계산 (티어 편향 제거)
  function lobbyPowerStats(m, mePuuid, setNum) {
    if (!m || !m._lobby || m._lobby.length < 6) return null;
    var mSet = setNum || detectMatchSet(m);
    if (pwOtherSet(m.patch, mSet)) return null;
    var M = pwModel(mSet);
    if (!M || M.off || (mSet && String(M.set) !== String(mSet))) return null;
    var ck = (M.updated || "") + "|" + (mePuuid || m.placement || "");
    if (m._lbPw && m._lbPw._ck === ck) return m._lbPw;
    var res = [], meIdx = -1;
    for (var i = 0; i < m._lobby.length; i++) {
      var p = m._lobby[i];
      var bp = boardPower(p.units, p.traits, p.level, mSet);
      if (!bp || bp.power == null || bp.s == null) return null;
      if ((mePuuid && p.puuid === mePuuid) || (!mePuuid && m.placement != null && p.placement === m.placement)) meIdx = res.length;
      res.push(bp);
    }
    if (res.length < 6) return null;
    var pws = res.map(function (r) { return r.power; }), n = pws.length;
    var sum = pws.reduce(function (a, b) { return a + b; }, 0), avg = sum / n;
    var vr = pws.reduce(function (a, b) { return a + (b - avg) * (b - avg); }, 0) / n, std = Math.sqrt(vr);
    var sp = pws.slice().sort(function (a, b) { return a - b; });
    var h = Math.floor(n / 2);
    var bot4 = sp.slice(0, h).reduce(function (a, b) { return a + b; }, 0) / h;
    var top4 = sp.slice(n - h).reduce(function (a, b) { return a + b; }, 0) / h;
    var me = meIdx >= 0 ? res[meIdx] : null, relPred = null;
    if (me) {
      // Plackett-Luce 쌍대 승률 합: s가 낮을수록 강함 -> 상대 j가 나보다 강해 내가 질 확률 = 1 / (1 + exp(s_j - s_i))
      var rp = 1;
      for (var j = 0; j < n; j++) {
        if (j === meIdx) continue;
        var d = Math.max(-20, Math.min(20, res[j].s - me.s));
        rp += 1 / (1 + Math.exp(d));
      }
      relPred = rp;
    }
    var out = { _ck: ck, avg: avg, bot4: bot4, top4: top4, std: std, me: me, diff: me ? me.power - avg : null, relPred: relPred, pct: lobbyPctInfo(avg, M), est: estLobbyTier(avg, bot4, std, M) };
    m._lbPw = out;
    return out;
  }
  function pwPct(top) {
    if (top < 1) return top < 0.01 ? "상위 0.01% 미만" : "상위 " + (+top.toFixed(2)) + "%";
    return top <= 50 ? "상위 " + top + "%" : "하위 " + Math.max(1, 100 - top) + "%";
  }
  function pwPredOf(s, M) {
    M = M || POWER;
    var pred = Math.min(8, Math.max(1, s)), cal = M.cal, cp = M.calp, sc0 = M.scale || 15;
    if (cal && cal.length) {
      var lg = cp ? 1 + 7 / (1 + Math.exp(((100 + sc0 * (M.mu - s) / M.sd) - cp[1]) / cp[0])) : null;
      if (s <= cal[0][0]) pred = lg != null ? Math.min(cal[0][1], lg) : cal[0][1];
      else if (s >= cal[cal.length - 1][0]) pred = lg != null ? Math.max(cal[cal.length - 1][1], lg) : cal[cal.length - 1][1];
      else for (var ci = 1; ci < cal.length; ci++) if (s <= cal[ci][0]) { var f0 = (s - cal[ci - 1][0]) / (cal[ci][0] - cal[ci - 1][0]); pred = cal[ci - 1][1] + f0 * (cal[ci][1] - cal[ci - 1][1]); break; }
    }
    return pred;
  }
  function pwCap5(pw, f5, M) { M = M || POWER; var K = (M.scale || 24) / 24, k = f5 - Math.round(31 * K), c = 30 * K; return pw <= k ? Math.round(pw) : Math.floor(k + c * (1 - Math.exp(-(pw - k) / c))); }
  function pwProbOf(s, M) {
    M = M || POWER;
    var t = M.calw; if (!t || !t.length) return [null, null];
    if (s <= t[0][0]) return [t[0][1], t[0][2]];
    if (s >= t[t.length - 1][0]) return [t[t.length - 1][1], t[t.length - 1][2]];
    for (var i = 1; i < t.length; i++) if (s <= t[i][0]) { var f = (s - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return [t[i - 1][1] + f * (t[i][1] - t[i - 1][1]), t[i - 1][2] + f * (t[i][2] - t[i - 1][2])]; }
    return [null, null];
  }
  function pctTxt(p) { var v = p * 100; return v >= 99.5 ? "99%" : v < 0.5 ? (v < 0.05 ? "0%" : "1% 미만") : Math.round(v) + "%"; }
  function pwProbTxt(r) { return r.p1 == null ? "예상 " + r.pred.toFixed(1) + "등" : "1등 " + pctTxt(r.p1) + " · 순방 " + pctTxt(r.p4); }
  function pwPredOfPower(pw, M) { M = M || POWER; return pwPredOf(M.mu - (pw - 100) * M.sd / (M.scale || 24), M); }
  function pwOtherSet(patch, setNum) {
    var sn = setNum || (patch ? String(patch).split(".")[0] : "");
    if (!sn) return false;
    if (String(sn) === String(guideSetNum()) && !POWER_S19) return false;
    if (String(sn) === String(liveSetNum()) && !POWER) return false;
    var M = pwModel(sn);
    return !(M && !M.off && String(M.set) === String(sn));
  }
  function pwOld(patch, setNum) {
    var sn = setNum || (patch ? String(patch).split(".")[0] : "");
    var M = pwModel(sn);
    return !!(patch && M && !M.off && M.patch && M.patch.indexOf(patch) < 0);
  }
  // 덱파워 색 = 5코+ 3성 경계(f5) 이상 또는 예상 1.0등 특별(q0) · 1.3등까지 무지개(q1) · 1.5등 금(r1) · 2.5등 은(r2) · 3.5등 동(r3) · 4.5등 청록(r4) · 그 밑 회색(r5)
  function pwClsP(pred, pw, M) {
    M = M || POWER;
    if (pw != null && M && M.f5 != null && pw >= M.f5) return "q0";
    var v = Math.round(pred * 10) / 10;
    return v <= 1.0 ? "q0" : v <= 1.3 ? "q1" : v <= 1.5 ? "r1" : v <= 2.5 ? "r2" : v <= 3.5 ? "r3" : v <= 4.5 ? "r4" : "r5";
  }
  function pwCls(pw, M) { return pwClsP(pwPredOfPower(pw, M), pw, M); }  // 색은 덱파워·예상 등수 기준이라 항상 단조 증가한다
  var POWER_S19 = null, PW_TOP_S19 = null;
  var PW_WAIT = [];
  function pwFlushWait() {
    var rest = [];
    PW_WAIT.splice(0).forEach(function (x) {
      if (!x[0].isConnected) return;
      var M = pwModel(x[5]);
      if (!M || (x[5] && String(M.set) !== String(x[5]))) { rest.push(x); return; }
      var t = powerTag(x[1], x[2], x[3], x[4], x[5]);
      if (!t) { x[0].remove(); return; }
      while (x[0].firstChild) t.appendChild(x[0].firstChild);
      x[0].replaceWith(t);
    });
    PW_WAIT = rest;
  }
  function pwSyncTabs() {
    var topB = document.querySelector('#pw-src [data-s="top"]');
    var s19B = document.querySelector('#pw-src [data-s="s19"]');
    var isSplit = LIVE_SET_ID !== SET_ID;
    var liveSet = liveSetNum(), gSet = guideSetNum();
    var liveReady = !!(POWER && !POWER.off && String(POWER.set) === String(liveSet));
    if (topB) topB.textContent = liveSet + "시즌 상위";
    if (s19B) {
      if (isSplit) { s19B.hidden = false; s19B.textContent = gSet + "시즌 PBE"; }
      else if (liveReady) { s19B.hidden = true; if (pwSrc === "s19") pwSrc = "top"; }
      else { s19B.hidden = false; s19B.textContent = gSet + "시즌 PBE"; }
    }
  }
  function powerReady(d) {
    POWER = d; pwSyncTabs(); pwFlushWait();
    if (current === "power") pwRender();
    if (typeof frView !== "undefined" && frView === "top" && current === "friends") frTop();
  }
  function powerReadyS19(d) {
    POWER_S19 = d; pwSyncTabs(); pwFlushWait();
    if (current === "power") pwRender();
    if (typeof frView !== "undefined" && frView === "top" && current === "friends") frTop();
  }
  function powerTag(units, traits, level, small, setNum) {
    var mSet = setNum || detectMatchSet({ units: units, traits: traits });
    var M = pwModel(mSet);
    if (!M || (mSet && String(M.set) !== String(mSet))) {
      if (!units || !units.length) return null;
      if (String(mSet) === String(guideSetNum()) && !POWER_S19) { var ph19 = el("span", "pw" + (small ? " sm" : "")); PW_WAIT.push([ph19, units, traits, level, small, mSet]); return ph19; }
      if (!POWER) { var ph = el("span", "pw" + (small ? " sm" : "")); PW_WAIT.push([ph, units, traits, level, small, mSet]); return ph; }
      return null;
    }
    var r = boardPower(units, traits, level, mSet); if (!r) return null;
    var w = el("span", "pw" + (small ? " sm" : ""));
    var v = el("span", "pw-v"); v.appendChild(el("i", "coin")); v.appendChild(document.createTextNode(r.val));
    var bar = el("span", "pw-bar"); var fill = el("i"); fill.style.width = Math.max(4, 100 - r.vtop) + "%"; bar.appendChild(fill); v.appendChild(bar);
    w.appendChild(v);
    if (r.power != null) {
      var p = el("button", "pw-p " + pwClsP(r.pred, r.power, M)); p.type = "button"; p.appendChild(el("b", null, r.power));
      var sm = el("small"); if (!small) sm.appendChild(el("span", "pw-lbl", "덱파워 · "));
      sm.appendChild(document.createTextNode(pwProbTxt(r))); p.appendChild(sm);
      w.appendChild(p);
      var bg = {}; (r.big || []).forEach(function (b) { var k = b.cost + "|" + (b.star || 3) + "|" + b.name; bg[k] = (bg[k] || 0) + 1; });
      Object.keys(bg).sort().reverse().forEach(function (k) { var x = k.split("|"); w.appendChild(el("span", "pw-hi c" + (+x[0] >= 7 ? 7 : Math.min(+x[0], 5)), "★".repeat(Math.min(+x[1] || 3, 4)) + " " + x[0] + "코 " + x[2] + (bg[k] > 1 ? " ×" + bg[k] : ""))); });
      var TA = (M && M.ta) || {};
      synOfMatch(traits, mtBoard(units, mSet), mSet).forEach(function (x) {
        if (x.style === "unique") return;
        var a = x.api && x.tc ? TA[pwKey(x.api) + ":" + x.tc] : null;
        if (a && a <= 3.0) w.appendChild(el("span", "pw-hi syn", x.t + " " + x.n));
      });
      p.title = "필드 가치 " + r.val + "골드 · 덱파워 " + r.power + " · " + pwProbTxt(r) + " · 최종 덱 중 " + pwPct(r.top) + " · 예상 " + r.pred.toFixed(1) + "등";
      var bd = null;
      p.addEventListener("click", function (e) {
        e.stopPropagation();
        if (bd) { bd.remove(); bd = null; return; }
        bd = el("div", "pw-bd");
        bd.appendChild(el("span", "pw-bdh", "최종 덱 중 " + pwPct(r.top) + " · 예상 " + r.pred.toFixed(1) + "등 · 평균 대비"));
        r.parts.forEach(function (x) { bd.appendChild(el("span", "pw-pt " + (x[1] > 0 ? "up" : x[1] < 0 ? "dn" : ""), x[0] + " " + (x[1] > 0 ? "+" : "") + x[1])); });
        var host = w.closest(".lb-mid") || w.parentNode;
        if (w.closest(".lb-mid")) host.insertBefore(bd, w.closest(".lb-top").nextSibling); else w.after(bd);
      });
    }
    return w;
  }

  /* ---- 덱파워 탭: 최근 7일 센 판(site/power_top.json, power_top_s19.json) · 그마·챌 최근 1등(롤체지지 실시간)을 덱파워 순으로 ---- */
  var PW_TOP = null, pwSrc = "top", pwBand = "all";
  function pwRawUnits(u) { return u.map(function (x) { return { character_id: x[0], tier: x[1], itemNames: x[2] || [] }; }); }
  function pwRawTraits(t) { return t.map(function (x) { return { name: x[0], tier_current: x[1], num_units: x[2] }; }); }
  function pwCard(g, i) {
    var mSet = g.set || detectMatchSet(g), M = pwModel(mSet);
    var c = el("article", "pwc"), hd = el("div", "pwc-hd"), r = boardPower(g.units, g.traits, g.level, mSet) || {};
    hd.appendChild(el("span", "pwc-rk", i + 1));
    var pw = r.power != null ? r.power : g.pw;
    var bigB = el("button", "pwc-big " + (r.pred != null ? pwClsP(r.pred, pw, M) : pwCls(pw, M)), pw); bigB.type = "button"; bigB.setAttribute("aria-label", "덱파워 " + pw + ", 항목별 점수 보기");
    hd.appendChild(bigB);
    var tx = el("div", "pwc-tx");
    if (g.who) { var w = el("button", "who", g.who.split("#")[0]); w.type = "button"; w.addEventListener("click", function () { openProfile(g.who, g.reg || (isGuideSet(mSet) && META && META.pbe ? "pbe1" : "kr")); }); tx.appendChild(w); }
    tx.appendChild(el("small", null, [g.tier, g.level + "렙", ago(g.t)].filter(Boolean).join(" · ")));
    hd.appendChild(tx);
    if (g.pl) { hd.appendChild(el("span", "gm-pl pwc-pl " + plCls(g.pl), "#" + g.pl)); c.className += " " + plCls(g.pl); }
    c.appendChild(hd);
    var pt = powerTag(g.units, g.traits, g.level, false, mSet); if (pt) c.appendChild(pt);
    var ptb = pt && pt.querySelector(".pw-p");
    if (ptb) bigB.addEventListener("click", function () { ptb.click(); });
    var board = mtBoard(g.units, mSet);
    c.appendChild(dkLine(board, g.traits, "pw", !isGuideSet(mSet), mSet));
    c.appendChild(synRow(synOfMatch(g.traits, board, mSet), false, 8));
    var mini = el("div", "mini sm");
    board.sort(function (a, b) { return (b.cost - a.cost) || (b.star - a.star); }).forEach(function (u) { mini.appendChild(miniUnit({ name: u.u, cost: u.cost, star: u.star, icon: u.icon, old: u.old, set: u.set, items: u._ii || u.i.map(function (n) { return { name: n }; }) }, true)); });
    c.appendChild(mini);
    return c;
  }
  function pwChart(M) {
    M = M || POWER;
    var box = document.getElementById("pw-chart"); box.innerHTML = "";
    var D = M && M.dist; if (!D) { box.hidden = true; return; }
    box.hidden = false;
    var sc = M.scale || 24, st = D.step || 6, lo = 100 - 9 * st, hi = 100 + 11 * st;
    var bins = [], x0 = lo, x1 = hi + st;
    D.bins.forEach(function (b) { var e = Math.min(hi, Math.max(lo, b[0])), last = bins[bins.length - 1]; if (last && last[0] === e) last[1] += b[1]; else bins.push([e, b[1]]); });
    var W = 360, H = 168, L = 8, R = 8, T = 10, B = 26, max = Math.max.apply(null, bins.map(function (b) { return b[1]; }));
    var X = function (v) { return L + (Math.min(x1, Math.max(x0, v)) - x0) / (x1 - x0) * (W - L - R); }, Yb = H - B - 34, Y = function (c) { return T + (1 - c / max) * (Yb - T); };
    var ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "pwd-svg"); svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "덱파워 분포. 평균 100");
    var mk = function (tag, at, txt) { var e = document.createElementNS(ns, tag); for (var k in at) e.setAttribute(k, at[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; };
    var defs = document.createElementNS(ns, "defs"); defs.innerHTML = '<linearGradient id="pwRb" x1="0" x2="1"><stop offset="0" stop-color="#ff4d6d"/><stop offset=".3" stop-color="#ffb43d"/><stop offset=".55" stop-color="#3ddc84"/><stop offset=".8" stop-color="#3db8ff"/><stop offset="1" stop-color="#9b6bff"/></linearGradient>'; svg.appendChild(defs);
    [100 - 2 * sc, 100 - sc, 100, 100 + sc, 100 + 2 * sc].forEach(function (v) { mk("line", { x1: X(v), x2: X(v), y1: T, y2: Yb, class: "pwd-grid" }); mk("text", { x: X(v), y: Yb + 13, class: "pwd-ax", "text-anchor": "middle" }, v); });
    var share = function (lim) { return bins.reduce(function (a, b) { return a + (pwPredOfPower(b[0] + st / 2, M) <= lim ? b[1] : 0); }, 0) / D.n * 100; };
    var cap = el("p", "pwd-cap"), verTag = M.pbe ? ("S" + (M.set || "") + " PBE") : ("S" + (M.set || "") + (M.patch && M.patch.length ? " (" + M.patch[0] + ")" : ""));
    var def = verTag + " 평균 100 (" + (M.n || 0).toLocaleString() + "판) · 예상 1.5등 이내 " + share(1.5).toFixed(1) + "% · 1.3등 이내 " + share(1.3).toFixed(1) + "%";
    cap.textContent = def;
    var on = null;
    bins.forEach(function (b) {
      var bw = (W - L - R) / ((x1 - x0) / st) - 2, x = X(b[0]) + 1, y = Y(b[1]), cls = pwCls(b[0] + st / 2, M);
      var r = mk("rect", { x: x, y: y, width: bw, height: Math.max(0, Yb - y), rx: 2, class: "pwd-bar " + cls });
      if (cls === "q1") r.style.fill = "url(#pwRb)"; else if (cls === "q0") r.style.fill = "#3b1f6b";
      var hit = mk("rect", { x: x - 1, y: T, width: bw + 2, height: Yb - T, fill: "transparent", class: "pwd-hit" });
      hit.addEventListener("click", function () {
        if (on) on.classList.remove("on");
        if (on === r) { on = null; cap.textContent = def; return; }
        on = r; r.classList.add("on");
        var lab = b[0] === lo ? (lo + st) + " 미만" : b[0] === hi ? hi + " 이상" : b[0] + "~" + (b[0] + st - 1);
        cap.textContent = "덱파워 " + lab + " · 예상 " + pwPredOfPower(b[0] + st / 2, M).toFixed(1) + "등 · 전체 덱의 " + (b[1] / D.n * 100).toFixed(1) + "%";
      });
    });
    mk("line", { x1: L, x2: W - R, y1: Yb, y2: Yb, class: "pwd-base" });
    var yr = H - 14;
    mk("text", { x: L, y: yr - 14, class: "pwd-ax" }, "등수별 평균");
    D.byPl.forEach(function (v, i) {
      mk("circle", { cx: X(v), cy: yr, r: 6, class: "pwd-pl pl" + Math.min(5, i + 1) });
      mk("text", { x: X(v), y: yr + 3, class: "pwd-pln", "text-anchor": "middle" }, i + 1);
    });
    box.appendChild(svg); box.appendChild(cap);
  }

  function pwRender() {
    pwSyncTabs();
    if (LIVE_SET_ID === SET_ID && pwSrc === "top" && POWER && POWER.off && PW_TOP_S19 && POWER_S19) pwSrc = "s19";
    var box = document.getElementById("pw-list"), note = document.getElementById("pw-note"), bandBox = document.getElementById("pw-band");
    document.querySelectorAll("#pw-src button").forEach(function (b) { b.classList.toggle("on", b.dataset.s === pwSrc); });
    pwChart(pwSrc === "s19" ? POWER_S19 : POWER);
    bandBox.innerHTML = ""; bandBox.hidden = pwSrc !== "top";
    if (pwSrc === "s19") {
      if (!PW_TOP_S19 || !POWER_S19) { box.innerHTML = ""; box.appendChild(el("p", "empty", "불러오는 중")); return; }
      var s19Set = +(POWER_S19.set || guideSetNum());
      var list19 = (PW_TOP_S19.top.all || []).map(function (g) { return { pw: g.pw, who: g.who, tier: g.tier || "PBE", reg: "pbe1", pl: g.pl, level: g.lv, t: g.t, set: s19Set, units: pwRawUnits(g.u), traits: pwRawTraits(g.tr) }; });
      var b19 = POWER_S19.pbe_build && POWER_S19.pbe_build.since ? (" " + POWER_S19.pbe_build.since.replace(/^\d{4}-0?/, "").replace(/-0?/, "/") + " 빌드") : "";
      note.textContent = s19Set + "시즌 PBE" + b19 + " · " + updAt(PW_TOP_S19.updated) + " · 출처 롤체지지 PBE";
      box.innerHTML = "";
      if (!list19.length) { box.appendChild(el("p", "empty", "아직 기록이 없어요")); return; }
      list19.forEach(function (g, i) { box.appendChild(pwCard(g, i)); });
      return;
    }
    if (LIVE_SET_ID !== SET_ID && !OLD) { box.innerHTML = ""; box.appendChild(el("p", "empty", "불러오는 중")); loadOld().then(pwRender); return; }
    if (pwSrc === "top") {
      if (!PW_TOP) { box.innerHTML = ""; box.appendChild(el("p", "empty", "불러오는 중")); return; }
      PW_TOP.bands.forEach(function (b) {
        var x = el("button", b[0] === pwBand ? "on" : null, b[1]); x.type = "button";
        x.addEventListener("click", function () { pwBand = b[0]; pwRender(); }); bandBox.appendChild(x);
      });
      var topSet = parseSetNum(POWER && POWER.set) || liveSetNum();
      var list = (PW_TOP.top[pwBand] || []).map(function (g) { return { pw: g.pw, who: g.who, tier: g.tier, reg: "kr", pl: g.pl, level: g.lv, t: g.t, set: topSet, units: pwRawUnits(g.u), traits: pwRawTraits(g.tr) }; });
      var pTag = POWER && POWER.patch && POWER.patch.length ? (POWER.patch[0] + " 패치 ") : "";
      note.textContent = pTag + "최근 7일 · " + updAt(PW_TOP.updated) + " · 출처 롤체지지";
      box.innerHTML = "";
      if (!list.length) { box.appendChild(el("p", "empty", "아직 기록이 없어요")); return; }
      list.forEach(function (g, i) { box.appendChild(pwCard(g, i)); });
      return;
    }
    box.innerHTML = ""; box.appendChild(el("p", "empty", LIVE ? "불러오는 중" : "그마·챌 최근 1등은 앱이나 PC 웹에서 볼 수 있어요"));
    if (!LIVE) return;
    winLoad(false).then(function (all) {
      var list = all.map(function (g) { var r = boardPower(g.raw, g.traits, g.level, g.set) || {}; return { pw: r.power || 0, who: g.who, tier: (TIER_KO[g.tier] || g.tier), reg: "kr", pl: 1, level: g.level, t: g.t, set: g.set, units: g.raw, traits: g.traits }; })
        .sort(function (a, b) { return b.pw - a.pw; });
      note.textContent = "그마·챌 최근 1등 " + list.length + "판 · 출처 롤체지지";
      box.innerHTML = "";
      list.forEach(function (g, i) { box.appendChild(pwCard(g, i)); });
    }).catch(function (e) { box.innerHTML = ""; box.appendChild(el("p", "empty", "불러오지 못했어요. 잠시 후 다시 시도해 주세요")); });
  }

  function pwCompareCard(meP, mePw, opP, opPw, opName) {
    var box = el("div", "lb-cmpbox");
    var hd = el("div", "lb-cmphd");
    var diffPw = mePw.power - opPw.power;
    hd.appendChild(el("b", null, "나 #" + meP.placement + " (" + mePw.power + ") vs " + opName + " #" + opP.placement + " (" + opPw.power + ")"));
    hd.appendChild(el("span", "lb-cmpd " + (diffPw >= 0 ? "good" : "bad"), (diffPw >= 0 ? "+" : "") + diffPw + "점"));
    box.appendChild(hd);
    var sub = el("div", "lb-cmpsub");
    sub.appendChild(el("span", null, "필드 가치 " + mePw.val + "G vs " + opPw.val + "G (" + (mePw.val - opPw.val >= 0 ? "+" : "") + (mePw.val - opPw.val) + "G)"));
    sub.appendChild(el("span", null, "예상 " + mePw.pred.toFixed(1) + "등 vs " + opPw.pred.toFixed(1) + "등"));
    box.appendChild(sub);
    var mMap = {}, oMap = {};
    (mePw.parts || []).forEach(function (x) { mMap[x[0]] = x[1]; });
    (opPw.parts || []).forEach(function (x) { oMap[x[0]] = x[1]; });
    var axes = ["레벨", "유닛", "템", "캐리 템", "시너지"];
    var maxAbs = 12;
    axes.forEach(function (k) {
      maxAbs = Math.max(maxAbs, Math.abs(mMap[k] || 0), Math.abs(oMap[k] || 0), Math.abs((mMap[k] || 0) - (oMap[k] || 0)));
    });
    var diffs = [];
    var rows = el("div", "lb-cmprows");
    axes.forEach(function (k) {
      var mv = mMap[k] || 0, ov = oMap[k] || 0, df = mv - ov;
      diffs.push([k, df]);
      var r = el("div", "lb-cmpr");
      r.appendChild(el("span", "lb-cmpk", k));
      r.appendChild(el("span", "lb-cmpv", (mv >= 0 ? "+" : "") + mv));
      var bar = el("div", "lb-cmpbar");
      var w = Math.min(50, Math.round(Math.abs(df) / maxAbs * 50));
      var fill = el("i", df >= 0 ? "good" : "bad");
      fill.style.width = w + "%";
      if (df >= 0) fill.style.left = "50%"; else fill.style.right = "50%";
      bar.appendChild(fill);
      r.appendChild(bar);
      r.appendChild(el("span", "lb-cmpv", (ov >= 0 ? "+" : "") + ov));
      r.appendChild(el("b", "lb-cmpdf " + (df > 0 ? "good" : df < 0 ? "bad" : ""), (df > 0 ? "+" : "") + df));
      rows.appendChild(r);
    });
    box.appendChild(rows);
    var weak = diffs.filter(function (x) { return x[1] <= -3; }).sort(function (a, b) { return a[1] - b[1]; }).slice(0, 2);
    var strong = diffs.filter(function (x) { return x[1] >= 3; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 2);
    var msg = "";
    if (diffPw < 0 && weak.length) msg = "가장 큰 격차: " + weak.map(function (x) { return x[0] + " (" + x[1] + ")"; }).join(" · ");
    else if (diffPw > 0 && strong.length) msg = "우위 항목: " + strong.map(function (x) { return x[0] + " (+" + x[1] + ")"; }).join(" · ");
    else msg = "전체 보드 힘이 거의 비슷해요";
    box.appendChild(el("p", "lb-cmpmsg", msg));
    return box;
  }

  function lobbyView(m, me) {
    var box = el("div", "lobby");
    box.appendChild(el("p", "sub", "불러오는 중"));
    var src = m._lobby ? Promise.resolve({ info: { participants: m._lobby }, _dak: true }) : viaApp(m.match_data_url);
    src.then(function (md) {
      var mSet = detectMatchSet(m) || detectMatchSet(md && md.info);
      if (!isGuideSet(mSet) && !OLD) return loadOld().then(function () { return md; });
      return md;
    }).then(function (md) {
      box.innerHTML = "";
      var mSet = detectMatchSet(m) || detectMatchSet(md && md.info);
      var info = (md._metatft || {}).participant_info || [];
      var names = {}; info.forEach(function (p) { names[p.puuid] = p; });
      var parts = md.info.participants.slice().sort(function (a, b) { return a.placement - b.placement; });
      var canPw = !pwOtherSet(m.patch, mSet);
      var meP = parts.filter(function (p) { return p.puuid === me; })[0] || null;
      var mePw = canPw && meP ? boardPower(meP.units, meP.traits, meP.level, mSet) : null;
      if (mePw && (!mePw.parts || mePw.power == null)) mePw = null;
      var lbs = canPw ? lobbyPowerStats(m._lobby ? m : { _lobby: parts, patch: m.patch, placement: meP ? meP.placement : m.placement }, me, mSet) : null;
      if (lbs) {
        var lsum = el("div", "lb-sum");
        var bits = ["로비 평균 <b>" + Math.round(lbs.avg) + "</b>", "상위 4명 " + Math.round(lbs.top4), "바닥(하위 4명) " + Math.round(lbs.bot4)];
        if (lbs.pct) bits.push("로비 " + lbs.pct.label);
        if (lbs.diff != null) bits.push("내 보드 <b class='" + (lbs.diff >= 4 ? "good" : lbs.diff <= -4 ? "bad" : "") + "'>" + (lbs.diff >= 0 ? "+" : "") + Math.round(lbs.diff) + "</b>");
        if (lbs.relPred != null) bits.push("로비 예상 <b>" + lbs.relPred.toFixed(1) + "등</b>");
        lsum.innerHTML = bits.map(function (x) { return "<span>" + x + "</span>"; }).join("");
        box.appendChild(lsum);
      }
      parts.forEach(function (p) {
        var pi = names[p.puuid] || (p.rating ? { ranked: { rating_text: p.rating } } : {}), rid = p.riotIdGameName ? p.riotIdGameName + "#" + p.riotIdTagline : (p.riot_id || pi.riot_id || "?");
        var shortNm = rid.split("#")[0];
        var row = el("div", "lb-row" + (p.puuid === me ? " me" : ""));
        row.appendChild(el("span", "lb-pl " + plCls(p.placement), p.placement));
        var mid = el("div", "lb-mid");
        var nm = el("button", "lb-name", shortNm); nm.type = "button";
        nm.addEventListener("click", function () { rkProfile(rid, null, m._reg || rkReg); window.scrollTo(0, 0); });
        var top = el("div", "lb-top"); top.appendChild(nm);
        var rt = pi.ranked && pi.ranked.rating_text;
        var tsm = el("small", null, p.level + "렙" + (rt ? " · " + (md._dak ? tierText(rt).replace(/ · \d+LP$/, "") : tierText(rt, true)) : ""));
        top.appendChild(tsm);
        var pt = canPw ? powerTag(p.units, p.traits, p.level, true, mSet) : null; if (pt) top.appendChild(pt);
        var opPw = canPw && mePw && p.puuid !== me ? boardPower(p.units, p.traits, p.level, mSet) : null;
        var cmpSlot = null;
        if (opPw && opPw.parts && opPw.power != null) {
          var cb = el("button", "lb-cmpbtn", "비교"); cb.type = "button";
          cmpSlot = el("div", "lb-cmpslot");
          cb.addEventListener("click", function () {
            if (cmpSlot.firstChild) { cmpSlot.innerHTML = ""; cb.classList.remove("on"); cb.textContent = "비교"; return; }
            cmpSlot.appendChild(pwCompareCard(meP, mePw, p, opPw, shortNm));
            cb.classList.add("on"); cb.textContent = "닫기";
          });
          top.appendChild(cb);
        }
        mid.appendChild(top);
        if (cmpSlot) mid.appendChild(cmpSlot);
        var board = mtBoard(p.units, mSet);
        mid.appendChild(dkLine(board, p.traits, "sm", !isGuideSet(mSet), mSet));
        mid.appendChild(synRow(synOfMatch(p.traits, board, mSet), false, 7));
        var mini = el("div", "mini sm");
        board.sort(function (a, b) { return (b.cost - a.cost) || (b.star - a.star); }).forEach(function (u) { mini.appendChild(miniUnit({ name: u.u, cost: u.cost, star: u.star, icon: u.icon, old: u.old, set: u.set, items: u._ii || u.i.map(function (n) { return { name: n }; }) }, true)); });
        mid.appendChild(mini);
        row.appendChild(mid); box.appendChild(row);
      });
      var M = pwModel(mSet);
      if (M && !M.off && canPw) box.appendChild(el("p", "pw-note", "필드 가치는 필드 유닛의 가격 합, 덱파워는 최종 덱의 강함이에요. 100이 평균이에요" + (pwOld(m.patch, mSet) ? ". " + m.patch + " 판이라 덱파워는 지금 패치 기준이에요" : "")));
    }).catch(function (e) { box.innerHTML = ""; box.appendChild(el("p", "sub", "로비 정보를 불러오지 못했어요")); });
    return box;
  }

  /* ---- 추천 덱 일반 완성 덱파워 & 현실 고점 (site/deck_power.json · 4~7코 3성·찬템·프리즘 제외) ---- */
  var DECK_PW = null;
  function deckPwOf(kind, key) {
    if (!DECK_PW || DECK_PW.off || !key) return null;
    var map = DECK_PW[kind];
    return (map && map[String(key)]) || null;
  }
  // 덱 대표 덱파워 (2026-11-29 사용자: "좀 잘 풀린 판 기준으로 다시 표기"): 이 덱으로 4등 안에 든 실제 판의 중앙값(순방 판).
  // 실제 판이 모자라면 일반 완성(std)으로 표시 (+1렙 고점 cap을 쓰면 판수 0인 D티어 덱이 순방 판 위로 역전하던 문제 수정)
  function deckPwMain(dp) {
    if (!dp || !dp.std || dp.std.pw == null) return null;
    var e = dp.emp;
    if (e && e.g != null) return { pw: e.g, pred: e.gpred, p1: e.gp1, p4: e.gp4, src: "g", n: e.gn, lab: "순방" };  // 폰 목록 칸이 좁아 두 글자 (상세·PC는 "순방 판")
    return { pw: dp.std.pw, pred: dp.std.pred, p1: dp.std.p1, p4: dp.std.p4, src: "std", lab: "완성" };
  }
  function deckPwChip(dp) {
    var mn = deckPwMain(dp); if (!mn) return null;
    var s = dp.std, c = dp.cap, e = dp.emp;
    var sp = el("span", "dk-pwchip " + pwClsP(mn.pred, mn.pw), (mn.src === "g" ? "덱파워" : mn.lab) + " " + mn.pw);
    var tip = (mn.src === "g" ? "순방 판 덱파워 " + mn.pw + " (이 덱으로 4등 안에 든 실제 " + mn.n + "판 중앙값) · " : "") + "일반 완성 덱파워 " + s.pw + " (" + s.lv + "렙 · 일반 " + s.ni + "템 · 예상 " + s.pred.toFixed(1) + "등)";
    if (c && c.pw != null) tip += " · 현실 고점 " + c.pw + " (" + c.lv + "렙)";
    if (e && e.n >= 10) tip += " · 실전 완성 " + e.med + "~" + e.p75 + " (" + e.n + "판)";
    sp.title = tip;
    return sp;
  }
  function dkPowerBox(dp) {
    if (!dp || !dp.std || dp.std.pw == null) return null;
    var s = dp.std;
    // 한 줄에 숫자 두 개만 (2026-12-02 사용자: "덱 눌러서 들어가면 너무 화면 차지를 많이 해, 2개 정도로 작게"):
    // 대표 숫자(순방 판, 없으면 현실 고점) + 일반 완성. 기준 보드·항목별 점수는 접어 둔다
    var mn = deckPwMain(dp);
    var wrap = el("div", "dk-pwbox mini");
    var row = el("div", "dk-pwrow");
    row.appendChild(el("span", "dk-pwlbl", "덱파워"));
    function val(k, title, obj, big) {
      var v = el("span", "dk-pwv" + (big ? " main" : "")); v.dataset.k = k;
      v.appendChild(el("b", "dk-pwbig " + pwClsP(obj.pred, obj.pw), String(obj.pw)));
      v.appendChild(el("span", "dk-pwt", title + (big && obj.p1 != null ? " · 1등 " + pctTxt(obj.p1) : "")));  // 순방 판은 순방률이 늘 95% 넘어서 1등만
      return v;
    }
    row.appendChild(val(mn.src, mn.src === "g" ? "순방 판" : mn.src === "cap" ? "현실 고점" : "일반 완성", mn, true));
    if (mn.src !== "std") row.appendChild(val("std", "완성", s, false));
    if (mn.src === "g") wrap.title = "순방 판: 이 덱으로 4등 안에 든 실제 " + mn.n + "판의 덱파워 중앙값 · 완성: " + s.lv + "렙 일반 조합템 " + s.ni + "개 기준";

    if ((s.parts && s.parts.length) || (s.holders && s.holders.length)) {
      var det = el("details", "dk-pwdet");
      var smy = el("summary", "dk-pwsum"); smy.appendChild(row); det.appendChild(smy);  // 줄 전체를 누르면 기준 보드·항목별 점수
      var body = el("div", "dk-pwdet-b");
      if (s.parts && s.parts.length) {
        var bd = el("div", "pw-bd dk-pwparts");
        bd.appendChild(el("span", "pw-bdh", "일반 완성 평균 대비"));
        s.parts.forEach(function (x) {
          bd.appendChild(el("span", "pw-pt " + (x[1] > 0 ? "up" : x[1] < 0 ? "dn" : ""), x[0] + " " + (x[1] > 0 ? "+" : "") + x[1]));
        });
        body.appendChild(bd);
      }
      if (s.holders && s.holders.length) {
        var hl = el("div", "dk-pwhs");
        s.holders.forEach(function (h) {
          var row = el("div", "dk-pwh");
          var chip = el("button", "dk-pwh-u"); chip.type = "button"; chip.dataset.unit = h[0];
          var ic = IDX && IDX.units && IDX.units[h[0]];
          if (ic) { var im = img(ic.icon, h[0]); im.dataset.c = ic.cost || 1; chip.appendChild(im); }
          chip.appendChild(el("span", null, h[0]));
          chip.appendChild(el("b", "dk-pwh-st" + (h[1] >= 3 ? " s3" : ""), "★".repeat(Math.min(h[1] || 2, 3))));
          chip.addEventListener("click", function () { openSheet("u", h[0]); });
          row.appendChild(chip);
          var its = el("div", "dk-pwh-its");
          (h[2] || []).forEach(function (inm) {
            var ii = IDX && IDX.items && IDX.items[inm];
            if (ii) {
              var iim = img(ii.icon, inm); iim.title = inm; iim.dataset.item = inm;
              iim.addEventListener("click", function () { openSheet("i", inm); });
              its.appendChild(iim);
            } else {
              its.appendChild(el("span", null, inm));
            }
          });
          row.appendChild(its);
          hl.appendChild(row);
        });
        body.appendChild(hl);
      }
      body.appendChild(el("p", "dk-pwnote", "핵심 3명 3템 + 보조 2템(일반 조합템) · 4~7코스트는 2성 고정 기준이에요"));
      det.appendChild(body);
      wrap.appendChild(det);
    } else wrap.appendChild(row);
    return wrap;
  }

  /* ---- 판 보드가 무슨 덱인지: MetaTFT 덱 묶음(meta.json) 중 가장 비슷한 덱. 유닛마다 코스트 × (템 2개 이상이면 2) 가중치로 겹치는 비율,
     덱의 메인 캐리가 없으면 깎는다. 비슷한 덱이 없으면 제일 높은 시너지 + 메인 캐리로 이름을 짓는다 ---- */
  var DK_VEC = null;
