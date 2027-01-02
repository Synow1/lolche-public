  function frList() { try { var f = JSON.parse(localStorage.getItem(FR_KEY) || "null"); if (f && Array.isArray(f) && (WEB || f.length)) return f; } catch (e) {} return WEB ? [] : FRIENDS.slice(); }
  function frSave(f) { try { localStorage.setItem(FR_KEY, JSON.stringify(f)); } catch (e) {} }
  // 판수별 LP: 시즌 랭크 판수에 맞춰 번호를 매긴다 (MetaTFT에 없는 옛날 판이 있으면 그만큼 밀어서)
  function frSeries(d) {
    if (d._logs && d._logs.length) {  // 롤체지지 LP 기록: [시각, 점수, 그때까지 판수]
      var rk = (d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).sort(function (a, b) { return b.match_timestamp - a.match_timestamp; });
      var ss0 = (d.ranked_season_stats || {})["1100"];
      return { pts: d._logs.map(function (x) { return { g: x[2], t: x[0], v: x[1] }; }), total: ss0 ? ss0.total : rk.length, ranked: rk };
    }
    var lp = lpOf(d);
    var ranked = (d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).sort(function (a, b) { return a.match_timestamp - b.match_timestamp; });
    var ss = (d.ranked_season_stats || {})["1100"], total = Math.max(ss && ss.total || 0, ranked.length), off = total - ranked.length;
    var pts = [];
    ranked.forEach(function (m, i) {
      var x = lp[m.riot_match_id]; if (!x) return;
      if (!pts.length && x.before != null) pts.push({ g: off + i, t: m.match_timestamp - 1, v: x.before });
      if (x.after != null) pts.push({ g: off + i + 1, t: m.match_timestamp, v: x.after, p: m.placement, d: x.diff });
    });
    return { pts: pts, total: total, ranked: ranked.slice().reverse() };
  }
  function frChart() {
    var box = document.getElementById("fr-chart"); box.innerHTML = "";
    var lines = frData.map(function (f, k) {
      var pts = f.s.pts;
      if (frX === "game" && frZoom) pts = pts.filter(function (p) { return p.g <= frZoom; });
      if (frX === "date" && frZoom) { var from = Date.now() - frZoom * 864e5; pts = pts.filter(function (p) { return p.t >= from; }); }
      return { f: f, c: frColorOf(f, k), pts: pts };
    }).filter(function (l) { return l.pts.length; });
    if (!lines.length) { box.appendChild(el("p", "sub", "LP 기록이 없어요")); return; }
    var all = [].concat.apply([], lines.map(function (l) { return l.pts; }));
    var key = frX === "game" ? "g" : "t";
    var x0 = Math.min.apply(null, all.map(function (p) { return p[key]; })), x1 = Math.max.apply(null, all.map(function (p) { return p[key]; }));
    if (x1 === x0) x1 = x0 + 1;
    var ys = all.map(function (p) { return p.v; }), lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), span = Math.max(150, hi - lo);
    lo = Math.max(0, lo - span * 0.12); hi = hi + span * 0.12;
    var wide = isWide();
    var W = wide ? 960 : 640, H = wide ? 260 : 300, pad = { l: wide ? 52 : 74, r: 14, t: 14, b: 24 }, ns = "http://www.w3.org/2000/svg";
    var X = function (v) { return pad.l + (W - pad.l - pad.r) * (v - x0) / (x1 - x0); };
    var Y = function (v) { return pad.t + (H - pad.t - pad.b) * (1 - (v - lo) / (hi - lo)); };
    var svg = document.createElementNS(ns, "svg"); svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("class", "lpchart frchart");
    svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "친구 LP 비교 그래프");
    function mk(tag, attrs, txt) { var e = document.createElementNS(ns, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (txt != null) e.textContent = txt; svg.appendChild(e); return e; }
    tierBg(mk, Y, lo, hi, pad.l, W - pad.r);
    tierAxis(mk, Y, lo, hi, pad.l, W - pad.r, Math.max.apply(null, ys));
    // 그마·챌 컷 선: 보이는 범위 안에 들어올 때만. 날짜 보기는 그날 컷을 따라가고, 판수 보기는 지금 컷
    var cs = Math.max.apply(null, ys) >= 2800 ? cutSeries() : { g: [], c: [] };
    [["g", "GRANDMASTER"], ["c", "CHALLENGER"]].forEach(function (k) {
      var ser = cs[k[0]], xy = []; if (!ser.length) return;
      for (var i = 0; i <= 48; i++) { var xv = x0 + (x1 - x0) * i / 48, v = frX === "date" ? cutAt(ser, xv) : ser[ser.length - 1][1]; if (v >= lo && v <= hi) xy.push([X(xv), Y(v)]); }
      if (xy.length > 1) mk("path", { d: smoothPath(xy), class: "cutline", stroke: LINE_COLOR[k[1]] });
    });
    function legTier(p, past) { return TIER_ABBR[tierAt(p.v, past && frX === "date" && cs.g.length && cs.c.length ? { g: cutAt(cs.g, p.t) - 2800, c: cutAt(cs.c, p.t) - 2800 } : null)]; }
    var fmtX = function (v) { if (frX === "game") return v + "판"; return fmtMD(new Date(v)); };
    mk("text", { x: pad.l, y: H - 6, class: "axis" }, fmtX(x0));
    mk("text", { x: W - pad.r, y: H - 6, class: "axis", "text-anchor": "end" }, fmtX(x1));
    lines.forEach(function (l) {
      var d = smoothPath(l.pts.map(function (p) { return [X(p[key]), Y(p.v)]; }));
      mk("path", { d: d, class: "frglow", stroke: l.c });
      mk("path", { d: d, class: "frline", stroke: l.c });
      var last = l.pts[l.pts.length - 1];
      mk("circle", { cx: X(last[key]), cy: Y(last.v), r: wide ? 4 : 5, fill: l.c, class: "frend" });
    });
    // 그래프를 가리지 않게: 위 범례에 지금 LP, 그래프를 누르면 그 시점 LP로 바꾼다 (떠 있는 설명 상자는 그래프를 다 가렸다)
    var head = el("div", "fr-legh"), hl = el("span", null, "지금"), leg = el("div", "fr-leg");
    head.appendChild(hl); box.appendChild(head);
    lines.forEach(function (l) {
      var it = el("span"), dot = el("i"); dot.style.background = l.c; it.appendChild(dot);
      it.appendChild(document.createTextNode(l.f.id.split("#")[0])); l.val = el("small"); it.appendChild(l.val); leg.appendChild(it);
      l.dot = mk("circle", { r: wide ? 4.5 : 5.5, fill: l.c, class: "frdot", visibility: "hidden" });
    });
    box.appendChild(leg);
    function setLeg(xv) {
      hl.textContent = xv == null ? "지금" : frX === "game" ? Math.round(xv) + "판째" : fmtX(xv);
      lines.forEach(function (l) {
        var p = null;
        if (xv == null) p = l.pts[l.pts.length - 1];
        else { l.pts.forEach(function (q) { if (q[key] <= xv + (frX === "game" ? 0.5 : 0)) p = q; }); if (frX === "game" && xv > l.pts[l.pts.length - 1][key] + 0.5) p = null; }
        l.val.textContent = p ? (p.v >= 2800 ? legTier(p, xv != null) + " " + (p.v - 2800) : TIER_ABBR[tierAt(p.v)] + (4 - Math.floor((p.v % 400) / 100)) + " " + (p.v % 100)) + "LP" : "-";
        if (xv != null && p) { l.dot.setAttribute("cx", X(p[key])); l.dot.setAttribute("cy", Y(p.v)); l.dot.setAttribute("visibility", "visible"); } else l.dot.setAttribute("visibility", "hidden");
      });
    }
    setLeg(null);
    var cur = mk("line", { y1: pad.t, y2: H - pad.b, class: "cursor", visibility: "hidden" });
    var wrap = el("div", "lpwrap"); wrap.appendChild(svg); box.appendChild(wrap);
    function show(ev) {
      var r = svg.getBoundingClientRect(), xv = x0 + ((ev.clientX - r.left) / r.width * W - pad.l) / (W - pad.l - pad.r) * (x1 - x0);
      xv = Math.max(x0, Math.min(x1, xv));
      cur.setAttribute("x1", X(xv)); cur.setAttribute("x2", X(xv)); cur.setAttribute("visibility", "visible");
      setLeg(xv);
    }
    svg.addEventListener("pointermove", show); svg.addEventListener("pointerdown", show);
    svg.addEventListener("pointerleave", function () { cur.setAttribute("visibility", "hidden"); setLeg(null); });
  }
  // 친구 순서 (2026-12-04 사용자: "다 언랭이면 판수순, 랭겜 한 판도 안 했어도 일반 판수순"): 랭크 있는 사람이 먼저 티어순,
  // 언랭은 랭크 판수 → 일반 판수(전체 판 - 랭크 판, 롤체지지 overviews) 순
  // 랭크 판수: 시즌 성적(summonerSeasonPlacements)이 랭크가 정해지기 전·미동기화 상태에서 비어 있어서
  // 리그 판수(summonerLeagues.plays)·랭크 판 목록 수(queueId=1100 totalCount)·LP 기록 누적 판수 중 큰 쪽을 쓴다
  function frRankedN(f) {
    var ss = (f.d.ranked_season_stats || {})["1100"];
    var lp = f.d._logs && f.d._logs.length ? (f.d._logs[f.d._logs.length - 1][2] || 0) : 0;
    return Math.max(ss && ss.total || 0, f.d.ranked_plays || 0, f.d._total || 0, lp);
  }
  function frSeasonPl(f) {  // 시즌 성적이 비면 받아 둔 랭크 판(전부 받았을 때만)으로 등수 분포를 만든다
    var ss = (f.d.ranked_season_stats || {})["1100"]; if (ss && ss.total) return ss;
    var ms = (f.d.matches || []).filter(function (m) { return String(m.queue_id) === "1100" && m.placement >= 1; });
    if (!ms.length || ms.length < Math.max(f.d._total || 0, f.d.ranked_plays || 0)) return null;
    var pl = [0, 0, 0, 0, 0, 0, 0, 0]; ms.forEach(function (m) { pl[m.placement - 1]++; });
    return { total: ms.length, placements: pl };
  }
  function frNormalKnown(f) { return f.d.normal_plays != null || f.d.all_plays != null; }
  function frNormalN(f) {
    if (f.d.normal_plays != null) return Math.max(0, f.d.normal_plays);
    return f.d.all_plays != null ? Math.max(0, f.d.all_plays - frRankedN(f)) : 0;
  }
  function frCmp(a, b) {
    var ra = a.d.ranked.rating_numeric, rb = b.d.ranked.rating_numeric;
    if (ra != null || rb != null) { if (ra == null) return 1; if (rb == null) return -1; if (rb !== ra) return rb - ra; }
    return (frRankedN(b) - frRankedN(a)) || (frNormalN(b) - frNormalN(a)) || a.id.localeCompare(b.id, "ko");
  }
  var frMiss = [], frOkAt = 0;
  function frMigrateId(oldId, newId, puuid) {
    if (!oldId || !newId || oldId.toLowerCase() === newId.toLowerCase()) return false;
    if (puuid) dakPuuidSet(newId, puuid, oldId);
    var list = frList(), changed = false, seen = {}, out = [];
    list.forEach(function (x) {
      var next = x.toLowerCase() === oldId.toLowerCase() ? (changed = true, newId) : x;
      var k = next.toLowerCase();
      if (!seen[k]) { seen[k] = 1; out.push(next); }
    });
    if (changed) frSave(out);
    try {
      var L = frLogGet();
      if (L[oldId]) {
        var cur = L[newId] || {};
        Object.keys(L[oldId]).forEach(function (day) { if (!cur[day]) cur[day] = L[oldId][day]; });
        L[newId] = cur;
        delete L[oldId];
        localStorage.setItem(frLogKey(), JSON.stringify(L));
      }
    } catch (e) {}
    return changed;
  }
  function frCards() {
    var box = document.getElementById("fr-cards"); box.innerHTML = "";
    frData.slice().sort(frCmp).forEach(function (f, idx) {
      var k = frData.indexOf(f), c = el("div", "fr-card");
      c.style.setProperty("--fc", frColorOf(f, k));
      var top = el("div", "fr-top");
      top.appendChild(el("span", "fr-rk" + (idx < 3 ? " r" + (idx + 1) : ""), String(idx + 1)));
      var nm = el("button", "fr-name", f.id.split("#")[0]); nm.type = "button";
      nm.addEventListener("click", function () { openProfile(f.id, "kr"); });
      top.appendChild(nm);
      top.appendChild(tierBadge(f.d.ranked.rating_text));
      if (LIVE && (WEB || f.id !== "Synow#KR1")) {
        var x = el("button", "fr-x", "✕"); x.type = "button"; x.setAttribute("aria-label", f.id + " 빼기");
        x.addEventListener("click", function () { frSave(frList().filter(function (y) { return y !== f.id; })); frLoad(); });
        top.appendChild(x);
      }
      c.appendChild(top);
      var ss = frSeasonPl(f), hasRank = f.d.ranked.rating_numeric != null;
      // 판 성적·마지막 판·최근 판 등수는 늘 그대로 (2026-12-04 사용자: 지우지 말 것). 언랭이면 순서 기준인 판수 줄만 덧붙인다
      if (!hasRank) c.appendChild(el("div", "fr-st fr-plays", (frRankedN(f) ? "" : "랭크 0판 · ") + "일반 " + (frNormalKnown(f) ? frNormalN(f) + "판" : "-")));
      if (ss && ss.total) {
        var pl = ss.placements, tot = ss.total, avg = pl.reduce(function (a, n, i) { return a + n * (i + 1); }, 0) / tot;
        c.appendChild(el("div", "fr-st", tot + "판 · 평균 " + avg.toFixed(2) + " · 순방 " + Math.round(pl.slice(0, 4).reduce(function (a, b) { return a + b; }, 0) / tot * 100) + "% · 승률 " + Math.round(pl[0] / tot * 100) + "%"));
      } else if (f.d.ranked_league && f.d.ranked_league.plays > 0) {
        var rl = f.d.ranked_league;
        c.appendChild(el("div", "fr-st", rl.plays + "판" + (rl.avg > 0 ? " · 평균 " + rl.avg.toFixed(2) : "") + " · 순방 " + Math.round(rl.tops / rl.plays * 100) + "% · 승률 " + Math.round(rl.wins / rl.plays * 100) + "%"));
      }
      // 마지막 랭크 판이 언제였는지 + 최근 7일 랭크 판 수 (불러온 판이 전부 7일 안이면 더 받아서 센다, 최대 100판)
      var rts = (f.d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).map(function (m) { return m.match_timestamp; });
      if (rts.length || (ss && ss.total) || frRankedN(f)) {
        var last = rts.length ? Math.max.apply(null, rts) : 0, wk = rts.filter(function (t) { return t >= Date.now() - 7 * 864e5; }).length;
        var more = rts.length && wk === rts.length && f.d._canMore && f.d._canMore(rts.length + 20) && rts.length < 100;
        var act = el("div", "fr-act");
        if (last) { act.appendChild(document.createTextNode("마지막 판 " + fmtMDHM(last) + " · ")); act.appendChild(liveText(el("b", Date.now() - last < 864e5 ? "on" : null), function () { return ago(last); })); act.appendChild(document.createTextNode(" · ")); }
        act.appendChild(document.createTextNode("최근 7일 ")); act.appendChild(el("b", wk ? null : "zero", wk + (more ? "판+" : "판")));
        c.appendChild(act);
        if (more && !f._moreBusy) { f._moreBusy = true; f.d._more(rts.length + 20).then(function () { f._moreBusy = false; frCards(); frSummary(); if (frView === "day") frDay(); /* 맨 위 합계·일별 기록도 다시 */ }).catch(function () { f._moreBusy = false; }); }
      }
      var recent = f.s.ranked.slice(0, 10);
      if (recent.length) c.appendChild(plStr(recent));
      box.appendChild(c);
    });
    if (LIVE && frMiss.length) {
      frMiss.forEach(function (id) {
        var c = el("div", "fr-card fr-miss");
        c.style.setProperty("--fc", "var(--muted)");
        var top = el("div", "fr-top");
        top.appendChild(el("span", "fr-rk", "-"));
        top.appendChild(el("span", "fr-name", id));
        var x = el("button", "fr-x", "✕"); x.type = "button"; x.setAttribute("aria-label", id + " 빼기");
        x.addEventListener("click", function () { frSave(frList().filter(function (y) { return y !== id; })); frLoad(); });
        top.appendChild(x);
        c.appendChild(top);
        c.appendChild(el("div", "fr-st", "소환사를 찾을 수 없어요. 닉네임이 바뀌었을 수 있어요"));
        box.appendChild(c);
      });
    }
  }
  // 맨 위 합계 (2026-12-05 사용자: "맨 위쪽에 합쳐서 총 판수, 최근 게임 판수 등등"): 친구 전체 판수·오늘·최근 7일·가장 최근 판
  // 판 시각은 랭크 판만 받아 와서(롤체지지 판 목록 queueId=1100) 오늘·7일은 랭크 판 기준
  function frSummary() {
    var box = document.getElementById("fr-sum"); if (!box) return;
    box.innerHTML = "";
    if (!frData || !frData.length) { box.hidden = true; return; }
    var now = Date.now(), kst = new Date(now + 9 * 36e5), day0 = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - 9 * 36e5, wk0 = now - 7 * 864e5;
    var rk = 0, nm = 0, nmKnown = false, today = 0, week = 0, todayP = 0, weekP = 0, last = null, most = null, more = false;
    frData.forEach(function (f) {
      var r = frRankedN(f); rk += r;
      if (frNormalKnown(f)) { nm += frNormalN(f); nmKnown = true; }
      var ts = (f.d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).map(function (m) { return m.match_timestamp; });
      var tk = frDayLive(f)(frDayKey(now)).rk;  // 일별 기록 오늘 칸과 같은 셈 (판 목록 + LP 기록)
      var t = tk != null ? tk : ts.filter(function (x) { return x >= day0; }).length, w = ts.filter(function (x) { return x >= wk0; }).length;
      today += t; week += w; if (t) todayP++; if (w) weekP++;
      if (ts.length && w === ts.length && ts.length < r) more = true;  // 받아 둔 판이 전부 7일 안인데 더 있음
      var lt = ts.length ? Math.max.apply(null, ts) : 0;
      if (lt && (!last || lt > last.t)) last = { t: lt, n: f.id.split("#")[0] };
      // 랭크 판수 기준, 같으면 모두 (2026-12-26 사용자: 카드에는 두유남진원 102판 > 이렐꼴1픽 100판인데 일반 2판을 더해 동점이 되어 이렐꼴1픽만 나왔음)
      if (r && (!most || r > most.v)) most = { v: r, n: [f.id.split("#")[0]] };
      else if (r && r === most.v) most.n.push(f.id.split("#")[0]);
    });
    function tile(lbl, big, sub) {
      var t = el("div", "fr-sum-t"); t.appendChild(el("span", "fr-sum-l", lbl)); t.appendChild(el("b", null, big));
      if (sub) t.appendChild(el("small", null, sub)); return t;
    }
    var g = el("div", "fr-sum-g");
    g.appendChild(tile("친구 " + frData.length + "명 총 판수", (rk + nm).toLocaleString() + "판", "랭크 " + rk.toLocaleString() + (nmKnown ? " · 일반 " + nm.toLocaleString() : "")));
    g.appendChild(tile("오늘 랭크", today + "판", todayP + "명 플레이"));
    g.appendChild(tile("최근 7일 랭크", week + (more ? "판+" : "판"), weekP + "명 플레이"));
    var lt = tile("가장 최근 판", "-", last ? last.n : "");
    if (last) { liveText(lt.querySelector("b"), function () { return ago(last.t); }); lt.appendChild(el("small", null, fmtMDHM(last.t))); }
    g.appendChild(lt);
    box.appendChild(g);
    if (most) box.appendChild(el("p", "fr-sum-n", "이번 시즌 랭크를 가장 많이 한 친구 " + most.n.slice(0, 3).join(", ") + (most.n.length > 3 ? " 외 " + (most.n.length - 3) + "명" : "") + " · " + most.v.toLocaleString() + "판"));
    box.hidden = false;
  }
  function frDraw() {
    document.querySelectorAll("#fr-x button").forEach(function (b) { b.classList.toggle("on", b.dataset.x === frX); });
    var zc = document.getElementById("fr-zoom"); zc.innerHTML = "";
    (frX === "game" ? [[0, "전체"], [30, "30판까지"], [100, "100판까지"]] : [[0, "시즌 전체"], [30, "최근 30일"], [7, "최근 7일"]]).forEach(function (z) {
      var b = el("button", z[0] === frZoom ? "on" : null, z[1]); b.type = "button";
      b.addEventListener("click", function () { frZoom = z[0]; frDraw(); }); zc.appendChild(b);
    });
    try { localStorage.setItem(FR_VIEW, JSON.stringify({ x: frX, z: frZoom })); } catch (e) {}
    frLogPut(); frSummary(); frChart(); frCards();
    if (frView === "day") frDay();
    if (frView === "top") frTop();
  }
  function frLoad(synced) {
    var note = document.getElementById("fr-note"), ids = frList(), rf = document.getElementById("fr-refresh");
    var cbox = document.querySelector("#friends .fr-chartbox");
    if (rf) rf.hidden = !LIVE || !ids.length;
    if (LIVE && !ids.length) {
      frData = []; frMiss = [];
      if (cbox) cbox.hidden = true;
      document.getElementById("fr-chart").innerHTML = "";
      var cards = document.getElementById("fr-cards"); cards.innerHTML = "";
      cards.appendChild(el("p", "empty", "소환사 이름#태그를 추가하면 티어 그래프와 고점 판을 함께 비교할 수 있어요"));
      note.textContent = "소환사를 추가해 보세요 · 출처 롤체지지";
      if (frView === "top") frTop();
      return;
    }
    if (cbox) cbox.hidden = false;
    if (!synced) { document.getElementById("fr-chart").innerHTML = ""; document.getElementById("fr-cards").innerHTML = ""; note.textContent = "불러오는 중"; }
    var p;
    if (LIVE) p = Promise.all(ids.map(function (id) {
      var base0 = dakKey(id, "kr");
      return Promise.all([dakProfile(id, { queue: "1100", puuid: dakPuuidOf(id) }), dakGet(base0 + "/overviews?season=" + dakSeason()).catch(function () { return null; })]).then(function (x) {
        var d = x[0], ovResp = x[1], realId = d._viaPuuid && d.summoner && d.summoner.riot_id ? d.summoner.riot_id : id;
        if (realId.toLowerCase() !== id.toLowerCase()) frMigrateId(id, realId, d.summoner && d.summoner.puuid);
        var ovP = !ovResp && d._base && d._base !== base0 ? dakGet(d._base + "/overviews?season=" + dakSeason()).catch(function () { return null; }) : Promise.resolve(ovResp);
        return ovP.then(function (ovR) {
          var ovs = (ovR || {}).summonerSeasonOverviews || [];
          var ovAll = ovs.filter(function (o) { return o.queueId === 0; })[0];
          var ovParts = ovs.filter(function (o) { return o.queueId > 0; });
          var ovRk = ovParts.filter(function (o) { return o.queueId === 1100; })[0];
          var ovAllN = ovAll ? (ovAll.plays || 0) : ovParts.reduce(function (a, o) { return a + (o.plays || 0); }, 0);
          d.all_plays = ovR ? ovAllN : null;  // 롤체지지 전체 판수(모든 큐). 못 받으면 null
          // 일반(비랭크) 판수는 같은 overviews 응답 안에서 뺀다 (랭크 탈락 직후 profile/league-logs가 먼저 올라가면 all_plays - frRankedN이 -1판으로 줄어듦)
          d.normal_plays = ovR ? (ovParts.length ? Math.max(0, ovAllN - (ovRk ? ovRk.plays || 0 : 0)) : (!ovAll ? 0 : null)) : null;
          return { id: realId, d: d };
        });
      }).catch(function () {
        // 다시 받다가 실패하면(통신 끊김) 보던 기록을 지우지 않는다
        var old = synced && (frData || []).filter(function (f) { return f.id.toLowerCase() === id.toLowerCase(); })[0];
        if (old) { old._kept = true; return old; }
        return { id: id, err: true };
      });
    })).then(function (r) { return { list: r.filter(Boolean), note: "" }; });
    else p = fetch("friends.json").then(function (r) { return r.json(); }).then(function (j) {
      return { list: j.players.map(function (d) { return { id: d.riot_id, d: d }; }), note: updAt(j.updated) + " · 출처 롤체지지" };
    });
    p.then(function (r) {
      var seen = {}, ok = [], miss = [];
      r.list.forEach(function (x, origIdx) {
        if (x.err) { miss.push(x.id); return; }
        var k = x.id.toLowerCase();
        if (seen[k]) return;
        seen[k] = 1;
        x._ci = origIdx;
        x.d.ranked = x.d.ranked || {}; x.s = frSeries(x.d); ok.push(x);
      });
      frMiss = miss;
      frData = ok.sort(frCmp);
      var kept = ok.length && ok.every(function (x) { return x._kept; }); ok.forEach(function (x) { x._kept = false; });
      if (!kept) frOkAt = Date.now();
      note.textContent = LIVE ? (frSyncing ? "갱신 중" : (kept ? "새 기록을 받지 못했어요 · " : "") + updAt(new Date(frOkAt || Date.now()))) + " · 출처 롤체지지" : r.note;
      frDraw();
    }).catch(function (e) { note.textContent = "불러오지 못했어요. 잠시 후 다시 시도해 주세요"; });
  }
  // 친구 전원 롤체지지 갱신 (라이엇 갱신처럼 한 번에) -> 끝나면 다시 그림. 탭에 들어올 때마다 (2분 간격), '갱신' 버튼은 바로
  var frSyncAt = 0, frSyncing = false;
  function frSyncAll(force) {
    var ids = frList();
    if (!LIVE || !ids.length || frSyncing || (!force && Date.now() - frSyncAt < 120000)) return;
    frSyncing = true; frSyncAt = Date.now();
    var rf = document.getElementById("fr-refresh"), note = document.getElementById("fr-note"), done = 0;
    rf.disabled = true; rf.textContent = "갱신 중 0/" + ids.length;
    var puMap = {}; (frData || []).forEach(function (f) { if (f.d && f.d.summoner && f.d.summoner.puuid) puMap[f.id.toLowerCase()] = f.d.summoner.puuid; });
    Promise.all(ids.map(function (id) { return dakSync(id, "kr", puMap[id.toLowerCase()] || dakPuuidOf(id)).then(function () { rf.textContent = "갱신 중 " + (++done) + "/" + ids.length; }); })).then(function () {
      frSyncing = false; rf.disabled = false; rf.textContent = "갱신"; frLoad(true);
    });
  }
  // 친구 탭을 보고 있으면 10분마다, 앱으로 돌아오면 바로(2분 간격) 새 판을 받는다. 갱신을 눌러야 새 판이 보이던 문제 (2026-12-26 사용자)
  function frAuto(gap) { if (current === "friends" && !document.hidden && Date.now() - frSyncAt >= gap) frSyncAll(false); }
  setInterval(function () { frAuto(600000); }, 60000);
  document.addEventListener("visibilitychange", function () { setTimeout(function () { frAuto(120000); }, 300); });
  // 고점 판: 친구들 랭크 판을 덱파워 순으로 (덱파워 탭과 같은 카드). 최근 20판은 바로, 100판은 더 받아서
  var frView = "lp", frTopN = 20, frTopWho = "", frTopBusy = false;
  function frTop() {
    var box = document.getElementById("fr-tlist"), nb = document.getElementById("fr-tn"), wb = document.getElementById("fr-tw");
    nb.innerHTML = ""; wb.innerHTML = "";
    [[20, "최근 20판"], [100, "최근 100판"]].forEach(function (x) {
      var b = el("button", x[0] === frTopN ? "on" : null, x[1]); b.type = "button";
      b.addEventListener("click", function () { frTopN = x[0]; frTop(); }); nb.appendChild(b);
    });
    [""].concat(frData.map(function (f) { return f.id; })).forEach(function (id) {
      var b = el("button", id === frTopWho ? "on" : null, id ? id.split("#")[0] : "전체"); b.type = "button";
      b.addEventListener("click", function () { frTopWho = id; frTop(); }); wb.appendChild(b);
    });
    box.innerHTML = "";
    if (!frData.length) { box.appendChild(el("p", "empty", LIVE && !frList().length ? "소환사를 추가하면 최근 고점 판을 비교할 수 있어요" : "불러오는 중")); return; }
    if (!POWER && !POWER_S19) { box.appendChild(el("p", "empty", "불러오는 중")); return; }
    if (LIVE_SET_ID !== SET_ID && !OLD) { box.appendChild(el("p", "empty", "불러오는 중")); loadOld().then(function () { if (frView === "top") frTop(); }); return; }
    var need = frData.filter(function (f) { return f.d._canMore && f.d._canMore(frTopN) && (!frTopWho || f.id === frTopWho); });
    if (need.length) {
      box.appendChild(el("p", "empty", "불러오는 중"));
      if (!frTopBusy) { frTopBusy = true; Promise.all(need.map(function (f) { return f.d._more(frTopN); })).then(function () { frTopBusy = false; if (frView === "top") frTop(); }, function () { frTopBusy = false; }); }
      return;
    }
    var games = [];
    frData.forEach(function (f) {
      if (frTopWho && f.id !== frTopWho) return;
      var ms = (f.d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).slice(0, frTopN);
      ms.forEach(function (m) {
        var s = m.summary || {}, mSet = detectMatchSet(m);
        if (pwOtherSet(m.patch, mSet)) return;
        var r = boardPower(s.units, s.traits, s.level, mSet);
        if (r && r.power != null) games.push({ pw: r.power, who: f.id, tier: m.patch && pwOld(m.patch, mSet) ? m.patch + " 판" : "", pl: m.placement, level: s.level, t: m.match_timestamp, set: mSet, patch: m.patch || "", season: m.season || "", units: s.units, traits: s.traits });
      });
    });
    games.sort(function (a, b) { return b.pw - a.pw; });
    if (!games.length) { box.appendChild(el("p", "empty", "아직 기록이 없어요")); return; }
    games.slice(0, 20).forEach(function (g, i) { box.appendChild(pwCard(g, i)); });
    box.appendChild(el("p", "fnote", "친구마다 최근 랭크 " + frTopN + "판 중 덱파워 상위 20판 · 출처 롤체지지"));
  }
  function frSetView(v) {
    frView = v;
    document.querySelectorAll("#fr-view button").forEach(function (b) { b.classList.toggle("on", b.dataset.v === v); });
    document.getElementById("fr-lp").hidden = v !== "lp"; document.getElementById("fr-top").hidden = v !== "top"; document.getElementById("fr-day").hidden = v !== "day";
    if (v === "top") frTop();
    if (v === "day") frDay();
  }
  // 일별 기록 (2026-12-05 사용자: "애들 티어 기록 매일 기록해 놓고, 판수도"): 친구마다 날짜(KST)별 마지막 티어·랭크 판수·일반 판수를
  // 이 기기에 시즌별로 쌓는다. 기록 전 날짜는 롤체지지 LP 기록(판마다 시각·점수·그때까지 판수)으로 채운다
  var FR_LOG = "tft-guide-frlog";
  function frDayKey(t) { return new Date(t + 9 * 36e5).toISOString().slice(0, 10); }
  function frLogKey() { return FR_LOG + "-" + dakSeason(); }
  function frLogGet() { try { return JSON.parse(localStorage.getItem(frLogKey()) || "{}") || {}; } catch (e) { return {}; } }
  function frLogPut() {
    if (!LIVE || !frData || !frData.length) return;
    var L = frLogGet(), today = frDayKey(Date.now());
    frData.forEach(function (f) {
      var e = L[f.id] = L[f.id] || {};
      // 탭을 닫은 뒤 끝난 판까지 지난 날짜의 최종 LP·누적 판수에 반영한다.
      // 일반 판수는 LP 로그에 없으므로 기존 스냅샷에서 유지한다.
      (f.d._logs || []).forEach(function (x) {
        var k = frDayKey(x[0]), saved = e[k];
        if (k >= today || (saved && saved.rk > x[2])) return;
        e[k] = Object.assign({}, saved || { s: "log" }, { r: x[1], rk: x[2] });
      });
      var prevToday = e[today];
      var nmNow = frNormalKnown(f) ? frNormalN(f) : (prevToday && prevToday.nm != null ? prevToday.nm : null);
      e[today] = { r: f.d.ranked.rating_numeric != null ? f.d.ranked.rating_numeric : null, rk: frRankedN(f), nm: nmNow, s: "snap" };
    });
    try { localStorage.setItem(frLogKey(), JSON.stringify(L)); } catch (e) {}
  }
  // 그날(KST) 실제로 한 랭크 판수와 그날 끝 점수 (2026-12-07 사용자: 위 '오늘 랭크 3판'인데 일별 기록 오늘은 8판).
  // 저장해 둔 기록끼리 빼면 어제 마지막으로 친구 탭을 연 뒤에 한 판이 오늘로 넘어온다 → 판 시각으로 센다.
  // 판 목록(queueId=1100)이 그날을 다 덮으면 판 목록, 아니면 LP 기록(탈락 시각 · 그때까지 판수). 둘 다 있으면 큰 쪽 (방금 끝난 판은 판 목록에 늦게 들어옴)
  function frDayLive(f) {
    var ts = (f.d.matches || []).filter(function (m) { return String(m.queue_id) === "1100"; }).map(function (m) { return m.match_timestamp; }).sort(function (a, b) { return a - b; });
    var tmin = ts.length >= frRankedN(f) ? -Infinity : ts.length ? ts[0] : Infinity;
    var lg = (f.d._logs || []).slice().sort(function (a, b) { return a[0] - b[0]; });
    var cur = f.d.ranked && f.d.ranked.rating_numeric != null ? f.d.ranked.rating_numeric : null, today = frDayKey(Date.now());
    return function (k) {
      var d0 = Date.parse(k + "T00:00:00+09:00"), d1 = d0 + 864e5, o = {};
      var inD = lg.filter(function (x) { return x[0] >= d0 && x[0] < d1; }), bef = lg.filter(function (x) { return x[0] < d0; });
      if (d0 >= tmin) o.rk = ts.filter(function (x) { return x >= d0 && x < d1; }).length;
      // 배치 5판이 여러 날에 걸쳐 끝나면 첫 LP 기록 전에 bef가 비어 이전 날 배치 판이 몰릴 수 있다 → 판 목록이 그날 전을 덮으면 이전 날 판수를 뺀다
      var befN = bef.length ? bef[bef.length - 1][2] : (d0 >= tmin ? ts.filter(function (x) { return x < d0; }).length : 0);
      if (inD.length) { var rl = Math.max(0, inD[inD.length - 1][2] - befN); o.rk = o.rk != null ? Math.max(o.rk, rl) : rl; }
      else if (o.rk == null && bef.length && lg.some(function (x) { return x[0] >= d1; })) o.rk = 0;
      o.r = k === today && cur != null ? cur : inD.length ? inD[inD.length - 1][1] : null;
      if (bef.length) { o.r0 = bef[bef.length - 1][1]; o.rk0 = befN; }
      return o;
    };
  }
  function frDay() {
    var box = document.getElementById("fr-day"); if (!box) return;
    box.innerHTML = "";
    var L = frLogGet(), days = {}, live = {};
    (frData || []).forEach(function (f) {
      live[f.id] = frDayLive(f);
      (f.d.matches || []).forEach(function (m) { if (String(m.queue_id) === "1100" && m.match_timestamp) days[frDayKey(m.match_timestamp)] = 1; });
    });
    Object.keys(L).forEach(function (id) { Object.keys(L[id]).forEach(function (k) { days[k] = 1; }); });
    var ks = Object.keys(days).sort().reverse().slice(0, 30);
    if (!ks.length) { box.appendChild(el("p", "empty", LIVE ? "친구 기록이 아직 없어요. 친구 탭을 열 때마다 그날 기록이 쌓여요" : "앱에서 친구 탭을 열면 날마다 기록이 쌓여요")); return; }
    box.appendChild(el("p", "fr-day-n", "친구 탭을 열 때마다 그날 티어와 판수를 이 기기에 기록해요. 랭크 판수는 판이 끝난 시각 기준이고, 일반 판수는 탭을 연 때 사이의 차이예요"));
    var WD = ["일", "월", "화", "수", "목", "금", "토"];
    ks.forEach(function (k) {
      var rows = [];
      Object.keys(L).forEach(function (id) {
        var e = L[id], cur = e[k];
        if (!cur) { var lo = live[id] && live[id](k); if (!lo || !lo.rk) return; cur = { r: lo.r, s: "live" }; }  // 탭을 안 연 날이어도 판 기록이 있으면
        var prevKs = Object.keys(e).filter(function (x) { return x < k; }).sort();
        var prevK = prevKs.length ? prevKs[prevKs.length - 1] : null, prev = prevK ? e[prevK] : null;
        var prevNm = null;
        prevKs.forEach(function (x) { if (e[x] && e[x].nm != null && (prevNm == null || e[x].nm > prevNm)) prevNm = e[x].nm; });
        var drk = prev ? Math.max(0, (cur.rk || 0) - (prev.rk || 0)) : (cur.s === "log" ? cur.rk || 0 : null);
        var dnm = cur.nm != null && prevNm != null ? Math.max(0, cur.nm - prevNm) : null;
        var baseRating = prev && prev.r;
        if (live[id]) {  // 판 시각으로 다시 센다 (저장 기록끼리 빼면 전날 밤 판이 다음 날로 넘어옴)
          var o = live[id](k);
          if (o.rk != null) drk = o.rk;
          if (o.r != null) cur = Object.assign({}, cur, { r: o.r });
          // 당일 LP 로그가 없는 휴식일도 같은 기준으로 비교한다. 더 최근의 저장 기록은 우선한다.
          if (o.r0 != null && (baseRating == null || o.rk0 > prev.rk)) baseRating = o.r0;
        }
        var dr = cur.r != null && baseRating != null ? cur.r - baseRating : null;
        if (prev && !drk && !dnm && !dr) return;  // 그날 안 한 친구는 빼기
        if (!prev && drk == null && !(cur.rk || 0) && !(cur.nm || 0)) return;  // 첫 기록인데 판이 하나도 없으면 빼기
        rows.push({ id: id, cur: cur, drk: drk, dnm: dnm, dr: dr });
      });
      var dt = new Date(k + "T12:00:00+09:00");
      var sec = el("div", "fr-day-d");
      var tot = rows.reduce(function (a, x) { return a + (x.drk > 0 ? x.drk : 0) + (x.dnm > 0 ? x.dnm : 0); }, 0);
      sec.appendChild(el("h4", null, (+k.slice(5, 7)) + "/" + (+k.slice(8)) + " (" + WD[dt.getUTCDay()] + ")" + (tot ? " · " + tot + "판" : "")));
      if (!rows.length) sec.appendChild(el("p", "fr-day-none", "이날 판을 한 친구가 없어요"));
      rows.sort(function (a, b) { return (b.cur.r != null ? b.cur.r : -1) - (a.cur.r != null ? a.cur.r : -1); }).forEach(function (x) {
        var row = el("div", "fr-day-r");
        row.appendChild(el("b", "fr-day-nm", x.id.split("#")[0]));
        row.appendChild(el("span", "fr-day-t", x.cur.r != null ? tierText(numRating(x.cur.r), true) : "언랭"));
        if (x.dr) row.appendChild(el("span", "fr-day-lp " + (x.dr > 0 ? "up" : "dn"), (x.dr > 0 ? "+" : "") + x.dr + "LP"));
        var g = [];
        if (x.drk != null) { if (x.drk > 0) g.push("랭크 " + x.drk + "판"); if (x.dnm > 0) g.push("일반 " + x.dnm + "판"); }
        else {  // 이 기기 첫 기록: 그날 판수를 모르니 시즌 누적
          if (x.cur.rk) g.push("랭크 누적 " + x.cur.rk + "판");
          if (x.cur.nm) g.push("일반 누적 " + x.cur.nm + "판");
        }
        row.appendChild(el("span", "fr-day-g", g.join(" · ")));
        sec.appendChild(row);
      });
      box.appendChild(sec);
    });
  }
  var FR_WEB_BASE = "https://synow1.github.io/lolche-public/";
  function frParseIds(raw) {
    var s = String(raw || "").trim();
    if (!s) return [];
    // 공유 링크 전체(?friends=...)를 그대로 붙여넣어도 파라미터만 추출
    var m = s.match(/[?&](?:friends|fr)=([^&#]+)/i);
    if (m) { try { s = decodeURIComponent(m[1].replace(/\+/g, " ")); } catch (e) { s = m[1]; } }
    var out = [], seen = {};
    s.split(/[\n,;]+/).forEach(function (part) {
      var id = part.trim();
      if (id.indexOf("#") < 1 || id.indexOf("#") === id.length - 1) return;
      var k = id.toLowerCase();
      if (!seen[k]) { seen[k] = 1; out.push(id); }
    });
    return out;
  }
  function frShareUrl(list) {
    var base = WEB && /^https?:/.test(location.protocol) ? (location.origin + location.pathname) : FR_WEB_BASE;
    return base + "?friends=" + encodeURIComponent((list || []).join(",")) + "#friends";
  }
  function frMerge(addIds, replace) {
    var cur = replace ? [] : frList(), seen = {}, added = 0;
    cur.forEach(function (x) { seen[x.toLowerCase()] = 1; });
    addIds.forEach(function (id) {
      var k = id.toLowerCase();
      if (!seen[k]) { seen[k] = 1; cur.push(id); added++; }
    });
    frSave(cur);
    return { total: cur.length, added: added };
  }
  function frApplyUrl() {
    if (!LIVE || !location.search) return;
    try {
      var sp = new URLSearchParams(location.search);
      var raw = sp.get("friends") || sp.get("fr");
      if (!raw) return;
      var ids = frParseIds(raw);
      if (ids.length) {
        var r = frMerge(ids, false);
        toast(r.added ? "공유 링크에서 친구 " + r.added + "명을 불러왔어요" : "공유 링크의 친구 " + ids.length + "명이 이미 목록에 있어요");
      }
      sp.delete("friends"); sp.delete("fr");
      var q = sp.toString();
      var nextUrl = location.pathname + (q ? "?" + q : "") + (location.hash || "#friends");
      if (history && history.replaceState) history.replaceState(history.state || { nav: 0 }, "", nextUrl);
    } catch (e) {}
  }
  function buildFriends() {
    frApplyUrl();
    try { var v = JSON.parse(localStorage.getItem(FR_VIEW) || "{}") || {}; if (v.x) frX = v.x; if (v.z != null) frZoom = v.z; } catch (e) {}
    document.querySelectorAll("#fr-view button").forEach(function (b) { b.addEventListener("click", function () { frSetView(b.dataset.v); }); });
    document.querySelectorAll("#fr-x button").forEach(function (b) { b.addEventListener("click", function () { frX = b.dataset.x; frZoom = 0; frDraw(); }); });
    var add = document.getElementById("fr-add"), inp = document.getElementById("fr-q");
    add.hidden = !LIVE;
    var shBtn = document.getElementById("fr-share"), syncBox = document.getElementById("fr-sync");
    if (shBtn && syncBox) {
      shBtn.hidden = !LIVE;
      var closeSync = function () { syncBox.hidden = true; shBtn.classList.remove("on"); };
      shBtn.addEventListener("click", function () { syncBox.hidden = !syncBox.hidden; shBtn.classList.toggle("on", !syncBox.hidden); });
      document.getElementById("fr-sync-x").addEventListener("click", closeSync);
      document.getElementById("fr-copy-url").addEventListener("click", function () {
        var list = frList();
        if (!list.length) { toast("먼저 친구를 1명 이상 추가해 주세요"); return; }
        var url = frShareUrl(list);
        copyText(url).then(function () { toast("PC 공유 링크를 복사했어요 (친구 " + list.length + "명)"); }, function () { toast("아래 링크를 길게 눌러 복사하세요", url); });
      });
      document.getElementById("fr-copy-txt").addEventListener("click", function () {
        var list = frList();
        if (!list.length) { toast("먼저 친구를 1명 이상 추가해 주세요"); return; }
        var txt = list.join(", ");
        copyText(txt).then(function () { toast("친구 " + list.length + "명 목록을 복사했어요"); }, function () { toast("아래 목록을 복사하세요", txt); });
      });
      var impInp = document.getElementById("fr-imp-q");
      function doImp(replace) {
        var ids = frParseIds(impInp.value);
        if (!ids.length) { toast("공유 링크나 이름#태그 형식으로 붙여넣어 주세요"); impInp.focus(); return; }
        var r = frMerge(ids, replace);
        impInp.value = "";
        closeSync();
        frLoad();
        toast(replace ? "친구 " + r.total + "명으로 덮어썼어요" : (r.added ? "친구 " + r.added + "명을 추가했어요" : "이미 모두 목록에 있어요"));
      }
      document.getElementById("fr-imp-add").addEventListener("click", function () { doImp(false); });
      document.getElementById("fr-imp-rep").addEventListener("click", function () { doImp(true); });
    }
    function doAdd() {
      var v = inp.value.trim(); if (v.indexOf("#") < 1) { inp.focus(); return; }
      var f = frList(); if (f.indexOf(v) < 0) f.push(v); frSave(f); inp.value = ""; frLoad();
    }
    document.getElementById("fr-addbtn").addEventListener("click", doAdd);
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") doAdd(); });
    var sug = document.getElementById("fr-sug");
    var frPick = function (id) { inp.value = id; sug.innerHTML = ""; doAdd(); inp.blur(); };
    var frSug = function () { whoList(sug, inp.value, { me: !WEB, pick: frPick, skip: frList() }); };
    inp.addEventListener("focus", frSug); inp.addEventListener("input", frSug);
    inp.addEventListener("blur", function () { setTimeout(function () { sug.innerHTML = ""; }, 200); });
    var rf = document.getElementById("fr-refresh"); rf.hidden = !LIVE || !frList().length;
    rf.addEventListener("click", function () { frSyncAll(true); });
    frLoad();
  }

  function buildRank() {
    document.querySelectorAll("#rk-seg button").forEach(function (b) { b.addEventListener("click", function () { rkView(b.dataset.v); }); });
    document.getElementById("rk-more").addEventListener("click", function () { rkLoad(true); });
    var regBtn = document.getElementById("rk-reg");
    if (regBtn) regBtn.addEventListener("click", function () { rkSetReg(rkReg === "pbe1" ? "kr" : "pbe1", true); });
    document.querySelectorAll("#rk-regchips button").forEach(function (b) { b.addEventListener("click", function () { rkSetReg(b.dataset.reg, true); }); });
    document.getElementById("rk-q").addEventListener("input", rkSuggest);
    document.getElementById("rk-q").addEventListener("keydown", function (e) { if (e.key === "Enter" && this.value.indexOf("#") > 0) { this.blur(); rkProfile(this.value.trim(), null, rkReg); } });
    document.getElementById("rk-q").addEventListener("focus", function () { var q = this; setTimeout(function () { q.select(); }, 0); whoList(document.getElementById("rk-sug"), rkCur && q.value === rkCur ? "" : q.value, { me: !WEB, reg: rkReg }); });
    document.getElementById("rk-q").addEventListener("blur", function () { setTimeout(function () { if (rkCur) document.getElementById("rk-sug").innerHTML = ""; }, 200); });
    document.getElementById("rk-go").addEventListener("click", function () { var v = document.getElementById("rk-q").value.trim(); if (v.indexOf("#") > 0) rkProfile(v, null, rkReg); else rkSuggest(); });
    rkFavs(); rkLoad(false);
    buildFriends();
  }

  /* ---- 이스포츠: site/esports.json (scripts/build_esports.py) ---- */
  var ESP = null, espRegion = "", espOpen = null;
  var SET_NAME = __SET_NAMES__;  // data/sets.json (조립 때 채움)
  var KIND_NAME = { crown: "전략가의 왕관 (월즈)", finals: "지역별 결승", tpc: "프로 서킷", cup: "전략가의 컵", trials: "전략가의 시험", open: "TFT 오픈", ewc: "EWC", team: "4v4 팀전", event: "이벤트 · 쇼매치", kr: "국내 대회", circuit: "지역 공식" };
  var CUP18 = { "TPC 1": "협곡야수 컵", "TPC 2": "나무정령 컵", "TPC 3": "개화 컵" };
  var FLAG = { kr: "🇰🇷", jp: "🇯🇵", tw: "🇹🇼", vn: "🇻🇳", hk: "🇭🇰", sg: "🇸🇬", au: "🇦🇺", nz: "🇳🇿", ph: "🇵🇭", th: "🇹🇭", cn: "🇨🇳", us: "🇺🇸", ca: "🇨🇦", br: "🇧🇷", de: "🇩🇪", fr: "🇫🇷", es: "🇪🇸", gb: "🇬🇧", pl: "🇵🇱", it: "🇮🇹", my: "🇲🇾", id: "🇮🇩" };
