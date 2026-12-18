  function winLoad(force) {
    if (!LIVE) return Promise.reject(new Error("앱이나 PC 웹에서 이용할 수 있어요"));
    if (WIN && !force && Date.now() - WIN_AT < 120000) return Promise.resolve(WIN);
    return dakGet("recent-win-matches?shard=kr").then(function (r) {
      var lg = {}; (r.summonerLeagues || []).forEach(function (x) { if (x.queueId === 1100) lg[x.puuid] = x; });
      var sm = {}; (r.summoners || []).forEach(function (x) { sm[x.puuid] = x; });
      WIN = (r.matches || []).map(function (m) {
        var p = m.participants[0]; if (!p) return null;
        var l = lg[p.puuid] || {}, w = sm[p.puuid];
        var raw = (p.units || []).map(function (u) { return { character_id: u.character_id, tier: u.tier, itemNames: u.items || [] }; });
        var mSet = detectMatchSet({ season: m.season, patch: m.patchVersion, gameVersion: m.gameVersion, units: raw, traits: p.traits });
        return { t: m.gameCreatedAt, tier: l.tier || "", rank: l.rank || "", who: w ? w.gameName + "#" + w.tagLine : "", level: p.level, traits: p.traits, raw: raw, set: mSet, patch: m.patchVersion || "", season: m.season || "", gameVersion: m.gameVersion || "", board: mtBoard(raw, mSet) };
      }).filter(Boolean).sort(function (a, b) { return b.t - a.t; });
      WIN_AT = Date.now();
      return WIN;
    });
  }

  /* ---- PC 덱 줄 (2026-11-21 사용자: "메타TFT 보고 개선해, PC는 PC대로"): 한 줄에 티어 · 이름·운영 · 시너지와 챔피언(별·템·이름) · 숫자 4칸.
     누르면 그 줄 바로 아래에 상세가 펼쳐진다 (오른쪽 상세 칸 없음). 메타 덱과 19시즌 덱이 같이 쓴다. 폰은 기존 줄 그대로 ---- */
  var PC_TR = { 1: "bronze", 2: "silver", 3: "silver", 4: "gold", 5: "chromatic", 6: "unique" };
  function pcDeckRow(o) {
    var r = el("div", "pcdk dk t-" + o.tier); r.tabIndex = 0; r.setAttribute("role", "button"); r.setAttribute("aria-expanded", "false");
    if (o.id != null) r.dataset.id = o.id;
    r.appendChild(el("span", "dk-tbadge pcdk-tier t-" + o.tier, o.tier === "X" ? "-" : o.tier));
    var nm = el("div", "pcdk-name"); nm.appendChild(o.name);
    if (o.chips && o.chips.length) {  // 운영 방식·완성 레벨·난이도 칩 (2026-11-21 사용자: "5렙 리롤 같은 표시도 강조, 색깔도 칠해, 잘 안 보여")
      var cw = el("div", "pcdk-chips");
      o.chips.forEach(function (c) { cw.appendChild(el("span", "pcdk-chip " + (c[1] || ""), c[0])); });
      nm.appendChild(cw);
    }
    if (o.sub) nm.appendChild(el("div", "pcdk-sub", o.sub));
    r.appendChild(nm);
    var bd = el("div", "pcdk-board");
    if (o.traits && o.traits.length) {
      var tr = el("div", "pcdk-traits");
      o.traits.forEach(function (t) {
        var c = el("span", "trx s-" + t.style); c.title = t.t + " " + t.n; c.dataset.trait = t.t;
        c.addEventListener("click", function (e) { if (openSheet("t", t.t)) { e.stopPropagation(); e.preventDefault(); } });
        var hx = el("span", "hx2"); if (t.img) hx.appendChild(img(t.img, "")); c.appendChild(hx);
        c.appendChild(el("b", null, String(t.n))); tr.appendChild(c);
      });
      bd.appendChild(tr);
    }
    var us = el("div", "pcdk-units");
    o.units.forEach(function (u) {
      var sv = Math.min(u.s || 0, 4);
      var c = el("div", "pcdk-u"); c.title = u.name + (sv >= 3 ? " " + sv + "성" : "");
      c.appendChild(el("span", "pcdk-st" + (sv >= 4 ? " s4" : ""), sv >= 3 ? "★".repeat(sv) : ""));
      var p = el("span", "pcdk-pic"); p.style.setProperty("--cc", COST_C[u.c || 1] || COST_C[1]); if (u.img) p.appendChild(img(u.img, u.name)); c.appendChild(p);
      if (u.lock) { c.appendChild(lockBadge()); c.title += " · 해금 챔피언"; }
      if (u.unit) {
        c.dataset.unit = u.unit;
        c.addEventListener("click", function (e) {
          if (openSheet("u", u.unit)) { e.stopPropagation(); e.preventDefault(); }
        });
      }
      var it = el("span", "pcdk-its");
      (u.items || []).slice(0, 3).forEach(function (x) { if (x[1]) { var im = img(x[1], x[0]); im.title = x[0]; it.appendChild(im); } });
      c.appendChild(it);
      c.appendChild(el("span", "pcdk-un", u.name.replace(/ \([^)]+\)$/, "")));
      us.appendChild(c);
    });
    bd.appendChild(us); r.appendChild(bd);
    var st = el("div", "pcdk-stats");
    o.stats.forEach(function (s) {
      var c = el("div"), b = el("b", null, s[1]);
      if (s[2] === "pick") dkPickGrad(b, +s[1]); else if (s[2] != null) dkGrad(b, s[2]);
      c.appendChild(b); c.appendChild(el("small", null, s[0])); st.appendChild(c);
    });
    r.appendChild(st);
    r.appendChild(el("span", "pcdk-chev"));
    r._toggle = function (noScroll) { pcToggle(r, o.open, noScroll); };
    r.addEventListener("click", function () { r._toggle(false); });
    r.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); r._toggle(false); } });
    return r;
  }
  // 펼치기: 같은 목록에서 하나만 열린다. 다시 누르면 접힌다
  function pcToggle(row, render, noScroll) {
    var list = row.parentNode, was = row.classList.contains("open");
    [].forEach.call(list.querySelectorAll(".pcdk.open"), function (x) { x.classList.remove("open"); x.setAttribute("aria-expanded", "false"); });
    [].forEach.call(list.querySelectorAll(".pcdk-open"), function (x) { pcHome(x); x.remove(); });
    if (was) { if (row.dataset.id && list.id === "mt-rows") { mtCurId = null; metaSave(); } return; }
    var box = el("div", "pcdk-open"); row.parentNode.insertBefore(box, row.nextSibling);
    row.classList.add("open"); row.setAttribute("aria-expanded", "true");
    render(box);
    if (noScroll) return;
    var y = row.getBoundingClientRect().top;
    if (y < 60 || y > innerHeight - 120) window.scrollBy(0, y - 80);
  }
  // 펼친 칸에 옮겨 둔 #mt-detail은 목록을 다시 그리기 전에 제자리로 (지우면 같이 사라진다)
  // 모바일에서 #mt-detail이 이미 #meta 직속으로 열려 있을 때는 숨기지 않는다 (안 그러면 목록·상세가 둘 다 숨겨져 빈 화면이 됨)
  function pcHome(scope) {
    var md = document.getElementById("mt-detail"), sec = document.getElementById("meta");
    if (!md || !sec) return;
    if (scope ? scope.contains(md) : md.parentNode !== sec) { md.hidden = true; sec.appendChild(md); }
  }
  /* ---- 덱 즐겨찾기(★) · 한 줄 메모 · 7일 추세 배지/그래프 (v3.8.0) ---- */
  var MT_FAV_KEY = "tft-guide-deck-fav", MT_MEMO_KEY = "tft-guide-deck-memo";
  var mtFavs = [], mtMemos = {};
  try { var mf = JSON.parse(localStorage.getItem(MT_FAV_KEY) || "[]"); if (Array.isArray(mf)) mtFavs = mf.map(String); } catch (e) {}
  try { var mm = JSON.parse(localStorage.getItem(MT_MEMO_KEY) || "{}"); if (mm && typeof mm === "object") mtMemos = mm; } catch (e) {}
  function deckKeyOf(v) { return v ? String((v.st && v.st.id) || v.id) : ""; }
  function isDeckFav(v) {
    if (!v) return false;
    var k = deckKeyOf(v), k2 = String(v.id);
    return mtFavs.indexOf(k) >= 0 || mtFavs.indexOf(k2) >= 0;
  }
  function toggleDeckFav(v) {
    var k = deckKeyOf(v), k2 = String(v.id);
    var on = isDeckFav(v);
    if (on) mtFavs = mtFavs.filter(function (x) { return x !== k && x !== k2; });
    else mtFavs.unshift(k);
    try { localStorage.setItem(MT_FAV_KEY, JSON.stringify(mtFavs.slice(0, 40))); } catch (e) {}
    if (typeof homeRender === "function") homeRender();
    return !on;
  }
  function deckMemoGet(v) {
    if (!v) return "";
    return mtMemos[deckKeyOf(v)] || mtMemos[String(v.id)] || "";
  }
  function deckMemoSet(v, text) {
    var k = deckKeyOf(v), t = String(text || "").trim();
    if (t) mtMemos[k] = t; else { delete mtMemos[k]; delete mtMemos[String(v.id)]; }
    try { localStorage.setItem(MT_MEMO_KEY, JSON.stringify(mtMemos)); } catch (e) {}
    if (typeof homeRender === "function") homeRender();
  }
  function deckTrendBadge(d) {
    if (!d || d.trd == null || Math.abs(d.trd) < 0.12) return null;
    var up = d.trd < 0;
    var sp = el("span", "dk-trd " + (up ? "up" : "dn"), (up ? "▲ " : "▼ ") + Math.abs(d.trd).toFixed(2));
    sp.title = "최근 2일 평균 등수 변화 (" + (d.trd > 0 ? "+" : "") + d.trd.toFixed(2) + ")";
    return sp;
  }
  function deckTrendChart(d) {
    if (!d || !d.trends || d.trends.length < 3) return null;
    var tr = d.trends, avgs = tr.map(function (x) { return x[1]; });
    var minA = Math.min.apply(null, avgs), maxA = Math.max.apply(null, avgs);
    var pad = Math.max(0.18, (maxA - minA) * 0.25);
    var lo = Math.max(1, minA - pad), hi = Math.min(8, maxA + pad);
    if (hi - lo < 0.4) { lo = Math.max(1, lo - 0.2); hi = Math.min(8, hi + 0.2); }
    var W = 320, H = 112, pL = 28, pR = 16, pT = 18, pB = 24, iw = W - pL - pR, ih = H - pT - pB;
    var xOf = function (i) { return pL + (tr.length > 1 ? (i / (tr.length - 1)) * iw : iw / 2); };
    // 낮은 평균 등수가 더 좋으므로 그래프 위쪽에 위치하도록 y축 반전
    var yOf = function (a) { return pT + ((a - lo) / (hi - lo)) * ih; };
    var pts = tr.map(function (x, i) { return [xOf(i), yOf(x[1]), x]; });
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("class", "dk-trsvg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "최근 7일 평균 등수 추세");
    // 기준선 (상단·하단 + 4.50선)
    [lo, (lo + hi) / 2, hi].forEach(function (v) {
      var y = yOf(v);
      var ln = document.createElementNS(ns, "line");
      ln.setAttribute("x1", pL); ln.setAttribute("x2", W - pR); ln.setAttribute("y1", y.toFixed(1)); ln.setAttribute("y2", y.toFixed(1));
      ln.setAttribute("class", "tr-grid"); svg.appendChild(ln);
      var tx = document.createElementNS(ns, "text");
      tx.setAttribute("x", pL - 4); tx.setAttribute("y", (y + 3).toFixed(1)); tx.setAttribute("text-anchor", "end"); tx.setAttribute("class", "tr-ax");
      tx.textContent = v.toFixed(1); svg.appendChild(tx);
    });
    var rising = d.trd != null ? d.trd <= 0 : (tr[tr.length - 1][1] <= tr[0][1]);
    var col = rising ? "var(--moss)" : "var(--warn)";
    var polyStr = pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var area = document.createElementNS(ns, "polygon");
    area.setAttribute("points", pL + "," + (H - pB) + " " + polyStr + " " + pts[pts.length - 1][0].toFixed(1) + "," + (H - pB));
    area.setAttribute("fill", col); area.setAttribute("fill-opacity", "0.14");
    svg.appendChild(area);
    var pl = document.createElementNS(ns, "polyline");
    pl.setAttribute("points", polyStr); pl.setAttribute("fill", "none"); pl.setAttribute("stroke", col); pl.setAttribute("stroke-width", "2.2"); pl.setAttribute("stroke-linejoin", "round"); pl.setAttribute("stroke-linecap", "round");
    svg.appendChild(pl);
    pts.forEach(function (p, i) {
      var c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", p[0].toFixed(1)); c.setAttribute("cy", p[1].toFixed(1)); c.setAttribute("r", i === pts.length - 1 ? "3.8" : "2.6");
      c.setAttribute("fill", col); svg.appendChild(c);
      if (i === 0 || i === pts.length - 1 || i === Math.floor(pts.length / 2)) {
        var dl = document.createElementNS(ns, "text");
        dl.setAttribute("x", p[0].toFixed(1)); dl.setAttribute("y", H - 6); dl.setAttribute("text-anchor", i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle");
        dl.setAttribute("class", "tr-ax"); dl.textContent = p[2][0].replace("-", "/"); svg.appendChild(dl);
      }
      if (i === 0 || i === pts.length - 1) {
        var vl = document.createElementNS(ns, "text");
        vl.setAttribute("x", p[0].toFixed(1)); vl.setAttribute("y", Math.max(12, p[1] - 6).toFixed(1));
        vl.setAttribute("text-anchor", i === 0 ? "start" : "end"); vl.setAttribute("class", "tr-val");
        vl.textContent = p[2][1].toFixed(2); svg.appendChild(vl);
      }
    });
    var diff = d.trd != null ? d.trd : Number((tr[tr.length - 1][1] - tr[0][1]).toFixed(2));
    var hint = diff <= -0.12 ? "최근 상승세 (평균 " + diff.toFixed(2) + ")" : diff >= 0.12 ? "최근 하락세 (평균 +" + diff.toFixed(2) + ")" : "최근 보합세";
    var box = sec("최근 7일 추세", hint);
    var wrap = el("div", "dk-trbox");
    wrap.appendChild(svg);
    var foot = el("div", "dk-trfoot");
    foot.appendChild(el("span", null, tr[0][0].replace("-", "/") + " " + tr[0][1].toFixed(2) + " → " + tr[tr.length - 1][0].replace("-", "/") + " " + tr[tr.length - 1][1].toFixed(2)));
    foot.appendChild(el("span", null, "선택률 " + tr[0][2].toFixed(2) + " → " + tr[tr.length - 1][2].toFixed(2)));
    wrap.appendChild(foot);
    box.appendChild(wrap);
    return box;
  }

  function deckPwMeta(d, vid) {
    if (typeof deckPwOf !== "function") return null;
    return deckPwOf("meta", (d && d.id) || vid) || (d && d._dpId ? deckPwOf("meta", d._dpId) : null);
  }
  function pcMetaRow(v, basis) {
    var d = v.st, bs = basisSt(d, basis), mc = mainOf(v), pl = perLobby(d, basis), areq = augReq(d);
    var nm = el("div", "mt-name", deckName(v));
    var pre = /^\[([^\]]+)\]/.exec(v.name), req = embReq(d);
    if (pre && !(req && /상징/.test(pre[1]))) nm.insertBefore(el("span", "pre", PRE_KO[pre[1]] || pre[1]), nm.firstChild);
    if (req) nm.insertBefore(embBadge(req), nm.firstChild);
    if (areq) {
      var ab = augReqBadge(areq, false);
      ab.addEventListener("click", function (e) { if (openSheet("a", areq.n)) { e.stopPropagation(); e.preventDefault(); } });
      nm.insertBefore(ab, nm.firstChild);
    }
    if (isDeckFav(v)) nm.insertBefore(el("span", "dk-fav-mk", "★"), nm.firstChild);
    var trb = deckTrendBadge(d); if (trb) nm.appendChild(trb);
    if (deckMemoGet(v)) nm.appendChild(el("span", "dk-memo-mk", "메모"));
    if (v.tag === "hot") nm.appendChild(el("span", "hot", "HOT"));
    var dp = deckPwMeta(d, v.id);
    var chips = (areq ? [[areq.n, "ch-hero"]] : []).concat(d ? [d.style ? [styleKo(d.style), styleCls(d.style)] : null,
      d.level ? [d.level + "렙 완성", "ch-lv"] : null, d.diff ? [DIFF[d.diff], "ch-d" + d.diff] : null] : [])
      .concat([dp && dp.std ? (function (mn) { return [(mn.src === "g" ? "순방 판" : mn.lab) + " " + mn.pw + (mn.src !== "std" ? " · 완성 " + dp.std.pw : ""), "ch-pw " + pwClsP(mn.pred, mn.pw)]; })(deckPwMain(dp)) : null,
        v.guide ? ["가이드", "gd-badge"] : null, v.subs && v.subs.length > 1 ? ["비슷한 덱 " + v.subs.length, "ch-var"] : null]).filter(Boolean);
    var units = starOrder(v.board, mc && mc.u).map(function (b) {
      var ic = IDX.units[b.u] || {};
      return { name: b.u, unit: b.u, lock: !!unlockOf(b.u), c: b.c || ic.cost, s: b.s, img: ic.icon, items: (b.i || []).map(function (n) { return [n, (IDX.items[n] || {}).icon]; }) };
    });
    var traits = (v.syn || []).filter(function (s) { return s.style !== "unique"; }).slice(0, 8).map(function (s) { return { t: s.t, n: s.n, style: s.style, img: IDX.traits[s.t] }; });
    var stats = bs ? [["평균 등수", bs[0].toFixed(2), dkAvgT(bs[0])], ["선택률", pl != null ? pl : "-", pl != null ? "pick" : null], ["승률", bs[2].toFixed(1) + "%", dkWinT(bs[2])], ["순방률", bs[1] + "%", dkTop4T(bs[1])]]
      : [["평균 등수", "-"], ["선택률", "-"], ["승률", "-"], [d ? "판수 부족" : "통계 없음", "-"]];
    var row = pcDeckRow({ id: v.id, tier: basisTier(d, basis), name: nm, chips: chips, traits: traits, units: units, stats: stats,
      open: function (box) { var md = document.getElementById("mt-detail"); box.appendChild(md); metaShow(v.id, true); } });
    if (v.subs && v.subs.length) row.dataset.subs = v.subs.map(function (m) { return m.id; }).join(",");
    return row;
  }

  function mobMetaRow(v, basis) {
    var d = v.st, r = el("button", "mt-row" + (d && d.mine ? " mine" : "")); r.type = "button";
    r.dataset.id = v.id;
    if (v.subs && v.subs.length) r.dataset.subs = v.subs.map(function (m) { return m.id; }).join(",");
    var bt = basisTier(d, basis), bs = basisSt(d, basis), mc = mainOf(v), areq = augReq(d);
    var dp = deckPwMeta(d, v.id);
    r.classList.add("dk", "t-" + bt);
    r.appendChild(dkPortrait(mc, null));
    var mid = el("div", "mt-mid");
    var meta = el("div", "dk-meta");
    meta.appendChild(el("span", "dk-tbadge t-" + bt, bt === "X" ? "-" : bt));
    var mtxt = el("span", "dk-sub");
    if (d && d.style) mtxt.appendChild(styleTag(d.style));
    // 운영 칩은 배경이 있어 '·' 없이 좁은 틈만 (2026-12-02: 360px 폰에서 '9렙 운영 · 어려움 · 선택률 0.34'가 칸을 넘어 잘림)
    var sep = function () { if (!mtxt.textContent) return; if (mtxt.lastChild && mtxt.lastChild.classList && mtxt.lastChild.classList.contains("stc")) mtxt.appendChild(el("i", "stc-gap")); else mtxt.appendChild(document.createTextNode(" · ")); };
    if (areq) { sep(); mtxt.appendChild(el("span", "aug-sub", areq.n)); }
    if (d && d.diff) { sep(); mtxt.appendChild(el("span", "dd" + d.diff, DIFF[d.diff])); }
    var pl = perLobby(d, basis);
    if (pl != null) { sep(); mtxt.appendChild(dkPickGrad(el("span", "dk-pl", "선택률 " + pl), +pl)); }
    if (mtxt.textContent) meta.appendChild(mtxt);
    // 완성 덱파워 칩은 오른쪽 숫자 칸 맨 아래로 (2026-11-29 사용자: "저기다 놓으니까 다른 게 잘려, 오른쪽으로". 운영·난이도·선택률이 '...'로 잘렸음)
    var pwc = dp && mtSort !== "pw" && typeof deckPwChip === "function" ? deckPwChip(dp) : null;
    var trb = deckTrendBadge(d);  // 추세 배지도 오른쪽 숫자 칸으로 (윗줄 글이 잘리지 않게)
    mid.appendChild(meta);
    var nm = el("div", "mt-name", deckName(v));
    var pre = /^\[([^\]]+)\]/.exec(v.name), req = embReq(d);
    if (pre && !(req && /상징/.test(pre[1]))) nm.insertBefore(el("span", "pre", PRE_KO[pre[1]] || pre[1]), nm.firstChild);
    if (req) nm.insertBefore(embBadge(req), nm.firstChild);
    if (areq) nm.insertBefore(augReqBadge(areq, false), nm.firstChild);
    if (isDeckFav(v)) nm.insertBefore(el("span", "dk-fav-mk", "★"), nm.firstChild);
    if (deckMemoGet(v)) nm.appendChild(el("span", "dk-memo-mk", "메모"));
    if (v.guide) nm.appendChild(el("span", "gd-badge", "가이드"));
    if (v.subs && v.subs.length > 1) nm.appendChild(el("span", "tfa-more", "비슷한 덱 " + v.subs.length));
    if (v.tag === "hot") nm.appendChild(el("span", "hot", "HOT"));
    if (d && d.mine) nm.appendChild(el("span", "tag", d.mine));
    if (OVERLAY) {
      nm.prepend(meta.firstChild);
      var styleChip = mtxt.querySelector(".stc");
      if (styleChip) nm.appendChild(styleChip);
    }
    mid.appendChild(nm);
    var rest = starOrder(v.board, mc && mc.u).filter(function (b) { return b !== mc; });
    mid.appendChild(rest.some(function (b) { return (b.s || 0) >= 3; }) ? tfaUnitIcons(rest) : strip(rest.map(function (b) { return b.u; })));
    r.appendChild(mid);
    var num = el("div", "mt-num dk-kpi2");
    if (mtSort === "pw" && dp && dp.std) {
      var mnp = deckPwMain(dp);
      num.appendChild(el("b", "dk-pwkpi " + pwClsP(mnp.pred, mnp.pw), String(mnp.pw)));
      num.appendChild(el("span", "dk-top4", mnp.src === "g" ? "순방 판" : mnp.src === "cap" ? "고점" : "완성"));
    } else if (bs) {
      if (mtSort === "win") {
        num.appendChild(dkGrad(el("b", "dk-avg", bs[2].toFixed(1) + "%"), dkWinT(bs[2])));
        num.appendChild(dkGrad(el("span", "dk-top4", "평균 " + bs[0].toFixed(2)), dkAvgT(bs[0])));
      } else if (mtSort === "top4") {
        num.appendChild(dkGrad(el("b", "dk-top4-hi", bs[1] + "%"), dkTop4T(bs[1])));
        num.appendChild(dkGrad(el("span", "dk-avg-sub", "평균 " + bs[0].toFixed(2)), dkAvgT(bs[0])));
      } else {
        num.appendChild(dkGrad(el("b", "dk-avg", bs[0].toFixed(2)), dkAvgT(bs[0])));
        num.appendChild(dkGrad(el("span", "dk-top4", "승률 " + bs[2].toFixed(1) + "%"), dkWinT(bs[2])));
      }
    } else {
      num.appendChild(el("small", null, d ? "판수 부족" : "통계 없음"));
    }
    if (trb) num.appendChild(trb);
    if (pwc) num.appendChild(pwc);
    r.appendChild(num);
    r.addEventListener("click", function () { metaShow(v.id); });
    return r;
  }

  // 원래 필터 버튼을 그대로 사용해 검색·정렬·저장 동작을 공유한다.
  function overlayFilters() {
    var list = document.getElementById("mt-list-view");
    var bar = el("div", "ol-tools");
    var toggle = el("button", null, "필터");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", "mt-upd ol-options");
    list.querySelector(".mt-bar").id = "ol-options";
    toggle.addEventListener("click", function () {
      var open = list.classList.toggle("ol-open");
      toggle.setAttribute("aria-expanded", String(open));
      var active = chips.querySelector(".on");
      toggle.textContent = open ? "접기" : active ? active.textContent : "필터";
    });
    var chips = document.getElementById("mt-filter");
    ["all", "fav", "collab"].forEach(function (key) {
      var b = chips.querySelector('[data-f="' + key + '"]');
      bar.appendChild(b);
      b.addEventListener("click", function () {
        if (key === "all" || key === "collab") document.getElementById("mt-q").value = "";
      });
    });
    bar.appendChild(document.getElementById("mt-q"));
    bar.appendChild(toggle);
    list.prepend(bar);
  }

  function overlayShortcuts(box, back, board, items, stars, unlock, counter) {
    var bar = el("div", "ol-jumps");
    var menu = document.querySelector("#meta > .deck-seg");
    function jump(label, target) {
      if (!target) return;
      var btn = el("button", null, label);
      btn.type = "button";
      btn.addEventListener("click", function () {
        var y = target.getBoundingClientRect().top + window.scrollY - menu.offsetHeight - 6;
        window.scrollTo(0, Math.max(0, y));
      });
      bar.appendChild(btn);
    }
    var list = el("button", null, "‹ 목록");
    list.type = "button";
    list.addEventListener("click", function () { back.click(); });
    bar.appendChild(list);
    jump("요약", box.querySelector(".dk-toprow"));
    jump("배치", board);
    jump("아이템", items);
    jump("상성", counter);
    jump("3성", stars);
    jump("해금", unlock);
    box.appendChild(bar);
  }

  // 콜라보는 선택한 챔피언을 모두 포함하는 묶음만 남긴다.
  var coChosen = [];
  function collabList(box, query) {
    var rows = META.collab || [];
    var pool = rows.filter(function (g) { return coChosen.every(function (n) { return g.units.indexOf(n) >= 0; }); });
    var filters = el("div", "co-filters");
    var names = Array.from(new Set(pool.reduce(function (a, g) { return a.concat(g.units); }, [])));
    names.sort(function (a, b) { return Number(coChosen.includes(b)) - Number(coChosen.includes(a)) || a.localeCompare(b, "ko"); });
    names.forEach(function (n) {
      if (!coChosen.includes(n) && !matches(n, query)) return;
      var btn = el("button", "co-chip");
      btn.type = "button";
      var ic = IDX.units[n];
      if (ic) btn.appendChild(img(ic.icon, n));
      btn.appendChild(el("span", null, n));
      btn.setAttribute("aria-pressed", String(coChosen.includes(n)));
      btn.onclick = function () {
        coChosen = coChosen.includes(n) ? coChosen.filter(function (x) { return x !== n; }) : coChosen.concat(n);
        document.getElementById("mt-q").value = "";
        metaList();
      };
      filters.appendChild(btn);
    });
    box.appendChild(filters);
    var shown = pool.filter(function (g) { return g.units.some(function (n) { return matches(n, query); }); });
    var info = el("div", "co-info", "에메+ · 3일 · 콜라보 활성 " + shown.length + "개");
    if (coChosen.length) {
      var reset = el("button", null, "초기화");
      reset.onclick = function () { coChosen = []; document.getElementById("mt-q").value = ""; metaList(); };
      info.appendChild(reset);
    }
    box.appendChild(info);
    shown.forEach(function (g) {
      var card = el("details", "co-card"), head = el("summary");
      var icons = strip(g.units);
      icons.querySelectorAll("[data-unit]").forEach(function (i) { delete i.dataset.unit; });
      head.appendChild(icons);
      head.appendChild(el("b", null, g.avg.toFixed(2) + "등"));
      head.appendChild(el("small", null, g.n.toLocaleString() + "판"));
      card.appendChild(head);
      card.addEventListener("toggle", function () {
        if (!card.open || card.children.length > 1) return;
        card.appendChild(el("p", null, g.units.join(" · ")));
        card.appendChild(el("small", null, "레벨별 자주 쓰는 챔피언 · 30판 이상"));
        Object.keys(g.levels).forEach(function (k) {
          var row = el("div", "minirow"); row.appendChild(el("b", null, k + "렙"));
          row.appendChild(strip(g.levels[k])); card.appendChild(row);
        });
      });
      box.appendChild(card);
    });
  }

  function metaList() {
    var box = document.getElementById("mt-rows");
    pcHome();
    metaUpdLabel();
    var q = document.getElementById("mt-q").value.trim();
    var basis = document.getElementById("mt-basis").value;
    var sample = document.getElementById("mt-sample"), total = (META.totals || {})[basis];
    sample.hidden = META.pbe || total >= 16000;  // 분석된 덱 8개 = 한 경기
    sample.textContent = sample.hidden ? "" : BASIS_LABEL[basis] + (total == null
      ? " 통계를 불러오지 못했어요."
      : " 표본이 적어요 · " + Math.floor(total / 8).toLocaleString() + "경기");
    box.innerHTML = "";
    var filterToggle = document.querySelector(".ol-tools [aria-expanded]");
    if (filterToggle) {
      var active = document.querySelector("#mt-filter .on");
      filterToggle.textContent = filterToggle.getAttribute("aria-expanded") === "true" ? "접기" : active ? active.textContent : "필터";
    }
    document.getElementById("mt-q").placeholder = mtFilter === "collab" ? "챔피언 검색" : "챔피언 + 템";
    if (mtFilter === "collab" && META.collab && META.collab.length) {
      sample.hidden = true;
      box.classList.toggle("pc-rows", isWide());
      collabList(box, q);
      return;
    }
    var terms = q.split(/[ ,+]+/).filter(Boolean);
    var matchQ = function (v) {
      if (!terms.length) return true;
      var ar = augReq(v.st);
      var labels = [v.name].concat((v.subs || []).map(function (m) { return m.name; }));
      if (ar) labels.push(ar.n, ar.hero ? "영웅 증강" : "");
      return [v.board, v.gboard].some(function (board) {
        if (!board) return false;
        var words = labels.slice();
        board.forEach(function (b) {
          words.push(b.u);
          words = words.concat(b.i || [], (DB && DB.units[b.u] || {}).traits || []);
        });
        function hit(t) { return words.some(function (w) { return w && matches(w, t); }); }
        return hit(q) || terms.every(hit);
      });
    };
    var list = allViews().filter(function (v) {
      if (!v) return false;
      var d = v.st;
      if (mtFilter === "fav" && !isDeckFav(v)) return false;
      if (mtFilter === "mine" && !(d && d.mine)) return false;
      if (mtFilter === "hero" && !augReq(d)) return false;
      if (mtFilter === "reroll" && !isReroll(d)) return false;
      if ((mtFilter === "8" || mtFilter === "9") && (!d || isReroll(d) || (mtFilter === "8" ? d.level !== 8 : d.level < 9))) return false;
      return matchQ(v);
    }).sort(function (a, b) {  // 그 기준에 판수가 모자란 덱은 맨 아래
      if (mtSort === "pw") {
        var pa = deckPwMeta(a.st, a.id);
        var pb = deckPwMeta(b.st, b.id);
        var ma = pa ? deckPwMain(pa) : null, mb = pb ? deckPwMain(pb) : null;  // 실제 순방 판 있는 덱 먼저 내림차순, 표본 부족(완성)은 아래로 분리
        var ga = ma ? (ma.src === "g" ? 2 : 1) : 0, gb = mb ? (mb.src === "g" ? 2 : 1) : 0;
        if (ga !== gb) return gb - ga;
        var va = ma ? ma.pw : -1, vb = mb ? mb.pw : -1;
        if (va !== vb) return vb - va;
        var sa = pa && pa.std ? pa.std.pw : -1, sb = pb && pb.std ? pb.std.pw : -1;
        if (sa !== sb) return sb - sa;
      }
      if (mtSort === "trend") {
        var tx = a.st && a.st.trd != null ? a.st.trd : 99, ty = b.st && b.st.trd != null ? b.st.trd : 99;
        if (tx !== ty) return tx - ty;
      }
      var x = basisSt(a.st, basis), y = basisSt(b.st, basis);
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
      return mtSort === "win" ? y[2] - x[2] : mtSort === "top4" ? y[1] - x[1] : mtSort === "pick" ? (y[3] || 0) - (x[3] || 0) : x[0] - y[0];
    });
    var unlinked = mtFilter === "all" ? unlinkedGuides().filter(function (v) { return v && matchQ(v); }) : [];
    var wideNow = isWide();
    box.classList.toggle("pc-rows", wideNow);
    list.forEach(function (v) { box.appendChild(wideNow ? pcMetaRow(v, basis) : mobMetaRow(v, basis)); });
    if (unlinked.length) {
      box.appendChild(el("h3", "mt-subhd", "통계 없는 가이드"));
      unlinked.forEach(function (v) { box.appendChild(wideNow ? pcMetaRow(v, basis) : mobMetaRow(v, basis)); });
    }
    if (!list.length && !unlinked.length) {
      box.appendChild(el("p", "empty", mtFilter === "fav" ? "즐겨찾기한 덱이 없어요. 덱 상세에서 ★ 버튼을 눌러 저장해 보세요" : "맞는 덱이 없어요"));
      if (isWide()) document.getElementById("mt-detail").hidden = true;
    } else if (wideNow && mtCurId) {  // PC: 펼쳐 두었던 덱은 다시 그려도 펼친 채로
      var openRow = box.querySelector('.pcdk[data-id="' + mtCurId + '"]');
      if (openRow) openRow._toggle(true);
    }
    if (!wideNow) {
      var ml = document.getElementById("mt-list-view"), md = document.getElementById("mt-detail");
      if (ml && md && ml.hidden && md.hidden) ml.hidden = false;
    }
  }

  function hexBoard(board) {
    var wrap = el("div", "hexboard"), at = {};
    board.forEach(function (u) { if (u.pos) at[u.pos[0] + "," + u.pos[1]] = u; });
    for (var r = 0; r < 4; r++) {
      var row = el("div", "hexrow" + (r % 2 ? " shift" : ""));
      for (var c = 0; c < 7; c++) {
        var u = at[r + "," + c], cellw = el("div", "hxwrap"), hx = el("div", "hx"), inner = el("div", "in");
        if (u) {
          var ic = IDX.units[u.u], cost = u.plant ? "p" : (u.c || (ic && ic.cost) || 1);
          hx.dataset.c = cost;
          if (ic) inner.appendChild(img(ic.icon, u.u));
          cellw.title = u.u + (u.s >= 2 ? " " + Math.min(u.s, 4) + "성" : ""); if (!u.plant) cellw.dataset.unit = u.u;
          if (!u.plant && unlockOf(u.u)) cellw.appendChild(lockBadge());
          if (u.s >= 2) { var sv0 = Math.min(u.s, 4); cellw.appendChild(el("div", "st s" + sv0, "★".repeat(sv0))); }
          cellw.appendChild(el("div", "hxn" + (u.i && u.i.length ? " lift" : ""), u.u.replace(/ /g, "")));
          if (u.i && u.i.length) {
            var its = el("div", "its");
            u.i.forEach(function (n) { var it = IDX.items[n]; if (it) { var im = img(it.icon, n); im.title = n; im.dataset.item = n; its.appendChild(im); } });
            cellw.appendChild(its);
          }
        }
        hx.appendChild(inner); cellw.appendChild(hx); row.appendChild(cellw);
      }
      wrap.appendChild(row);
    }
    return wrap;
  }

  function sec(title, hint) {
    var s = el("div", "mt-sec"), h = el("h4", null, title);
    if (hint) h.appendChild(el("small", null, hint));
    s.appendChild(h); return s;
  }
  function augCard(n, tierNum) {
    var inf = DB && DB.info.a[n], r = inf ? inf.r : ({ 1: "실버", 2: "골드", 3: "프리즘" })[tierNum] || "";
    var c = el("span", "augc"); c.dataset.aug = n;
    if (IDX.augments[n]) { var im = img(IDX.augments[n], ""); im.dataset.r = r; c.appendChild(im); }
    var t = el("span", "augt"); t.appendChild(el("b", null, n));
    t.appendChild(el("small", null, [r, inf && inf.t ? inf.t + "티어" : ""].filter(Boolean).join(" · ")));
    c.appendChild(t);
    return c;
  }
  // 덱 시너지에 맞는 증강: 켜진 시너지 이름이 설명에 들어간 S·A 티어 증강
  function synAugs(syn, skip) {
    if (!DB) return [];
    var keys = syn.filter(function (s) { return s.style !== "unique"; }).slice(0, 3).map(function (s) { return s.t; });
    return Object.keys(DB.info.a).filter(function (n) {
      var a = DB.info.a[n];
      return (a.t === "S" || a.t === "A") && skip.indexOf(n) < 0 && keys.some(function (k) { return a.d.indexOf(k) >= 0 || n.indexOf(k) >= 0; });
    }).sort(function (a, b) { return DB.info.a[a].t.localeCompare(DB.info.a[b].t); }).slice(0, 4);
  }

  // 레벨별 필드: 탭으로 4~10렙 보드를 바꿔 본다. 탭 밑에 그 레벨 라운드(가이드 추천 > MetaTFT 평균)
  function levelBoards(v, d) {
    var wrap = el("div", "lvwrap"), lvs = v.lvs || {}, keys = Object.keys(lvs).map(Number).sort(function (a, b) { return a - b; });
    if (keys.length < 2) { wrap.appendChild(hexBoard(v.board)); return wrap; }
    var when = {};
    if (v.lvup && v.lvup.length) v.lvup.forEach(function (x) { when[x[1]] = /여유/.test(x[0]) ? "여유골드" : x[0].replace(/ /g, "").replace(/~.*$/, ""); });
    else (d && d.timeline || []).forEach(function (x) { if (!/^7-/.test(x[0]) && !when[x[1]]) when[x[1]] = x[0]; });
    var names = function (b) { return b.filter(function (u) { return !u.plant; }).map(function (u) { return u.u; }).sort().join(); };
    var finalKey = names(v.board), cur = keys.filter(function (k) { return names(lvs[k]) === finalKey; }).pop();
    if (cur == null) cur = d && keys.indexOf(d.level) >= 0 ? d.level : keys[keys.length - 1];
    var tabs = el("div", "lvtabs"), bar = el("div", "lvbar"), slot = el("div");
    var variants = (d && d.variants) || {};
    var picks = el("div", "lv-picks"), stage = el("div", "lv-stage");
    var copySlot = el("div", "lv-code");
    slot.className = "lv-field";
    function paint(b) {
      bar.innerHTML = "";
      bar.appendChild(synRow(synOf(b), false, 0, true));
      var units = b.filter(function (u) { return !u.plant; }).map(function (u) { return u.u; });
      var code = codeOfNames(units);
      copySlot.innerHTML = "";
      if (code) copySlot.appendChild(codeButton(code, "코드", null, codeMiss(units)));
      if (!copySlot.parentNode || copySlot.parentNode === bar) bar.appendChild(copySlot);
      slot.innerHTML = "";
      slot.appendChild(hexBoard(b));
    }
    function show(k) {
      cur = k;
      [].forEach.call(tabs.children, function (b) { b.classList.toggle("on", +b.dataset.lv === k); });
      var base = names(lvs[k]) === finalKey ? v.board : lvs[k];
      var baseNames = base.filter(function (u) { return !u.plant; }).map(function (u) { return u.u; });
      picks.innerHTML = "";
      function pick(b, title, stat) {
        var btn = el("button", "lv-pick");
        btn.type = "button";
        btn.appendChild(el("b", null, title));
        if (stat) btn.appendChild(el("small", null, stat));
        btn.dataset.board = names(b);
        btn.setAttribute("aria-pressed", String(!picks.children.length));
        btn.addEventListener("click", function () {
          [].forEach.call(picks.children, function (x) { x.setAttribute("aria-pressed", String(btn === x)); });
          paint(b);
        });
        picks.appendChild(btn);
      }
      pick(base, "기본 배치", v.guide ? "공략" : "추천");
      (variants[k] || []).forEach(function (row) {
        var add = [], b = row[0].map(function (cell) {
          var old = base.find(function (u) { return u.u === cell[0]; });
          if (!old) add.push(cell[0]);
          return Object.assign({}, old || { u: cell[0], i: [] }, { pos: cell.slice(1) });
        });
        if (names(b) === names(base)) return;
        var label = add.join(" · ") || "다른 구성";
        var removed = baseNames.filter(function (n) { return !b.some(function (u) { return u.u === n; }); });
        pick(b, removed.length === 1 && add.length === 1 ? removed[0] + " → " + label : "+ " + label, row[1].toFixed(2) + "등 · " + row[2].toLocaleString() + "판");
        picks.lastChild.title = removed.join(" · ") + " → " + label;
      });
      picks.hidden = picks.children.length < 2;
      stage.classList.toggle("has-picks", !picks.hidden);
      picks.scrollTop = 0; picks.scrollLeft = 0;
      paint(base);
    }
    keys.forEach(function (k) {
      var b = el("button", null, k + "렙"); b.type = "button"; b.dataset.lv = k;
      if (when[k]) b.appendChild(el("small", null, when[k]));
      b.addEventListener("click", function () { show(k); });
      tabs.appendChild(b);
    });
    wrap.appendChild(tabs); wrap.appendChild(bar); stage.appendChild(picks); stage.appendChild(slot); wrap.appendChild(stage);
    show(cur);
    return wrap;
  }

  // 리롤 덱 3성·4성 목표 요약 카드 (#meta · #tfa 상세 공용)
  function starGoalBox(board, metaStars) {
    var byMeta = {}, list = [], seen = {};
    (metaStars || []).forEach(function (x) { byMeta[x[0]] = x; });
    (board || []).forEach(function (b) {
      if (!b || b.plant || seen[b.u]) return;
      var ms = byMeta[b.u], sv = Math.max(b.s || b.star || 0, ms ? ms[1] : 0);
      if (sv < 3) return;
      seen[b.u] = 1;
      list.push({ u: b.u, s: Math.min(sv, 4), pct: ms ? ms[2] : 0, avg: ms ? ms[3] : null, its: (b.i || []).length });
    });
    if (!list.length) return null;
    list.sort(function (a, b) { return (b.s - a.s) || (b.pct - a.pct) || (b.its - a.its); });
    var has4 = list.some(function (x) { return x.s >= 4; });
    var wrap = el("div", "dk-stars");
    var hd = el("div", "dk-stars-h");
    hd.appendChild(el("b", null, has4 ? "4성 · 3성 목표" : "3성 목표"));
    hd.appendChild(el("small", null, "리롤 핵심 · 그 외 2성"));
    wrap.appendChild(hd);
    var row = el("div", "dk-stlist");
    list.forEach(function (x) {
      var bt = el("button", "dk-stchip"); bt.type = "button"; bt.dataset.unit = x.u;
      var ic = IDX.units[x.u];
      if (ic) { var im = img(ic.icon, x.u); im.dataset.c = ic.cost || 1; bt.appendChild(im); }
      bt.appendChild(el("span", "dk-stnm", x.u));
      bt.appendChild(el("b", "dk-stlv" + (x.s >= 4 ? " s4" : ""), x.s + "성"));
      if (x.pct > 0) {
        bt.appendChild(el("small", null, x.pct + "%" + (x.avg != null ? " · " + x.avg.toFixed(2) : "")));
        bt.title = x.u + " " + x.s + "성 달성률 " + x.pct + "%" + (x.avg != null ? " (달성 시 평균 " + x.avg.toFixed(2) + ")" : "");
      }
      bt.addEventListener("click", function () { openSheet("u", x.u); });
      row.appendChild(bt);
    });
    wrap.appendChild(row);
    return wrap;
  }

  // 스미치(9렙 · 고유 특성 제외 9특성 이상) 해금 루트 자동 계산 카드 (#meta · #tfa 상세 공용)
  function hasSmeech(board) {
    return (board || []).some(function (b) { return b && !b.plant && b.u === "스미치"; });
  }
  function academyUsesSmeech(c) {
    return c && (hasSmeech(c.board) || hasSmeech(c.cap) ||
      (c.tips || []).some(function (x) { return String(x[1] || "").indexOf("스미치") >= 0; }));
  }
  function metaSmeechRouteBox(v, detail, academy) {
    var levels = v.lvs || {}, raw = (v.st && v.st.lvb) || {};
    if (hasSmeech(detail)) return smeechRouteBox(detail);
    var nine = [levels[9], raw[9], v.board].find(hasSmeech);
    if (nine) return smeechRouteBox(nine, nine === v.board ? "메타 기본 배치" : "9렙 배치");
    // 10렙 완성 덱에서 스미치만 빼면 임시 기물을 넣을 자리가 없다.
    if (hasSmeech(levels[10]) || hasSmeech(raw[10])) {
      return smeechRouteBox(levels[8] || raw[8] || detail, "10렙에 스미치 투입 · 8렙 기준");
    }
    if (academyUsesSmeech(academy)) return smeechRouteBox(tfaUniqBoard(academy.board), "아카데미 공략 기준");
    return null;
  }
  function smeechRouteBox(board, source) {
    if (!DB || !GUIDES || !board || !board.length) return null;
    var base = [], seen = {}, starMap = {}, hasItem = {};
    board.forEach(function (b) {
      if (!b || b.plant || !b.u) return;
      if (b.u === "스미치") return;
      var du = DB.units[b.u];
      if (!du || !du.cost) return;  // 0코 소환물 제외
      if (!seen[b.u]) { seen[b.u] = 1; base.push(b.u); }
      var st = b.s || b.star || 2;
      if (!starMap[b.u] || st > starMap[b.u]) starMap[b.u] = st;
      if ((b.i || []).length) hasItem[b.u] = 1;
    });
    if (!base.length) return null;

    var tMin = {};
    // 연구실과 같은 시즌 특성표 사용. DB 분류에서는 R&B가 고유로 잘못 잡힌다.
    if (S19 && S19.traits) S19.traits.forEach(function (t) {
      if (!t.uniq && t.steps.length) tMin[t.n] = t.steps[0].m;
    });
    else Object.keys(GUIDES.styles || {}).forEach(function (t) {
      if (t !== "R&B" && (DB.info.t[t] || {}).type === "unique") return;
      var steps = GUIDES.styles[t];
      if (!steps || !steps.length) return;
      tMin[t] = t === "비치 팝" ? 3 : steps[0][0];
    });
    function activeOf(names) {
      var cnt = {}, list = [], map = {};
      names.forEach(function (nm) {
        var du = DB.units[nm]; if (!du) return;
        var st = starMap[nm] || 1;
        (du.traits || []).forEach(function (t) {
          if (tMin[t] == null) return;
          cnt[t] = (cnt[t] || 0) + (t === "K/DA" ? st : 1);
        });
      });
      Object.keys(cnt).forEach(function (t) { if (cnt[t] >= tMin[t]) { list.push(t); map[t] = 1; } });
      return { n: list.length, list: list, map: map };
    }
    var cur = activeOf(base);
    var pool = Object.keys(DB.units).filter(function (nm) {
      var du = DB.units[nm];
      return du && du.cost >= 1 && du.cost <= 5 && nm !== "스미치" && !seen[nm] && !unlockOf(nm);
    }).sort(function (a, b) { return (DB.units[a].cost - DB.units[b].cost) || a.localeCompare(b, "ko"); });

    function uBtn(nm) {
      var bt = el("button", "dk-sm-u"); bt.type = "button"; bt.dataset.unit = nm;
      var ic = IDX && IDX.units[nm];
      if (ic) { var im = img(ic.icon, nm); im.dataset.c = ic.cost || 1; bt.appendChild(im); }
      bt.appendChild(document.createTextNode(nm));
      bt.addEventListener("click", function () { openSheet("u", nm); });
      return bt;
    }

    var wrap = el("div", "dk-sm");
    var hd = el("div", "dk-sm-h");
    var ht = el("div", "dk-sm-t");
    if (IDX && IDX.units["스미치"]) ht.appendChild(img(IDX.units["스미치"].icon, "스미치"));
    ht.appendChild(el("b", null, "스미치 해금 루트 (9렙 · 9특성)"));
    hd.appendChild(ht);
    if (base.length <= 8) hd.appendChild(el("span", "dk-sm-b", "기본 " + cur.n + "특성"));
    wrap.appendChild(hd);

    if (source) wrap.appendChild(el("p", "dk-sm-ft", source + " · " + base.join(" · ")));
    var kda = base.filter(function (nm) { return DB.units[nm].traits.indexOf("K/DA") >= 0; });
    wrap.appendChild(el("p", "dk-sm-ft", "고유 특성·상징 제외" + (kda.length ? " · K/DA 별 합계 3개부터 활성화" : "")));
    function conditionOnly() {
      wrap.appendChild(el("p", "dk-sm-sub", "9레벨에 스미치 없이 특성 9개 이상을 활성화하세요."));
      return wrap;
    }
    if (base.length > 8) return conditionOnly();

    // 1) 기본 유닛만으로 이미 9특성 이상
    if (cur.n >= 9) {
      wrap.appendChild(el("p", "dk-sm-sub", "기본 " + base.length + "유닛으로 이미 " + cur.n + "특성이에요. 9레벨에 이 조합으로 해금 조건을 충족해요"));
      return wrap;
    }

    // 2) 교체 없이 9레벨에 1장만 추가해서 9특성 달성
    var addGroups = {}, addOrder = [];
    pool.forEach(function (nm) {
      var r = activeOf(base.concat([nm]));
      if (r.n < 9) return;
      var added = r.list.filter(function (t) { return !cur.map[t]; });
      var key = added[0] || "추가";
      if (!addGroups[key]) { addGroups[key] = []; addOrder.push(key); }
      if (addGroups[key].length < 4) addGroups[key].push(nm);
    });
    if (addOrder.length) {
      addOrder.sort(function (a, b) {
        var ca = DB.units[addGroups[a][0]].cost, cb = DB.units[addGroups[b][0]].cost;
        return (ca - cb) || (addGroups[b].length - addGroups[a].length);
      });
      var sub = el("p", "dk-sm-sub");
      sub.appendChild(document.createTextNode("교체 없이 9레벨에 아래 중 "));
      sub.appendChild(el("b", null, "1장만 추가"));
      sub.appendChild(document.createTextNode("하면 바로 해금돼요"));
      wrap.appendChild(sub);
      var lst = el("div", "dk-sm-list");
      addOrder.slice(0, 3).forEach(function (tr) {
        var row = el("div", "dk-sm-r");
        row.appendChild(el("span", "dk-sm-lbl", tr + (tMin[tr] === 1 ? " (1)" : "") + " :"));
        addGroups[tr].forEach(function (nm) { row.appendChild(uBtn(nm)); });
        lst.appendChild(row);
      });
      wrap.appendChild(lst);
      return wrap;
    }

    // 한 특성이 꺼져도 두 기물로 다시 켤 수 있어 교체 후 최종 조합을 검사한다.
    var outs = base.slice().sort(function (a, b) {
      return ((hasItem[a] || 0) - (hasItem[b] || 0)) || (DB.units[a].cost - DB.units[b].cost);
    });
    var pairs = [], outU = outs.find(function (out) {
      var rem = base.filter(function (x) { return x !== out; });
      for (var i = 0; i < pool.length; i++) {
        for (var j = i + 1; j < pool.length; j++) {
          var pair = [pool[i], pool[j]];
          if (activeOf(rem.concat(pair)).n >= 9) pairs.push(pair);
          if (pairs.length === 3) return true;
        }
      }
      return pairs.length > 0;
    });
    if (!outU) return conditionOnly();
    var sub2 = el("p", "dk-sm-sub");
    sub2.appendChild(document.createTextNode("9레벨에 잠시 "));
    sub2.appendChild(el("b", null, outU + " 빼고"));
    sub2.appendChild(document.createTextNode(" 아래 조합 중 한 쌍을 올리세요"));
    wrap.appendChild(sub2);
    var lst2 = el("div", "dk-sm-list");
    pairs.forEach(function (pair) {
      var row = el("div", "dk-sm-r");
      row.appendChild(uBtn(pair[0]));
      row.appendChild(el("span", "dk-sm-lbl", "+"));
      row.appendChild(uBtn(pair[1]));
      lst2.appendChild(row);
    });
    wrap.appendChild(lst2);
    wrap.appendChild(el("p", "dk-sm-ft", "해금되면 임시 2장 대신 스미치 · " + outU + " 투입"));
    return wrap;
  }

  function metaShow(id, noScroll, subId) {
    var v = deckView(id, subId); if (!v) return;
    var wide = isWide();
    if (!wide && !noScroll && document.getElementById("mt-detail").hidden) { var ly = window.scrollY; navPush("deck", function () { metaBack(); window.scrollTo(0, ly); }); }
    mtCurId = v.id;
    var d = v.st, box = document.getElementById("mt-detail"), basis = document.getElementById("mt-basis").value;
    var sMap = {};
    (v.board || []).forEach(function (b) { if (b && b.u && !b.plant) sMap[b.u] = Math.max(sMap[b.u] || 0, b.s || 2); });
    ((d && d.stars) || []).forEach(function (x) { sMap[x[0]] = Math.max(sMap[x[0]] || 0, x[1] || 3); });
    (v.gboard || []).forEach(function (b) { if (b && b.u && !b.plant) sMap[b.u] = Math.max(sMap[b.u] || 0, b.s || b.star || 2); });
    var detailBoard = (v.gboard || v.board).map(function (b) {
      if (!b || b.plant) return b;
      var sv = Math.max(b.s || b.star || 0, sMap[b.u] || 2);
      return b.s === sv ? b : Object.assign({}, b, { s: sv });
    });
    var detailSyn = (v.gsyn && v.gsyn.length) ? v.gsyn : synOf(detailBoard);
    var dv = Object.assign({}, v, { board: detailBoard, syn: detailSyn });
    box.classList.toggle("is-sub", !!v.sub);
    box.innerHTML = "";
    var toprow = el("div", "dk-toprow");
    var back = el("button", "back", "‹ 목록"); back.type = "button"; back.addEventListener("click", function () { navBack("deck", metaBack); }); toprow.appendChild(back);
    var xsw = el("button", "dk-xsw", "아카데미 ⇄"); xsw.type = "button"; xsw.addEventListener("click", function () { goTab("tfa"); }); toprow.appendChild(xsw);
    box.appendChild(toprow);
    if (v.subs && v.subs.length > 1) {  // 합쳐진 비슷한 덱 묶음: 칩마다 평균 등수를 보여주고 눌러서 따로 본다 (tfa-tab과 같은 방식)
      var vw = el("div", "mt-vars");
      vw.appendChild(el("div", "mt-vars-h", "비슷한 덱 " + v.subs.length + "개"));
      var tb = el("div", "tfa-tabs"); tb.setAttribute("role", "tablist");
      var gbs = basisSt(v.grp.st, basis);
      var ab = el("button", "tfa-tab mt-var-all" + (!v.sub ? " on" : "")); ab.type = "button"; ab.setAttribute("role", "tab");
      ab.appendChild(el("span", null, "전체"));
      if (gbs) ab.appendChild(dkGrad(el("span", "mt-var-avg", gbs[0].toFixed(2)), dkAvgT(gbs[0])));
      ab.addEventListener("click", function () { if (v.sub) metaShow(v.grp.id, true, null); });
      tb.appendChild(ab);
      v.subs.forEach(function (m) {
        var mt = basisTier(m, basis), mbs = basisSt(m, basis);
        var b = el("button", "tfa-tab" + (v.sub === m.id ? " on" : "")); b.type = "button"; b.setAttribute("role", "tab");
        b.dataset.sub = m.id;
        b.appendChild(el("span", "tierb " + mt, mt === "X" ? "-" : mt));
        b.appendChild(el("span", null, deckName(m)));
        if (mbs) b.appendChild(dkGrad(el("span", "mt-var-avg", mbs[0].toFixed(2)), dkAvgT(mbs[0])));
        b.addEventListener("click", function () { if (v.sub !== m.id) metaShow(v.grp.id, true, m.id); });
        tb.appendChild(b);
      });
      vw.appendChild(tb); box.appendChild(vw);
    }
    var hbt = basisTier(d, basis), hmc = mainOf(v), head = el("div", "dk-hero t-" + hbt);
    if (hmc && IDX.units[hmc.u]) { var art = img(IDX.units[hmc.u].icon, ""); art.className = "art"; head.appendChild(art); }
    head.appendChild(dkPortrait(hmc && { u: hmc.u, s: sMap[hmc.u] || hmc.s || 2 }, null));
    var t = el("div");
    t.appendChild(el("span", "tk", hbt === "X" ? "티어 없음" : hbt + " 티어"));
    var th = el("h3", null, deckName(v)), tp = /^\[([^\]]+)\]/.exec(v.name);
    if (tp) th.insertBefore(el("span", "pre", PRE_KO[tp[1]] || tp[1]), th.firstChild);
    if (v.guide) th.appendChild(el("span", "gd-badge", "가이드"));
    t.appendChild(th);
    if (d) t.appendChild(el("p", null, [styleKo(d.style), d.level + "렙 완성", d.diff ? DIFF[d.diff] : "", d.mine].filter(Boolean).join(" · ")));
    var areq = augReq(d); if (areq) { var arq = el("p", "aug-reqline"); arq.appendChild(augReqBadge(areq, true)); arq.appendChild(document.createTextNode("이 증강이 나왔을 때만 갈 수 있는 덱이에요")); t.appendChild(arq); }
    var dreq = embReq(d); if (dreq) { var rq = el("p", "emb-reqline"); rq.appendChild(embBadge(dreq)); rq.appendChild(document.createTextNode("이 덱 판의 " + Math.round(dreq[1]) + "%가 사용해요")); t.appendChild(rq); }
    head.appendChild(t); box.appendChild(head);
    var hs = basisSt(d, basis);
    if (d && !hs) box.appendChild(el("p", "mt-legend", BASIS_LABEL[basis] + ((META.totals || {})[basis] == null ? " 통계 없음" : " 표본 부족")));
    if (hs) {
      var st = el("div", "dk-kpi");
      var plv = perLobby(d, basis);
      [[META.pbe ? "평균 등수" : BASIS_LABEL[basis] + " 평균", hs[0].toFixed(2), dkAvgT(hs[0])], ["순방률", hs[1] + "%", dkTop4T(hs[1])], ["승률", hs[2].toFixed(1) + "%", dkWinT(hs[2])]].concat(plv != null ? [["선택률", plv, "pick"]] : []).forEach(function (x) {
        var sp = el("div"), bv = el("b", null, x[1]);
        if (x[2] === "pick") dkPickGrad(bv, +x[1]);
        else if (x[2] != null) dkGrad(bv, x[2]);
        sp.appendChild(bv); sp.appendChild(el("span", null, x[0])); st.appendChild(sp);
      });
      box.appendChild(st);
    }
    var tHit = typeof tfaForMeta === "function" ? tfaForMeta(v) : null;
    if (tHit) {
      var tc = tHit.c, ttl = tc.tier === "X" ? tc.sub || "X" : tc.tier;
      var txl = el("button", "dk-xlink"); txl.type = "button";
      txl.appendChild(el("span", "dk-tbadge t-" + ttl + (tc.tier === "X" ? " x" : ""), ttl));
      var txm = el("div", "dk-xm");
      txm.appendChild(el("b", null, "아카데미 공략 · " + tc.title));
      txm.appendChild(el("small", null, [tc.style, tc.diff, "배치 · 증강 · 운영 팁"].filter(Boolean).join(" · ")));
      txl.appendChild(txm);
      txl.appendChild(el("span", "dk-xgo", "공략 보기 ›"));
      txl.addEventListener("click", function () { tfaOpenComp(tc.slug); });
      // 게임 위 창에서는 목록 옆의 빈 공간을 써서 배치도를 밀지 않는다.
      if (OVERLAY) toprow.appendChild(txl);
      else box.appendChild(txl);
    }
    box.appendChild(synRow(detailSyn, true));
    var names = detailBoard.filter(function (b) { return !b.plant; }).map(function (b) { return b.u; });
    var code = codeOfNames(names);
    var acts = el("div", "tb-actions");
    if (code) acts.appendChild(codeButton(code, "팀 코드 복사", "codebtn big", codeMiss(names)));
    var tbb = el("button", "tb-clear", "빌더로"); tbb.type = "button";
    tbb.addEventListener("click", function () { tbLoad(names); });
    acts.appendChild(tbb);
    var favOn = isDeckFav(v);
    var favb = el("button", "dk-fav-btn" + (favOn ? " on" : ""), favOn ? "★ 즐겨찾기됨" : "☆ 즐겨찾기"); favb.type = "button";
    favb.setAttribute("aria-pressed", favOn ? "true" : "false");
    favb.addEventListener("click", function () {
      var now = toggleDeckFav(v);
      favb.classList.toggle("on", now);
      favb.setAttribute("aria-pressed", now ? "true" : "false");
      favb.textContent = now ? "★ 즐겨찾기됨" : "☆ 즐겨찾기";
      toast(now ? "즐겨찾기에 추가했어요" : "즐겨찾기에서 뺐어요");
      if (!isWide()) metaList();
    });
    acts.appendChild(favb);
    box.appendChild(acts);
    var mbox = el("div", "dk-memo-box");
    var minp = el("input", "dk-memo-inp"); minp.type = "text"; minp.maxLength = 120;
    minp.placeholder = "나만의 운영 메모 (예: 4-2 자크 2성, 8렙 리롤)";
    minp.value = deckMemoGet(v);
    minp.setAttribute("aria-label", "나만의 덱 운영 메모");
    var mst = el("span", "dk-memo-st", minp.value ? "저장됨" : "");
    var mtimer = null;
    minp.addEventListener("input", function () {
      mst.textContent = "저장 중";
      clearTimeout(mtimer);
      mtimer = setTimeout(function () { deckMemoSet(v, minp.value); mst.textContent = minp.value.trim() ? "저장됨" : ""; }, 260);
    });
    minp.addEventListener("blur", function () { clearTimeout(mtimer); deckMemoSet(v, minp.value); mst.textContent = minp.value.trim() ? "저장됨" : ""; });
    mbox.appendChild(minp); mbox.appendChild(mst); box.appendChild(mbox);

    var sgBox = starGoalBox(detailBoard, d && d.stars);
    if (sgBox) box.appendChild(sgBox);
    var mdp = deckPwMeta(d, v.id);
    var mpwBox = mdp && typeof dkPowerBox === "function" ? dkPowerBox(mdp) : null;
    if (mpwBox) box.appendChild(mpwBox);
    var smBox = metaSmeechRouteBox(v, detailBoard, tHit && tHit.c);
    if (smBox) box.appendChild(smBox);
    var cols = el("div", "mt-cols"), A = el("div"), B = el("div");
    dv.lvs = Object.assign({}, d && d.lvb, dv.lvs);
    var levelPanel = levelBoards(dv, d);
    // 짧은 창에서도 레벨 버튼과 마지막 줄이 함께 보이도록 시너지는 보드 바로 아래에 둔다.
    var levelInfo = levelPanel.querySelector(".lvbar");
    if (OVERLAY && levelInfo) levelPanel.appendChild(levelInfo);
    A.appendChild(levelPanel);
    A.appendChild(el("p", "mt-legend", sgBox ? "금색 별(★★★)이 3성 목표 · 은색 별(★★)은 2성이에요" : "은색 별(★★) 기본 2성 구성이에요"));
    // 추천 증강: 프리즘·골드·실버 3개씩. 롤체지지 가이드 픽(★)이 먼저, 다음은 MetaTFT 프로 가이드 등급 또는 이 덱 시너지 증강
    // 롤체지지 가이드 공략 원문 (scripts/build_guides.py parse_guide)
    var GD = v.gd || null;
    if (GD && GD.tips && GD.tips.length) {
      var gt = sec("공략", "출처 롤체지지"), ul = el("ul", "gd-tips");
      GD.tips.forEach(function (x) { ul.appendChild(el("li", null, x)); });
      gt.appendChild(ul);
      if (GD.charms && GD.charms.length) {
        var ch = el("div", "gd-charms"); ch.appendChild(el("span", "gd-lab", "도움되는 수호령"));
        GD.charms.forEach(function (x) { ch.appendChild(el("span", "gd-chip", x)); });
        gt.appendChild(ch);
      }
      A.appendChild(gt);
    }
    var RAR = { 3: "프리즘", 2: "골드", 1: "실버" }, picked = {}, rows = { "프리즘": [], "골드": [], "실버": [] };
    (v.augs || []).forEach(function (a) { var r = (DB && DB.info.a[a.n] && DB.info.a[a.n].r) || RAR[a.tier]; if (rows[r] && !picked[a.n]) { rows[r].push(a.n); picked[a.n] = "g"; } });
    // PBE는 MetaTFT 프로 가이드 증강이 없어 시너지 이름으로 채운 증강이 덱마다 거의 같았다 (2026-11-21 사용자: "추천 증강 다 똑같이 돼 있다, 정보 없으면 다 지워라")
    // -> PBE에선 채우기 없이 롤체지지 가이드가 직접 고른 증강만. 없으면 추천 증강 칸을 안 그린다
    var augNoInfo = META && META.pbe && !(d && d.augsrc === "pro");
    var pool = !augNoInfo && d && d.augs ? d.augs : null;
    if (!pool) { pool = { "프리즘": [], "골드": [], "실버": [] }; if (!augNoInfo) synAugs(detailSyn, []).forEach(function (n) { var r = DB && DB.info.a[n] && DB.info.a[n].r; if (pool[r]) pool[r].push(n); }); }
    Object.keys(rows).forEach(function (r) { (pool[r] || []).forEach(function (n) { if (rows[r].length < 3 && !picked[n]) { rows[r].push(n); picked[n] = 1; } }); });
    if (GD && GD.augs && GD.augs.length) {  // 롤체지지 가이드: 등급마다 공통·전투·경제·아이템
      var sg = sec("추천 증강", "출처 롤체지지");
      GD.augs.slice().sort(function (a, b) { return ["프리즘", "골드", "실버"].indexOf(a[0]) - ["프리즘", "골드", "실버"].indexOf(b[0]); }).forEach(function (t) {
        var line = el("div", "aug-rar"); line.appendChild(el("span", "aug-lab r-" + t[0], t[0]));
        t[1].forEach(function (c) {
          var r = el("div", "gd-augrow"); r.appendChild(el("span", "gd-lab", c[0]));
          var w = el("div", "gd-augs");
          c[1].forEach(function (n) {
            var b = el("button", "gd-aug"); b.type = "button"; var ic = IDX.augments[n] || IDX.augments[n + " I"];
            if (ic) b.appendChild(img(ic, "")); b.appendChild(document.createTextNode(n));
            b.addEventListener("click", function () { openSheet("a", n); }); w.appendChild(b);
          });
          r.appendChild(w); line.appendChild(r);
        });
        sg.appendChild(line);
      });
      A.appendChild(sg);
    } else if (rows["프리즘"].length + rows["골드"].length + rows["실버"].length) {
      var sa = sec("추천 증강", d && d.augsrc === "pro" ? "출처 롤체지지, MetaTFT 프로 가이드" : "출처 롤체지지");
      Object.keys(rows).forEach(function (r) {
        if (!rows[r].length) return;
        var line = el("div", "aug-rar"); line.appendChild(el("span", "aug-lab r-" + r, r));
        var ac = el("div", "augs3");
        rows[r].forEach(function (n) { var c = augCard(n); if (picked[n] === "g") c.classList.add("gpick"); ac.appendChild(c); });
        line.appendChild(ac); sa.appendChild(line);
      });
      A.appendChild(sa);
    }
    // 캐리 템: 추천 덱의 템, 통계가 있으면 다른 빌드도
    var carriers = detailBoard.filter(function (b) { return !b.plant && b.i && b.i.length; });
    if (carriers.length) {
      var sb = sec("캐리 템");
      carriers.forEach(function (b) {
        var row = el("div", "mt-build"), hd = el("div", "tfa-uh");
        hd.appendChild(unitChip(b.u));
        var sv = Math.min(b.s || 0, 4);
        if (sv >= 3) hd.appendChild(el("span", "tfa-star" + (sv >= 4 ? " s4" : ""), "★".repeat(sv) + " " + sv + "성"));
        else if (sv === 2) hd.appendChild(el("span", "mt-s2", "★★ 2성"));
        row.appendChild(hd);
        var its = el("div", "its"); b.i.forEach(function (n) { its.appendChild(itemSpan(n)); }); row.appendChild(its);
        var alt = d && d.builds[b.u];
        if (alt) alt.slice(0, 2).forEach(function (x) {
          if (x[0].join() === b.i.join()) return;
          var a = el("div", "alt"); a.appendChild(document.createTextNode("또는 "));
          x[0].forEach(function (n) { var it = IDX.items[n]; if (it) { var im = img(it.icon, n); im.title = n; im.dataset.item = n; a.appendChild(im); } });
          a.appendChild(el("b", null, x[1].toFixed(2))); row.appendChild(a);
        });
        sb.appendChild(row);
      });
      A.appendChild(sb);
    }
    if (GD && GD.items && GD.items.length) {  // 롤체지지 가이드: 챔피언별 주요·대체 아이템
      var si = sec("아이템 공략", "출처 롤체지지");
      var itemsOf = function (txt) {
        var w = el("div", "gd-its");
        txt.split(" / ").forEach(function (n, i) { if (i) w.appendChild(el("i", null, "/")); var nm = n.replace(/\s*\(.*?\)\s*$/, ""); w.appendChild(itemSpan(nm, n)); });
        return w;
      };
      GD.items.forEach(function (x) {
        var box = el("div", "gd-item"), hd = el("div", "gd-ihd");
        x.u.split("▶").forEach(function (u, i) {  // 가이드는 '어스름 늑대'처럼 띄어 쓰기도 해서 띄어쓰기 빼고 맞춘다
          if (i) hd.appendChild(el("i", null, "›"));
          var nm = u.trim(), key = nm.replace(/\s/g, "");
          if (!IDX.units[nm]) Object.keys(IDX.units).some(function (k) { if (k.replace(/\s/g, "") === key) { nm = k; return true; } });
          hd.appendChild(unitChip(nm));
        });
        box.appendChild(hd);
        if (x.d || x.note) box.appendChild(el("p", "gd-note", [x.d, x.note].filter(Boolean).join(" · ")));
        if (x.main.length) { var m = el("div", "gd-main"); m.appendChild(el("span", "gd-lab", "주요")); x.main.forEach(function (n) { m.appendChild(itemsOf(n)); }); box.appendChild(m); }
        if (x.alt.length) { var a2 = el("div", "gd-alt"); a2.appendChild(el("span", "gd-lab", "대체")); x.alt.forEach(function (n) { a2.appendChild(itemsOf(n)); }); box.appendChild(a2); }
        si.appendChild(box);
      });
      A.appendChild(si);
    }
    if (d) {
      if (v.lvup && v.lvup.length) {
        var gl = sec("레벨업 추천", "롤체지지 가이드"), gline = el("div", "tl");
        v.lvup.forEach(function (x, i) {
          if (i) gline.appendChild(el("i", null, "›"));
          var sp = el("span"); sp.appendChild(el("b", null, x[0].replace(/ /g, ""))); sp.appendChild(document.createTextNode(" " + x[1] + "렙")); gline.appendChild(sp);
        });
        gl.appendChild(gline); B.appendChild(gl);
      }
      if (d.timeline.length) {
        var tl = sec(v.lvup && v.lvup.length ? "레벨업 타이밍" : "레벨업"); var line = el("div", "tl");
        d.timeline.filter(function (x) { return !/^7-/.test(x[0]); }).forEach(function (x, i) {
          if (i) line.appendChild(el("i", null, "›"));
          var sp = el("span"); sp.appendChild(el("b", null, x[0])); sp.appendChild(document.createTextNode(" " + x[1] + "렙")); line.appendChild(sp);
        });
        if (d.roll) { var rs = el("span", "roll"); rs.appendChild(document.createTextNode("롤 ")); rs.appendChild(el("b", null, d.roll[0] + "렙")); line.appendChild(rs); }
        tl.appendChild(line); B.appendChild(tl);
      }
      if (!Object.keys(v.lvs || {}).length) {
      var boards = [[d.level, d.board.map(function (u) { return u.u; }), d.codes && d.codes[String(d.level)]]];
      Object.keys(d.early).concat(Object.keys(d.levels)).forEach(function (k) { boards.push([+k, d.early[k] || d.levels[k], d.codes && d.codes[k]]); });
      var ea = sec("레벨별 보드");
      boards.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (x) {
        var r = el("div", "minirow"); r.appendChild(el("b", null, x[0] + "렙")); r.appendChild(strip(x[1]));
        if (x[2]) r.appendChild(codeButton(x[2], "복사"));
        ea.appendChild(r);
      });
      B.appendChild(ea);
      }
      var trChart = deckTrendChart(d);
      if (trChart) B.appendChild(trChart);
      if (d.finals.length) {
        var fi = sec("완성 레벨별 평균"); var kv = el("div", "kv");
        var bestAvg = Math.min.apply(null, d.finals.filter(function (x) { return x[2] >= 5; }).map(function (x) { return x[1]; }));
        d.finals.filter(function (x) { return x[2] >= 2; }).forEach(function (x) {
          var sp = el("span", x[1] === bestAvg ? "best" : null, x[0] + "렙"); sp.appendChild(el("b", null, x[1].toFixed(2))); sp.appendChild(el("small", null, x[2] + "%")); kv.appendChild(sp);
        });
        fi.appendChild(kv); B.appendChild(fi);
      }
      var rk = sec("티어별 평균"); var kv2 = el("div", "kv");
      ["overall", "low", "all", "emer", "dia", "top", "gmc"].forEach(function (g) { var x = basisSt(d, g); if (!x) return; var sp = el("span", null, BASIS_LABEL[g] + " " + (basisTier(d, g) === "X" ? "" : basisTier(d, g))); sp.appendChild(el("b", null, x[0].toFixed(2))); sp.appendChild(el("small", null, "승률 " + Math.round(x[2]) + "%")); kv2.appendChild(sp); });
      rk.appendChild(kv2); if (!META.pbe) B.appendChild(rk);  // PBE는 티어 구분이 없어 모든 기준이 같은 숫자
    }
    var co = null;
    if (d && d.counters && d.counters.length) {
      co = sec("같은 로비에서 불리한 덱", "평균 등수 변화");
      co.appendChild(el("p", "mt-legend", "함께 등장한 판에서 평균 등수가 얼마나 밀렸는지 보여줘요."));
      d.counters.forEach(function (c) {
        var target = META.decks.find(function (x) { return x.name === c[0] && x.id !== d.id; });
        var row = el("button", "counter-link", c[0]);
        row.type = "button";
        row.appendChild(el("b", "bad", (c[1] > 0 ? "+" : "") + c[1].toFixed(2) + "등" + (target ? "  ›" : "")));
        row.disabled = !target;
        if (target) row.onclick = function () {
          if (isWide()) {
            var r = document.querySelector('#mt-rows .pcdk[data-id="' + target.id + '"]');
            if (!r) {
              document.getElementById("mt-q").value = "";
              document.querySelector('#mt-filter [data-f="all"]').click();
              r = document.querySelector('#mt-rows .pcdk[data-id="' + target.id + '"]');
            }
            if (r) r.click();
          } else metaShow(target.id);
        };
        co.appendChild(row);
      });
      B.appendChild(co);
    }
    cols.appendChild(A); cols.appendChild(B); box.appendChild(cols);
    if (OVERLAY) {
      var quick = el("div", "ol-quick");
      var hd = el("div", "ol-title");
      hd.appendChild(el("b", null, v.name));
      var copy = levelPanel.querySelector(".lv-code");
      if (copy) hd.appendChild(copy);
      else hd.appendChild(el("small", null, v.tag || "레벨별 배치"));
      quick.appendChild(hd);
      quick.appendChild(levelPanel);
      box.prepend(quick);
      overlayShortcuts(box, back, quick, sb || si, sgBox, smBox, co);
    }
    document.getElementById("mt-list-view").hidden = !wide;
    box.hidden = false;
    document.querySelectorAll("#mt-rows .mt-row").forEach(function (row) { row.classList.toggle("sel", row.dataset.id === v.id); });
    try { localStorage.setItem(MT_KEY, JSON.stringify({ id: v.id, f: mtFilter, b: basis, o: mtSort })); } catch (e) {}
    if (!noScroll) { if (wide) box.scrollTop = 0; else window.scrollTo(0, 0); }
  }

  var mtCurId = null;
  // PC로 넓어지거나 덱 탭에 들어올 때: 목록을 PC 줄로 (이미 PC 줄이면 그대로)
  function metaEnsureWide() {
    if (!isWide() || !META) return;
    document.getElementById("mt-list-view").hidden = false;
    if (!document.querySelector("#mt-rows.pc-rows")) metaList();
  }
  // 선택률 = 이 덱 판 수 / 전체 판 수 × 8 = 로비 8명 중 이 덱을 하는 평균 인원 (MetaTFT 'Pick Rate'와 같은 정의, 2026-11-14 사용자: 이름은 "선택률"). 겹침 가늠용
  function perLobby(d, b) {
    var x = d && basisSt(d, b), tot = META && META.totals && META.totals[b];
    if (!x || !tot || !x[3]) return null;
    return (x[3] / tot * 8).toFixed(2);  // MetaTFT 'Pick Rate'처럼 소수 둘째 자리 (0.62 = 로비 8명 중 평균 0.62명)
  }
  function metaBack() {
    if (isWide()) { document.getElementById("mt-list-view").hidden = false; return; }
    mtCurId = null;
    document.getElementById("mt-detail").hidden = true;
    document.getElementById("mt-list-view").hidden = false;
    metaSave();
  }
  function metaSave() {
    try { localStorage.setItem(MT_KEY, JSON.stringify({ id: null, f: mtFilter, b: document.getElementById("mt-basis").value, o: mtSort })); } catch (e) {}
  }
  // 기본 <select> 목록은 떠있는 창(오버레이) 웹뷰에서 안 열려서, 페이지 안에서 그리는 목록으로 바꾼다.
  function pickify(sel) {
    var box = document.createElement("div"), btn = document.createElement("button"), ul = document.createElement("ul");
    box.className = "dd"; btn.type = "button"; btn.setAttribute("aria-label", sel.getAttribute("aria-label") || "");
    ul.hidden = true;
    function sync() {
      btn.textContent = sel.options[sel.selectedIndex].text;
      ul.querySelectorAll("li").forEach(function (li) { li.classList.toggle("on", li.dataset.v === sel.value); });
    }
    Array.prototype.forEach.call(sel.options, function (o) {
      var li = document.createElement("li"); li.textContent = o.text; li.dataset.v = o.value;
      li.addEventListener("click", function () {
        ul.hidden = true;
        if (sel.value === o.value) return;
        sel.value = o.value; sync(); sel.dispatchEvent(new Event("change"));
      });
      ul.appendChild(li);
    });
    btn.addEventListener("click", function (e) { e.stopPropagation(); ul.hidden = !ul.hidden; });
    document.addEventListener("click", function (e) { if (!box.contains(e.target)) ul.hidden = true; });
    sel.hidden = true; sel.parentNode.insertBefore(box, sel);
    box.appendChild(btn); box.appendChild(ul); box.appendChild(sel);
    sync(); sel._sync = sync;
  }
  /* ---- 아이템 티어표: site/items.json (scripts/build_items.py) ---- */
  var ITEMS = null, IT_KEY = "tft-guide-items", itGrp = "조합템";
  var RANK_LABEL = { emer: "에메+", all: "플래+", low: "플래 미만", dia: "다이아+", top: "마스터+" };
  function itCls(v, base, lowGood) { return v == null ? "" : lowGood ? (v <= base - 0.1 ? "good" : v >= base + 0.1 ? "bad" : "") : ""; }
  function itRefreshUnit(force) {
    if (!LIVE || !DB || current !== "items" || document.hidden) return;
    var name = document.getElementById("it-q").value.trim(), unit = DB.units[name];
    if (!unit || !unit.api) return;
    var entry = unEntry(unit), pending = unRequestDetail(unit, entry, force);
    if (pending && entry.itemRequest !== pending) {
      entry.itemRequest = pending;
      pending.then(function () {
        entry.itemRequest = null;
        if (current === "items" && document.getElementById("it-q").value.trim() === name) itList();
      });
    }
  }
  function itList() {
    var box = document.getElementById("it-rows"); if (!ITEMS || !DB) return;
    var rank = document.getElementById("it-rank").value, sort = document.getElementById("it-sort").value;
    var q = document.getElementById("it-q").value.trim();
    var t = ITEMS.tiers[rank] || ITEMS.tiers.all, games = t.games;
    var rows = Object.keys(t.items).filter(function (n) { return (DB.info.i[n] || {}).g === itGrp; }).map(function (n) {
      var v = t.items[n]; return { n: n, cnt: v[0], avg: v[1], top4: v[2], win: v[3], g: v[4], sc: v[5], us: ITEMS.units[n] || [] };
    });
    // 챔피언 이름을 정확히 치면 그 챔피언이 들었을 때 성적으로 (MetaTFT 유닛 필터처럼, 다이아+)
    var unit = q && DB.units[q] ? q : null;
    var detail = unit && unEntry(DB.units[unit]).value;
    if (detail) {
      rows = detail.allItems.filter(function (r) { return (DB.info.i[r[0]] || {}).g === itGrp; }).map(function (r) {
        var x = r[1];
        return { n: r[0], cnt: x.n, avg: x.avg, top4: x.top4, win: x.win, g: "X", sc: -x.avg, us: [], unit: true };
      });
    } else if (unit) rows = rows.map(function (r) {
      var u = r.us.filter(function (x) { return x[0] === unit; })[0];
      return u ? { n: r.n, cnt: u[1], avg: u[2], top4: u[3], win: u[4], g: "X", sc: -u[2], us: [u], unit: true } : null;
    }).filter(Boolean);
    else if (q) rows = rows.filter(function (r) { return matches(r.n, q) || r.us.some(function (u) { return matches(u[0], q); }); });
    var key = { grade: function (r) { return -r.sc; }, avg: function (r) { return r.avg; }, top4: function (r) { return -r.top4; }, win: function (r) { return -r.win; }, n: function (r) { return -r.cnt; } }[sort];
    rows.sort(function (a, b) { return key(a) - key(b); });
    var base = rows.length ? rows.reduce(function (a, r) { return a + r.avg * r.cnt; }, 0) / rows.reduce(function (a, r) { return a + r.cnt; }, 0) : 4.5;
    box.innerHTML = "";
    rows.forEach(function (r) {
      var row = el("button", "it-row tbar t-" + r.g); row.type = "button";
      row.appendChild(el("span", "tierb " + r.g, r.g === "X" ? "-" : r.g));
      var main = el("div", "it-main"), ic = IDX.items[r.n];
      if (ic) main.appendChild(img(ic.icon, ""));
      var nm = el("div", "nm"); nm.appendChild(el("b", null, r.n));
      // 잘 쓰는 챔피언: 다이아+에서 이 템을 많이 든 유닛 중 평균 등수가 좋은 순
      var best = r.us.filter(function (u) { return u[1] >= Math.max(40, r.us[0][1] * 0.08); }).sort(function (a, b) { return a[2] - b[2]; }).slice(0, 5);
      if (r.unit) nm.appendChild(el("small", "fnote", unit + " 착용"));
      else if (best.length) nm.appendChild(strip(best.map(function (u) { return u[0]; })));
      main.appendChild(nm); row.appendChild(main);
      var a = el("div", "n avg " + itCls(r.avg, base, true), r.avg.toFixed(2)); row.appendChild(a);
      row.appendChild(el("div", "n", r.top4 + "%"));
      row.appendChild(el("div", "n", r.win + "%"));
      var fq = el("div", "n fq", r.cnt >= 1e4 ? Math.round(r.cnt / 1e3) + "k" : String(r.cnt));
      if (!r.unit) fq.appendChild(el("small", null, (r.cnt / games * 100).toFixed(r.cnt / games < 0.01 ? 2 : 1) + "%"));
      row.appendChild(fq);
      row.addEventListener("click", function () { openSheet("i", r.n); });
      box.appendChild(row);
    });
    if (!rows.length) box.appendChild(el("p", "empty", "맞는 템이 없어요"));
    document.getElementById("it-note").textContent = unit ? unit + " 착용 · " + (ITEMS && ITEMS.pbe ? "19시즌 PBE · 출처 MetaTFT" : "다이아+ · 출처 tactics.tools") : "";
    if (detail) document.getElementById("it-note").textContent = unit + " 착용 · " + detail.rank + " · MetaTFT";
    var entry = detail && unEntry(DB.units[unit]);
    itUpdLabel(rank, games, detail ? detail.rank + " · 최근 3일 " + detail.base.n.toLocaleString() + "판\n" +
      updAt(entry.at) + " · " + (entry.failed ? "갱신 실패" : ago(entry.at)) + " · MetaTFT" : null);
    try { localStorage.setItem(IT_KEY, JSON.stringify({ g: itGrp, r: rank, s: sort })); } catch (e) {}
  }
  // 아이템 탭 맨 위: 기준·판수·업데이트 시각 + 새로고침
  var IT_LIVE = "tft-guide-items-live";
  var IT_RANK_Q = { emer: "CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER", all: "CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER,PLATINUM", low: "IRON,BRONZE,SILVER,GOLD", dia: "DIAMOND,MASTER,GRANDMASTER,CHALLENGER", top: "MASTER,GRANDMASTER,CHALLENGER" };
  function itUpdLabel(rank, games, msg) {
    var t = document.getElementById("it-upd-t"); if (!t || !ITEMS) return;
    var at = ITEMS.liveAt || Date.parse(ITEMS.updated);
    if (rank == null) { rank = document.getElementById("it-rank").value; games = (ITEMS.tiers[rank] || ITEMS.tiers.all).games; }
    var head = ITEMS.pbe ? ("19시즌 " + pbeLabel(3) + " · " + Math.round(games / 1e4).toLocaleString() + "만 판") : (RANK_LABEL[rank] + " · 최근 3일 " + Math.round(games / 1e4).toLocaleString() + "만 판");
    t.textContent = msg || (head + "\n" + updAt(at) + " · " + ago(at) + " · MetaTFT");
  }
  function itGrade(g, avg, freq) {  // scripts/build_items.py grade()와 같게
    var pk = { "조합템": [0.5, 1], "상징": [0.125, 0.25] }[g] || [0, 0], sc = (4.5 - avg + pk[0]) * Math.pow(freq, pk[1]);
    return [sc > 0.3 ? "S" : sc > 0.2 ? "A" : sc > 0.1 ? "B" : sc > 0 ? "C" : "D", Math.round(sc * 1000) / 1000];
  }
  function itApplyLive(L) {
    if (!L || !ITEMS || !DB) return;
    if (L.pbe !== !!ITEMS.pbe) return;
    if (L.at <= Date.parse(ITEMS.updated)) return;  // 앱 데이터가 더 새로우면 그대로
    var applied = false;
    Object.keys(L.t).forEach(function (k) {
      var x = L.t[k], rows = {};
      (x.r || []).forEach(function (r) {
        var name = DB.names.i[r[0]] || r[0], inf = DB.info.i[name], g = inf && inf.g, n = r[1].reduce(function (a, b) { return a + b; }, 0);
        if (!g || ["조합템", "찬란한", "유물", "상징"].indexOf(g) < 0 || n < 50) return;
        var avg = r[1].reduce(function (a, c, i) { return a + c * (i + 1); }, 0) / n, gr = itGrade(g, avg, n / x.g);
        rows[name] = [n, Math.round(avg * 100) / 100, Math.round(100 * (r[1][0] + r[1][1] + r[1][2] + r[1][3]) / n), Math.round(1000 * r[1][0] / n) / 10, gr[0], gr[1]];
      });
      if (Object.keys(rows).length > 50) { ITEMS.tiers[k] = { games: x.g, items: rows }; applied = true; }
    });
    if (applied) ITEMS.liveAt = L.at;
    return applied;
  }
  function itRefresh(btn) {
    btn._attempt = Date.now();
    btn.disabled = true; btn.textContent = "불러오는 중";
    var req = ITEMS && ITEMS.pbe
      ? viaApp("https://api-hc.metatft.com/tft-stat-api/items_matches?queue=PBE&patch=current&days=3").then(function (d) {
          var g = (d.games || []).reduce(function (a, x) { return a + (x.count || 0); }, 0) || 1;
          var rec = { g: g, r: (d.results || []).map(function (r) { return [r.itemName, (r.places || []).slice(0, 8)]; }) };
          return { at: Date.now(), pbe: true, t: { all: rec, emer: rec } };
        })
      : (function () {
          var keys = Object.keys(IT_RANK_Q);
          return Promise.all(keys.map(function (k) { return viaApp("https://api-hc.metatft.com/tft-stat-api/items_matches?queue=1100&patch=current&days=3" + (META && META.early && (k === "all" || k === "emer") ? "" : "&rank=" + IT_RANK_Q[k] + "&permit_filter_adjustment=true")); })).then(function (rs) {  // 새 시즌 초기는 기본 기준을 전체 티어로
            var L = { at: Date.now(), pbe: false, t: {} };
            keys.forEach(function (k, i) {
              var d = rs[i] || {}, g = (d.games || []).reduce(function (a, x) { return a + (x.count || 0); }, 0) || 1;
              L.t[k] = { g: g, r: (d.results || []).map(function (r) { return [r.itemName, (r.places || []).slice(0, 8)]; }) };
            });
            return L;
          });
        })();
    req.then(function (L) {
      if (!itApplyLive(L)) throw new Error("empty items");
      try { localStorage.setItem(IT_LIVE, JSON.stringify(L)); } catch (e) {}
      itList();
    }).catch(function () { itUpdLabel(null, null, "불러오지 못했어요. 다시 시도해 주세요"); })
      .then(function () { btn.disabled = false; btn.textContent = "새로고침"; });
  }
  function buildItems(d) {
    ITEMS = d; setTimeout(embInit, 0);
    try { itApplyLive(JSON.parse(localStorage.getItem(IT_LIVE) || "null")); } catch (e) {}
    var ib = document.getElementById("it-upd-btn");
    if (LIVE && !ib.dataset.on) { ib.dataset.on = 1; ib.hidden = false; ib.addEventListener("click", function () { itRefresh(ib); itRefreshUnit(true); }); }
    var saved = {}; try { saved = JSON.parse(localStorage.getItem(IT_KEY) || "{}") || {}; } catch (e) {}
    if (saved.g) itGrp = saved.g;
    var rk = document.getElementById("it-rank"), so = document.getElementById("it-sort");
    if (saved.r) rk.value = saved.r; if (saved.s) so.value = saved.s;
    if (ITEMS.pbe) rk.value = "emer";
    document.querySelectorAll("#it-grp button").forEach(function (b) {
      b.classList.toggle("on", b.dataset.g === itGrp);
      b.addEventListener("click", function () { itGrp = b.dataset.g; document.querySelectorAll("#it-grp button").forEach(function (x) { x.classList.toggle("on", x === b); }); itList(); });
    });
    rk.addEventListener("change", itList); so.addEventListener("change", itList);
    pickify(rk); pickify(so);
    if (ITEMS.pbe && rk.parentNode && rk.parentNode.classList.contains("dd")) rk.parentNode.hidden = true;  // PBE 통계엔 티어 구분이 없음
    document.getElementById("it-q").addEventListener("input", function () { itList(); itRefreshUnit(); });
    document.querySelectorAll("#it-seg button").forEach(function (b) {
      b.addEventListener("click", function () {
        document.querySelectorAll("#it-seg button").forEach(function (x) { var on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
        document.getElementById("it-tier").hidden = b.dataset.v !== "tier"; document.getElementById("it-guide").hidden = b.dataset.v !== "guide";
      });
    });
    itList();
    statsAutoRefresh();
  }

  var DIFF = { 1: "쉬움", 2: "보통", 3: "어려움", 4: "매우 어려움" };  // MetaTFT 프로 가이드 난이도
  var metaReady = false, metaPending = null;
  function metaInit() {
    if (metaReady || !META) return;
    metaReady = true;
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(MT_KEY) || "{}") || {}; } catch (e) {}
    var basis = document.getElementById("mt-basis");
    if (saved.b) basis.value = saved.b;
    if (META.pbe) basis.value = "emer";
    if (saved.f && saved.f !== "mine") mtFilter = saved.f;
    metaPending = saved.id || null;
    function chips(sel, attr, get, set) {
      document.querySelectorAll(sel + " button[data-" + attr + "]").forEach(function (b) {
        b.classList.toggle("on", b.dataset[attr] === get());
        b.addEventListener("click", function () { set(b.dataset[attr]); document.querySelectorAll(sel + " button[data-" + attr + "]").forEach(function (x) { x.classList.toggle("on", x === b); }); metaList(); metaSave(); });
      });
    }
    var co = document.querySelector('#mt-filter [data-f="collab"]');
    co.hidden = !META.collab || !META.collab.length;
    if (co.hidden && mtFilter === "collab") mtFilter = "all";
    if (OVERLAY) overlayFilters();
    chips(OVERLAY ? "#mt-list-view" : "#mt-filter", "f", function () { return mtFilter; }, function (v) { mtFilter = v; });  // (정렬 버튼은 data-f가 없어서 아래에서 따로)
    if (saved.o) mtSort = saved.o;
    var sortSel = document.getElementById("mt-sort");
    sortSel.value = mtSort; if (sortSel.value !== mtSort) { mtSort = "avg"; sortSel.value = "avg"; }
    sortSel.addEventListener("change", function () { mtSort = sortSel.value; metaList(); metaSave(); });
    pickify(sortSel);
    if (!BASIS_LABEL[basis.value]) basis.value = "emer";
    basis.addEventListener("change", function () { metaList(); metaSave(); });
    pickify(basis);
    if (META.pbe && basis.parentNode && basis.parentNode.classList.contains("dd")) basis.parentNode.hidden = true;
    var daysSel = document.getElementById("mt-days");
    if (LIVE && daysSel) {
      daysSel.hidden = false; daysSel.value = String(mtDays); pickify(daysSel);
      daysSel.addEventListener("change", function () { mtDays = +daysSel.value || 3; metaDaysSave(); metaRefresh(document.getElementById("mt-upd-btn")); });
      if (mtDays !== metaShownDays()) setTimeout(function () { metaRefresh(document.getElementById("mt-upd-btn")); }, 0);
    } else mtDays = 3;  // PBE 통계엔 티어 구분이 없음 (pickify가 만든 .dd 상자째 숨김)
    document.getElementById("mt-q").addEventListener("input", metaList);
    metaList();
    metaRestorePending();
  }
  function metaRestorePending() {
    if (!metaPending || !deckView(metaPending)) return;
    var pv = deckView(metaPending);
    metaPending = null;
    if (isWide()) {
      mtCurId = pv.id;
      var rw = document.querySelector('#mt-rows .pcdk[data-id="' + pv.id + '"]');
      if (rw) rw._toggle(true);
    } else if (current === "meta") {
      metaShow(pv.id, true);
    } else {
      metaSave();  // 다른 탭(홈 등)으로 새로 켰을 때는 지난 세션 상세 대신 덱 목록부터 열리도록 정리
    }
  }
  function buildMeta(data) { META = data; META_GRP = null; PT_NEED = null; DK_VEC = null; if (current === "parts") setTimeout(ptRender, 0); if (TFA && current === "tfa") setTimeout(tfaRender, 0); metaLoadLive(); if (DB) tbNear(); setPatch(); metaInit(); metaUpdLabel(); embInit(); if (typeof homeRender === "function") homeRender(); }

  /* ---- 덱 통계 새로고침: 앱·PC 웹은 MetaTFT comps_stats를 바로 받아 숫자만 바꾼다 (보드·템은 그대로). ---- */
  var META_LIVE = "tft-guide-meta-live";
  // 통계 기간 (2026-11-22 사용자: "MetaTFT처럼 최근 3일 등등 선택 가능하게"): MetaTFT 화면과 같은 최근 1~7일, 기본 3일.
  // 앱·PC 웹만 (comps_stats를 바로 받음). 기본 묶음(meta.json)은 3일이라 다른 기간은 고를 때 받는다
  var MT_DAYS = "tft-guide-meta-days";
  // 기본 3일 (2026-12-02 사용자: "이제 3일치 데이터 기본값으로"): 전에 고른 기간은 한 번 비우고 3일부터
  var mtDays = (function () { try { if (!localStorage.getItem(MT_DAYS + "-v2")) { localStorage.removeItem(MT_DAYS); localStorage.setItem(MT_DAYS + "-v2", "1"); } var v = +localStorage.getItem(MT_DAYS); return v >= 1 && v <= 7 ? v : 3; } catch (e) { return 3; } })();
  function metaDaysSave() { try { localStorage.setItem(MT_DAYS, String(mtDays)); } catch (e) {} }
  function metaShownDays() { return META && META.liveDays || 3; }
  var RANK_Q = { overall: null, all: "CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER,PLATINUM", emer: "CHALLENGER,DIAMOND,EMERALD,GRANDMASTER,MASTER", low: "IRON,BRONZE,SILVER,GOLD", dia: "DIAMOND", top: "MASTER,GRANDMASTER,CHALLENGER", gmc: "GRANDMASTER,CHALLENGER" };
  var RANK_MIN = { gmc: 60, top: 200, dia: 250 };
  function plAvg(a) { var n = a[8] || 1, s = 0; for (var i = 0; i < 8; i++) s += a[i] * (i + 1); return Math.round(s / n * 100) / 100; }
  function metaDecksFromCD(cdData, sAll, prevDecks) {
    if (!cdData || !cdData.cluster_details || !DB || !DB.names) return null;
    if (cdData.tft_set && String(cdData.tft_set) !== String(SET_ID)) return "NEW_SET";
    var nu = DB.names.u || {}, nt = DB.names.t || {}, ni = DB.names.i || {}, na = (DB.info && DB.info.a) || {};
    var prev = (prevDecks || []).map(function (d) {
      var umap = {}; (d.board || []).forEach(function (b) { umap[b.u] = b; });
      return { d: d, umap: umap, n: Object.keys(umap).length || 1 };
    });
    var decks = [];
    Object.keys(cdData.cluster_details).forEach(function (id) {
      var c = cdData.cluster_details[id]; if (!c) return;
      var st = sAll && sAll[id]; if (st && st[8] < 100) return;
      var rawU = String(c.units_string || "").split(/\s*,\s*/).filter(Boolean);
      var starSet = {}; (c.stars || []).forEach(function (k) { starSet[k] = 1; });
      var isRr = /lvl\s*[567]/i.test(c.levelling || "");
      var bmap = {}, builds = {};
      (c.builds || []).forEach(function (b) {
        var ui = nu[b.unit]; if (!ui) return;
        var its = (b.buildName || []).map(function (k) { return ni[k]; }).filter(Boolean);
        if (!its.length) return;
        builds[ui[0]] = builds[ui[0]] || [];
        if (builds[ui[0]].length < 4) builds[ui[0]].push([its, Math.round((b.avg || 4.5) * 100) / 100, b.count || 0]);
        if (!bmap[ui[0]]) bmap[ui[0]] = its;
      });
      var board = [], seen = {};
      rawU.forEach(function (k) {
        var ui = nu[k]; if (!ui || !ui[0] || seen[ui[0]]) return;
        seen[ui[0]] = 1;
        var cost = ui[1] || 1;
        var stv = (cost <= 3 && starSet[k] && (isRr || bmap[ui[0]])) ? 3 : 2;
        board.push({ u: ui[0], c: cost, s: stv, i: bmap[ui[0]] || [] });
      });
      if (!board.length) return;
      // 기존 meta.json 덱 중 유닛이 가장 많이 겹치는 덱에서 배치(pos)·레벨별 보드·추천 증강·덱파워 ID를 이어받는다
      var best = null, bestSc = 0;
      prev.forEach(function (p) {
        var hit = 0; board.forEach(function (b) { if (p.umap[b.u]) hit++; });
        var sc = hit / Math.max(board.length, p.n);
        if (sc > bestSc) { bestSc = sc; best = p; }
      });
      var old = bestSc >= 0.55 ? best.d : null;
      if (old) board.forEach(function (b) { var ob = best.umap[b.u]; if (ob && ob.pos) b.pos = ob.pos; });
      var nameParts = [];
      (c.name || []).forEach(function (x) {
        if (!x || !x.name) return;
        if (x.type === "trait" && nt[x.name]) nameParts.push(nt[x.name][0]);
        else if (x.type === "unit" && nu[x.name]) nameParts.push(nu[x.name][0]);
      });
      var dname = nameParts.length ? nameParts.slice(0, 2).join(" ") : (old ? old.name : board[0].u);
      var reqAug = old && old.req_aug ? old.req_aug : null;
      if (!reqAug && c.name_string) {
        var ns = String(c.name_string);
        Object.keys(na).some(function (an) {
          if (an.length >= 3 && ns.indexOf(an) >= 0) { reqAug = { n: an, r: na[an].r || "골드", hero: /영웅|가장 강한/.test(na[an].d || "") }; return true; }
          return false;
        });
      }
      var lv = Math.max(7, Math.min(10, board.length));
      var stars = (c.stars || []).map(function (k) { var ui = nu[k]; return ui && ui[1] <= 3 ? [ui[0], 3, 50, 0] : null; }).filter(Boolean).slice(0, 4);
      decks.push({
        id: String(id), name: dname, style: c.levelling || "Standard", level: lv,
        diff: old && old.diff ? old.diff : (c.difficulty > 0.08 ? 3 : c.difficulty < -0.05 ? 1 : 2),
        avg: 4.5, top4: 50, win: 10, pick: 0, n: st ? st[8] : 0,
        board: board, builds: builds, stars: stars.length ? stars : (old && old.stars || null),
        code: typeof codeOfNames === "function" ? codeOfNames(board.map(function (b) { return b.u; })) : null,
        req_aug: reqAug, tier: "B", st: {}, tiers: {},
        lvb: old && old.lvb || null, early: old && old.early || null, levels: old && old.levels || null,
        augs: old && old.augs || null, augsrc: old && old.augsrc || null, emb: old && old.emb || null,
        counters: old && old.counters || null, mine: old && old.mine || null, trends: old && old.trends || null,
        _dpId: old ? (old._dpId || old.id) : null
      });
    });
    return decks.length >= 5 ? decks : null;
  }
  function metaApply(L) {
    if (L.decks && L.decks.length && L.cid && String(L.cid) !== String(META.cluster_id)) {
      META.decks = L.decks; META.cluster_id = String(L.cid);
      PT_NEED = null; DK_VEC = null;
    }
    META.decks.forEach(function (d) {
      var a = L.s.all[d.id]; if (!a) { d.n = 0; return; }
      var n = a[8];
      d.n = n; d.avg = plAvg(a); d.top4 = Math.round((a[0] + a[1] + a[2] + a[3]) / n * 100); d.win = Math.round(a[0] / n * 1000) / 10; d.pick = Math.round(n / L.total * 1000) / 10;
    });
    Object.keys(RANK_Q).forEach(function (g) {  // 기준마다 [평균, 순방, 승률, 판수]와 그 기준 안에서 매긴 티어
      if (!L.s[g]) return;
      var ok = [];
      META.decks.forEach(function (d) {
        var x = L.s[g][d.id]; if (!x || x[8] < (RANK_MIN[g] || 300)) { if (d.st) delete d.st[g]; if (d.tiers) delete d.tiers[g]; return; }
        var n = x[8]; d.st = d.st || {}; d.st[g] = [plAvg(x), Math.round((x[0] + x[1] + x[2] + x[3]) / n * 100), Math.round(x[0] / n * 1000) / 10, n]; ok.push(d);
      });
      ok.sort(function (a, b) { return a.st[g][0] - b.st[g][0]; });
      ok.forEach(function (d) { d.tiers = d.tiers || {}; d.tiers[g] = mtTier(d.st[g][0]); });
    });
    var order = META.decks.slice().sort(function (a, b) { return a.avg - b.avg; });
    order.forEach(function (x) { x.tier = mtTier(x.avg); });
    META.liveAt = L.at; META.liveDays = L.days || 3;
    if (L.src) META.srcAt = L.src;
    if (L.totals) META.totals = Object.assign({}, META.totals, L.totals);
    META_GRP = null;  // 합친 덱의 판수 가중 평균·티어를 새 통계로 다시 계산
  }
  function metaLoadLive() {
    try {
      var L = JSON.parse(localStorage.getItem(META_LIVE) || "null");
      var sameCid = L && L.cid === String(META.cluster_id || L.cid);
      var liveCluster = L && L.decks && L.decks.length && L.set === SET_ID && L.at > metaAt();
      if (L && (L.pbe || (L.s && L.s.overall)) && L.pbe === !!META.pbe && (sameCid || liveCluster) && (L.days || 3) === mtDays && (L.at > metaAt() || mtDays !== 3)) metaApply(L);
    } catch (e) {}
  }
  function metaUpdLabel(msg) {
    var t = document.getElementById("mt-upd-t"); if (!t || !META) return;
    // MetaTFT처럼 업데이트 시각과 분석된 덱 수를 같이 (지금 고른 티어 기준)
    var b = (document.getElementById("mt-basis") || {}).value || "emer", tot = (META.totals || {})[b];
    var at = META.srcAt || META.src_at || (META.liveAt ? new Date(META.liveAt) : META.updated);
    var ats = typeof at === "number" ? at : at instanceof Date ? +at : Date.parse(at);
    var dsel = document.getElementById("mt-days"), shown = dsel && !dsel.hidden || !!(dsel && dsel.parentNode.classList.contains("dd"));  // 기간 고르기 칸이 보이면 글에서는 뺀다
    var srcLbl = META.pbe ? "MetaTFT 19시즌 " + pbeLabel(shown ? 0 : metaShownDays()) : "MetaTFT" + (shown ? "" : " 최근 " + metaShownDays() + "일");
    t.textContent = msg || ((tot ? "분석된 덱 " + tot.toLocaleString() + " · " + srcLbl + "\n" : "") + updAt(at) + (ats ? " · " + ago(ats) : "") + (tot ? "" : " · " + srcLbl));
  }
  function metaSyncCluster(L) {
    if (!META.cluster_id || L.cid === String(META.cluster_id)) return Promise.resolve(L);
    // MetaTFT가 덱 묶음 번호(cluster_id)를 새로 매겼을 때 앱 업데이트를 기다리지 않고 comps_data까지 바로 받아 반영한다
    var q = META.pbe ? "PBE" : "1100";
    return viaApp("https://api-hc.metatft.com/tft-comps-api/comps_data?queue=" + q).then(function (cd) {
      var data = (cd && cd.results && cd.results.data) || null;
      var rebuilt = metaDecksFromCD(data, L.s.overall || L.s.all, META.decks);
      if (rebuilt === "NEW_SET") { metaUpdLabel("새 시즌으로 바뀌어서 다음 앱 업데이트 때 반영돼요"); return null; }
      if (!rebuilt) { metaUpdLabel("덱 구성이 바뀌어서 잠시 후 다시 시도해 주세요"); return null; }
      L.decks = rebuilt; L.set = SET_ID;
      return L;
    });
  }
  function metaRefresh(btn) {
    btn.disabled = true; btn.textContent = "불러오는 중";
    var days = mtDays, daysSel = document.getElementById("mt-days");
    if (daysSel && daysSel.parentNode.classList.contains("dd")) daysSel.parentNode.classList.add("busy");
    var req = META && META.pbe
      ? viaApp("https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=PBE&patch=current&days=" + days).then(function (r) {
          var cid = String(r.cluster_id);
          var m = {}, tot = 1;
          (r.results || []).forEach(function (x) { if (x.cluster) m[x.cluster] = x.places; else tot = x.places[0]; });
          return metaSyncCluster({ at: Date.now(), pbe: true, cid: cid, days: days, s: { all: m, emer: m }, total: tot, totals: { all: tot, emer: tot }, src: r.updated || 0 });
        })
      : (function () {
          var keys = Object.keys(RANK_Q);
          return Promise.all(keys.map(function (k) {
            var url = "https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=1100&patch=current&days=" + days;
            if (RANK_Q[k]) url += "&permit_filter_adjustment=false&rank=" + RANK_Q[k];
            return viaApp(url);
          })).then(function (rs) {
            var cid = String(rs[0].cluster_id);
            var L = { at: Date.now(), pbe: false, cid: cid, days: days, s: {}, total: 1, totals: {}, src: 0 };
            keys.forEach(function (k, i) {
              if (String(rs[i].cluster_id) !== cid || !Array.isArray(rs[i].results)) throw Error("통계 기준 불일치");
              L.totals[k] = 0;
              L.s[k] = {}; L.src = Math.max(L.src, rs[i].updated || 0);
              (rs[i].results || []).forEach(function (r) { if (r.cluster) L.s[k][r.cluster] = r.places; else { L.totals[k] = r.places[0]; if (k === "all") L.total = r.places[0]; } });
            });
            return metaSyncCluster(L);
          });
        })();
    req.then(function (L) {
      if (!L) return;
      try { localStorage.setItem(META_LIVE, JSON.stringify(L)); } catch (e) {}
      var detOpen = !isWide() && mtCurId && !document.getElementById("mt-detail").hidden;
      // 도중에 통계를 받아도 게임에서 보고 있던 레벨과 선택지를 유지한다.
      var chosen = detOpen && document.querySelector("#mt-detail .lv-pick[aria-pressed=true]");
      var level = detOpen && document.querySelector("#mt-detail .lvtabs .on");
      metaApply(L); metaUpdLabel(); metaList();
      if (detOpen) {
        if (statOf(mtCurId) || deckView(mtCurId)) {
          metaShow(mtCurId, true);
          if (level) {
            var tab = document.querySelector('#mt-detail .lvtabs [data-lv="' + level.dataset.lv + '"]');
            if (tab) tab.click();
            if (tab && chosen) document.querySelectorAll("#mt-detail .lv-pick").forEach(function (btn) {
              if (btn.dataset.board === chosen.dataset.board) btn.click();
            });
          }
        }
        else { document.getElementById("mt-detail").hidden = true; document.getElementById("mt-list-view").hidden = false; mtCurId = null; }
      }
      if (typeof homeRender === "function") homeRender();
    }).catch(function (e) {
      // 기간을 바꾸다 실패하면 지금 보이는 숫자의 기간으로 되돌린다
      if (daysSel && mtDays !== metaShownDays()) { mtDays = metaShownDays(); daysSel.value = String(mtDays); if (daysSel._sync) daysSel._sync(); metaDaysSave(); }
      metaUpdLabel("불러오지 못했어요. 다시 시도해 주세요");
    }).then(function () { btn.disabled = false; btn.textContent = "새로고침"; if (daysSel && daysSel.parentNode.classList.contains("dd")) daysSel.parentNode.classList.remove("busy"); });
  }
  // 자동 새로고침 (2026-12-02 사용자: "3일 전인 거 보고 내가 눌러야 하는 게 이해가 안 됨"): 덱·홈을 볼 때
  // 보이는 숫자가 15분보다 오래됐으면 MetaTFT 최신 숫자를 바로 받는다. 실패하면 5분 뒤에 다시
  var MT_AUTO_AGE = 15 * 60000, mtAutoAt = 0;
  function metaShownAt() { return Math.max(META && META.liveAt || 0, metaAt()); }
  function metaAutoRefresh() {
    if (!LIVE || !META || !metaReady || document.hidden || (current !== "meta" && current !== "home")) return;
    var btn = document.getElementById("mt-upd-btn"); if (!btn || btn.disabled) return;
    if (Date.now() - metaShownAt() < MT_AUTO_AGE || Date.now() - mtAutoAt < 5 * 60000) return;
    mtAutoAt = Date.now(); metaRefresh(btn);
  }
  setInterval(metaAutoRefresh, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) setTimeout(metaAutoRefresh, 300); });
  function setupMetaRefresh() {
    var btn = document.getElementById("mt-upd-btn");
    if (LIVE) { btn.hidden = false; btn.addEventListener("click", function () { metaRefresh(btn); }); setTimeout(metaAutoRefresh, 1500); return; }
    if (!window.claude || !window.claude.use) return;
    window.claude.use("mcp").then(function (mcp) {
      if (!mcp) return;
      btn.hidden = false; btn.textContent = "갱신 요청";
      btn.addEventListener("click", function () {
        btn.disabled = true; metaUpdLabel("요청 보내는 중");
        mcp.callTool("Claude Code Remote", "send_message", { session_id: SESSION, message: "[공략 노트 페이지 버튼] 덱 통계 갱신 요청이에요. CLAUDE.md '덱 통계 갱신 요청' 절차대로 해 주세요." })
          .then(function () { metaUpdLabel("요청했어요. 10분쯤 뒤에 반영돼요"); })
          .catch(function (e) { metaUpdLabel("요청을 보내지 못했어요. 다시 시도해 주세요"); btn.disabled = false; });
      });
    });
  }
  /* ---- 상징 → 덱: 상징을 고르면 갈 덱(MetaTFT 덱별 상징 성적 + 롤체지지 [상징] 덱)과 넣을 챔피언 ---- */
  var EMB_KEY = "tft-guide-emb", embSel = [];
  try { embSel = JSON.parse(localStorage.getItem(EMB_KEY) || "[]") || []; } catch (e) {}
  var EMB_TIP = {};
