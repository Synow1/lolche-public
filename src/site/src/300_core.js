(function () {
  var COMPONENTS = ["B.F. 대검", "곡궁", "쇠사슬 조끼", "음전자 망토", "쓸데없이 큰 지팡이", "여신의 눈물", "거인의 허리띠", "연습용 장갑"];
  var SHORT = { "B.F. 대검": "대검", "쓸데없이 큰 지팡이": "지팡이", "여신의 눈물": "여눈", "거인의 허리띠": "허리띠", "연습용 장갑": "장갑", "쇠사슬 조끼": "조끼", "음전자 망토": "망토" };
  var USE = {
    "죽음의 검": "AD 딜", "거인 학살자": "AD 딜, 탱커 상대", "밤의 끝자락": "근접 딜러 생존", "피바라기": "AD 흡혈",
    "마법공학 총검": "AP 흡혈 (아지르·카시)", "쇼진의 창": "마나 회복 딜템", "스테락의 도전": "브루저", "무한의 대검": "치명타 딜템",
    "붉은 덩굴정령": "치감 + 공속 (레드)", "거인의 결의": "브루저 스택", "크라켄의 분노": "AD 원딜", "구인수의 격노검": "공속 스택. 공속 딜러 핵심",
    "공허의 지팡이": "마법 저항 깎기", "내셔의 이빨": "공속 + 주문력", "최후의 속삭임": "방어력 깎기 (라위)",
    "덤불 조끼": "탱템", "가고일 돌갑옷": "탱템. 메인탱 1순위", "크라운가드": "탱템 + 주문력", "수호자의 맹세": "마나 탱템", "태양불꽃 망토": "치감 탱템 (썬파)", "굳건한 심장": "탱템",
    "용의 발톱": "마저 탱템", "이온 충격기": "마법 저항 깎기 탱템", "적응형 투구": "마나 + 역할별 보너스", "저녁갑주": "깎기 탱템", "수은": "CC 면역",
    "라바돈의 죽음모자": "AP 딜", "대천사의 지팡이": "긴 전투 AP", "모렐로노미콘": "치감 AP템", "보석 건틀릿": "AP 치명타",
    "푸른 파수꾼": "마나 (블루)", "정령의 형상": "체력 회복 탱템", "정의의 손길": "딜 + 회복 (정손)",
    "워모그의 갑옷": "체력 탱템", "타격대의 철퇴": "치명타 피증", "도적의 장갑": "무작위 템 2개"
  };
  var IDX = null;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function img(src, alt) {
    var i = document.createElement("img");
    i.src = src; i.alt = alt || ""; i.loading = "lazy"; i.decoding = "async"; i.width = 22; i.height = 22;
    return i;
  }
  function itemSpan(name, label) {
    var s = document.createElement("span"); s.className = "it"; s.textContent = label || name; s.dataset.i = name;
    decorateItem(s, name); return s;
  }
  function decorateItem(el, name) {
    var it = IDX && IDX.items[name];
    if (it && !el.querySelector("img")) el.insertBefore(img(it.icon, ""), el.firstChild);
  }

  function decorate() {
    document.querySelectorAll(".u").forEach(function (el) {
      var u = IDX.units[el.textContent.trim()];
      if (!u || el.querySelector("img")) return;
      el.dataset.cost = u.cost;
      el.insertBefore(img(u.icon, ""), el.firstChild);
    });
    document.querySelectorAll(".it").forEach(function (el) {
      decorateItem(el, el.dataset.i || el.textContent.trim());
    });
    document.querySelectorAll(".ag").forEach(function (el) {
      var a = IDX.augments[el.textContent.trim()];
      if (a && !el.querySelector("img")) el.insertBefore(img(a, ""), el.firstChild);
    });
    document.querySelectorAll("img.tr").forEach(function (el) {
      var t = IDX.traits[el.dataset.t];
      if (t) el.src = t; else el.remove();
    });
  }

  function recipeOf(a, b) {
    for (var name in IDX.items) {
      var r = IDX.items[name].recipe;
      if (r.length === 2 && ((r[0] === a && r[1] === b) || (r[0] === b && r[1] === a))) return name;
    }
    return null;
  }

  function buildGrid() {
    var g = document.getElementById("rgrid");
    var picked = document.getElementById("picked");
    var cells = [];
    var corner = document.createElement("div"); corner.className = "h corner"; g.appendChild(corner);
    COMPONENTS.forEach(function (c) {
      var h = document.createElement("div"); h.className = "h"; h.title = c;
      if (IDX.items[c]) h.appendChild(img(IDX.items[c].icon, c));
      g.appendChild(h);
    });
    COMPONENTS.forEach(function (row, ri) {
      var h = document.createElement("div"); h.className = "h"; h.title = row;
      if (IDX.items[row]) h.appendChild(img(IDX.items[row].icon, row));
      g.appendChild(h);
      COMPONENTS.forEach(function (col, ci) {
        var name = recipeOf(row, col);
        var b = document.createElement("button"); b.type = "button";
        b.setAttribute("aria-label", name ? name + " = " + row + " + " + col : row + " + " + col);
        if (name && IDX.items[name]) b.appendChild(img(IDX.items[name].icon, ""));
        b.addEventListener("click", function () { show(name, row, col, ri, ci); });
        cells.push({ b: b, r: ri, c: ci });
        g.appendChild(b);
      });
    });
    function show(name, a, b2, ri, ci) {
      cells.forEach(function (x) {
        x.b.classList.toggle("sel", x.r === ri && x.c === ci);
        x.b.classList.toggle("hl", (x.r === ri || x.c === ci) && !(x.r === ri && x.c === ci));
      });
      picked.innerHTML = "";
      var eq = document.createElement("div"); eq.className = "eq";
      eq.appendChild(itemSpan(name || "?"));
      var op = document.createElement("span"); op.textContent = "="; op.className = "num"; eq.appendChild(op);
      eq.appendChild(itemSpan(a, SHORT[a] || a));
      var plus = document.createElement("span"); plus.textContent = "+"; plus.className = "num"; eq.appendChild(plus);
      eq.appendChild(itemSpan(b2, SHORT[b2] || b2));
      picked.appendChild(eq);
      var why = document.createElement("div"); why.className = "why"; why.textContent = USE[name] || "";
      picked.appendChild(why);
    }
    show(recipeOf("곡궁", "쓸데없이 큰 지팡이"), "곡궁", "쓸데없이 큰 지팡이", 1, 4);
  }

  function buildCompList() {
    var box = document.getElementById("comp-list");
    var KEY = {
      "B.F. 대검": ["쇼진의 창", "무한의 대검", "밤의 끝자락", "죽음의 검"],
      "곡궁": ["구인수의 격노검", "최후의 속삭임", "크라켄의 분노", "공허의 지팡이"],
      "쇠사슬 조끼": ["가고일 돌갑옷", "수호자의 맹세", "태양불꽃 망토", "밤의 끝자락"],
      "음전자 망토": ["가고일 돌갑옷", "이온 충격기", "용의 발톱", "수은"],
      "쓸데없이 큰 지팡이": ["보석 건틀릿", "라바돈의 죽음모자", "구인수의 격노검", "모렐로노미콘"],
      "여신의 눈물": ["쇼진의 창", "푸른 파수꾼", "정의의 손길", "수호자의 맹세"],
      "거인의 허리띠": ["워모그의 갑옷", "정령의 형상", "모렐로노미콘", "타격대의 철퇴"],
      "연습용 장갑": ["보석 건틀릿", "무한의 대검", "정의의 손길", "도적의 장갑"]
    };
    COMPONENTS.forEach(function (c) {
      var row = document.createElement("div"); row.className = "recipe";
      row.appendChild(itemSpan(c, SHORT[c] || c));
      var arrow = document.createElement("span"); arrow.className = "op"; arrow.textContent = "→"; row.appendChild(arrow);
      KEY[c].forEach(function (n) { row.appendChild(itemSpan(n)); });
      box.appendChild(row);
    });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // 'N시간 전'처럼 시간이 지나면 바뀌는 글 (2026-12-26 사용자: "마지막 새로고침 기준이라 직관적이지 못함, 현재 시간 기준으로"):
  // 30초마다, 그리고 앱으로 돌아올 때 다시 계산한다. 화면에서 빠졌거나 다른 글로 바뀐 칸은 그만 본다
  var liveTexts = [];
  function liveText(node, fn) {
    var s = fn(); node.textContent = s;
    if (!node._live) liveTexts.push(node);
    node._live = { fn: fn, s: s };
    return node;
  }
  function liveTick() {
    if (document.hidden) return;
    liveTexts = liveTexts.filter(function (n) {
      if (!n.isConnected || n.textContent !== n._live.s) { n._live = null; return false; }
      var s = n._live.fn();
      if (s !== n._live.s) { n.textContent = s; n._live.s = s; }
      return true;
    });
  }
  setInterval(liveTick, 30000);
  document.addEventListener("visibilitychange", liveTick);

  function miniUnit(u, withItems) {
    var isOld = !!u.old;
    var info = isOld ? { icon: u.icon || OLD_UI[u.name] || "", cost: u.cost || 1 } : (IDX.units[u.name] || {});
    var box = el("div", "mu"); box.dataset.cost = u.cost || info.cost || 1; box.dataset.unit = u.name;
    if (isOld) box.dataset.oldset = String(u.set || liveSetNum());
    if ((u.cost || info.cost || 1) >= 4 && (u.star || 1) >= 3) box.classList.add("hi3");  // 4·5코 3성 반짝
    var face = el("div", "face");
    if (info.icon) face.appendChild(img(info.icon, u.name));
    box.appendChild(face);
    box.appendChild(el("div", "stars", "★".repeat(u.star || 1)));
    if (withItems) {
      var its = el("div", "its");
      (u.items || []).forEach(function (it) {
        var ic = isOld ? (it.icon ? { icon: it.icon } : (OLD_II[it.name] ? { icon: OLD_II[it.name] } : null)) : IDX.items[it.name];
        if (ic && ic.icon) { var im = img(ic.icon, it.name); im.title = it.name; im.dataset.item = it.name; its.appendChild(im); }
      });
      box.appendChild(its);
    }
    box.appendChild(el("div", "nm", u.name));
    return box;
  }


  function buildEmblems() {
    var NOTE = { "전략가의 왕관": "팀 규모 +1", "전략가의 망토": "팀 규모 +1", "전략가의 방패": "팀 규모 +1" };
    var itMap = (ITEMS && (ITEMS.tiers.emer || ITEMS.tiers.all) && (ITEMS.tiers.emer || ITEMS.tiers.all).items) || {};
    var tb = document.getElementById("emblems");
    COMPONENTS.concat(["뒤집개", "프라이팬"]).forEach(function (c) {
      var tr = document.createElement("tr");
      var td0 = document.createElement("td"); td0.appendChild(itemSpan(c, SHORT[c] || c)); tr.appendChild(td0);
      ["뒤집개", "프라이팬"].forEach(function (k) {
        var td = document.createElement("td");
        var name = recipeOf(k, c);
        if (name) {
          td.appendChild(itemSpan(name, name.replace(" 상징", "")));
          var avg = itMap[name] && itMap[name][1];
          var extra = avg ? Number(avg).toFixed(2) : NOTE[name];
          if (extra) { var s = document.createElement("span"); s.className = "num"; s.style.color = "var(--muted)"; s.style.fontSize = "12px"; s.style.marginLeft = "6px"; s.textContent = extra; td.appendChild(s); }
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
  }

  var odds = [[3,75,25,0,0,0],[4,55,30,15,0,0],[5,45,33,20,2,0],[6,30,40,25,5,0],[7,16,30,43,10,1],[8,15,20,32,30,3],[9,10,17,25,33,15],[10,5,10,20,40,25]];
  var ob = document.getElementById("odds");
  odds.forEach(function (r) {
    var row = document.createElement("div"); row.className = "row";
    var lv = document.createElement("span"); lv.className = "lv"; lv.textContent = r[0] + "렙";
    var bar = document.createElement("div"); bar.className = "bar";
    for (var c = 1; c <= 5; c++) {
      if (!r[c]) continue;
      var seg = document.createElement("i"); seg.className = "k" + c;
      seg.style.width = r[c] + "%"; seg.textContent = r[c] >= 9 ? r[c] : "";
      bar.appendChild(seg);
    }
    bar.setAttribute("aria-label", r[0] + "레벨: " + r.slice(1).map(function (v, i) { return (i + 1) + "코 " + v + "%"; }).join(", "));
    row.appendChild(lv); row.appendChild(bar); ob.appendChild(row);
  });


  /* ---- 검색 탭: site/db.json (scripts/build_db.py) ---- */
  var DB = null, findMode = "u", FIND_KEY = "tft-guide-find";
  var CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  function cho(str) {
    var out = "";
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i) - 0xAC00;
      out += c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : str[i];
    }
    return out;
  }
  function matches(name, q) {
    if (!q) return true;
    var n = name.replace(/\s/g, ""), qq = q.replace(/\s/g, "");
    return n.indexOf(qq) >= 0 || cho(n).indexOf(qq) >= 0;
  }
  function unitChip(name, opt) {
    var s = el("span", "u", name);
    var isOld = !!(opt && opt.old);
    var u = isOld ? { icon: (opt.icon || OLD_UI[name] || ""), cost: opt.cost || 1 } : IDX.units[name.replace(/ \((AD|AP)\)$/, "")];
    if (isOld) s.dataset.oldset = String(opt.set || liveSetNum());
    if (u && u.icon) { if (u.cost) s.dataset.cost = u.cost; s.insertBefore(img(u.icon, ""), s.firstChild); }
    return s;
  }
  function fmt(x) { return x == null ? "-" : Number(x).toFixed(2); }
  function cmpCls(avg, base) { return avg <= base - 0.1 ? "good" : avg >= base + 0.1 ? "bad" : ""; }
  function numCell(main, sub, cls) {
    var d = el("div", "n" + (cls ? " " + cls : ""), main);
    if (sub != null) d.appendChild(el("small", null, sub));
    return d;
  }
  function headRow(a, b, c) {
    var h = el("div", "rows-head");
    [a, b, c].forEach(function (t) { h.appendChild(el("span", null, t)); });
    return h;
  }

  function findList() {
    var box = document.getElementById("find-pick");
    var q = document.getElementById("find-q").value.trim();
    box.innerHTML = "";
    if (!DB) return;
    var names = findMode === "u"
      ? Object.keys(DB.units).sort(function (a, b) { return DB.units[a].cost - DB.units[b].cost || a.localeCompare(b, "ko"); })
      : Object.keys(DB.items).sort(function (a, b) { return a.localeCompare(b, "ko"); });
    var hits = names.filter(function (n) { return matches(n, q); });
    hits.forEach(function (n) {
      var b = el("button"); b.type = "button"; b.dataset.name = n;
      var face = el("span", "face");
      if (findMode === "u") {
        var info = DB.units[n]; b.dataset.cost = info.cost;
        var ic = IDX.units[info.icon];
        if (ic) face.appendChild(img(ic.icon, ""));
        b.appendChild(face); b.appendChild(el("span", "nm", n.replace(" (", "(")));
      } else {
        var it = IDX.items[n];
        if (it) face.appendChild(img(it.icon, "")); else face.textContent = n.slice(0, 2);
        b.appendChild(face); b.appendChild(el("span", "nm", n));
      }
      b.setAttribute("aria-label", n);
      b.addEventListener("click", function () { findShow(findMode, n, true); });
      box.appendChild(b);
    });
    if (!hits.length) box.appendChild(el("span", "none", "맞는 이름이 없어요"));
    if (hits.length === 1 && q) findShow(findMode, hits[0], false);
  }

  function findShow(mode, name, scroll) {
    var out = document.getElementById("find-out");
    out.innerHTML = "";
    document.querySelectorAll("#find-pick button").forEach(function (b) { b.classList.toggle("on", b.dataset.name === name); });
    var card = mode === "u" ? unitCard(name) : itemCard(name);
    if (!card) return;
    out.appendChild(card);
    try { localStorage.setItem(FIND_KEY, JSON.stringify([mode, name])); } catch (e) {}
    if (scroll && card.scrollIntoView) card.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }

  function buildRows(card, title, hint, rows, base) {
    if (!rows.length) return;
    var h = el("h4", null, title); h.appendChild(el("small", null, hint)); card.appendChild(h);
    card.appendChild(headRow("템", "평균", "비율"));
    rows.forEach(function (r) {
      var row = el("div", "brow"), its = el("div", "its");
      (Array.isArray(r[0]) ? r[0] : [r[0]]).forEach(function (n) { its.appendChild(itemSpan(n)); });
      row.appendChild(its);
      row.appendChild(numCell(fmt(r[1].avg), "승률 " + Math.round(r[1].win) + "%", "avg " + cmpCls(r[1].avg, base)));
      row.appendChild(numCell(r[1].pick + "%", r[1].n.toLocaleString() + "판"));
      card.appendChild(row);
    });
  }

  function unitCard(name) {
    var u = DB.units[name];
    if (!u) return null;
    var card = el("div", "fcard");
    var head = el("div", "fhead"); head.dataset.cost = u.cost;
    var face = el("div", "face"), ic = IDX.units[u.icon];
    if (ic) face.appendChild(img(ic.icon, name));
    head.appendChild(face);
    var t = el("div"); t.appendChild(el("h3", null, name)); t.appendChild(el("p", null, u.cost + "코 · " + u.traits.join(", ")));
    head.appendChild(t); card.appendChild(head);

    var tiles = el("div", "tiles");
    var tlist = DB && DB.pbe
      ? [[fmt(u.base.avg), "PBE 평균"], [u.base.top4 + "%", "순방률"], [u.base.win + "%", "승률"]]
      : [[fmt(u.meta.base), "에메+ 평균"], [fmt(u.meta.gm), "그마+ 평균"], [u.base.win + "%", "다이아+ 승률"]];
    tlist.forEach(function (x) {
      var d = el("div", "tile"); d.appendChild(el("b", null, x[0])); d.appendChild(el("span", null, x[1])); tiles.appendChild(d);
    });
    card.appendChild(tiles);

    var base = u.base.avg;
    var sh = el("h4", null, "몇 성으로 끝났나"); sh.appendChild(el("small", null, (DB && DB.pbe ? "PBE 평균 " : "다이아+ 평균 ") + fmt(base))); card.appendChild(sh);
    card.appendChild(headRow("성급", "평균", "비율"));
    ["1", "2", "3"].forEach(function (k) {
      var s = u.stars[k]; if (!s) return;
      var row = el("div", "brow");
      row.appendChild(el("div", "its", "★".repeat(+k) + " " + k + "성"));
      row.appendChild(numCell(fmt(s.avg), "승률 " + Math.round(s.win) + "%", "avg " + cmpCls(s.avg, base)));
      row.appendChild(numCell(s.pick + "%", s.n.toLocaleString() + "판"));
      card.appendChild(row);
    });

    buildRows(card, "삼신기 (템 3개)", "인기·평균 상위", u.trios, u.base.b3 || base);
    buildRows(card, "템 2개 조합", "평균 낮은 순", u.pairs, u.base.b3 || base);
    buildRows(card, "추천 아이템", "평균 낮은 순", u.items, u.base.b1 || base);

    if (u.partners.length) {
      var ph = el("h4", null, "같이 쓰는 유닛"); ph.appendChild(el("small", null, "같이 있을 때 등수 변화")); card.appendChild(ph);
      var pc = el("div", "pchips");
      u.partners.forEach(function (p) {
        var c = el("span", "c"); c.appendChild(unitChip(p[0]));
        c.appendChild(el("b", p[1] <= -0.1 ? "good" : p[1] >= 0.1 ? "bad" : "", (p[1] > 0 ? "+" : "") + p[1].toFixed(2)));
        pc.appendChild(c);
      });
      card.appendChild(pc);
    }

    if (u.weak.length) {
      var mh = el("h4", null, "상성"); mh.appendChild(el("small", null, "맞대결에서 이 유닛이 이긴 비율")); card.appendChild(mh);
      var two = el("div", "two");
      [["약한 상대", u.weak], ["강한 상대", u.strong]].forEach(function (g) {
        var col = el("div"); col.appendChild(el("div", "lab", g[0]));
        var pc2 = el("div", "pchips");
        g[1].forEach(function (m) {
          var c = el("span", "c"); c.appendChild(unitChip(m[0]));
          c.appendChild(el("b", m[1] < 50 ? "bad" : "good", m[1] + "%"));
          pc2.appendChild(c);
        });
        col.appendChild(pc2); two.appendChild(col);
      });
      card.appendChild(two);
    }

    var det = el("details");
    det.appendChild(el("summary", null, "스킬 · 능력치"));
    det.appendChild(el("p", null, u.stats));
    if (u.skill.desc) {
      var sp = el("p"); sp.appendChild(el("b", null, u.skill.name + ": ")); sp.appendChild(document.createTextNode(u.skill.desc));
      det.appendChild(sp);
    }
    card.appendChild(det);
    return card;
  }

  function itemCard(name) {
    var rows = DB.items[name];
    if (!rows) return null;
    var card = el("div", "fcard");
    var head = el("div", "fhead"), face = el("div", "face"), it = IDX.items[name];
    if (it) face.appendChild(img(it.icon, name));
    head.appendChild(face);
    var t = el("div"); t.appendChild(el("h3", null, name));
    var sub = [];
    if (it && it.recipe && it.recipe.length) sub.push(it.recipe.map(function (r) { return SHORT[r] || r; }).join(" + "));
    if (USE[name]) sub.push(USE[name]);
    t.appendChild(el("p", null, sub.join(" · ") || " "));
    head.appendChild(t); card.appendChild(head);
    var h = el("h4", null, "누구한테 주나"); h.appendChild(el("small", null, "평균 낮은 순")); card.appendChild(h);
    card.appendChild(headRow("유닛", "평균", "판수"));
    rows.forEach(function (r) {
      var row = el("div", "brow"), its = el("div", "its");
      its.appendChild(unitChip(r[0]));
      row.appendChild(its);
      var ub = DB.units[r[0]] ? DB.units[r[0]].base.avg : r[1];
      row.appendChild(numCell(fmt(r[1]), "유닛 " + fmt(ub), "avg " + cmpCls(r[1], ub)));
      row.appendChild(numCell(r[2].toLocaleString()));
      card.appendChild(row);
    });
    return card;
  }

  function buildFind(data) {
    DB = data;
    buildBuilder(); buildAugList(); if (typeof buildAugCmp === "function") buildAugCmp(); if (typeof buildRerollCalc === "function") buildRerollCalc(); buildTraitList(); buildRank(); buildUnits();
    if (metaReady) metaList();
    if (current === "s19" && typeof s19Render === "function") s19Render();
    document.querySelectorAll(".ag img").forEach(function (im) {
      var a = DB.info.a[im.parentNode.textContent.trim()]; if (a) im.dataset.r = a.r;
    });
    var q = document.getElementById("find-q");
    document.querySelectorAll("#find .seg button").forEach(function (b) {
      b.addEventListener("click", function () {
        findMode = b.dataset.mode;
        document.querySelectorAll("#find .seg button").forEach(function (x) {
          x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false");
        });
        q.value = ""; document.getElementById("find-out").innerHTML = ""; findList();
      });
    });
    q.addEventListener("input", findList);
    var last = null;
    try { last = JSON.parse(localStorage.getItem(FIND_KEY) || "null"); } catch (e) {}
    if (last && last[0] === "i") document.querySelector('#find .seg button[data-mode="i"]').click();
    findList();
    var defFind = last && (last[0] === "u" ? DB.units : DB.items)[last[1]] ? last[1]
      : (findMode === "u" ? (DB.units["스미치"] ? "스미치" : Object.keys(DB.units).sort(function (a, b) { return ((DB.units[b].cost || 0) - (DB.units[a].cost || 0)) || a.localeCompare(b, "ko"); })[0]) : Object.keys(DB.items)[0]);
    if (defFind) findShow(findMode, defFind, false);
  }

  /* ---- 팀 플래너 코드 복사: 게임 팀 플래너에서 붙여넣으면 그 덱이 그대로 뜬다 ---- */
  function copyText(text) {
    if (APP && window.LolcheApp.copy) { try { window.LolcheApp.copy(text); return Promise.resolve(); } catch (e) {} }
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
      ta.style.position = "fixed"; ta.style.top = "0"; ta.style.opacity = "0"; document.body.appendChild(ta);
      ta.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      ta.remove(); return ok ? Promise.resolve() : Promise.reject(new Error("copy"));
    }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(fallback);
    return fallback();
  }
  var toastTimer = null;
  function toast(msg, code) {
    var t = document.getElementById("toast");
    if (!t) { t = el("div", "toast"); t.id = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.innerHTML = ""; t.appendChild(el("div", null, msg));
    if (code) {  // 복사가 막혔으면 길게 눌러 복사할 수 있게 코드를 보여준다
      var inp = el("input"); inp.value = code; inp.readOnly = true; t.appendChild(inp);
      setTimeout(function () { inp.focus(); inp.select(); }, 50);
    }
    t.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("on"); }, code ? 9000 : 2600);
  }
  // miss: 게임 팀 플래너 코드가 없어 코드에서 빠지는 챔피언 이름 (2026-11-24 사용자: "이즈 덱 팀 코드 복사했는데 나서스가 없던데".
  // MetaTFT 19시즌 원문이 나서스·그레이브즈·모데카이저에 같은 코드 449를 붙여 어느 것인지 알 수 없음) -> 말없이 빼지 않고 알린다
  function codeButton(code, label, cls, miss) {
    var b = el("button", cls || "codebtn", label); b.type = "button"; b.title = code;
    if (miss && miss.length) b.dataset.miss = miss.join(",");
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      var tail = miss && miss.length ? " 빠진 챔피언: " + miss.join(", ") + ". 게임 코드가 아직 없어서 팀 플래너에서 직접 넣어 주세요" : " 게임의 팀 플래너에 붙여넣어 주세요";
      copyText(code).then(function () { toast("팀 코드를 복사했어요." + tail); })
        .catch(function () { toast("복사하지 못했어요. 아래 코드를 길게 눌러 복사해 주세요", code); });
    });
    return b;
  }
  function codeMiss(names) {
    if (!DB) return [];
    var has = {}; Object.keys(DB.names.u).forEach(function (k) { var x = DB.names.u[k]; if (x[2]) has[x[0]] = 1; });
    return names.filter(function (n, i) { return !has[n] && names.indexOf(n) === i && (IDX.units[n] || DB.units[n]); });
  }
  function codeOfNames(names) {
    if (!DB) return null;
    var byName = {};
    Object.keys(DB.names.u).forEach(function (k) { var x = DB.names.u[k]; if (x[2] && !byName[x[0]]) byName[x[0]] = x[2]; });
    var cs = []; names.forEach(function (n) { var c = byName[n]; if (c && cs.indexOf(c) < 0 && cs.length < 10) cs.push(c); });
    if (!cs.length) return null;
    while (cs.length < 10) cs.push("000");
    return "02" + cs.join("") + SET_ID;
  }

  // 2026-11-07 기본 기준을 플래+에서 에메+로 바꿨다. 예전 기본값으로 저장된 선택은 한 번만 에메+로 옮긴다
  try {
    if (!localStorage.getItem("tft-guide-basis-emer")) {
      [["tft-guide-meta", "b"], ["tft-guide-items", "r"], ["tft-guide-parts", "b"]].forEach(function (x) {
        var o = JSON.parse(localStorage.getItem(x[0]) || "null"); if (o && o[x[1]] === "all") { o[x[1]] = "emer"; localStorage.setItem(x[0], JSON.stringify(o)); }
      });
      localStorage.setItem("tft-guide-basis-emer", "1");
    }
  } catch (e) {}
  /* ---- 메타 덱: MetaTFT 덱 묶음(site/meta.json) 기준 통합 목록 + 롤체지지 가이드(site/guides.json) 연결 ---- */
  var META = null, GUIDES = null, META_GRP = null, mtFilter = "all", MT_KEY = "tft-guide-meta";
  var BASIS_LABEL = { overall: "전체 티어", all: "플래+", emer: "에메+", dia: "다이아", top: "마스터+", gmc: "그마·챌", low: "플래 미만" };
  var mtSort = "avg";
  var STYLE_ORDER = { chromatic: 0, gold: 1, silver: 2, bronze: 3, unique: 4 };
  // 19시즌 해금 챔피언 (2026-11-21 사용자: "덱에 해금 챔 있으면 자물쇠 표시, 누르면 해금 조건도 챔 정보에"). 해금 조건은 s19.json units[].unl
  var UNL_IDX = null;
  function unlockOf(name) {
    if (!S19 || !S19.units) return null;
    if (!UNL_IDX) { UNL_IDX = {}; S19.units.forEach(function (u) { if (u.unl) UNL_IDX[u.n.replace(/ \([^)]+\)$/, "")] = u.unl; }); }
    return UNL_IDX[String(name || "").replace(/ \([^)]+\)$/, "")] || null;
  }
  function lockBadge() {
    var s = el("span", "lk"); s.title = "해금 챔피언"; s.setAttribute("aria-label", "해금 챔피언");
    s.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 7V5.3a3.4 3.4 0 0 1 6.8 0V7h.5c.6 0 1 .4 1 1v5c0 .6-.4 1-1 1H4.1c-.6 0-1-.4-1-1V8c0-.6.4-1 1-1zm1.7 0h3.4V5.3a1.7 1.7 0 0 0-3.4 0z"/></svg>';
    return s;
  }
  function uIcon(name) {
    var u = IDX.units[name];
    if (!u) return null;
    var i = img(u.icon, name); i.dataset.c = u.cost; i.title = name; i.dataset.unit = name;
    if (!unlockOf(name)) return i;
    var w = el("span", "uwrap"); w.dataset.unit = name; w.title = name + " (해금)"; w.appendChild(i); w.appendChild(lockBadge());
    return w;
  }
  function strip(names) {
    var s = el("div", "mt-strip");
    names.forEach(function (n) { var i = uIcon(n); if (i) s.appendChild(i); });
    return s;
  }
  // 세트 격리 아이콘 줄 (랭킹 본섭 캐리 등: 지난/본섭 세트면 oldsets 아이콘·코스트만, 현재 공략 세트 해금 자물쇠·그림 금지)
  function stripUnits(units) {
    var s = el("div", "mt-strip");
    (units || []).forEach(function (u) {
      if (!u) return;
      if (u.old) {
        if (!u.icon) return;
        var i = img(u.icon, u.name); i.dataset.c = u.cost || 1; i.title = u.name; i.dataset.unit = u.name; i.dataset.oldset = String(u.set || liveSetNum());
        s.appendChild(i);
      } else {
        var ic = uIcon(u.name); if (ic) s.appendChild(ic);
      }
    });
    return s;
  }
  // 기준(티어 묶음)별 [평균, 순방%, 승률%, 판수]와 그 기준에서의 티어. 판수가 모자란 기준은 null
  function basisSt(d, b) { return d && d.st && d.st[b] || null; }
  function basisTier(d, b) { return d && d.tiers && d.tiers[b] || "X"; }
  var STYLE_KO = { "Fast 8": "8렙 운영", "Fast 9": "9렙 운영", "lvl 7": "7렙 리롤", "lvl 6": "6렙 리롤", "lvl 5": "5렙 리롤", "lvl 4": "4렙 리롤", "Standard": "기본 운영" };
  function styleKo(x) { return STYLE_KO[x] || x || ""; }
  // 운영 방식마다 색 (2026-11-22 사용자: "모바일도 9렙 운영·8렙 리롤 이런 거 색깔로 구분되게"): 리롤은 5렙 분홍·6렙 보라·7렙 남색, 8렙 운영 하늘·9렙 운영 금색, 기본 회색
  var STYLE_CLS = { "lvl 4": "st-r5", "lvl 5": "st-r5", "lvl 6": "st-r6", "lvl 7": "st-r7", "Fast 8": "st-f8", "Fast 9": "st-f9", "Standard": "st-std" };
  function styleCls(x) { return STYLE_CLS[x] || "st-std"; }
  function styleTag(x) { return el("span", "stc " + styleCls(x), styleKo(x)); }
  var PRE_KO = { "영브": "영원한 브론즈" };
  function isReroll(d) { return d && /^lvl [5-7]/.test(d.style); }
  function statOf(id) { return META && id ? META.decks.filter(function (x) { return x.id === id; })[0] : null; }

  // ---- 판 세트 판별·격리: PBE 전환기(예: 본섭 18·공략 19, 향후 19·20)에 다른 세트 사전(DB/GUIDES/META)이 절대 섞이지 않게 ----
  function parseSetNum(v) {
    if (v == null || v === "") return 0;
    if (typeof v === "number") return v > 0 ? v : 0;
    var s = String(v).trim(), m;
    if ((m = /^TFTSet(\d+)(?:_(\d+))?$/i.exec(s))) return +m[1] + (m[2] ? 0.5 : 0);
    if ((m = /^set(\d+(?:\.\d+)?)$/i.exec(s))) return +m[1];
    if ((m = /^(?:Version\s+)?(\d{1,2})\.\d+/i.exec(s))) return +m[1];
    if ((m = /^(?:TFT|Set)(\d+)b?_/i.exec(s))) return +m[1];
    if ((m = /^DA_(\d+)_/i.exec(s))) return +m[1];
    if ((m = /^DA_[A-Za-z]+?(\d+)(?:_|$)/i.exec(s))) return +m[1];
    if (/^\d+(?:\.\d+)?$/.test(s)) return +s;
    return 0;
  }
  function guideSetNum() { return parseSetNum(typeof SET_ID !== "undefined" ? SET_ID : 0); }
  function liveSetNum() { return parseSetNum(typeof LIVE_SET_ID !== "undefined" ? LIVE_SET_ID : 0) || guideSetNum(); }
  function isGuideSet(sn) { var n = parseSetNum(sn), g = guideSetNum(); return !!(n && g && n === g); }
  function detectMatchSet(obj) {
    if (typeof obj === "number") return obj;
    if (typeof obj === "string") return parseSetNum(obj);
    if (obj && typeof obj === "object") {
      // 유닛·시너지 ID의 세트가 먼저 (2026-12-05: 19.1 클라이언트·season set19로 기록된 일반 판인데 유닛이 DA_18_ → 지금 시즌으로 잘못 그려짐)
      var votes = {}, best = 0, bestN = 0;
      var trs = obj.traits || (obj.summary && obj.summary.traits) || [];
      var us = obj.units || (obj.summary && obj.summary.units) || [];
      trs.forEach(function (t) { var n = parseSetNum(t && t.name); if (n) votes[n] = (votes[n] || 0) + 1; });
      us.forEach(function (u) { var n = (u && u.set) || parseSetNum(u && (u.character_id || u.apiName)); if (n) votes[n] = (votes[n] || 0) + 1; });
      Object.keys(votes).forEach(function (k) { if (votes[k] > bestN) { bestN = votes[k]; best = +k; } });
      if (best) return best;
      var direct = parseSetNum(obj.tft_set_number) || parseSetNum(obj.set) || parseSetNum(obj.season) || parseSetNum(obj.patch) || parseSetNum(obj.patchVersion) || parseSetNum(obj.gameVersion);
      if (direct) return direct;
    }
    return (typeof RK_SEASON !== "undefined" && RK_SEASON) ? parseSetNum(RK_SEASON) : liveSetNum();
  }
  // Riot Match-v1 / dak.gg trait.style 실측(세트 13~18): 0 꺼짐 · 1 동 · 2 은 · 3 고유 · 4 금 · 5 프리즘 · 6 특수(일월식 등, 금)
  var MATCH_STYLE = { 1: "bronze", 2: "silver", 3: "unique", 4: "gold", 5: "chromatic", 6: "gold" };
  // 인원 수만으로 단계 색을 고를 때: 같은 minUnits에 일반(gold)과 퀘스트 프리즘(chromatic)이 같이 있으면(19시즌 HEARTSTEEL 7·True Damage 5·펜타킬 7 등) 인원만으로는 비프리즘 단계
  function stepStyleOf(steps, n) {
    var bestM = -1, bestS = null;
    (steps || []).forEach(function (x) {
      var m = Array.isArray(x) ? x[0] : x.m;
      var st = Array.isArray(x) ? x[x.length - 1] : x.s;
      if (m == null || m <= 0 || n < m) return;
      if (m > bestM) { bestM = m; bestS = st; }
      else if (m === bestM && (bestS === "chromatic" || bestS === 5) && st !== "chromatic" && st !== 5) { bestS = st; }
    });
    return bestS;
  }

  // 고유 특성이 다른 시너지 인원을 늘리는 경우: "장로 드래곤은 2개의 팀 슬롯을 차지하며 협곡야수 특성을 +2 추가합니다" -> 장로 드래곤 한 명이 협곡야수 2
  // (판 기록 확인: 협곡야수 유닛 5 + 장로 드래곤 = 7). 시너지 설명에서 읽어서 세트가 바뀌어도 그대로
  var TRAIT_BONUS = null;
  function traitBonus(unit, c) {
    if (!DB) return;
    if (!TRAIT_BONUS) {
      TRAIT_BONUS = {};
      Object.keys(DB.info.t || {}).forEach(function (k) {
        var t = DB.info.t[k], m = t.type === "unique" && /(\S+) 특성을 \+(\d+)/.exec(t.d || "");
        if (m) (t.u || []).forEach(function (x) { TRAIT_BONUS[x[0]] = [m[1], +m[2] - 1]; });  // 자기 몫 1은 이미 셌다
      });
    }
    var b = TRAIT_BONUS[unit]; if (b && b[1] > 0 && (DB.units[unit] || {}).traits && DB.units[unit].traits.indexOf(b[0]) >= 0) c[b[0]] = (c[b[0]] || 0) + b[1];
  }
  // 버그로 제재 위험이 있는 템 조합 주의 문구. 추천 템 자체는 MetaTFT 그대로 둔다 (2026-12-28 사용자).
  // patch는 그 앞자리로 시작하는 본섭 패치에서만 보인다. 고쳐지지 않은 채 패치가 넘어가면 patch를 늘린다.
  var ITEM_WARNS = [{ u: "레넥톤", i: "정의의 손길", patch: /^19\.2(?!\d)/, t: "레넥톤과 정의의 손길 조합에 버그가 보고됐어요. 라이엇이 버그 악용 제재를 예고해, 수정될 때까지 다른 템을 권해요." }];
  function itemWarnNote(board, builds) {
    var patch = String((META && META.patch) || ""), hit = ITEM_WARNS.filter(function (w) {
      var has = function (list) { return (list || []).some(function (x) { return x === w.i || x === "찬란한 " + w.i; }); };
      return w.patch.test(patch) && ((board || []).some(function (b) { return b && b.u === w.u && has(b.i); })
        || ((builds || {})[w.u] || []).some(function (x) { return has(x[0]); }));
    });
    if (!hit.length) return null;
    var n = el("div", "note warn item-warn"); n.setAttribute("role", "note");
    n.appendChild(el("b", null, "제재 주의"));
    hit.forEach(function (w) { n.appendChild(el("div", null, w.t)); });
    return n;
  }
  // 시너지: 보드 유닛(같은 챔피언은 가장 높은 성급 한 번) + 상징으로 세고, 단계 색은 Riot 데이터(guides.json styles).
  // 세트 19 K/DA는 고유 K/DA 챔피언(및 K/DA 상징 장착 유닛)의 별 레벨 합산이 시너지 수치다 (3/5/7/10/13/15/21★).
  function synOf(board) {
    if (!DB || !GUIDES) return [];
    var c = {}, byU = {};
    board.forEach(function (b) {
      if (!b || b.plant || !b.u) return;
      var st = Math.max(1, b.s || b.star || 1);
      var embs = (b.i || []).filter(function (it) { return / 상징$/.test(it); });
      if (!byU[b.u]) byU[b.u] = { s: st, embs: embs.slice() };
      else {
        if (st > byU[b.u].s) byU[b.u].s = st;
        embs.forEach(function (it) { if (byU[b.u].embs.indexOf(it) < 0) byU[b.u].embs.push(it); });
      }
    });
    Object.keys(byU).forEach(function (un) {
      var info = byU[un], u = DB.units[un], hasKda = false;
      if (u) u.traits.forEach(function (t) {
        if (t === "K/DA") { c[t] = (c[t] || 0) + info.s; hasKda = true; }
        else c[t] = (c[t] || 0) + 1;
      });
      traitBonus(un, c);
      info.embs.forEach(function (it) {
        var t = it.replace(/ 상징$/, "");
        if (t === "K/DA") { if (!hasKda) { c[t] = (c[t] || 0) + info.s; hasKda = true; } }
        else c[t] = (c[t] || 0) + 1;
      });
    });
    var out = [];
    Object.keys(c).forEach(function (t) {
      var st = stepStyleOf(GUIDES.styles[t], c[t]);
      if (st) out.push({ t: t, n: c[t], style: st });
    });
    // 일월식은 인원 없이 햇빛 3 + 달빛 3이면 켜진다 (고유 특성 취급이라 숨겨지던 것)
    if ((c["햇빛"] || 0) >= 3 && (c["달빛"] || 0) >= 3) out.push({ t: "일월식", n: "", style: "gold" });
    return out.sort(function (a, b) { return (STYLE_ORDER[a.style] - STYLE_ORDER[b.style]) || (b.n - a.n); });
  }
  // 판 기록의 시너지: 판의 시즌 번호(setNum)를 기준으로 해당 시즌 사전만 조회한다.
  // 공략 세트(SET_ID)가 아닌 판은 절대 DB/GUIDES/synOf(board)로 fallback하지 않는다 (PBE 전환기 18↔19, 19↔20 혼입 원천 차단).
  function synOfMatch(traits, board, setNum) {
    var sn = setNum || detectMatchSet({ traits: traits, units: board });
    var isCur = isGuideSet(sn);
    if (!isCur) {
      if (!traits || !traits.length || !OLD) return [];
      var outOld = [];
      traits.forEach(function (t) {
        var n = t.num_units != null ? t.num_units : t.numUnits;
        var tc = t.tier_current != null ? t.tier_current : t.tierCurrent;
        if (!(tc > 0)) return;
        var o = OLD.t[String(t.name).toLowerCase()];
        if (!o) return;
        OLD_TI[o[0]] = o[1];
        var st = null;
        if (t.style != null && t.style > 0) st = MATCH_STYLE[t.style] || "gold";
        else if (o[2] && o[2].length) st = stepStyleOf(o[2], n || 0);
        if (!st) st = /unique/i.test(t.name) ? "unique" : tc === 1 ? "bronze" : tc === 2 ? "silver" : "gold";
        outOld.push({ t: o[0], n: n || "", ic: o[1], style: st, old: true, set: sn, api: t.name, tc: tc });
      });
      return outOld.sort(function (a, b) { return (STYLE_ORDER[a.style] - STYLE_ORDER[b.style]) || ((b.n || 0) - (a.n || 0)); });
    }
    if (!traits || !traits.length || !DB || !GUIDES) return synOf(board || []);
    var out = [];
    traits.forEach(function (t) {
      var n = t.num_units != null ? t.num_units : t.numUnits, nm = DB.names.t[t.name]; nm = nm ? nm[0] : null;
      var tc = t.tier_current != null ? t.tier_current : t.tierCurrent;
      if (!nm || !(tc > 0)) return;
      var st = (t.style != null && t.style > 0) ? (MATCH_STYLE[t.style] || "gold") : (!n ? "gold" : stepStyleOf(GUIDES.styles[nm], n));
      if (st) out.push({ t: nm, n: n || "", style: st, set: sn, api: t.name, tc: tc });
    });
    // 현재 공략 세트 판에서 라이엇 기록에 켜진 일반 시너지가 없는데 보드가 큰 경우만 보드로 직접 센다
    if (!out.some(function (x) { return x.style !== "unique"; }) && board && board.length >= 5) return synOf(board);
    return out.sort(function (a, b) { return (STYLE_ORDER[a.style] - STYLE_ORDER[b.style]) || ((b.n || 0) - (a.n || 0)); });
  }
  function synChip(s, withName) {
    var c = el("span", "trx s-" + s.style); c.dataset.trait = s.t; c.title = s.t + (s.n ? " " + s.n : "");
    if (s.old) c.dataset.oldset = String(s.set || liveSetNum());
    // ic: 판 기록에서 찾은 그 세트의 시너지 그림 (지난/본섭 세트는 절대 현재 공략 세트 IDX.traits로 fallback하지 않음)
    var hx = el("span", "hx2"), ti = s.old ? (s.ic || OLD_TI[s.t] || "") : (s.ic || IDX.traits[s.t] || "");
    if (ti) hx.appendChild(img(ti, ""));
    c.appendChild(hx); c.appendChild(el("b", null, s.n));
    if (withName) c.appendChild(el("span", "tn", s.t));
    return c;
  }
  // all: 이름 없이 그려도 고유 특성까지 다 (덱 상세 레벨별 보드 줄)
  function synRow(list, withName, max, all) {
    var r = el("div", "synrow");
    list.filter(function (s) { return withName || all || s.style !== "unique"; }).slice(0, max || 99).forEach(function (s) { r.appendChild(synChip(s, withName)); });
    return r;
  }

  function guideOfCluster(cid) {
    if (!GUIDES || !cid) return null;
    var s = String(cid);
    return GUIDES.decks.filter(function (x) { return x.cluster && String(x.cluster) === s; })[0] || null;
  }
  function guideLevels(g, st) {
    var lvs = {};
    Object.keys((g && g.levels) || {}).forEach(function (k) { lvs[k] = g.levels[k].board; });
    if (!Object.keys(lvs).length && st && st.lvb) {
      lvs = Object.assign({}, st.lvb);
      if (g && g.board && g.board.length) lvs[String(st.level || g.board.filter(function (u) { return !u.plant; }).length)] = g.board;
    }
    return lvs;
  }
  // MetaTFT 덱 묶음 하나 = 줄 하나 (숫자는 MetaTFT 그대로). 예전엔 비슷한 묶음을 합쳐 가중 평균 냈으나 2026-11-22 사용자 결정으로 뺌
  // MetaTFT 덱 티어 (사이트 코드의 표, 2026-11-22): 평균 등수 S < 4.25 · A < 4.5 · B < 4.75 · C < 5 · D. tft_data.mt_tier와 같다
  // PBE 빌드 이름 (MetaTFT 화면 '19.1 Nov-20'과 같은 기준): 'PBE 11/20 빌드 · 최근 3일'. 빌드는 check_patch.py가 매일 추적 -> meta.json pbe_build
  function pbeLabel(days) {
    var b = META && META.pbe_build, m = b && /^\d{4}-(\d\d)-(\d\d)/.exec(b.since || "");
    return "PBE " + (m ? (+m[1]) + "/" + (+m[2]) + " 빌드" : "최신 빌드") + (days === 0 ? "" : " · 최근 " + (days || 3) + "일");  // 0: 기간은 옆 고르기 칸에 보임
  }
  function mtTier(avg) { return avg == null ? "X" : avg < 4.25 ? "S" : avg < 4.5 ? "A" : avg < 4.75 ? "B" : avg < 5 ? "C" : "D"; }
  function metaGroups() {
    if (META_GRP) return META_GRP;
    if (!META || !META.decks) return { list: [], byId: {} };
    var ds = META.decks, N = ds.length, par = [], us = [], ms = [];
    for (var i = 0; i < N; i++) {
      par.push(i);
      var set = {}; (ds[i].board || []).forEach(function (b) { if (!b.plant) set[b.u] = 1; });
      us.push(set);
      var mc = mainOf(ds[i]); ms.push(mc ? mc.u : "");
    }
    function find(x) { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; }
    // (2026-11-22) 비슷한 묶음을 합쳐 평균 내던 단계는 뺐다. 사용자: "왜 평균을 내냐, MetaTFT 그대로". 묶음 하나 = 줄 하나
    var buckets = {};
    for (var j = 0; j < N; j++) { var r = find(j); (buckets[r] = buckets[r] || []).push(ds[j]); }
    var list = [], byId = {}, bKeys = Object.keys(BASIS_LABEL);
    Object.keys(buckets).forEach(function (rk) {
      var mem = buckets[rk].slice().sort(function (x, y) { return (y.n || 0) - (x.n || 0) || (x.avg || 9) - (y.avg || 9); });
      var rep = mem[0], st = Object.assign({}, rep);
      st.st = Object.assign({}, rep.st || {});
      st.tiers = Object.assign({}, rep.tiers || {});
      if (mem.length > 1) {
        var tn = 0, savg = 0, st4 = 0, swin = 0, spk = 0;
        mem.forEach(function (m) {
          var n = m.n || 0; tn += n; savg += (m.avg || 0) * n; st4 += (m.top4 || 0) * n; swin += (m.win || 0) * n; spk += (m.pick || 0);
        });
        if (tn > 0) {
          st.n = tn;
          st.avg = Math.round(savg / tn * 100) / 100;
          st.top4 = Math.round(st4 / tn);
          st.win = Math.round(swin / tn * 10) / 10;
          st.pick = Math.round(spk * 10) / 10;
        }
        bKeys.forEach(function (bk) {
          var bn = 0, ba = 0, bt = 0, bw = 0;
          mem.forEach(function (m) {
            var bs = basisSt(m, bk); if (!bs || !bs[3]) return;
            bn += bs[3]; ba += bs[0] * bs[3]; bt += bs[1] * bs[3]; bw += bs[2] * bs[3];
          });
          if (bn > 0) st.st[bk] = [Math.round(ba / bn * 100) / 100, Math.round(bt / bn), Math.round(bw / bn * 10) / 10, bn];
          else delete st.st[bk];
        });
      }
      var gs = guideOfCluster(rep.id);
      if (!gs) for (var mi = 1; mi < mem.length && !gs; mi++) gs = guideOfCluster(mem[mi].id);
      var grp = { id: rep.id, rep: rep, st: st, members: mem, guide: gs };
      list.push(grp);
      mem.forEach(function (m) { byId[String(m.id)] = grp; });
    });
    // 티어: MetaTFT 덱 티어 표(평균 등수) 그대로
    list.forEach(function (g) {
      g.st.tier = mtTier(g.st.avg);
      bKeys.forEach(function (bk) { var x = basisSt(g.st, bk); if (x) g.st.tiers[bk] = mtTier(x[0]); else delete g.st.tiers[bk]; });
    });
    META_GRP = { list: list, byId: byId };
    return META_GRP;
  }
  // 목록용 공통 모양: 통합 MetaTFT 묶음(대표 + 연결 가이드)과 통계 없는 단독 가이드(g)를 같은 형태로
  function deckView(id, subId) {
    if (/^g/.test(id)) {
      var g = GUIDES && GUIDES.decks[+id.slice(1)]; if (!g) return null;
      if (g.cluster && statOf(g.cluster)) return deckView(g.cluster);
      return { id: id, name: g.name, tag: g.tag, st: null, board: g.board, syn: g.syn, gboard: g.board, gsyn: g.syn, augs: g.augments, guide: true, lvs: guideLevels(g, null), lvup: g.lvup, gd: g.guide, subs: null, grp: null, sub: null };
    }
    var G = metaGroups(), grp = G.byId[String(id)]; if (!grp) return null;
    var activeSub = subId !== undefined ? subId : (String(id) !== String(grp.id) ? String(id) : null);
    var d = activeSub ? (grp.members.filter(function (m) { return String(m.id) === String(activeSub); })[0] || grp.rep) : grp.rep;
    var st = activeSub ? d : grp.st;
    var gs = activeSub ? guideOfCluster(d.id) : grp.guide;
    return {
      id: grp.id, name: d.name, tag: gs ? gs.tag : "", st: st, board: d.board, syn: synOf(d.board),
      gboard: gs ? gs.board : null, gsyn: gs ? gs.syn : null, augs: gs ? gs.augments : [],
      guide: !!gs, lvs: gs ? guideLevels(gs, st) : (st.lvb || {}), lvup: gs ? gs.lvup : null,
      gd: gs ? gs.guide : null, subs: grp.members, grp: grp, sub: activeSub ? d.id : null
    };
  }
  function allViews() {
    return metaGroups().list.map(function (g) { return deckView(g.id); });
  }
  function unlinkedGuides() {
    if (!GUIDES) return [];
    var out = [];
    GUIDES.decks.forEach(function (g, i) { if (!g.cluster || !statOf(g.cluster)) out.push(deckView("g" + i)); });
    return out;
  }
  // 덱 이름: 앞의 [증강 이름]은 따로 붙이고, "팀 구성"처럼 이름이 없는 덱은 캐리 둘로
  // 상징이 꼭 필요한 덱: 그 덱 판의 절반 넘게 쓴 상징 (meta.json emb: [판수, 평균, 덱 판 중 %, 누구에게])
  function embReq(d) {
    var best = null; Object.keys((d && d.emb) || {}).forEach(function (k) { var x = d.emb[k]; if (x[2] >= 50 && (!best || x[2] > best[1])) best = [k, x[2]]; });
    return best;
  }
  function embBadge(req) {
    var b = el("span", "emb-req"), ic = IDX.items[req[0]];
    if (ic) b.appendChild(img(ic.icon, ""));
    b.appendChild(document.createTextNode(req[0]));
    b.title = "이 덱 판의 " + Math.round(req[1]) + "%가 " + req[0] + " 사용";
    return b;
  }
  function augReq(d) { return d && d.req_aug && d.req_aug.n ? d.req_aug : null; }
  function augReqBadge(req, detail) {
    var b = el("span", "aug-req" + (req.hero ? " hero" : ""));
    b.dataset.r = req.r || "골드";
    b.dataset.aug = req.n;
    var ic = IDX && IDX.augments && IDX.augments[req.n];
    if (ic) { var im = img(ic, ""); im.dataset.r = req.r || "골드"; b.appendChild(im); }
    b.appendChild(document.createTextNode(detail ? ((req.hero ? "영웅 증강 · " : "필수 증강 · ") + req.n) : (req.hero ? "영웅 증강" : req.n)));
    b.title = (req.hero ? "영웅 증강 필수: " : "필수 증강: ") + req.n;
    return b;
  }
  function deckName(v) {
    var n = v.name.replace(/^\[[^\]]+\]\s*/, "");
    if (!n || /^팀 ?구성$/.test(n)) n = carriesFirst(v.board).slice(0, 2).map(function (b) { return b.u; }).join(" ");
    return n;
  }
  // 메인 캐리: 덱 이름에 나오는 템 든 유닛(앞에 나온 쪽 — MetaTFT 이름 규칙이 [시너지, 메인 캐리, 보조/탱커]), 없으면 템 많은 유닛
  function mainOf(v) {
    var nm = deckName(v), c = carriesFirst(v.board), held = c.filter(function (b) { return b.i && b.i.length; });
    var named = held.filter(function (b) { return nm.indexOf(b.u) >= 0; }).sort(function (a, b) { return nm.indexOf(a.u) - nm.indexOf(b.u); });
    return named[0] || held.sort(function (a, b) { return b.i.length - a.i.length; })[0] || c[0] || null;
  }
  var COST_C = { 1: "var(--c1)", 2: "var(--c2)", 3: "var(--c3)", 4: "var(--c4)", 5: "var(--c5)", 7: "var(--c7)" };
  function dkPortrait(b, tier) {  // 육각형 초상 + 티어 + 템
    var w = el("div", "dk-mc"); if (!b) return w;
    if (b.u) w.dataset.unit = b.u;
    var u = IDX.units[b.u], hx = el("div", "dk-hex");
    if (u) { hx.style.setProperty("--cc", COST_C[u.cost] || COST_C[1]); hx.appendChild(img(u.icon, b.u)); }
    w.appendChild(hx);
    if (tier) w.appendChild(el("span", "dk-tier", tier));
    if (b.s >= 3) w.appendChild(el("b", "dk-st" + (b.s >= 4 ? " s4" : ""), "★".repeat(Math.min(b.s, 4))));
    if (unlockOf(b.u)) w.appendChild(lockBadge());
    if (b.i && b.i.length) { var its = el("div", "dk-its"); b.i.forEach(function (n) { var it = IDX.items[n]; if (it) its.appendChild(img(it.icon, n)); }); w.appendChild(its); }
    return w;
  }
  function carriesFirst(board) {
    var real = board.filter(function (b) { return !b.plant; });
    return real.filter(function (b) { return b.i && b.i.length; }).concat(real.filter(function (b) { return !b.i || !b.i.length; }).sort(function (a, b) { return (IDX.units[b.u] || {}).cost - (IDX.units[a.u] || {}).cost; }));
  }
  // 덱 지표 선택적 현저성(Selective Salience) RGB 연속 스케일:
  // 약함(코랄 레드) → 주의(오렌지) → 평균(차분한 쿨그레이) → 강함(에메랄드 민트) → 사기/최상위(아이스 시안 + OP 강조)
  var DK_RGB_D = [[248, 113, 113], [245, 158, 86], [186, 198, 214], [52, 211, 153], [56, 217, 255]];
  var DK_RGB_L = [[220, 38, 38], [194, 65, 12], [71, 85, 105], [5, 150, 105], [2, 132, 199]];
  function dkLerpRgb(stops, t) {
    var v = Math.max(0, Math.min(1, t)), p = v * (stops.length - 1);
    var i = Math.min(stops.length - 2, Math.floor(p)), f = p - i;
    var a = stops[i], b = stops[i + 1];
    return "rgb(" + Math.round(a[0] + (b[0] - a[0]) * f) + "," + Math.round(a[1] + (b[1] - a[1]) * f) + "," + Math.round(a[2] + (b[2] - a[2]) * f) + ")";
  }
  function dkGrad(node, t) {
    var v = Math.max(0, Math.min(1, t));
    node.classList.add("dk-grad");
    if (v >= 0.88) node.classList.add("dk-op");
    node.style.setProperty("--gd", dkLerpRgb(DK_RGB_D, v));
    node.style.setProperty("--gl", dkLerpRgb(DK_RGB_L, v));
    return node;
  }
  function dkAvgT(avg) { return (4.92 - avg) / 0.86; }
  function dkWinT(win) { return win >= 11.5 ? 0.5 + (win - 11.5) / 14 : (win - 5) / 13; }
  function dkTop4T(t4) { return (t4 - 40) / 20; }
  function s19AvgT(avg) { return (4.75 - avg) / 1.85; }
  function s19WinT(win) { return win >= 14 ? 0.5 + (win - 14) / 28 : (win - 5) / 18; }
  // 선택률(겹침) 그라데이션: 낮음(차분한 그레이) → 보통(골드) → 높음(오렌지) → 과밀(코랄 레드)
  var DK_PICK_D = [[154, 168, 188], [232, 185, 79], [249, 134, 64], [248, 92, 92]];
  var DK_PICK_L = [[100, 116, 139], [161, 98, 7], [194, 65, 12], [220, 38, 38]];
  function dkPickGrad(node, pl) {
    var v = Math.max(0, Math.min(1, (pl - 0.15) / 0.85));
    node.classList.add("dk-grad");
    if (v >= 0.78) node.classList.add("dk-hot");
    node.style.setProperty("--gd", dkLerpRgb(DK_PICK_D, v));
    node.style.setProperty("--gl", dkLerpRgb(DK_PICK_L, v));
    return node;
  }

  /* ---- 재료 → 덱: 가진 재료(초반 크립·첫 초밥)로 갈 만한 덱. MetaTFT 덱 통계(meta.json)의 캐리 템 빌드 판수로 계산 ---- */
  var PARTS = ["B.F. 대검", "곡궁", "쓸데없이 큰 지팡이", "여신의 눈물", "쇠사슬 조끼", "음전자 망토", "거인의 허리띠", "연습용 장갑", "뒤집개", "프라이팬"];
  var PART_SHORT = { "B.F. 대검": "대검", "곡궁": "곡궁", "쓸데없이 큰 지팡이": "지팡이", "여신의 눈물": "여눈", "쇠사슬 조끼": "조끼", "음전자 망토": "망토", "거인의 허리띠": "벨트", "연습용 장갑": "장갑", "뒤집개": "뒤집개", "프라이팬": "프라이팬" };
  var PT_KEY = "tft-guide-parts", ptHeld = [], ptBasis = "emer", ptUnits = [], ptEmbs = [], ptChamp = "", PT_NEED = null;
  try {
    var pk = JSON.parse(localStorage.getItem(PT_KEY) || "{}");
    ptHeld = (pk.h || []).filter(function (x) { return PARTS.indexOf(x) >= 0; });
    ptBasis = pk.b || ptBasis;
    if (Array.isArray(pk.u)) ptUnits = pk.u.slice(0, 6);
    if (Array.isArray(pk.e)) ptEmbs = pk.e.slice(0, 3);
    if (typeof pk.c === "string") ptChamp = pk.c;
  } catch (e) {}

  /* ---- 19시즌 유틸 자동 진단 (치감·마깎·방깎) ---- */
  var UTIL_WOUND_I = { "태양불꽃 망토": "태불망", "찬란한 태양불꽃 망토": "찬 태불망", "모렐로노미콘": "모렐로", "찬란한 모렐로노미콘": "찬 모렐로", "붉은 덩굴정령": "붉덩", "찬란한 붉은 덩굴정령": "찬 붉덩" };
  var UTIL_WOUND_U = { "애니": "애니", "트위스티드 페이트": "트페" };
  var UTIL_SHRED_I = { "이온 충격기": "이온", "찬란한 이온 충격기": "찬 이온", "공허의 지팡이": "공허", "찬란한 공허의 지팡이": "찬 공허", "역병의 보석": "역병" };
  var UTIL_SHRED_U = { "말자하": "말자하" };
  var UTIL_SUND_I = { "최후의 속삭임": "최속", "찬란한 최후의 속삭임": "찬 최속", "저녁갑주": "저녁갑주", "찬란한 저녁갑주": "찬 저녁갑주" };
  var UTIL_AD_I = { "무한의 대검": 1, "죽음의 검": 1, "거인 학살자": 1, "최후의 속삭임": 1, "크라켄의 분노": 1, "구인수의 격노검": 1, "피바라기": 1, "스테락의 도전": 1, "밤의 끝자락": 1, "붉은 덩굴정령": 1, "찬란한 무한의 대검": 1, "찬란한 죽음의 검": 1, "찬란한 구인수의 격노검": 1, "찬란한 최후의 속삭임": 1 };
  var UTIL_AP_I = { "보석 건틀릿": 1, "라바돈의 죽음모자": 1, "쇼진의 창": 1, "푸른 파수꾼": 1, "내셔의 이빨": 1, "대천사의 지팡이": 1, "공허의 지팡이": 1, "모렐로노미콘": 1, "마법공학 총검": 1, "이온 충격기": 1, "찬란한 보석 건틀릿": 1, "찬란한 라바돈의 죽음모자": 1, "찬란한 쇼진의 창": 1, "찬란한 공허의 지팡이": 1 };
  var S19_ROLE_MAP = null;
  function unitDmgKind(name) {
    if (S19 && S19.units) {
      if (!S19_ROLE_MAP) { S19_ROLE_MAP = {}; S19.units.forEach(function (u) { S19_ROLE_MAP[u.n] = u.role || ""; }); }
      var rl = S19_ROLE_MAP[name] || "";
      if (rl) {
        if (/Tank/.test(rl)) return "tank";
        if (/Hybrid/.test(rl)) return "hyb";
        if (/^Attack/.test(rl)) return "ad";
        if (/^Magic/.test(rl)) return "ap";
      }
    }
    var du = DB && DB.units && DB.units[name];
    var sk = du && du.skill ? String(du.skill.d || du.skill || "") : "";
    var ad = /물리 피해/.test(sk), ap = /마법 피해/.test(sk);
    if (ad && ap) return "hyb";
    return ad ? "ad" : ap ? "ap" : "";
  }
  function deckUtilInfo(board) {
    var wound = { u: [], i: [] }, shred = { u: [], i: [] }, sunder = { u: [], i: [] };
    var adScore = 0, apScore = 0, hasItems = false, seenU = {};
    (board || []).forEach(function (entry) {
      if (!entry || entry.plant) return;
      var u = typeof entry === "string" ? entry : entry.u;
      var its = typeof entry === "string" ? [] : (entry.i || []);
      if (u && !seenU[u]) {
        seenU[u] = 1;
        if (UTIL_WOUND_U[u]) wound.u.push(UTIL_WOUND_U[u]);
        if (UTIL_SHRED_U[u]) shred.u.push(UTIL_SHRED_U[u]);
      }
      if (its.length) hasItems = true;
      var dk = unitDmgKind(u), cost = (IDX && IDX.units && IDX.units[u] && IDX.units[u].cost) || 1;
      if (its.length) {
        var iAd = 0, iAp = 0;
        its.forEach(function (nm) {
          if (UTIL_WOUND_I[nm]) wound.i.push(UTIL_WOUND_I[nm]);
          if (UTIL_SHRED_I[nm]) shred.i.push(UTIL_SHRED_I[nm]);
          if (UTIL_SUND_I[nm]) sunder.i.push(UTIL_SUND_I[nm]);
          if (UTIL_AD_I[nm]) iAd++;
          if (UTIL_AP_I[nm]) iAp++;
        });
        var w = its.length >= 2 ? 1.5 : 0.7;
        if (dk === "ad") adScore += w;
        else if (dk === "ap") apScore += w;
        else if (dk === "hyb") { adScore += w * 0.7; apScore += w * 0.7; }
        adScore += iAd * 0.7; apScore += iAp * 0.7;
      } else if (cost >= 3 && dk !== "tank") {
        var w2 = cost >= 4 ? 1.0 : 0.6;
        if (dk === "ad") adScore += w2;
        else if (dk === "ap") apScore += w2;
        else if (dk === "hyb") { adScore += w2 * 0.6; apScore += w2 * 0.6; }
      }
    });
    return {
      wound: wound, shred: shred, sunder: sunder, hasItems: hasItems,
      needShred: apScore >= 1.5 && apScore >= adScore * 0.55,
      needSunder: adScore >= 1.5 && adScore >= apScore * 0.55
    };
  }
  function deckUtilStrip(board, opt) {
    var list = (board || []).filter(function (b) { return b && !b.plant; });
    if (list.length < 2) return null;
    var info = deckUtilInfo(list), noItems = opt && opt.noItems;
    var pills = [];
    function mkPill(cls, txt, tip) { var s = el("span", "dk-upill " + cls, txt); if (tip) s.title = tip; pills.push(s); }
    var wAll = info.wound.u.concat(info.wound.i);
    if (wAll.length >= 2) mkPill("warn", "치감 중복", "치감 중첩: " + wAll.join(", "));
    else if (wAll.length === 1) mkPill("ok", "치감 · " + wAll[0], "치유 감소 보유 (" + wAll[0] + ")");
    else if (!noItems || list.length >= 4) mkPill("miss", noItems ? "치감 아이템 필요" : "치감 없음", "태양불꽃 망토·모렐로·붉은 덩굴정령 또는 애니·트페로 챙겨 보세요");
    var mAll = info.shred.u.concat(info.shred.i);
    if (mAll.length >= 2) mkPill("warn", "마깎 중복", "마법 저항력 감소 중첩: " + mAll.join(", "));
    else if (mAll.length === 1) mkPill("ok", "마깎 · " + mAll[0], "마법 저항력 감소 보유 (" + mAll[0] + ")");
    else if (info.needShred && (!noItems || list.length >= 4)) mkPill("miss", "마깎 필요", "이온 충격기·공허의 지팡이 또는 말자하가 필요해요");
    var aAll = info.sunder.i;
    if (aAll.length >= 2) mkPill("warn", "방깎 중복", "방어력 감소 중첩: " + aAll.join(", "));
    else if (aAll.length === 1) mkPill("ok", "방깎 · " + aAll[0], "방어력 감소 보유 (" + aAll[0] + ")");
    else if (info.needSunder && (!noItems || list.length >= 4)) mkPill("miss", "방깎 필요", "19시즌엔 방깎 기물이 없어 최후의 속삭임·저녁갑주가 필요해요");
    if (!pills.length) return null;
    var box = el("div", "dk-util");
    box.appendChild(el("span", "dk-ulab", "유틸"));
    pills.forEach(function (p) { box.appendChild(p); });
    return box;
  }

  /* ---- 이번 판 덱 고정 + 해금 체크리스트 바 (#pin-bar) ---- */
  var PIN_KEY = "tft-guide-pin-v1", pinS19Asked = false;
  function pinGet() {
    try {
      var o = JSON.parse(localStorage.getItem(PIN_KEY) || "null");
      if (o && o.kind && o.id && o.name) { o.units = Array.isArray(o.units) ? o.units : []; o.done = o.done && typeof o.done === "object" ? o.done : {}; return o; }
    } catch (e) {}
    return null;
  }
  function pinSet(obj) {
    try {
      if (obj) localStorage.setItem(PIN_KEY, JSON.stringify(obj));
      else localStorage.removeItem(PIN_KEY);
    } catch (e) {}
    pinSyncButtons();
    pinBarRender();
  }
  function pinClear() { pinSet(null); }
  function pinIs(kind, id) { var p = pinGet(); return !!(p && p.kind === kind && String(p.id) === String(id)); }
  function pinSyncButtons() {
    var p = pinGet();
    document.querySelectorAll(".dk-pin-btn").forEach(function (b) {
      var on = !!(p && b.dataset.pinK === p.kind && b.dataset.pinI === String(p.id));
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? "고정됨" : "이번 판 고정";
    });
  }
  function pinToggle(kind, id, name, units) {
    if (pinIs(kind, id)) { pinClear(); toast("덱 고정을 해제했어요"); return false; }
    var uniq = [];
    (units || []).forEach(function (u) { if (u && uniq.indexOf(u) < 0) uniq.push(u); });
    pinSet({ kind: kind, id: String(id), name: name, units: uniq, done: {} });
    toast("이번 판 덱으로 고정했어요");
    return true;
  }
  function pinButton(kind, id, name, units) {
    var on = pinIs(kind, id);
    var b = el("button", "dk-pin-btn" + (on ? " on" : ""), on ? "고정됨" : "이번 판 고정");
    b.type = "button"; b.dataset.pinK = kind; b.dataset.pinI = String(id);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.addEventListener("click", function () { pinToggle(kind, id, name, units); });
    return b;
  }
  function pinBarRender() {
    var bar = document.getElementById("pin-bar");
    if (!bar) return;
    var p = pinGet();
    if (!p) { bar.hidden = true; bar.innerHTML = ""; document.body.classList.remove("has-pin"); return; }
    if (!S19 && !pinS19Asked && p.units.length && typeof s19Load === "function") {
      pinS19Asked = true;
      s19Load().then(function () { pinBarRender(); }).catch(function () {});
    }
    bar.hidden = false;
    document.body.classList.add("has-pin");
    bar.innerHTML = "";
    var inner = el("div", "pin-in");
    var go = el("button", "pin-go"); go.type = "button";
    go.appendChild(el("span", "pin-tag", "고정"));
    go.appendChild(el("b", "pin-nm", p.name));
    go.addEventListener("click", function () {
      if (p.kind === "tfa" && typeof tfaOpenComp === "function") tfaOpenComp(p.id);
      else if (typeof openDeck === "function") openDeck(p.id);
    });
    inner.appendChild(go);
    var unls = [];
    p.units.forEach(function (u) { if (unlockOf(u) && unls.indexOf(u) < 0) unls.push(u); });
    if (unls.length) {
      var uw = el("div", "pin-unls");
      unls.forEach(function (u) {
        var ul = unlockOf(u), done = !!p.done[u];
        var ch = el("button", "pin-u" + (done ? " done" : "")); ch.type = "button";
        ch.setAttribute("aria-pressed", done ? "true" : "false");
        ch.title = u + " 해금: " + ((ul && ul.c) ? ul.c.join(" · ") : "해금 조건 확인");
        var ui = IDX && IDX.units && IDX.units[u];
        if (ui) ch.appendChild(img(ui.icon, ""));
        ch.appendChild(el("span", null, (done ? "✓ " : "") + u.replace(/ \([^)]+\)$/, "")));
        ch.addEventListener("click", function () {
          var cur = pinGet(); if (!cur) return;
          cur.done[u] = !cur.done[u];
          pinSet(cur);
        });
        uw.appendChild(ch);
      });
      inner.appendChild(uw);
    }
    var x = el("button", "pin-x", "×"); x.type = "button"; x.setAttribute("aria-label", "고정 해제");
    x.addEventListener("click", function () { pinClear(); toast("덱 고정을 해제했어요"); });
    inner.appendChild(x);
    bar.appendChild(inner);
  }
