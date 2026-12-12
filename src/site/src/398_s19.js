  /* ---- 19시즌(프리즘 투어) 스튜디오 (v2.2.0: 개요·추천 덱(배치·증강)·시너지·챔피언·해금 트래커·스쿼드 빌더·증강·아이템) ---- */
  var S19 = null, S19_KEY = "tft-guide-s19", s19St = { v: "units", tf: "all", cf: 0, af: 0, an: false, q: "", bcf: 0, ds: "avg", dm: "guide", gf: "cash" };
  var S19_SQ_KEY = "tft-guide-s19-squad", s19Sq = [];
  var S19_UL_KEY = "tft-guide-s19-uldone", s19UlDone = {};
  try { var s19s = JSON.parse(localStorage.getItem(S19_KEY) || "null"); if (s19s) for (var k19 in s19s) s19St[k19] = s19s[k19]; s19St.q = ""; } catch (e) {}
  if (s19St.v === "home" || s19St.v === "decks") s19St.v = "units";
  try { var sqs = JSON.parse(localStorage.getItem(S19_SQ_KEY) || "[]"); if (Array.isArray(sqs)) s19Sq = sqs.slice(0, 10); } catch (e) {}
  try { var uls = JSON.parse(localStorage.getItem(S19_UL_KEY) || "{}"); if (uls && typeof uls === "object") s19UlDone = uls; } catch (e) {}
  function s19Save() { try { localStorage.setItem(S19_KEY, JSON.stringify({ v: s19St.v, tf: s19St.tf, cf: s19St.cf, af: s19St.af, an: s19St.an, bcf: s19St.bcf, ds: s19St.ds, dm: s19St.dm, gf: s19St.gf })); } catch (e) {} }
  function s19SqSave() { try { localStorage.setItem(S19_SQ_KEY, JSON.stringify(s19Sq)); } catch (e) {} }
  function s19UlSave() { try { localStorage.setItem(S19_UL_KEY, JSON.stringify(s19UlDone)); } catch (e) {} }
  var S19_COST = { 1: "c1", 2: "c2", 3: "c3", 4: "c4", 5: "c5", 7: "c7" };
  var S19_COST_VAR = { 1: "var(--c1)", 2: "var(--c2)", 3: "var(--c3)", 4: "var(--c4)", 5: "var(--c5)", 7: "#ff4d8d" };
  var S19_TIER = { 1: "실버", 2: "골드", 3: "프리즘" };
  function s19Unit(k) { return S19 && S19.units.filter(function (u) { return u.k === k; })[0]; }
  function s19Trait(n) { return S19 && S19.traits.filter(function (t) { return t.n === n || t.k === n; })[0]; }
  function s19Aug(n) { return S19 && S19.augs && S19.augs.filter(function (a) { return a.n === n; })[0]; }
  function s19ItemImg(name) {
    if (IDX && IDX.items && IDX.items[name]) return IDX.items[name].icon;
    var it = S19 && S19.items && S19.items.filter(function (x) { return x.n === name; })[0];
    return it && it.img ? it.img : "";
  }
  function s19IsPbe() {
    if (typeof META !== "undefined" && META && META.pbe != null) return !!META.pbe;
    return typeof LIVE_SET_ID !== "undefined" && LIVE_SET_ID !== SET_ID;
  }
  function s19DdayText() {
    if (!s19IsPbe()) return (typeof META !== "undefined" && META && META.patch) ? META.patch : "S19";
    if (!S19 || !S19.release) return "PBE";
    var target = Date.parse(S19.release + "T00:00:00+09:00");
    var now = Date.now();
    var diff = Math.ceil((target - now) / 86400000);
    return diff > 0 ? "D-" + diff : diff === 0 ? "D-DAY" : "LIVE";
  }
  function s19Pic(u, size) {
    var w = el("span", "s19-pic " + (S19_COST[u.c] || "c1")); if (size) w.style.width = w.style.height = size + "px";
    if (u.img) { var i = img(u.img, u.n); i.loading = "lazy"; w.appendChild(i); } else w.appendChild(el("b", null, u.n.slice(0, 1)));
    return w;
  }
  function s19Ti(t, size) {
    var w = el("span", "s19-ti"); if (size) { w.style.width = w.style.height = size + "px"; }
    if (t && t.img) { var i = img(t.img, t.n); i.loading = "lazy"; w.appendChild(i); }
    return w;
  }
  function s19Text(s) {
    var p = el("p", "s19-txt"); (s || "").split("\n").forEach(function (l, i) { if (i) p.appendChild(document.createElement("br")); p.appendChild(document.createTextNode(l)); }); return p;
  }
  function s19Load() {
    if (S19) return Promise.resolve(S19);
    return fetch("s19.json").then(function (r) { return r.json(); }).then(function (d) {
      S19 = d; UNL_IDX = null; s19LiveLoad(); if (typeof homeRender === "function") homeRender();
      if (META && metaReady) metaList();  // 덱 줄에 해금 자물쇠를 붙이려고 다시 그림
      if (typeof unReady !== "undefined" && unReady) unitsRender();
      return d;
    });
  }
  function s19Jump(view, opts) {
    if (view === "decks") { goTab("meta"); return; }
    var nextV = (!view || view === "home") ? "units" : view;
    var prevTab = current, prevV = s19St.v, py = window.scrollY;
    if (prevTab && prevTab !== "s19") {
      navPush("tab", function () {
        s19St.v = prevV; s19Save();
        applyTab(prevTab, false, py);
      });
    } else if (prevTab === "s19" && prevV !== nextV) {
      navPush("s19v", function () {
        s19St.v = prevV; s19Save(); s19Render(); window.scrollTo(0, py);
      });
    }
    if (opts) {
      if (opts.tf != null) s19St.tf = opts.tf;
      if (opts.cf != null) s19St.cf = opts.cf;
      if (opts.an != null) s19St.an = opts.an;
      if (opts.q != null) s19St.q = opts.q;
    } else {
      s19St.q = "";
    }
    s19St.v = nextV;
    s19Save();
    showTab("s19", false, 0);
    s19Render();
  }
  // keepTools: 검색어 입력 중에는 검색창이 든 도구 줄은 그대로 두고 결과만 다시 그린다.
  // 검색창까지 새로 만들면 한글 조합이 끊겨 "제리"가 "ㅈㅔㄹㅣ"로 들어간다 (2026-11-21 사용자 스크린샷)
  function s19Render(keepTools) {
    var out = document.getElementById("s19-out"), tools = document.getElementById("s19-tools");
    if (keepTools === true && tools) tools = document.createElement("div");
    if (!out) return;
    var views = { units: s19Units, unlock: s19Unlocks, traits: s19Traits, guide: s19Guide, builder: s19Builder, augs: s19Augs, items: s19Items };
    if (!views[s19St.v]) s19St.v = "units";
    document.querySelectorAll("#s19-view button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === s19St.v); });
    if (!S19) { out.innerHTML = '<p class="empty">불러오는 중</p>'; s19Load().then(s19Render).catch(function () { out.innerHTML = '<p class="empty">불러오지 못했어요. 앱을 다시 열어 주세요</p>'; }); return; }
    var rel = S19.release ? (+S19.release.slice(5, 7)) + "/" + (+S19.release.slice(8, 10)) : "";
    var dd = document.getElementById("s19-dday");
    if (dd) dd.textContent = s19DdayText();
    document.getElementById("s19-meta").textContent = s19IsPbe()
      ? ((rel ? rel + " 출시 예정 · " : "") + "PBE " + updAt(S19.pbe || S19.updated) + " · 출시 전 수치는 바뀔 수 있어요")
      : ("19시즌 " + ((typeof META !== "undefined" && META && META.patch) ? META.patch + " 패치 · " : "") + updAt(S19.updated));
    tools.innerHTML = ""; out.innerHTML = "";
    views[s19St.v](out, tools);
  }
  function s19Go(v) {
    if (s19St.v !== v) {
      var prevV = s19St.v, py = window.scrollY;
      navPush("s19v", function () { s19St.v = prevV; s19Save(); s19Render(); window.scrollTo(0, py); });
    }
    s19St.v = v; s19Save(); s19Render(); window.scrollTo(0, 0);
  }
  function s19Search(tools, ph) {
    var i = el("input", "s19-q"); i.type = "search"; i.placeholder = ph; i.value = s19St.q;
    i.addEventListener("input", function () { s19St.q = i.value; s19Render(true); });
    tools.appendChild(i);
  }
  function s19Chips(tools, list, cur, set) {
    var c = el("div", "mt-chips s19-chips");
    list.forEach(function (x) { var b = el("button", x[0] === cur ? "on" : null, x[1]); b.type = "button"; b.addEventListener("click", function () { set(x[0]); s19Save(); s19Render(); }); c.appendChild(b); });
    tools.appendChild(c);
  }
  function s19Match(s) {
    var q = s19St.q.trim();
    if (!q) return true;
    return matches(s || "", q);
  }

  // 19시즌 4x7 육각 보드 배치도 (챔피언 누르면 19시즌 상세로 이동)
  /* ---- 19시즌 덱 통계 새로고침: PBE 중엔 queue=PBE, 본섭 출시 후엔 queue=1100을 바로 받아
     덱마다 평균·승률·순방·판수·선택률·티어만 바꾼다 (배치·템은 그대로, 덱 묶음 번호가 바뀌면 다음 업데이트 때). 덱 탭 새로고침과 같은 방식 ---- */
  var S19_LIVE = "tft-guide-s19-live";
  function s19Apply(L) {
    var by = {};
    (S19.decks || []).forEach(function (d) {
      var a = d.id && L.s[d.id]; if (!a) return;
      var n = a[8] || 1, sum = 0; for (var i = 0; i < 8; i++) sum += a[i] * (i + 1);
      d.avg = Math.round(sum / n * 100) / 100; d.win = Math.round(a[0] / n * 1000) / 10; d.top4 = Math.round((a[0] + a[1] + a[2] + a[3]) / n * 1000) / 10;
      d.plays = n; d.pick = Math.round(n / L.total * 800) / 100;  // 선택률 = 로비 8명 중 평균 몇 명 (덱 탭과 같은 정의)
    });
    var order = (S19.decks || []).slice().sort(function (a, b) { return a.avg - b.avg; });
    order.forEach(function (x) { x.tier = mtTier(x.avg); by[x.id] = x; });
    (S19.guides || []).forEach(function (g) { var x = g.sid && by[g.sid]; if (x) { g.tier = x.tier; g.avg = x.avg; g.win = x.win; g.top4 = x.top4; g.pick = x.pick; g.plays = x.plays; } });
    S19.decksPlays = Math.floor(L.total / 8);
    if (L.src) S19.decksUpdated = new Date(L.src).toISOString();
    S19.liveAt = L.at;
  }
  function s19LiveLoad() {
    try {
      var L = JSON.parse(localStorage.getItem(S19_LIVE) || "null");
      if (L && L.pbe === s19IsPbe() && L.cid === String(S19.decksCid) && L.src > Date.parse(S19.decksUpdated || 0)) s19Apply(L);
    } catch (e) {}
  }
  function s19Refresh(btn, note) {
    btn.disabled = true; btn.textContent = "불러오는 중";
    var pbe = s19IsPbe();
    var url = pbe
      ? "https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=PBE&patch=current&days=3"
      : "https://api-hc.metatft.com/tft-comps-api/comps_stats?queue=1100&patch=current&days=3&rank=EMERALD,DIAMOND,MASTER,GRANDMASTER,CHALLENGER&permit_filter_adjustment=true";
    viaApp(url).then(function (r) {
      if (S19.decksCid && String(r.cluster_id) !== String(S19.decksCid)) { note.textContent = "덱 구성이 바뀌어 다음 업데이트 때 반영돼요"; return; }
      var L = { at: Date.now(), pbe: pbe, cid: String(r.cluster_id), s: {}, total: 1, src: r.updated || Date.now() };
      (r.results || []).forEach(function (x) { if (x.cluster) L.s[x.cluster] = x.places; else L.total = x.places[0]; });
      try { localStorage.setItem(S19_LIVE, JSON.stringify(L)); } catch (e) {}
      s19Apply(L); s19Render();
    }).catch(function () { note.textContent = "불러오지 못했어요. 다시 시도해 주세요"; })
      .then(function () { btn.disabled = false; btn.textContent = "새로고침"; });
  }
  function s19HexBoard(units) {
    var wrap = el("div", "hexboard s19-hex"), at = {};
    units.forEach(function (x) { if (x.pos && x.pos.length === 2) at[x.pos[0] + "," + x.pos[1]] = x; });
    for (var r = 0; r < 4; r++) {
      var row = el("div", "hexrow" + (r % 2 ? " shift" : ""));
      for (var c = 0; c < 7; c++) {
        var x = at[r + "," + c], cellw = el("div", "hxwrap"), hx = el("div", "hx"), inner = el("div", "in");
        if (x) {
          var u = s19Unit(x.k);
          if (u) {
            hx.dataset.c = u.c || 1;
            if (u.c === 7) hx.classList.add("s19-hx7");
            if (u.img) inner.appendChild(img(u.img, u.n));
            cellw.title = u.n;
            cellw.style.cursor = "pointer";
            (function (unitObj) { cellw.addEventListener("click", function () { s19OpenUnit(unitObj); }); })(u);
            if (x.s >= 3) cellw.appendChild(el("div", "st", "★★★"));
            if (u.unl) cellw.appendChild(lockBadge());
            cellw.appendChild(el("div", "hxn" + (x.i && x.i.length ? " lift" : ""), u.n.replace(/ \([^)]+\)$/, "").replace(/ /g, "")));
            if (x.i && x.i.length) {
              var its = el("div", "its");
              x.i.slice(0, 3).forEach(function (inm) { var src = s19ItemImg(inm); if (src) { var im = img(src, inm); im.title = inm; its.appendChild(im); } });
              cellw.appendChild(its);
            }
          }
        }
        hx.appendChild(inner); cellw.appendChild(hx); row.appendChild(cellw);
      }
      wrap.appendChild(row);
    }
    return wrap;
  }

  // 19시즌 PBE 추천 덱 행 & 상세 (롤체지지 추천 가이드 배치 + PBE 메타 통계)
  var s19CurDeck = "";
  // 19시즌 팀 플래너 코드: "02" + 칸 번호 10개(3자리, 빈칸 000) + "TFTSet19" (덱 탭 codeOfNames와 같은 틀)
  function s19CodeMiss(keys) {
    return keys.map(s19Unit).filter(function (u, i, a) { return u && !u.tp && a.indexOf(u) === i; }).map(function (u) { return u.n; });
  }
  function s19CodeOf(keys) {
    var cs = [];
    keys.forEach(function (k) { var u = s19Unit(k); if (u && u.tp && cs.indexOf(u.tp) < 0 && cs.length < 10) cs.push(u.tp); });
    if (!cs.length) return null;
    while (cs.length < 10) cs.push("000");
    return "02" + cs.join("") + "TFTSet19";
  }
  function s19DeckKey(d) { return (d.n || "") + "|" + (d.mc || ""); }
  function s19DeckRow(d, sortBy, onPick) {
    var mcEntry = d.u.filter(function (x) { return x.k === d.mc; })[0] || d.u[0];
    var mcu = mcEntry && s19Unit(mcEntry.k);
    var r = el("button", "mt-row dk t-" + (d.tier || "B")); r.type = "button";
    r.dataset.s19dk = s19DeckKey(d);
    var w = el("div", "dk-mc"), hx = el("div", "dk-hex");
    if (mcu) {
      hx.style.setProperty("--cc", S19_COST_VAR[mcu.c] || "var(--c1)");
      if (mcu.img) { var im = img(mcu.img, mcu.n); im.loading = "lazy"; hx.appendChild(im); }
    }
    w.appendChild(hx);
    if (mcEntry && mcEntry.s >= 3) w.appendChild(el("b", "dk-st", "★★★"));
    if (mcu && mcu.unl) w.appendChild(lockBadge());
    if (mcEntry && mcEntry.i && mcEntry.i.length) {
      var its = el("div", "dk-its");
      mcEntry.i.slice(0, 3).forEach(function (inm) { var src = s19ItemImg(inm); if (src) its.appendChild(img(src, inm)); });
      w.appendChild(its);
    }
    r.appendChild(w);
    var mid = el("div", "mt-mid");
    var meta = el("div", "dk-meta");
    meta.appendChild(el("span", "dk-tbadge t-" + (d.tier || "B"), d.tier || "-"));
    var sub = el("span", "dk-sub");
    var has3 = d.u.some(function (x) { return x.s >= 3; });
    var hasPos = d.u.some(function (x) { return x.pos && x.pos.length === 2; });
    // 운영 방식: MetaTFT PBE 덱 묶음의 levelling (18시즌 덱 탭과 같은 '6렙 리롤'·'8렙 운영'), 없으면 3성 유무로 가늠
    if (d.style) sub.appendChild(styleTag(d.style)); else sub.appendChild(document.createTextNode(has3 ? "리롤" : "운영"));
    if (hasPos) sub.appendChild(document.createTextNode(" · 배치"));
    if (d.pick) { sub.appendChild(document.createTextNode(" · ")); sub.appendChild(dkPickGrad(el("span", "dk-pl", "선택률 " + d.pick.toFixed(2)), d.pick)); }
    meta.appendChild(sub); mid.appendChild(meta);
    mid.appendChild(el("div", "mt-name", d.n));
    var st = el("div", "mt-strip s19-strip");
    d.u.filter(function (x) { return x !== mcEntry; }).slice(0, 7).forEach(function (x) {
      var u = s19Unit(x.k); if (!u || !u.img) return;
      var im2 = img(u.img, u.n); im2.loading = "lazy"; im2.className = "c" + (u.c === 7 ? 5 : u.c);
      if (u.c === 7) im2.classList.add("c7");
      if (u.unl) { var uw = el("span", "uwrap"); uw.title = u.n + " (해금)"; uw.appendChild(im2); uw.appendChild(lockBadge()); st.appendChild(uw); }
      else st.appendChild(im2);
    });
    mid.appendChild(st); r.appendChild(mid);
    var num = el("div", "mt-num dk-kpi2");
    if (d.avg != null) {
      if (sortBy === "win") {
        num.appendChild(dkGrad(el("b", "dk-avg", d.win.toFixed(1) + "%"), s19WinT(d.win)));
        num.appendChild(dkGrad(el("span", "dk-top4", "평균 " + d.avg.toFixed(2)), s19AvgT(d.avg)));
      } else {
        num.appendChild(dkGrad(el("b", "dk-avg", d.avg.toFixed(2)), s19AvgT(d.avg)));
        num.appendChild(dkGrad(el("span", "dk-top4", "승률 " + d.win.toFixed(1) + "%"), s19WinT(d.win)));
      }
    } else {
      num.appendChild(el("small", null, "추천 배치"));
    }
    r.appendChild(num);
    r.addEventListener("click", function () { if (onPick) onPick(d); else s19OpenDeck(d); });
    return r;
  }
  function s19Decks(out, tools) {
    var guides = (S19 && S19.guides) || [], all = (S19 && S19.decks) || [];
    var mode = (s19St.dm === "all" || !guides.length) ? "all" : "guide";
    var list = mode === "guide" ? guides : all;
    if (guides.length && all.length) {
      var seg = el("div", "seg2 s19-dmode");
      [["guide", "추천 덱 (" + guides.length + ")"], ["all", (s19IsPbe() ? "PBE 전체 통계 (" : "전체 통계 (") + all.length + ")"]].forEach(function (x) {
        var b = el("button", x[0] === mode ? "on" : null, x[1]); b.type = "button";
        b.addEventListener("click", function () { s19St.dm = x[0]; s19Save(); s19Render(); });
        seg.appendChild(b);
      });
      tools.appendChild(seg);
    }
    s19Search(tools, "19시즌 덱·챔피언·시너지 검색 (초성 가능)");
    s19Chips(tools, [["avg", "평균 등수순"], ["win", "승률순"], ["plays", "인기순"]], s19St.ds || "avg", function (v) { s19St.ds = v; });
    if (!list.length) { out.appendChild(el("p", "empty", "19시즌 추천 덱 데이터를 불러오는 중이에요")); return; }
    var metaLine = (mode === "guide" ? "롤체지지 추천 배치 · " : "") + (s19IsPbe() ? "MetaTFT PBE " : "MetaTFT ") + (S19.decksPlays ? S19.decksPlays.toLocaleString() + "판 분석" : list.length + "개 덱");
    var upd = el("div", "mt-upd s19-upd"), note = el("span", null, metaLine + (S19.decksUpdated ? "\n" + updAt(S19.decksUpdated) + " · " + ago(Date.parse(S19.decksUpdated)) : ""));
    upd.appendChild(note);
    if (LIVE && S19.decks && S19.decks.length) { var rb = el("button", null, "새로고침"); rb.type = "button"; rb.addEventListener("click", function () { s19Refresh(rb, note); }); upd.appendChild(rb); }
    out.appendChild(upd);
    var f = list.filter(function (d) {
      return s19Match(d.n) || (d.t || []).some(function (t) { return s19Match(t[0]); }) || d.u.some(function (x) { var u = s19Unit(x.k); return u && s19Match(u.n); });
    }).slice().sort(function (a, b) {
      if (s19St.ds === "win") return (b.win || 0) - (a.win || 0);
      if (s19St.ds === "plays") return (b.plays || 0) - (a.plays || 0);
      return (a.avg || 9) - (b.avg || 9);
    });
    if (!f.length) { out.appendChild(el("p", "empty", "조건에 맞는 19시즌 덱이 없어요")); return; }
    if (isWide()) {  // PC: MetaTFT처럼 넓은 줄, 누르면 아래로 펼침 (2026-11-21)
      var prow = el("div", "mt-rows pc-rows s19-pcrows");
      f.forEach(function (d) {
        var units = d.u.slice().sort(function (a, b) { return (a.k === d.mc ? -9 : 0) - (b.k === d.mc ? -9 : 0) || (b.i || []).length - (a.i || []).length || (b.s || 0) - (a.s || 0); }).map(function (x) {
          var u = s19Unit(x.k) || { n: x.k, c: 1 };
          return { name: u.n, lock: !!u.unl, c: u.c === 7 ? 5 : u.c, s: x.s, img: u.img, items: (x.i || []).map(function (n) { return [n, s19ItemImg(n)]; }) };
        });
        var traits = (d.t || []).filter(function (x) { return x[2] !== 6; }).slice(0, 8).map(function (x) { var t = s19Trait(x[0]); return { t: x[0], n: x[1], style: PC_TR[x[2]] || "bronze", img: t && t.img }; });
        var nm = el("div", "mt-name", d.n);
        // 18시즌 덱처럼 운영 방식 칩 (2026-11-21 사용자: "완성 레벨 말고 리롤 그런 거, 18시즌 덱처럼")
        var chips = [d.style ? [styleKo(d.style), styleCls(d.style)] : null,
          d.level ? [d.level + "렙 완성", "ch-lv"] : null].filter(Boolean);
        var sub = d.plays ? d.plays.toLocaleString() + "판" : "";
        var stats = d.avg != null ? [["평균 등수", d.avg.toFixed(2), s19AvgT(d.avg)], ["선택률", d.pick ? d.pick.toFixed(2) : "-", d.pick ? "pick" : null], ["승률", d.win.toFixed(1) + "%", s19WinT(d.win)], ["순방률", d.top4.toFixed(1) + "%", dkTop4T(d.top4)]]
          : [["평균 등수", "-"], ["선택률", "-"], ["승률", "-"], ["통계 없음", "-"]];
        var row = pcDeckRow({ id: s19DeckKey(d), tier: d.tier || "X", name: nm, chips: chips, sub: sub, traits: traits, units: units, stats: stats,
          open: function (box) { s19CurDeck = s19DeckKey(d); box.classList.add("s19-pcopen"); s19DeckDetailBody(box, d); } });
        prow.appendChild(row);
      });
      out.appendChild(prow);
      var again = s19CurDeck && [].filter.call(prow.children, function (r) { return r.dataset.id === s19CurDeck; })[0];
      if (again) again._toggle(true);
      return;
    }
    var rows2 = el("div", "mt-rows");
    f.forEach(function (d) { rows2.appendChild(s19DeckRow(d, s19St.ds)); });
    out.appendChild(rows2);
  }
  function s19DeckDetailBody(b, d) {
    if (d.avg != null) {
      var kpi = el("div", "dk-kpi s19-dk-kpi");
      [["평균 등수", d.avg.toFixed(2), s19AvgT(d.avg)], ["승률", d.win.toFixed(1) + "%", s19WinT(d.win)], ["순방률", d.top4.toFixed(1) + "%", dkTop4T(d.top4)], ["선택률", d.pick ? d.pick.toFixed(2) : "-", d.pick ? "pick" : null]].forEach(function (x) {
        var box = el("div"), bv = el("b", null, x[1]);
        if (x[2] === "pick") dkPickGrad(bv, d.pick);
        else if (x[2] != null) dkGrad(bv, x[2]);
        box.appendChild(bv); box.appendChild(el("span", null, x[0])); kpi.appendChild(box);
      });
      b.appendChild(kpi);
    }
    var hasPos = d.u.some(function (x) { return x.pos && x.pos.length === 2; });
    if (hasPos) {
      var bc = el("div", "s19-card s19-bwrap");
      bc.appendChild(el("h3", null, "추천 배치"));
      bc.appendChild(s19HexBoard(d.u));
      b.appendChild(bc);
    }
    // 팀 코드 복사 (2026-11-21 사용자: "19시즌 덱들도 팀코드 복사 해줘야지"). 19시즌 팀 플래너에 붙여넣는 코드라 PBE·19시즌 시작 뒤에 쓸 수 있다
    var code = s19CodeOf(d.u.map(function (x) { return x.k; }));
    if (code) {
      var cb = codeButton(code, "팀 코드 복사", "codebtn big s19-code", s19CodeMiss(d.u.map(function (x) { return x.k; }))); b.appendChild(cb);
      var miss = d.u.filter(function (x) { var u = s19Unit(x.k); return u && !u.tp; }).map(function (x) { return s19Unit(x.k).n; });
      b.appendChild(el("p", "s19-codenote", "19시즌 팀 플래너용 코드예요" + (miss.length ? ". " + miss.join(", ") + "의 코드는 아직 등록되지 않아 빠져요" : "")));
    }
    var loadBtn = el("button", "s19-sqact on", "19시즌 스쿼드 빌더로 불러오기"); loadBtn.type = "button";
    loadBtn.addEventListener("click", function () {
      s19Sq = d.u.map(function (x) { return x.k; }).slice(0, 10);
      s19SqSave();
      var fv = b.closest(".fs-view");
      var goB = function () { s19Jump("builder"); toast(d.n + " 스쿼드를 빌더에 불러왔어요"); };
      if (fv && fv._navClose) fv._navClose(goB); else goB();
    });
    b.appendChild(loadBtn);
    if (d.a && d.a.length) {
      var ac = el("div", "s19-card"); ac.appendChild(el("h3", null, "추천 증강"));
      var aw = el("div", "s19-dk-augs");
      d.a.forEach(function (anm) {
        var ag = s19Aug(anm);
        var bt = el("button", "s19-dk-aug"); bt.type = "button";
        if (ag && ag.img) bt.appendChild(img(ag.img, anm));
        var sp = el("span");
        sp.appendChild(el("b", null, anm));
        if (ag && ag.tier) sp.appendChild(el("small", null, S19_TIER[ag.tier] || ""));
        bt.appendChild(sp);
        bt.addEventListener("click", function () {
          var fv = b.closest(".fs-view");
          var goA = function () { s19Jump("augs", { q: anm, an: false }); };
          if (fv && fv._navClose) fv._navClose(goA); else goA();
        });
        aw.appendChild(bt);
      });
      ac.appendChild(aw); b.appendChild(ac);
    }
    if (d.t && d.t.length) {
      var tc = el("div", "s19-card"); tc.appendChild(el("h3", null, "활성 시너지"));
      var tr = el("div", "s19-tchips");
      d.t.forEach(function (x) {
        var t = s19Trait(x[0]), bt = el("button", "s19-tchip"); bt.type = "button";
        if (t) bt.appendChild(s19Ti(t, 18));
        bt.appendChild(el("span", null, x[0]));
        bt.appendChild(el("small", null, String(x[1])));
        if (t) bt.addEventListener("click", function () { s19OpenTrait(t); });
        tr.appendChild(bt);
      });
      tc.appendChild(tr); b.appendChild(tc);
    }
    var unls = d.u.map(function (x) { return s19Unit(x.k); }).filter(function (u) { return u && u.unl; });
    if (unls.length) {
      var ub = el("div", "s19-bunl s19-dk-unl");
      ub.appendChild(el("div", "s19-bunl-h", "필요한 해금 조건 (" + unls.length + "명)"));
      unls.forEach(function (u) {
        var row = el("div", "s19-bunl-r");
        row.appendChild(el("b", null, u.n + (u.unl.lv ? " (" + u.unl.lv + "렙↑)" : "")));
        row.appendChild(el("span", null, u.unl.c.join(" + ") + (u.unl.c.length > 1 ? " (모두 달성)" : "")));
        ub.appendChild(row);
      });
      b.appendChild(ub);
    }
    var uc = el("div", "s19-card"); uc.appendChild(el("h3", null, "챔피언 · 추천 아이템 (" + d.u.length + "명)"));
    var ul = el("div", "s19-dk-list");
    d.u.forEach(function (x) {
      var u = s19Unit(x.k); if (!u) return;
      var row = el("button", "s19-dk-u"); row.type = "button";
      row.appendChild(s19Pic(u, 42));
      var inf = el("div", "s19-dk-um");
      var nm = el("b", null, u.n + (x.s >= 3 ? " ★★★" : ""));
      if (x.k === d.mc) nm.appendChild(el("i", "s19-dk-core", "핵심"));
      inf.appendChild(nm);
      inf.appendChild(el("small", null, u.c + "코 · " + u.t.join(" · ")));
      row.appendChild(inf);
      if (x.i && x.i.length) {
        var iw = el("div", "s19-dk-its");
        x.i.forEach(function (inm) {
          var src = s19ItemImg(inm);
          if (src) { var im = img(src, inm); im.title = inm; iw.appendChild(im); }
        });
        row.appendChild(iw);
      }
      row.addEventListener("click", function () { s19OpenUnit(u); });
      ul.appendChild(row);
    });
    uc.appendChild(ul); b.appendChild(uc);
    b.appendChild(el("p", "fnote", (d.guide ? "배치 롤체지지 · 통계 MetaTFT" : "출처 MetaTFT") + (s19IsPbe() ? " PBE · 패치 전 수치와 조합은 바뀔 수 있어요" : "")));
  }
  function s19OpenDeck(d) {
    var subTxt = (s19IsPbe() ? "19시즌 PBE" : "19시즌") + (d.tier ? " · " + d.tier + "티어" : "") + (d.plays ? " · " + d.plays.toLocaleString() + "판" : "");
    fsOpen(d.n, subTxt, function (b) { s19DeckDetailBody(b, d); }, "19시즌");
  }

  // 개요: 숫자 한눈에, 추천 덱 TOP 3, 빠른 스쿼드 빌더, 학습 순서, 7코스트, 복각 시너지, 핵심 규칙
  function s19Home(out) {
    var U = S19.units, D = (S19.guides && S19.guides.length) ? S19.guides : (S19.decks || []), kp = el("div", "s19-kpi");
    [[D.length ? "추천 덱" : "신규 증강", D.length || S19.augs.filter(function (a) { return a.new; }).length, D.length ? "decks" : "augs"],
     ["챔피언", U.length, "units"],
     ["시너지", S19.traits.filter(function (t) { return !t.uniq; }).length, "traits"],
     ["해금 챔피언", U.filter(function (u) { return u.unl; }).length, "unlock"]].forEach(function (x) {
      var b = el("button", "s19-k"); b.type = "button"; b.appendChild(el("b", null, x[1])); b.appendChild(el("small", null, x[0]));
      b.addEventListener("click", function () { if (x[2] === "augs") s19St.an = true; s19Go(x[2]); }); kp.appendChild(b);
    });
    out.appendChild(kp);
    if (D.length) {
      var dh = el("div", "hm-bh s19-dtop");
      dh.appendChild(el("h3", null, s19IsPbe() ? "PBE 추천 덱 상위권" : "추천 덱 상위권"));
      var dm = el("button", "hm-more", "전체 " + D.length + "개 ›"); dm.type = "button";
      dm.addEventListener("click", function () { s19Go("decks"); });
      dh.appendChild(dm); out.appendChild(dh);
      var drows = el("div", "mt-rows s19-drows");
      D.slice().sort(function (a, b) { return (a.avg || 9) - (b.avg || 9); }).slice(0, isWide() ? 4 : 3).forEach(function (d) { drows.appendChild(s19DeckRow(d, "avg")); });
      out.appendChild(drows);
    }
    var cta = el("button", "s19-bcta"); cta.type = "button";
    var ct = el("span"); ct.appendChild(el("b", null, "19시즌 스쿼드 빌더")); ct.appendChild(el("small", null, "챔피언을 고르면 시너지 단계와 해금 조건을 바로 계산해요"));
    cta.appendChild(ct); cta.appendChild(el("i", null, (s19Sq.length ? s19Sq.length + "/10 배치됨 ›" : "조합 만들기 ›")));
    cta.addEventListener("click", function () { s19Go("builder"); });
    out.appendChild(cta);
    var hgrid = el("div", "s19-hgrid");
    var seven = U.filter(function (u) { return u.c === 7; });
    if (seven.length) {
      var c7 = el("div", "s19-card"); c7.appendChild(el("h3", null, "7코스트 챔피언"));
      c7.appendChild(el("p", "sub", "19시즌에 추가된 최상위 7코스트 유닛이에요. 대부분 해금 조건이 필요해요"));
      var r7 = el("div", "s19-urow"); seven.forEach(function (u) { r7.appendChild(s19UnitBtn(u)); }); c7.appendChild(r7); hgrid.appendChild(c7);
    }
    var how = el("div", "s19-card"); how.appendChild(el("h3", null, "학습 순서"));
    var ol = el("ol", "s19-steps");
    [["계열 시너지부터", "시너지 탭에서 '계열' 필터로 핵심 효과와 최종 구간을 먼저 익혀 보세요", "traits"],
     ["코스트별 캐리", "챔피언 탭에서 4·5·7코스트 스킬과 성급별 수치를 확인해 보세요", "units"],
     ["해금 조건", "19시즌 핵심 시스템이에요. 조건을 달성해야 상점에 등장하는 챔피언이 있어요", "unlock"],
     ["스쿼드 빌더로 조합 테스트", "원하는 챔피언을 배치해 활성 시너지와 필요한 해금 조건을 바로 계산해요", "builder"],
     ["신규 증강 · 상징", "프리즘·골드부터 신규 증강과 조합 가능한 상징을 확인해 보세요", "augs"]].forEach(function (x, i) {
      var li = el("li"); var b = el("button", "s19-step"); b.type = "button";
      b.appendChild(el("b", null, (i + 1) + ". " + x[0])); b.appendChild(el("small", null, x[1]));
      b.addEventListener("click", function () { if (x[2] === "traits") s19St.tf = "ORIGIN"; if (x[2] === "augs") s19St.an = true; s19Go(x[2]); });
      li.appendChild(b); ol.appendChild(li);
    });
    how.appendChild(ol); hgrid.appendChild(how);
    var back = S19.traits.filter(function (t) { return t.back && t.back.length && !t.uniq; });
    if (back.length) {
      var cb = el("div", "s19-card"); cb.appendChild(el("h3", null, "복각 시너지"));
      cb.appendChild(el("p", "sub", "이전 시즌에서 복각된 시너지예요. 세부 효과는 달라졌을 수 있어요"));
      var rb = el("div", "s19-tchips");
      back.forEach(function (t) { var b = el("button", "s19-tchip"); b.type = "button"; b.appendChild(s19Ti(t, 18)); b.appendChild(el("span", null, t.n)); b.appendChild(el("small", null, "세트 " + t.back.join("·"))); b.addEventListener("click", function () { s19OpenTrait(t); }); rb.appendChild(b); });
      cb.appendChild(rb); hgrid.appendChild(cb);
    }
    var rules = el("div", "s19-card"); rules.appendChild(el("h3", null, "19시즌 핵심 규칙"));
    var ul = el("ul", "s19-rules");
    [["해금", "일부 챔피언은 조건(시너지 별 레벨 총합, 아이템 장착, 연승 등)을 달성해야 상점에 등장해요. 알리스타·징크스처럼 7레벨부터 조건이 집계되는 챔피언도 있어요"],
     ["프리즘 퀘스트", "K/DA·HEARTSTEEL·펜타킬·Ionic Spark는 상징 외에도 프리즘 퀘스트 아이템이 있어요"],
     ["고유 시너지", "챔피언 1명만 보유한 전용 시너지예요. 필드에 배치하는 즉시 활성화돼요"],
     ["출처", (s19IsPbe() ? "MetaTFT PBE 원문·덱 통계와" : "MetaTFT 원문·덱 통계와") + " 롤체지지 한국어 데이터예요"]].forEach(function (x) { var li = el("li"); li.appendChild(el("b", null, x[0])); li.appendChild(document.createTextNode(" " + x[1])); ul.appendChild(li); });
    rules.appendChild(ul); hgrid.appendChild(rules);
    out.appendChild(hgrid);
  }
  function s19UnitBtn(u) {
    var b = el("button", "s19-ut"); b.type = "button"; b.appendChild(s19Pic(u)); b.appendChild(el("span", "s19-un", u.n));
    if (u.unl) b.appendChild(el("i", "s19-lock", "해금"));
    b.addEventListener("click", function () { s19OpenUnit(u); }); return b;
  }

  // 시너지
  function s19Traits(out, tools) {
    s19Search(tools, "시너지·챔피언 이름 (초성 가능)");
    s19Chips(tools, [["all", "전체"], ["ORIGIN", "계열"], ["CLASS", "직업"], ["uniq", "고유"]], s19St.tf, function (v) { s19St.tf = v; });
    var statGo = el("button", "s19-statgo"); statGo.type = "button";
    statGo.appendChild(el("b", null, "시너지 통계 · 티어표 보기"));
    statGo.appendChild(el("span", null, "단계별 평균 등수·순방률·승률 순위 ›"));
    statGo.addEventListener("click", function () { goTab("traits"); });
    out.appendChild(statGo);
    var list = S19.traits.filter(function (t) {
      if (s19St.tf === "uniq" ? !t.uniq : s19St.tf !== "all" && (t.uniq || t.type !== s19St.tf)) return false;
      return s19Match(t.n) || s19Match(t.en || "") || t.u.some(function (k) { var u = s19Unit(k); return u && s19Match(u.n); });
    });
    if (!list.length) { out.appendChild(el("p", "empty", "맞는 시너지가 없어요")); return; }
    list.forEach(function (t) { out.appendChild(s19TraitCard(t, false)); });
  }
  function s19TraitCard(t, open) {
    var c = el("div", "s19-tc" + (open ? " open" : ""));
    var h = el("button", "s19-th"); h.type = "button";
    h.appendChild(s19Ti(t, 30));
    var mid = el("div", "s19-tm");
    var nmRow = el("div", "s19-ucn");
    nmRow.appendChild(el("b", null, t.n));
    var best = typeof trBestOf === "function" ? trBestOf(t.n) : null;
    if (best && best.avg != null) nmRow.appendChild(dkGrad(el("span", "s19-uavg", fmt(best.avg)), trAvgT(best.avg)));
    mid.appendChild(nmRow);
    var bp = t.steps.map(function (s) { return s.m; }).filter(function (m, i, a) { return m != null && m > 0 && a.indexOf(m) === i; });
    mid.appendChild(el("small", null, (t.uniq ? "고유 · " : t.type === "ORIGIN" ? "계열 · " : t.type === "CLASS" ? "직업 · " : "") + (bp.length ? bp.join(" · ") : (t.n === "비치 팝" ? "3 · 5 · 7" : "")) + (t.back && t.back.length ? " · 세트 " + t.back.join("·") : "")));
    h.appendChild(mid);
    var mem = el("div", "s19-tmem"); t.u.slice(0, 9).forEach(function (k) { var u = s19Unit(k); if (u) mem.appendChild(s19Pic(u, 24)); }); h.appendChild(mem);
    c.appendChild(h);
    var body = el("div", "s19-tb");
    if (t.d) body.appendChild(s19Text(t.d));
    var st = t.steps.filter(function (s) { return s.d && !/플레이스홀더/.test(s.d); });
    if (st.length) {
      var ul = el("ul", "s19-tsteps");
      st.forEach(function (s, si) {
        var li = el("li", "st" + (s.s || 1));
        li.appendChild(document.createTextNode(s.d));
        var sr = typeof trStepStat === "function" ? trStepStat(t.n, s.m, si) : null;
        if (sr && sr.avg != null) {
          var badge = el("span", "s19-tsavg");
          badge.appendChild(dkGrad(el("b", null, fmt(sr.avg)), trAvgT(sr.avg)));
          badge.appendChild(document.createTextNode(" · 순방 " + sr.top4 + "%"));
          li.appendChild(badge);
        }
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
    var um = el("div", "s19-urow"); t.u.forEach(function (k) { var u = s19Unit(k); if (u) um.appendChild(s19UnitBtn(u)); }); body.appendChild(um);
    c.appendChild(body);
    h.addEventListener("click", function () { c.classList.toggle("open"); });
    return c;
  }
  function s19OpenTrait(t) {
    fsOpen(t.n, t.en && t.en !== t.n ? t.en : "", function (b) {
      var closeFs = function (afterFn) {
        var fv = b.closest(".fs-view");
        if (fv && fv._navClose) fv._navClose(afterFn);
        else if (afterFn) afterFn();
      };
      if (typeof buildTraitStatsBlock === "function") {
        var stBlock = buildTraitStatsBlock(t.n, { closeFn: closeFs });
        if (stBlock) {
          var scard = el("div", "s19-card s19-ust-card");
          scard.appendChild(el("h3", null, "시너지 통계 · 추천 덱"));
          scard.appendChild(stBlock);
          b.appendChild(scard);
        }
      }
      b.appendChild(s19TraitCard(t, true));
    }, "19시즌");
  }

  // 챔피언
  function s19Units(out, tools) {
    s19Search(tools, "챔피언·시너지 이름 (초성 가능)");
    var costs = [[0, "전체"]]; [1, 2, 3, 4, 5, 7].forEach(function (c) { if (S19.units.some(function (u) { return u.c === c; })) costs.push([c, c + "코"]); });
    s19Chips(tools, costs, s19St.cf, function (v) { s19St.cf = v; });
    var statGo = el("button", "s19-statgo"); statGo.type = "button";
    statGo.appendChild(el("b", null, "챔피언 통계 · 삼신기 표 보기"));
    statGo.appendChild(el("span", null, "평균 등수·승률·추천 템 순위 ›"));
    statGo.addEventListener("click", function () { goTab("units"); });
    out.appendChild(statGo);
    var list = S19.units.filter(function (u) { return (!s19St.cf || u.c === s19St.cf) && (s19Match(u.n) || u.t.some(s19Match)); });
    if (!list.length) { out.appendChild(el("p", "empty", "맞는 챔피언이 없어요")); return; }
    var last = null, grid = null;
    list.forEach(function (u) {
      if (u.c !== last) { last = u.c; out.appendChild(el("h3", "s19-h " + (S19_COST[u.c] || ""), u.c + "코스트")); grid = el("div", "s19-grid"); out.appendChild(grid); }
      var b = el("button", "s19-card s19-uc"); b.type = "button";
      b.appendChild(s19Pic(u, 48));
      var m = el("div", "s19-ucm");
      var nmRow = el("div", "s19-ucn");
      nmRow.appendChild(el("b", null, u.n));
      var du = DB && DB.units && DB.units[u.n];
      if (du && du.base && du.base.avg != null) nmRow.appendChild(dkGrad(el("span", "s19-uavg", fmt(du.base.avg)), unAvgT(du.base.avg)));
      m.appendChild(nmRow);
      m.appendChild(el("small", null, u.t.join(" · ")));
      var top3 = du && typeof unTopItems === "function" ? unTopItems(du, 3) : [];
      if (top3.length && IDX) {
        var iw = el("div", "s19-uits");
        top3.forEach(function (it) { var iic = IDX.items[it[0]]; if (iic && iic.icon) iw.appendChild(img(iic.icon, it[0])); });
        m.appendChild(iw);
      } else if (u.sk && u.sk.n) {
        m.appendChild(el("small", "s19-skn", u.sk.n));
      }
      b.appendChild(m); if (u.unl) b.appendChild(el("i", "s19-lock", "해금"));
      b.addEventListener("click", function () { s19OpenUnit(u); }); grid.appendChild(b);
    });
  }
  function s19OpenUnit(u) {
    fsOpen(u.n, u.c + "코스트 · " + u.t.join(" · "), function (b) {
      var closeFs = function (afterFn) {
        var fv = b.closest(".fs-view");
        if (fv && fv._navClose) fv._navClose(afterFn);
        else if (afterFn) afterFn();
      };
      var top = el("div", "s19-uhead"); top.appendChild(s19Pic(u, 72));
      var tr = el("div", "s19-tchips"); u.t.forEach(function (n) { var t = s19Trait(n); var x = el("button", "s19-tchip"); x.type = "button"; if (t) x.appendChild(s19Ti(t, 18)); x.appendChild(el("span", null, n)); if (t) x.addEventListener("click", function () { s19OpenTrait(t); }); tr.appendChild(x); });
      top.appendChild(tr); b.appendChild(top);
      var inSq = s19Sq.indexOf(u.k) >= 0;
      var sqb = el("button", "s19-sqact" + (inSq ? " on" : ""), inSq ? "스쿼드에서 제외" : "스쿼드에 추가"); sqb.type = "button";
      sqb.addEventListener("click", function () {
        var idx = s19Sq.indexOf(u.k);
        if (idx >= 0) { s19Sq.splice(idx, 1); sqb.classList.remove("on"); sqb.textContent = "스쿼드에 추가"; toast(u.n + " 제외했어요"); }
        else if (s19Sq.length < 10) { s19Sq.push(u.k); sqb.classList.add("on"); sqb.textContent = "스쿼드에서 제외"; toast("스쿼드에 " + u.n + " 추가했어요 · " + s19Sq.length + "/10"); }
        else { toast("최대 10명까지 배치할 수 있어요"); }
        s19SqSave();
      });
      b.appendChild(sqb);
      if (u.unl) {
        var ub = el("div", "note gold s19-unl"); ub.appendChild(el("b", null, "해금 조건" + (u.unl.lv ? " · " + u.unl.lv + "레벨부터" : "") + (u.unl.c.length > 1 ? " (모두 달성)" : "")));
        u.unl.c.forEach(function (c, i) { ub.appendChild(el("p", null, (u.unl.c.length > 1 ? (i + 1) + ". " : "") + c)); }); b.appendChild(ub);
      }
      var statsBlock = typeof buildUnitStatsBlock === "function" ? buildUnitStatsBlock(u.n, { mode: "full", closeFn: closeFs }) : null;
      if (statsBlock) {
        var scard = el("div", "s19-card s19-ust-card");
        scard.appendChild(el("h3", null, "통계 · 삼신기 · 추천 아이템"));
        scard.appendChild(statsBlock);
        b.appendChild(scard);
      }
      var sk = el("div", "s19-card"); sk.appendChild(el("h3", null, "스킬 · " + (u.sk.n || "")));
      if (u.st.m) sk.appendChild(el("p", "sub", "마나 " + (u.st.m0 || 0) + "/" + u.st.m));
      if (u.sk.d) sk.appendChild(s19Text(u.sk.d));
      if (u.sk.l && u.sk.l.length) { var tb = el("div", "s19-kv"); u.sk.l.forEach(function (x) { tb.appendChild(el("span", null, x[0])); tb.appendChild(el("b", null, x[1])); }); sk.appendChild(el("small", "sub", "수치는 1성/2성/3성")); sk.appendChild(tb); }
      b.appendChild(sk);
      var s = u.st, stc = el("div", "s19-card"); stc.appendChild(el("h3", null, "능력치"));
      var kv = el("div", "s19-kv");
      [["체력", s.hp != null ? s.hp + " (1성)" : "-"], ["공격력", Array.isArray(s.ad) ? s.ad.map(function (v) { return Math.round(v); }).join("/") : s.ad], ["공격 속도", s.as], ["방어력 / 마법 저항력", (s.ar || 0) + " / " + (s.mr || 0)], ["사거리", s.rng + "칸"], ["상점 개수", u.pool != null ? u.pool + "장" : "-"]].forEach(function (x) { kv.appendChild(el("span", null, x[0])); kv.appendChild(el("b", null, x[1] == null ? "-" : String(x[1]))); });
      stc.appendChild(kv); b.appendChild(stc);
    }, "19시즌");
  }

  // 해금 (학습 체크리스트 + 검색)
  function s19Unlocks(out, tools) {
    s19Search(tools, "해금 챔피언·조건 검색");
    var all = S19.units.filter(function (u) { return u.unl; });
    var doneCnt = all.filter(function (u) { return s19UlDone[u.k]; }).length;
    var prog = el("div", "s19-prog");
    var ph = el("div", "s19-prog-h");
    ph.appendChild(el("span", null, "해금 조건 암기 진척도"));
    ph.appendChild(el("b", null, doneCnt + " / " + all.length));
    prog.appendChild(ph);
    var bar = el("div", "s19-prog-bar"), fill = el("i");
    fill.style.width = (all.length ? Math.round(doneCnt / all.length * 100) : 0) + "%";
    bar.appendChild(fill); prog.appendChild(bar);
    out.appendChild(prog);
    var list = all.filter(function (u) { return s19Match(u.n) || u.t.some(s19Match) || u.unl.c.some(s19Match); });
    out.appendChild(el("p", "sub s19-lead", "조건을 채우면 상점에 나오기 시작해요. 오른쪽 체크로 외운 챔피언을 표시할 수 있어요"));
    list.sort(function (a, b) { return a.c - b.c; }).forEach(function (u) {
      var wrap = el("div", "s19-card s19-ul" + (s19UlDone[u.k] ? " done" : ""));
      var main = el("button", "s19-ul-main"); main.type = "button";
      main.appendChild(s19Pic(u, 44));
      var m = el("div", "s19-ulm"); m.appendChild(el("b", null, u.n + " "));
      m.firstChild.appendChild(el("small", null, u.c + "코" + (u.unl.lv ? " · " + u.unl.lv + "레벨부터" : "") + (u.unl.c.length > 1 ? " · 모두 달성" : "")));
      u.unl.c.forEach(function (c, i) { m.appendChild(el("p", null, (u.unl.c.length > 1 ? (i + 1) + ". " : "") + c)); });
      main.appendChild(m); main.addEventListener("click", function () { s19OpenUnit(u); });
      var chk = el("button", "s19-ul-chk" + (s19UlDone[u.k] ? " on" : ""), s19UlDone[u.k] ? "✓" : ""); chk.type = "button";
      chk.setAttribute("aria-label", u.n + " 암기 체크");
      chk.addEventListener("click", function () {
        if (s19UlDone[u.k]) delete s19UlDone[u.k]; else s19UlDone[u.k] = 1;
        s19UlSave(); s19Render();
      });
      wrap.appendChild(main); wrap.appendChild(chk); out.appendChild(wrap);
    });
    if (!list.length) out.appendChild(el("p", "empty", "맞는 해금 챔피언이 없어요"));
  }

  // 19시즌 스쿼드 빌더: 실시간 시너지 단계 + 해금 미션 계산
  function s19Builder(out, tools) {
    s19Sq = s19Sq.filter(function (k) { return !!s19Unit(k); });
    var top = el("div", "s19-bcard");
    var hd = el("div", "s19-bhd");
    hd.appendChild(el("b", null, "내 19시즌 스쿼드 " + s19Sq.length + "/10"));
    var clr = el("button", "s19-bclr", "초기화"); clr.type = "button"; clr.disabled = !s19Sq.length;
    clr.addEventListener("click", function () { s19Sq = []; s19SqSave(); s19Render(); });
    var sqCode = s19CodeOf(s19Sq);
    if (sqCode) hd.appendChild(codeButton(sqCode, "팀 코드", null, s19CodeMiss(s19Sq)));
    hd.appendChild(clr); top.appendChild(hd);
    var slots = el("div", "s19-bslots");
    for (var i = 0; i < 10; i++) {
      var u = s19Sq[i] ? s19Unit(s19Sq[i]) : null;
      var sl = el("button", "s19-bslot" + (u ? " full " + (S19_COST[u.c] || "c1") : "")); sl.type = "button";
      if (u) {
        if (u.img) sl.appendChild(img(u.img, u.n));
        sl.appendChild(el("span", "x", "×"));
        sl.title = u.n + " 빼기";
        (function (key) { sl.addEventListener("click", function () { s19Sq = s19Sq.filter(function (x) { return x !== key; }); s19SqSave(); s19Render(); }); })(u.k);
      } else {
        sl.appendChild(el("span", "emp", String(i + 1)));
      }
      slots.appendChild(sl);
    }
    top.appendChild(slots);
    // 시너지 실시간 계산 (K/DA는 2성 기준 별 합산)
    var counts = {}, squadUnits = s19Sq.map(s19Unit).filter(Boolean);
    squadUnits.forEach(function (u) {
      u.t.forEach(function (tn) { counts[tn] = (counts[tn] || 0) + (tn === "K/DA" ? 2 : 1); });
    });
    var synList = Object.keys(counts).map(function (tn) {
      var t = s19Trait(tn), cnt = counts[tn], active = 0, nextM = null, style = 0;
      if (t && t.uniq) {
        active = 1; style = 6;
      } else if (t && t.steps && t.steps.length) {
        t.steps.forEach(function (s) {
          if (s.m == null || s.m <= 0) return;
          if (cnt >= s.m) { if (s.m > active) active = s.m; }
          else if (s.m > active && (nextM == null || s.m < nextM)) nextM = s.m;
        });
        if (active) style = stepStyleOf(t.steps, cnt) || 1;
      }
      return { n: tn, t: t, cnt: cnt, active: active, next: nextM, style: style };
    }).sort(function (a, b) { return (b.active > 0) - (a.active > 0) || (a.style === 6) - (b.style === 6) || b.style - a.style || b.cnt - a.cnt; });
    var synBox = el("div", "s19-bsyn");
    if (!synList.length) {
      synBox.appendChild(el("span", "sub", "아래에서 챔피언을 눌러 시너지를 조합해 보세요"));
    } else {
      synList.forEach(function (x) {
        var b = el("button", "s19-bspill st" + (x.active ? x.style : 0)); b.type = "button";
        if (x.n === "K/DA") b.title = "K/DA는 2성 기준 별 합산으로 계산돼요";
        if (x.t) b.appendChild(s19Ti(x.t, 16));
        b.appendChild(el("span", null, x.n));
        var suf = x.n === "K/DA" ? "★" : "";
        b.appendChild(el("b", null, x.cnt + suf + (x.next ? "/" + x.next + suf : "")));
        if (x.t) b.addEventListener("click", function () { s19OpenTrait(x.t); });
        synBox.appendChild(b);
      });
    }
    top.appendChild(synBox);
    // 담긴 챔피언 중 해금 조건 자동 요약
    var unls = squadUnits.filter(function (u) { return u.unl; });
    if (unls.length) {
      var ub = el("div", "s19-bunl");
      ub.appendChild(el("div", "s19-bunl-h", "필요한 해금 조건 (" + unls.length + "명)"));
      unls.forEach(function (u) {
        var row = el("div", "s19-bunl-r");
        row.appendChild(el("b", null, u.n + (u.unl.lv ? " (" + u.unl.lv + "렙↑)" : "")));
        row.appendChild(el("span", null, u.unl.c.join(" + ") + (u.unl.c.length > 1 ? " (모두 달성)" : "")));
        ub.appendChild(row);
      });
      top.appendChild(ub);
    }
    out.appendChild(top);
    // 챔피언 선택 풀
    s19Search(tools, "빌더 챔피언·시너지 검색");
    var costs = [[0, "전체"]]; [1, 2, 3, 4, 5, 7].forEach(function (c) { if (S19.units.some(function (u) { return u.c === c; })) costs.push([c, c + "코"]); });
    s19Chips(tools, costs, s19St.bcf || 0, function (v) { s19St.bcf = v; });
    var pool = S19.units.filter(function (u) { return (!s19St.bcf || u.c === s19St.bcf) && (s19Match(u.n) || u.t.some(s19Match)); });
    var last = null, row = null;
    pool.forEach(function (u) {
      if (u.c !== last) {
        last = u.c;
        out.appendChild(el("h3", "s19-h " + (S19_COST[u.c] || ""), u.c + "코스트"));
        row = el("div", "s19-bpool");
        out.appendChild(row);
      }
      var on = s19Sq.indexOf(u.k) >= 0;
      var btn = el("button", "s19-bpick" + (on ? " on" : "")); btn.type = "button";
      btn.appendChild(s19Pic(u, 44));
      btn.appendChild(el("span", "s19-un", u.n));
      if (u.unl) btn.appendChild(el("i", "s19-lock", "해금"));
      btn.addEventListener("click", function () {
        var idx = s19Sq.indexOf(u.k);
        if (idx >= 0) s19Sq.splice(idx, 1);
        else if (s19Sq.length < 10) s19Sq.push(u.k);
        else { toast("최대 10명까지 담을 수 있어요"); return; }
        s19SqSave(); s19Render();
      });
      row.appendChild(btn);
    });
  }

  // 증강
  function s19Augs(out, tools) {
    s19Search(tools, "증강 이름·설명 (초성 가능)");
    s19Chips(tools, [[0, "전체"], [3, "프리즘"], [2, "골드"], [1, "실버"]], s19St.af, function (v) { s19St.af = v; });
    var nb = el("button", "s19-new" + (s19St.an ? " on" : ""), "새 증강만"); nb.type = "button";
    nb.addEventListener("click", function () { s19St.an = !s19St.an; s19Save(); s19Render(); }); tools.lastChild.appendChild(nb);
    var list = S19.augs.filter(function (a) { return (!s19St.af || a.tier === s19St.af) && (!s19St.an || a.new) && (s19Match(a.n) || s19Match(a.d)); });
    out.appendChild(el("p", "sub s19-lead", list.length + "개" + (s19St.an ? " · 이번 시즌 새 증강" : "") + (list.some(function (a) { return a.d.indexOf("?") >= 0; }) ? (s19IsPbe() ? " · ?는 PBE에 아직 수치가 없는 자리예요" : " · ?는 원문에 수치가 없는 자리예요") : "")));
    list.slice(0, 200).forEach(function (a) {
      var r = el("div", "s19-card s19-ar t" + (a.tier || 1));
      var ic = el("span", "s19-ai"); if (a.img) { var i = img(a.img, a.n); i.loading = "lazy"; ic.appendChild(i); } r.appendChild(ic);
      var m = el("div", "s19-arm"); var h = el("b", null, a.n); h.appendChild(el("small", "s19-tier t" + (a.tier || 1), S19_TIER[a.tier] || "")); if (a.new) h.appendChild(el("small", "s19-nb", "새"));
      m.appendChild(h); m.appendChild(s19Text(a.d)); r.appendChild(m); out.appendChild(r);
    });
    if (list.length > 200) out.appendChild(el("p", "sub", "200개까지 보여요. 검색으로 좁혀 보세요"));
  }

  // 아이템
  function s19Items(out) {
    [["emb", "상징", "조합: 뒤집개 + 재료. '조합 불가'는 증강·보상으로만 얻어요"], ["quest", "프리즘 퀘스트", "시너지를 끝까지 키우면 받는 보상 아이템이에요"], ["set", "시즌 전용", "특정 시너지·챔피언과 함께 나오는 아이템이에요"]].forEach(function (g) {
      var list = S19.items.filter(function (i) { return i.kind === g[0]; }); if (!list.length) return;
      out.appendChild(el("h3", "s19-h", g[1])); out.appendChild(el("p", "sub", g[2]));
      list.forEach(function (i) {
        var r = el("div", "s19-card s19-ar");
        var ic = el("span", "s19-ai"); if (i.img) { var im = img(i.img, i.n); im.loading = "lazy"; ic.appendChild(im); } r.appendChild(ic);
        var m = el("div", "s19-arm"); var h = el("b", null, i.n);
        if (g[0] === "emb") h.appendChild(el("small", "s19-tier " + (i.craft ? "t2" : "t1"), i.craft ? "조합" : "조합 불가"));
        m.appendChild(h); if (i.comp && i.comp.length) m.appendChild(el("small", "sub", i.comp.join(" + ")));
        m.appendChild(s19Text(i.d)); r.appendChild(m); out.appendChild(r);
      });
    });
  }
  // 보상표 · 조우자 25종 · 프리즘 퀘스트 · 유틸 백과 (guide/kb/set19.md 19.1c/19.1d 기준)
  var S19_CASHOUTS = [
    {
      title: "하이퍼팝 열광 보상표",
      sub: "별당 3/6/12/40 + 처치 관여당 1 × 특성 배수 (2: 1x · 3: 1.5x · 4: 2.5x · 5: 3x)",
      tip: "3에서 4 하이퍼팝으로 넘어가면 배수가 1.5배에서 2.5배로 크게 뛰어요. 세라핀과 같이 쓰면 대기석에 목표 기물만 남겨 보상 유닛을 유도할 수 있어요.",
      rows: [
        ["50", "2골드"], ["100", "3골드"], ["200", "하급 챔피언 복제기"], ["350", "유닛"],
        ["450", "2골드 + 자석 제거기 2"], ["600", "하급 챔피언 복제기"], ["750", "조합 아이템 모루"],
        ["1,300", "도적의 장갑"], ["1,600", "4코 + 5코"], ["2,050", "완성 아이템 모루"], ["2,500", "상징"]
      ]
    },
    {
      title: "True Damage 블링 (A면 · B면)",
      sub: "4라운드마다 수령 또는 유지 선택 · A면(승리) 처치당 2/4/10 + 승리 15/20/30 · B면(패배) 20 + 연패당 4",
      tip: "B면에서 이기면 블링 20%를 잃어요. 강제로 이길 것 같은 라운드엔 잠깐 A면으로 뒤집어 이기면 B면 연패 카운트가 끊기지 않아요.",
      tiers: ["0", "30", "60", "100", "150", "225", "300", "400", "500", "600", "800", "1,000"]
    },
    {
      title: "8비트 (미스 포츈) 고득점 보상표",
      sub: "아군 전체 피해량 누적 · 미스 포츈이 입힌 피해는 3배로 계산",
      rows: [
        ["50,000", "4골드"], ["80,000", "하급 복제기 + 4골드"], ["125,000", "4코 + 5코"],
        ["175,000", "도적의 장갑"], ["275,000", "완성템 + 재조합기 2"], ["500,000", "유물 모루"],
        ["700,000", "찬란한 쇼진·무대·죽검 + 황금 제거기"], ["1,000,000", "챔피언 복제기 9개"]
      ]
    },
    {
      title: "특성 사다리 (프리즘 증강) 보상표",
      sub: "상징 1개 지급 · 전투마다 비고유 특성 수 목표 달성 시 보상 후 다음 단계로 상승",
      tip: "19.1 패치에서 10·11·12 구간이 삭제돼 9개 다음 바로 13개 보상으로 넘어가요. 1명 활성 특성(HEARTSTEEL 알룬, R&B 멜)과 3특성 직스가 핵심이에요.",
      rows: [
        ["2개", "1골드 + 재조합기"], ["3개", "3골드"], ["4개", "5골드"], ["5개", "조합 아이템 1"],
        ["6개", "7골드 또는 3코 2명"], ["7개", "재료 모루 + 2골드"], ["8개", "서로 다른 재료 2 또는 완성템 모루"],
        ["9개", "5코 3명 + 20골드 + 행운의 상자"], ["13개", "30골드 + 제거기 + 찬란한 도장 + 복제기"], ["14개", "걸작 업그레이드 + 10골드"]
      ]
    }
  ];
  var S19_ENCOUNTERS = [
    ["5.93%", "증강 크레센도", "Augment Crescendo", "증강 등급이 실버 → 골드 → 프리즘 순으로 상승", ""],
    ["5.93%", "저렴한 레벨업", "Cheaper Levels", "레벨업 필요 경험치 -2 XP", "영웅 증강 제외"],
    ["5.93%", "골든 갈라", "Golden Gala", "세 번의 증강 모두 골드 등급으로 등장", ""],
    ["5.93%", "정찰대", "Scouting Party", "매 증강 선택마다 무료 새로고침 +1회", ""],
    ["4.44%", "완성 아이템 모루 (에코)", "Completed Item Anvil", "완성 아이템 모루 1개로 시작", ""],
    ["4.44%", "조합 아이템 모루 (징크스)", "Component Anvils", "조합 아이템 모루 2개로 시작", ""],
    ["4.44%", "골드 구독 (일라오이)", "Gold Subscription", "매 스테이지 시작 시 무작위 골드 지급", ""],
    ["4.44%", "골든 피날레 (렐)", "Golden Finale", "마지막 4-2 증강이 골드 등급으로 고정", ""],
    ["4.44%", "골든 프렐류드 (아리)", "Golden Prelude", "첫 2-1 증강이 골드 등급으로 고정", ""],
    ["4.44%", "그웬의 선물 (그웬)", "Gwen's Gifts", "그웬의 가위(특수 조합템·선물) 지급", ""],
    ["4.44%", "아이템 대장간", "Item Forge", "3-3에 완성 아이템 2개와 재조합기 2개 지급", ""],
    ["4.44%", "리롤 구독 (티모)", "Reroll Subscription", "매 스테이지 상점 무료 새로고침 지급", ""],
    ["4.44%", "바위게 파티 (바위게)", "Scuttle Party", "크립 라운드가 바위게로 바뀌어 골드·템 대량 드롭", "프리즘 투어 제외"],
    ["3.70%", "2코스트 시작", "2-Cost Start", "2코스트 챔피언 1명으로 시작", ""],
    ["3.70%", "3코스트 시작", "3-Cost Start", "3코스트 챔피언 1명으로 시작", ""],
    ["3.70%", "업그레이드 시작 (코부코)", "Upgraded Start", "2성 챔피언 1명으로 시작", ""],
    ["2.96%", "비트 드롭 (브라움)", "Beat Drop", "플레이어 체력 40 이하 달성 시 보상 투하", ""],
    ["2.96%", "상징 집결 (스미치)", "Emblem Ensemble", "무작위 상징 3개로 시작", "특성 사다리·U.R.F·유연함 제외"],
    ["2.96%", "프리즘 피날레 (누누)", "Prismatic Finale", "마지막 4-2 증강이 프리즘 등급으로 고정", ""],
    ["2.96%", "프리즘 오프너 (아칼리)", "Prismatic Opener", "첫 2-1 증강이 프리즘 등급으로 고정", ""],
    ["2.96%", "프리즘 파티 (라칸)", "Prismatic Party", "세 번의 증강 모두 프리즘 등급으로 등장", ""],
    ["2.96%", "스타 어트랙션 (리 신)", "Star Attraction", "4-6에 해금 가능한 5코스트 챔피언 지급", ""],
    ["2.96%", "슈퍼스타 (자야)", "Superstar", "2전투마다 시작 챔피언 복사본 지급", ""],
    ["2.22%", "행운의 보물", "Lucky Treasure", "3-5에 찬란한 행운의 상자 지급", ""],
    ["2.22%", "프리즘 투어 (소나)", "Prismatic Tour", "올 프리즘 증강 + 서로 다른 1코 프리즘 투어 멤버 3명 시작", ""]
  ];
  var S19_QUESTS = [
    ["HEARTSTEEL", "7 HEARTSTEEL 활성 + 피해·방어·회복 누적 달성", "밴드 프리즘 티어 개방"],
    ["Ionic Spark", "7 Ionic Spark 활성 + 10라운드 사인 수집 후 10 Ionic Spark 배치", "밴드 프리즘 티어 개방"],
    ["K/DA", "서로 다른 K/DA 챔피언 별 총합 21★ 달성", "모든 K/DA 멤버가 4성으로 진화"],
    ["펜타킬", "7 펜타킬 활성 + 빛의 인도자 처치 + 10레벨 달성", "밴드 프리즘 티어 개방"],
    ["True Damage", "5 True Damage 활성 + 지정 순서대로 승/패 리믹스 완성", "고정 피해 99% + 골드·블링 2배"]
  ];
  var S19_UTILS = [
    { kind: "상처 (치유 감소)", units: ["애니", "트위스티드 페이트"], note: "애니 원뿔 화상·상처 4초 · 트페 가장 가까운 아군 공격에 화상·상처 33%" },
    { kind: "파쇄 (마저 깎기)", units: ["말자하"], note: "말자하 스킬 마법 저항력 30% 파쇄" },
    { kind: "파열 (방어력 깎기)", units: [], note: "방어력 깎기 기물이 없어요. AD 덱은 최후의 속삭임·저녁갑주를 직접 챙기세요." },
    { kind: "약화 (적 피해 감소)", units: ["릴리아", "가렌"], note: "릴리아 10% · 가렌 10% · 클래식 시너지 매료된 적 10%" },
    { kind: "취약 (받는 피해 증가)", units: ["아칼리 (K/DA)"], note: "K/DA 아칼리 취약 10%" },
    { kind: "자체 관통", units: ["제리", "요네", "이블린"], note: "제리 방무 40% · 요네 방무 25%(최애) · 이블린 마저 40% 무시" }
  ];
  var S19_HERO_AUGS = [
    ["안전 요원 근무 중", "골드", "레넥톤", "AD 전사 · 일광욕으로 시작 후 아군 위험 시 출동"],
    ["도끼 크레센도", "실버", "올라프", "AD 원거리 · 시전할수록 강화되는 단일 스킬"],
    ["물린 자국", "실버", "엘리스", "AP 암살자 · 처치 시 저체력 적에게 재시전"],
    ["짜릿한 사나이", "실버", "케넨", "AP 암살자 · 처치마다 스킬에 영구 고정 피해 추가"],
    ["춤추고 뛰놀기", "실버", "릴리아", "AP 전사 · 전장을 가로지르며 중첩 마법 피해"],
    ["펀치라인", "실버", "세트", "AD 전사 · 펀치로 적 처형 후 멀리 날림"]
  ];
  var S19_SPEC_ITEMS = [
    ["야수의 두루마리", "고풍 전용 · 주의", "플레이어 체력 20%만큼 XP 획득. 승리 시 XP +4(10렙 +200)로 11렙 달성 가능하지만, 2연패 시 즉시 탈락해요."],
    ["바드의 여행자 나팔", "바드 전용", "스킬 마나 +130 대신 정령을 소환하고 정령 판매 시 경험치를 얻어요. 바드를 대기석으로 내리면 제거돼요."],
    ["문도 박사의 음반 계약", "문도 전용", "계약 아티스트 피해 증폭 +5%, 처치마다 문도 영구 체력 +25를 얻어요."]
  ];

  function s19Guide(out, tools) {
    var gf = s19St.gf || "cash";
    s19Search(tools, "보상·조우자·유틸 검색 (초성 가능)");
    s19Chips(tools, [["cash", "보상표"], ["enc", "조우자 25종"], ["util", "프리즘·유틸"]], gf, function (v) { s19St.gf = v; });
    var hasQ = !!s19St.q.trim();
    if (gf === "cash") {
      var shown = 0;
      S19_CASHOUTS.forEach(function (c) {
        var rows = (c.rows || []).filter(function (r) { return !hasQ || s19Match(c.title) || s19Match(r[0]) || s19Match(r[1]); });
        var matchWhole = !hasQ || s19Match(c.title) || s19Match(c.sub) || s19Match(c.tip || "") || rows.length > 0;
        if (!matchWhole) return;
        shown++;
        var card = el("div", "s19-card s19-gcard");
        card.appendChild(el("h3", "s19-gh", c.title));
        card.appendChild(el("p", "sub", c.sub));
        if (c.tip) card.appendChild(el("p", "s19-gtip", c.tip));
        if (c.tiers) {
          var tw = el("div", "s19-tiers");
          c.tiers.forEach(function (t) { tw.appendChild(el("span", "s19-tchip", t)); });
          card.appendChild(tw);
        }
        if (rows.length) {
          var tbl = el("div", "s19-ctbl");
          rows.forEach(function (r) {
            var tr = el("div", "s19-crow");
            tr.appendChild(el("b", "s19-cval", r[0]));
            tr.appendChild(el("span", "s19-crev", r[1]));
            tbl.appendChild(tr);
          });
          card.appendChild(tbl);
        }
        out.appendChild(card);
      });
      if (!shown) out.appendChild(el("p", "empty", "맞는 보상표가 없어요"));
    } else if (gf === "enc") {
      var list = S19_ENCOUNTERS.filter(function (e) {
        return !hasQ || s19Match(e[1]) || s19Match(e[2]) || s19Match(e[3]) || s19Match(e[4]);
      });
      out.appendChild(el("p", "sub s19-lead", "19.1c 기준 " + list.length + "종 · 높은 확률순"));
      var wrap = el("div", "s19-elist");
      list.forEach(function (e) {
        var row = el("div", "s19-card s19-erow");
        var top = el("div", "s19-etop");
        top.appendChild(el("span", "s19-epct", e[0]));
        var nm = el("b", "s19-ename", e[1]);
        nm.appendChild(el("small", null, e[2]));
        top.appendChild(nm);
        if (e[4]) top.appendChild(el("span", "s19-ewarn" + (/제외/.test(e[4]) ? " ban" : ""), e[4]));
        row.appendChild(top);
        row.appendChild(el("p", "s19-edesc", e[3]));
        wrap.appendChild(row);
      });
      if (!list.length) out.appendChild(el("p", "empty", "맞는 조우자가 없어요"));
      else out.appendChild(wrap);
    } else {
      // 프리즘 퀘스트 5밴드
      var qs = S19_QUESTS.filter(function (q) { return !hasQ || s19Match(q[0]) || s19Match(q[1]) || s19Match(q[2]); });
      if (qs.length) {
        var qc = el("div", "s19-card s19-gcard");
        qc.appendChild(el("h3", "s19-gh", "프리즘 투어 퀘스트 (5밴드)"));
        qc.appendChild(el("p", "sub", "전용 증강을 고른 뒤 조건을 달성하면 프리즘 티어가 열려요"));
        qs.forEach(function (q) {
          var r = el("div", "s19-qrow");
          var b = el("b", "s19-qband", q[0]);
          if (IDX && IDX.traits && IDX.traits[q[0]]) b.dataset.trait = q[0];
          r.appendChild(b);
          var d = el("div", "s19-qdesc");
          d.appendChild(el("span", null, q[1]));
          d.appendChild(el("small", null, q[2]));
          r.appendChild(d);
          qc.appendChild(r);
        });
        out.appendChild(qc);
      }
      // 유틸 기물 한눈표
      var us = S19_UTILS.filter(function (u) {
        return !hasQ || s19Match(u.kind) || s19Match(u.note) || u.units.some(s19Match);
      });
      if (us.length) {
        var uc = el("div", "s19-card s19-gcard");
        uc.appendChild(el("h3", "s19-gh", "유틸 기물 한눈표 (치감 · 방깎 · 마깎)"));
        uc.appendChild(el("p", "sub", "챔피언을 누르면 상세 정보를 바로 볼 수 있어요"));
        us.forEach(function (u) {
          var r = el("div", "s19-urow");
          r.appendChild(el("b", "s19-ukind", u.kind));
          if (u.units.length) {
            var chips = el("div", "s19-uchips");
            u.units.forEach(function (un) {
              var ch = unitChip(un);
              ch.dataset.unit = un;
              chips.appendChild(ch);
            });
            r.appendChild(chips);
          }
          r.appendChild(el("p", "s19-unote", u.note));
          uc.appendChild(r);
        });
        out.appendChild(uc);
      }
      // 영웅 증강 6종
      var ha = S19_HERO_AUGS.filter(function (h) {
        return !hasQ || s19Match(h[0]) || s19Match(h[2]) || s19Match(h[3]);
      });
      if (ha.length) {
        var hc = el("div", "s19-card s19-gcard");
        hc.appendChild(el("h3", "s19-gh", "영웅 증강 6종"));
        hc.appendChild(el("p", "sub", "저렴한 레벨업 조우자에서는 등장하지 않아요"));
        ha.forEach(function (h) {
          var r = el("div", "s19-hrow");
          var top = el("div", "s19-htop");
          var an = el("span", "s19-haug", h[0]);
          if (DB && DB.info && DB.info.a && DB.info.a[h[0]]) an.dataset.aug = h[0];
          top.appendChild(an);
          top.appendChild(el("span", "rar", h[1])).dataset.r = h[1];
          var uch = unitChip(h[2]); uch.dataset.unit = h[2]; top.appendChild(uch);
          r.appendChild(top);
          r.appendChild(el("p", "s19-unote", h[3]));
          hc.appendChild(r);
        });
        out.appendChild(hc);
      }
      // 시즌 전용 특수 아이템 주의
      var si = S19_SPEC_ITEMS.filter(function (s) {
        return !hasQ || s19Match(s[0]) || s19Match(s[1]) || s19Match(s[2]);
      });
      if (si.length) {
        var sc = el("div", "s19-card s19-gcard");
        sc.appendChild(el("h3", "s19-gh", "19시즌 특수 아이템 핵심"));
        si.forEach(function (s) {
          var r = el("div", "s19-hrow");
          var top = el("div", "s19-htop");
          top.appendChild(el("b", null, s[0]));
          top.appendChild(el("span", "s19-ewarn" + (/주의/.test(s[1]) ? " ban" : ""), s[1]));
          r.appendChild(top);
          r.appendChild(el("p", "s19-unote", s[2]));
          sc.appendChild(r);
        });
        out.appendChild(sc);
      }
      if (!qs.length && !us.length && !ha.length && !si.length) out.appendChild(el("p", "empty", "맞는 항목이 없어요"));
    }
  }
  document.querySelectorAll("#s19-view button").forEach(function (b) { b.addEventListener("click", function () { s19St.q = ""; s19Go(b.dataset.v); }); });

