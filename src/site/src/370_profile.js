  function dkWeight(u) { return (u.cost || (u.old ? 1 : (IDX.units[u.u] || {}).cost) || 1) * ((u.i || []).length >= 2 ? 2 : 1); }
  function deckOfBoard(board, traits, old, setNum) {  // old 또는 비공략 세트 판 -> 현재 공략 세트(META.decks)와 절대 맞추지 않는다
    var sn = setNum || detectMatchSet({ units: board, traits: traits });
    if (old || !isGuideSet(sn)) return dkGuess(board, traits, sn);
    if (META && !DK_VEC) DK_VEC = META.decks.map(function (d) {
      var v = {}; d.board.forEach(function (b) { if (!b.plant) v[b.u] = Math.max(v[b.u] || 0, dkWeight(b)); });
      return { d: d, v: v, main: (mainOf(d) || {}).u };
    });
    var g = {}; board.forEach(function (b) { g[b.u] = Math.max(g[b.u] || 0, dkWeight(b)); });
    var best = null;
    (DK_VEC || []).forEach(function (x) {
      var inter = 0, uni = 0, keys = {};
      Object.keys(x.v).concat(Object.keys(g)).forEach(function (k) { keys[k] = 1; });
      Object.keys(keys).forEach(function (k) { var a = g[k] || 0, b = x.v[k] || 0; inter += Math.min(a, b); uni += Math.max(a, b); });
      var sim = uni ? inter / uni : 0;
      if (x.main && !g[x.main]) sim *= 0.75;
      if (!best || sim > best.sim) best = { d: x.d, sim: sim };
    });
    if (best && best.sim >= 0.42) return { name: deckName(best.d), d: best.d, sim: best.sim };
    var r = dkGuess(board, traits, sn); r.sim = best ? best.sim : 0; return r;
  }
  function dkGuess(board, traits, setNum) {  // 비슷한 덱이 없을 때: 제일 높은 시너지 + 메인 캐리
    var sn = setNum || detectMatchSet({ units: board, traits: traits });
    var syn = synOfMatch(traits || [], board, sn).filter(function (x) { return x.style !== "unique"; });
    var carry = board.filter(function (b) { return (b.i || []).length >= 2; }).sort(function (a, b) { return b.i.length - a.i.length || b.cost - a.cost; })[0];
    var nm = [syn[0] && syn[0].t, carry && carry.u].filter(Boolean).join(" ") || (syn.slice(0, 2).map(function (x) { return x.t; }).join(" ") || "기타");
    return { name: nm, d: null, sim: 0, carry: carry && carry.u };
  }
  function dkLine(board, traits, cls, old, setNum) {  // 판 카드·로비 줄의 덱 이름 줄
    var sn = setNum || detectMatchSet({ units: board, traits: traits });
    var r = deckOfBoard(board, traits, old || !isGuideSet(sn), sn), w = el(r.d ? "button" : "div", "gm-dk" + (cls ? " " + cls : "") + (r.d ? "" : " guess"));
    w.appendChild(el("b", null, r.name));
    if (r.d) {
      w.type = "button";
      var bs = (document.getElementById("mt-basis") || {}).value || "emer", st = basisSt(r.d, bs) || basisSt(r.d, "all");
      if (st) w.appendChild(el("small", null, BASIS_LABEL[basisSt(r.d, bs) ? bs : "all"] + " 평균 " + st[0].toFixed(2)));
      w.addEventListener("click", function (e) { e.stopPropagation(); openDeck(r.d.id); });
    }
    return w;
  }
  function gameCard(m, lp, me) {
    var s = m.summary, mSet = detectMatchSet(m), isCur = isGuideSet(mSet), g = el("article", "rk-gm " + plCls(m.placement));
    var h = el("div", "gm-head");
    h.appendChild(el("div", "gm-pl " + plCls(m.placement), "#" + m.placement));
    var t = el("div", "gm-t");
    var l1 = el("div", "gm-l1");
    l1.appendChild(el("b", null, QUEUE[m.queue_id] || m.queue_id));
    var x = lp[m.riot_match_id];
    if (x && x.diff != null) { var sp0 = el("span", "lpd " + (x.diff >= 0 ? "up" : "dn") + (x.est ? " est" : ""), (x.est ? "≈" : "") + (x.diff >= 0 ? "+" : "") + x.diff + "LP"); if (x.est) sp0.title = "LP 기록이 없어 추정한 값"; l1.appendChild(sp0); }
    else if (x && String(m.queue_id) === "1100" && (x.before != null || x.after != null)) l1.appendChild(el("span", "lpd na", "LP ?"));
    l1.appendChild(liveText(el("span"), function () { return ago(m.match_timestamp); }));
    if (x && x.decay) { var dz = el("span", "lpd dn decay", "이후 휴면 −" + x.decay + "LP"); dz.title = "이 판 뒤 게임 없이 줄어든 LP (휴면 감소)"; l1.appendChild(dz); }
    t.appendChild(l1);
    var board = mtBoard(s.units, mSet);
    t.appendChild(dkLine(board, s.traits, null, !isCur, mSet));
    var lbs = typeof lobbyPowerStats === "function" ? lobbyPowerStats(m, me, mSet) : null;
    var lobPwTxt = lbs ? "로비 덱파워 " + Math.round(lbs.avg) + (lbs.diff != null ? " (" + (lbs.diff >= 0 ? "+" : "") + Math.round(lbs.diff) + ")" : "") : "";
    t.appendChild(el("div", "gm-l2", [s.level + "렙", mmss(m.game_duration || s.time_eliminated), m.lobby_label || (m.avg_rating ? "로비 " + tierText(m.avg_rating, true) : ""), lobPwTxt].filter(Boolean).join(" · ")));
    h.appendChild(t);
    var code = isCur ? codeOfNames(board.map(function (u) { return u.u; })) : null;
    if (code) h.appendChild(codeButton(code, "팀 코드", null, codeMiss(board.map(function (u) { return u.u; }))));
    g.appendChild(h);
    var pt = pwOtherSet(m.patch, mSet) ? null : powerTag(s.units, s.traits, s.level, false, mSet); if (pt) { if (pwOld(m.patch, mSet)) pt.appendChild(el("span", "pw-old", m.patch + " 판 · 지금 패치 기준")); g.appendChild(pt); }
    g.appendChild(synRow(synOfMatch(s.traits, board, mSet), false, 8));
    var mini = el("div", "mini cmp");
    board.sort(function (a, b) { return (b.cost - a.cost) || (b.star - a.star); }).forEach(function (u) { mini.appendChild(miniUnit({ name: u.u, cost: u.cost, star: u.star, icon: u.icon, old: u.old, set: u.set, items: u._ii || u.i.map(function (n) { return { name: n }; }) }, true)); });
    g.appendChild(mini);
    if (m.match_data_url || m._lobby) {
      var lb = el("button", "gm-more", "로비 8명 보기"); lb.type = "button";
      var slot = el("div");
      lb.addEventListener("click", function () {
        if (slot.firstChild) { slot.innerHTML = ""; lb.textContent = "로비 8명 보기"; return; }
        slot.appendChild(lobbyView(m, me)); lb.textContent = "접기";
      });
      g.appendChild(lb); g.appendChild(slot);
    }
    return g;
  }

  /* ---- 롤체지지(닥지지) API: 전적·친구는 이걸로. MetaTFT는 저티어 판이 빠질 때가 있어서 (롤체지지 화면과 같은 판을 보여주려고) ----
     받은 걸 기존 화면 코드가 쓰는 MetaTFT 모양으로 바꾼다. 지난 시즌 최고 티어·판수만 MetaTFT에서. */
  var DAK = "https://tft.dakgg.io/api/v1/", TIER_BASE = { IRON: 0, BRONZE: 400, SILVER: 800, GOLD: 1200, PLATINUM: 1600, EMERALD: 2000, DIAMOND: 2400 };
  function dakSeason() { return "set" + LIVE_SET_ID.replace("TFTSet", "").replace("_2", ".5"); }
  function dakNum(tier, rank, lp) {
    if (!tier || tier === "UNRANKED") return null;
    return TIER_BASE[tier] == null ? 2800 + (lp || 0) : TIER_BASE[tier] + (4 - (DIV[rank] || 4)) * 100 + (lp || 0);
  }
  function numRating(v) {  // 숫자 -> "SILVER II 63 LP"
    if (v == null) return "";
    if (v >= 2800) { var lp = v - 2800, t = rkCut && lp >= rkCut.challenger_threshold ? "CHALLENGER" : rkCut && lp >= rkCut.grandmaster_threshold ? "GRANDMASTER" : "MASTER"; return t + " I " + lp + " LP"; }
    var b = TIER_BANDS[Math.floor(v / 400)] || TIER_BANDS[0];
    return b[1] + " " + ROMAN[4 - Math.floor((v % 400) / 100)] + " " + (v % 100) + " LP";
  }
  function dakKey(riotId, reg) {
    var sh = reg === "pbe1" ? "pbe1" : "kr";
    var p = riotId.split("#"), defTag = sh === "pbe1" ? "PBE" : "KR1";
    return "summoners/" + sh + "/" + encodeURIComponent(p[0] + "-" + (p[1] || defTag));
  }
  function dakGet(path) { return viaApp(DAK + path); }
  function dakMatches(resp, puuid, reg) {
    var sh = reg === "pbe1" ? "pbe1" : "kr", pfx = sh === "pbe1" ? "PBE1_" : "KR_";
    var sm = {}, lg = {};
    (resp.summoners || []).forEach(function (s) { sm[s.puuid] = s; });
    (resp.summonerLeagues || []).forEach(function (x) { if (x.queueId === 1100) lg[x.puuid] = x; });
    var conv = function (us) { return (us || []).map(function (u) { return { character_id: u.character_id, tier: u.tier, itemNames: u.items || [] }; }); };
    return (resp.matches || []).map(function (m) {
      var me = m.participants.filter(function (p) { return p.puuid === puuid; })[0]; if (!me) return null;
      var lob = m.participants.map(function (p) {
        var s = sm[p.puuid], l = lg[p.puuid];
        // 롤체지지 판 기록엔 로비 사람들 티어만 있고 LP는 없다 (그래서 티어 이름만)
        return { placement: p.placement, level: p.level, puuid: p.puuid, units: conv(p.units), traits: p.traits, riot_id: s ? s.gameName + "#" + s.tagLine : "?", rating: l && l.tier && l.tier !== "UNRANKED" ? l.tier + " " + (l.rank || "I") + " 0 LP" : "" };
      });
      var mSet = parseSetNum(m.season) || parseSetNum(m.patchVersion) || parseSetNum(m.gameVersion);
      return { riot_match_id: pfx + m.matchId, _reg: sh, season: m.season || "", patch: m.patchVersion || "", gameVersion: m.gameVersion || "", set: mSet, queue_id: m.queueId, placement: me.placement, match_timestamp: m.gameCreatedAt, game_duration: m.gameLength,
        lobby_label: lobbyLabel(lob.map(function (p) { return lg[p.puuid]; }).filter(Boolean)), summary: { level: me.level, units: conv(me.units), traits: me.traits, time_eliminated: me.timeEliminated, gold_left: me.goldLeft, last_round: me.lastRound }, _lobby: lob };
    }).filter(Boolean);
  }
  var LOB_APEX = { MASTER: 28, GRANDMASTER: 32, CHALLENGER: 36 };
  function lobbyTierStep(tier, rank) {
    if (!tier || tier === "UNRANKED") return null;
    if (LOB_APEX[tier] != null) return LOB_APEX[tier];
    var dn = dakNum(tier, rank, 0);
    return dn != null ? Math.floor(dn / 100) : null;
  }
  function lobbyTierText(step) {
    if (step == null || !isFinite(step)) return "";
    var avg = Math.max(0, Math.min(36, Math.round(step)));
    if (avg >= 34) return "챌린저";
    if (avg >= 30) return "그랜드마스터";
    if (avg >= 28) return "마스터";
    var b = TIER_BANDS[Math.floor(avg / 4)];
    return b ? TIER_KO[b[1]] + " " + (4 - avg % 4) : "";
  }
  function lobbyRatingStep(txt) {
    if (!txt) return null;
    var s = String(txt).trim();
    var mEn = s.match(/^(IRON|BRONZE|SILVER|GOLD|PLATINUM|EMERALD|DIAMOND|MASTER|GRANDMASTER|CHALLENGER)(?:\s+(IV|III|II|I)\b)?/i);
    if (mEn) return lobbyTierStep(mEn[1].toUpperCase(), (mEn[2] || "I").toUpperCase());
    var koMap = { "아이언": "IRON", "브론즈": "BRONZE", "실버": "SILVER", "골드": "GOLD", "플래티넘": "PLATINUM", "플래": "PLATINUM", "플레티넘": "PLATINUM", "플레": "PLATINUM", "에메랄드": "EMERALD", "다이아몬드": "DIAMOND", "다이아": "DIAMOND", "마스터": "MASTER", "그랜드마스터": "GRANDMASTER", "그마": "GRANDMASTER", "챌린저": "CHALLENGER" };
    var mKo = s.match(/(아이언|브론즈|실버|골드|플래티넘|플래|플레티넘|플레|에메랄드|다이아몬드|다이아|그랜드마스터|그마|마스터|챌린저)(?:\s*([1-4]))?/);
    if (mKo) return lobbyTierStep(koMap[mKo[1]], mKo[2] ? ROMAN[+mKo[2]] : "I");
    return null;
  }
  function matchLobbyStep(m) {
    if (!m) return null;
    if (m._lobby && m._lobby.length) {
      var sum = 0, cnt = 0;
      m._lobby.forEach(function (p) {
        var st = lobbyRatingStep(p && p.rating);
        if (st != null) { sum += st; cnt++; }
      });
      if (cnt) return sum / cnt;
    }
    return lobbyRatingStep(m.lobby_label || m.avg_rating);
  }
  function lobbyLabel(ls) {  // 로비 평균 티어 (LP 없이 티어·단계만). 단계마다 1칸, 마스터·그마·챌은 티어 한 칸(4)씩
    var steps = (ls || []).map(function (l) { return lobbyTierStep(l && l.tier, l && l.rank); }).filter(function (v) { return v != null; });
    if (!steps.length) return "";
    var avg = steps.reduce(function (a, v) { return a + v; }, 0) / steps.length;
    var txt = lobbyTierText(avg);
    return txt ? "로비 평균 " + txt : "";
  }
  function dakHist(seasons) {  // 롤체지지 시즌 기록 (최종 티어만, LP·판수 없음)
    var h = {};
    (seasons || []).forEach(function (s) {
      if (!s.tier || s.tier === "UNRANKED") return;
      var k = "TFTSet" + s.season.replace("set", "").replace(".5", "_2"), t = s.tier + " " + (s.rank || "I") + " 0 LP";
      h[k] = { "1100": { rating_text: t, peak_rating: t, num_games: null, nolp: true } };
    });
    return h;
  }
  // 소환사 이름#태그 -> PUUID 캐시 (닉네임 변경 시 by-puuid로 동기화·프로필 자동 추적)
  var DAK_PUUID = "tft-guide-puuid";
  function dakPuuidMap() { try { return JSON.parse(localStorage.getItem(DAK_PUUID) || "{}") || {}; } catch (e) { return {}; } }
  function dakPuuidOf(riotId) { return riotId ? dakPuuidMap()[riotId.toLowerCase()] || "" : ""; }
  function dakPuuidSet(riotId, puuid, oldId) {
    if (!riotId || !puuid) return;
    try {
      var m = dakPuuidMap(), k = riotId.toLowerCase();
      if (oldId && oldId.toLowerCase() !== k) delete m[oldId.toLowerCase()];
      m[k] = puuid;
      var ks = Object.keys(m); if (ks.length > 80) ks.slice(0, ks.length - 80).forEach(function (x) { delete m[x]; });
      localStorage.setItem(DAK_PUUID, JSON.stringify(m));
    } catch (e) {}
  }
  // opt: { queue: "1100" 이면 랭크 판만, pages: 받을 판 목록 페이지 수, history: MetaTFT 지난 시즌도, reg: "kr" | "pbe1", puuid: 닉변 폴백용 }
  function dakProfile(riotId, opt) {
    opt = opt || {};
    var reg = opt.reg === "pbe1" ? "pbe1" : "kr", isPbe = reg === "pbe1";
    var base = dakKey(riotId, reg), puuidHint = opt.puuid || (!isPbe ? dakPuuidOf(riotId) : "");
    var season = opt.season || (isPbe ? "set" + guideSetNum() : dakSeason()), q = opt.queue ? "&queueId=" + opt.queue : "";
    function logsFrom(b, page, acc) {
      if (isPbe) return Promise.resolve([]);
      return dakGet(b + "/league-logs?queueId=1100&season=" + season + "&page=" + page + "&size=200&sort=desc").then(function (r) {
        acc = acc.concat(r.summonerLeagueLogs || []);
        if (page === 1 && !opt.season) applyCutNow(r.summonerTierCutoffs);
        return r.meta && r.meta.totalCount > acc.length && page < 5 && (r.summonerLeagueLogs || []).length ? logsFrom(b, page + 1, acc) : acc;
      });
    }
    var mt = !isPbe && opt.history ? getMT("public/profile/lookup_by_riotid/KR/" + encodeURIComponent(riotId.split("#")[0]) + "/" + encodeURIComponent(riotId.split("#")[1] || "KR1") + "?source=full_profile&tft_set=" + LIVE_SET_ID).catch(function () { return null; }) : Promise.resolve(null);
    function fetchAll(b) {
      return Promise.all([dakGet(b + "/profile?season=" + season), logsFrom(b, 1, []).catch(function () { return []; }), dakGet(b + "/matches?season=" + season + "&page=1" + q).catch(function () { return null; }), mt]).then(function (r) {
        if (!r[0] || !r[0].summoner) throw new Error("소환사를 찾을 수 없어요");
        r._base = b;
        return r;
      });
    }
    var req = fetchAll(base).catch(function (err) {
      if (!isPbe && puuidHint) return fetchAll("summoners/" + reg + "/" + encodeURIComponent(puuidHint));
      if (isPbe) return dakSync(riotId, reg).then(function () { return fetchAll(base); });
      throw err;
    });
    return req.then(function (r) {
        var pf = r[0], logs = r[1], m1 = r[2], mtp = r[3], activeBase = r._base || base;
        var puuid = pf.summoner.puuid, L = (pf.summonerLeagues || []).filter(function (x) { return x.queueId === 1100; })[0];
        var realId = pf.summoner.gameName && pf.summoner.tagLine ? pf.summoner.gameName + "#" + pf.summoner.tagLine : riotId;
        if (!isPbe && puuid) dakPuuidSet(realId, puuid, riotId);
        var lg = logs.map(function (x) { return [x[0], dakNum(x[1], x[2], x[3]), x[4]]; }).filter(function (x) { return x[1] != null; }).sort(function (a, b) { return a[0] - b[0]; });
        var cur = L ? dakNum(L.tier, L.rank, L.leaguePoints) : null, peak = lg.reduce(function (a, x) { return Math.max(a, x[1]); }, cur || 0);
        var pl = (pf.summonerSeasonPlacements || []).filter(function (x) { return x.queueId === 1100; })[0];
        var d = {
          summoner: { puuid: puuid, riot_id: realId, profile_icon_url: pf.summoner.profileIconUrl, summoner_level: pf.summoner.summonerLevel, last_refreshed: Date.parse(pf.summoner.syncedAt) / 1000 },
          ranked: L ? { rating_text: numRating(cur), rating_numeric: cur, peak_rating: peak > cur ? numRating(peak) : null, timestamp: lg.length ? new Date(lg[lg.length - 1][0]).toISOString().slice(0, 23) : "" } : {},
          ranked_plays: L && L.plays != null ? L.plays : 0,
          ranked_league: L && L.plays ? { plays: L.plays || 0, wins: L.wins || 0, tops: L.tops || 0, avg: +L.avgPlacement || 0 } : null,
          server_rank: L && L.rating && L.rating.tier ? { rank: L.rating.tier.rank, total: L.rating.tier.total } : null,
          _pct: L && L.rating ? L.rating : null,  // 롤체지지: 판수·승리·순방·승률·순방률의 한국 상위 %
          ranked_season_stats: pl ? { "1100": { total: pl.values.reduce(function (a, b) { return a + b; }, 0), placements: pl.values } } : {},
          rating_history: mtp && mtp.rating_history ? mtp.rating_history : dakHist(pf.summonerSeasons),
          ranked_rating_changes: lg.map(function (x) { return { queue_id: 1100, rating_numeric: x[1], num_games: x[2], created_timestamp: new Date(x[0]).toISOString().slice(0, 23) }; }),
          matches: m1 ? dakMatches(m1, puuid, reg) : [], _logs: lg, _total: m1 && m1.meta ? m1.meta.totalCount : 0, _reg: reg, _base: activeBase, _viaPuuid: activeBase !== base
        };
        var got = 1;
        function needPages(want) { return Math.min(Math.ceil(Math.min(want, d._total) / 20), 25); }  // 20판씩, 최대 500판
        d._canMore = function (want) { return got < needPages(want); };
        d._more = function (want) {  // 판 목록 더 받기
          var need = needPages(want), ps = [];
          for (var p = got + 1; p <= need; p++) ps.push(dakGet(activeBase + "/matches?season=" + season + "&page=" + p + q).then(function (x) { return dakMatches(x, puuid, reg); }).catch(function () { return []; }));
          got = Math.max(got, need);
          return Promise.all(ps).then(function (rs) { rs.forEach(function (a) { d.matches = d.matches.concat(a); }); return d; });
        };
        return opt.pages > 1 ? d._more(opt.pages * 20) : d;
      });
  }
  // 지난 시즌 최종 순위표(롤체지지, 100명씩 20쪽)에서 어떤 LP가 몇 위쯤인지. 순위표는 시즌이 끝나면 안 바뀌니 기기에 저장.
  var LB_CACHE = {};
  function lbPage(season, p) {
    var key = season + ":" + p;
    if (LB_CACHE[key]) return Promise.resolve(LB_CACHE[key]);
    try { var c = JSON.parse(localStorage.getItem("tft-guide-lb-" + key) || "null"); if (c) { LB_CACHE[key] = c; return Promise.resolve(c); } } catch (e) {}
    return dakGet("leaderboards/summoners/kr?page=" + p + "&queueId=1100&season=" + season).then(function (r) {
      var a = (r.summonerRankings || []).map(function (x) { return x.leaguePoints; }); LB_CACHE[key] = a;
      try { localStorage.setItem("tft-guide-lb-" + key, JSON.stringify(a)); } catch (e) {}
      return a;
    });
  }
  function ladderPos(season, lp) {  // 순위표 안이면 순위, 순위표(보통 1000~2000명) 끝보다 낮으면 -(순위표 인원) = "그 밖"
    var lo = 1, hi = 20, emptyFrom = 21;
    function step() {
      if (lo > hi) return Promise.resolve(lo >= emptyFrom || lo > 20 ? -((lo - 1) * 100) : (lo - 1) * 100 + 1);
      var mid = Math.floor((lo + hi) / 2);
      return lbPage(season, mid).then(function (a) {
        if (!a.length) { emptyFrom = Math.min(emptyFrom, mid); hi = mid - 1; return step(); }
        if (lp > a[0]) { if (mid === 1) return 1; hi = mid - 1; return step(); }
        if (lp < a[a.length - 1]) { lo = mid + 1; return step(); }
        return (mid - 1) * 100 + a.filter(function (v) { return v > lp; }).length + 1;
      });
    }
    return step().catch(function () { return null; });
  }
  // 롤체지지 갱신: 처음엔 {retry_after: ms}만 오고, 그만큼 기다렸다 다시 부르면 {done: true}. done까지 기다려야 새 LP·판이 보인다 (최대 ~15초)
  // 닉변한 계정은 by-name이 HTTP 200 {"error":{"status_code":404}}를 주므로 PUUID가 있으면 by-puuid로, 없으면 캐시 프로필에서 PUUID를 찾아 재시도한다
  function dakSync(riotId, reg, puuid) {
    var sh = reg === "pbe1" ? "pbe1" : "kr";
    var slug = dakKey(riotId, sh).replace("summoners/" + sh + "/", "");
    var pu = puuid || (sh === "kr" ? dakPuuidOf(riotId) : "");
    function poll(path) {
      var tries = 0;
      function step() {
        return dakGet(path).then(function (r) {
          if (r && r.retry_after && ++tries < 12) return new Promise(function (res) { setTimeout(res, Math.min(3000, Math.max(500, r.retry_after))); }).then(step);
          return r;
        });
      }
      return step();
    }
    var byName = "rpc/summoner-sync/by-name/" + sh + "/" + slug + "?web=1";
    if (pu) {
      return poll("rpc/summoner-sync/by-puuid/" + sh + "/" + encodeURIComponent(pu) + "?web=1")
        .then(function (r) { return r && r.error ? poll(byName) : r; })
        .catch(function () { return poll(byName).catch(function () {}); });
    }
    return poll(byName).then(function (r) {
      if (r && r.error && sh === "kr") {
        return dakGet("summoners/" + sh + "/" + slug + "/profile?season=" + dakSeason()).then(function (pf) {
          var p2 = pf && pf.summoner && pf.summoner.puuid;
          if (!p2) return r;
          dakPuuidSet(riotId, p2);  // 동기화 직후 구 닉네임이 404로 바뀌므로 미리 PUUID를 저장해 둔다
          return poll("rpc/summoner-sync/by-puuid/" + sh + "/" + encodeURIComponent(p2) + "?web=1");
        }).catch(function () { return r; });
      }
      return r;
    }).catch(function () {});
  }

  // 다른 탭에서 전적 열기: 기록 하나로 (뒤로가기 한 번이면 보던 탭·위치로)
  function openProfile(id, reg) {
    var targetReg = reg || "kr";
    if (current === "rank") { rkProfile(id, null, targetReg); window.scrollTo(0, 0); return; }
    var prev = current, y = window.scrollY, wasBoard = !document.getElementById("rk-board").hidden, prevId = rkCur, prevSea = RK_SEASON, prevReg = rkCurReg || rkReg;
    navPush("tab", function () {
      applyTab(prev, false, y);
      if (wasBoard) rkView("board"); else if (prevId) rkProfile(prevId, prevSea, prevReg); else rkSetReg(prevReg, false);
    });
    showTab("rank", false);
    navQuiet = true; try { rkProfile(id, null, targetReg); } finally { navQuiet = false; }
    window.scrollTo(0, 0);
  }
  var rkCur = null, rkCurReg = "kr", RK_RETRY = {}, RK_AUTOSYNC = {};
  function rkProfile(riotId, season, reg, opt) {
    var targetReg = reg || rkReg || "kr", isPbe = targetReg === "pbe1";
    var sea = !isPbe && season && season !== dakSeason() ? season : null;  // 지난 시즌 기록 보기 (롤체지지 season=set15 등)
    if (riotId !== rkCur || sea !== RK_SEASON || targetReg !== rkCurReg) {  // 뒤로가기: 앞에 보던 전적(로비에서 넘어온 경우·이번 시즌) 또는 검색 첫 화면으로
      var prev = rkCur, prevSea = RK_SEASON, prevReg = rkCurReg, wasBoard = !document.getElementById("rk-board").hidden, py = window.scrollY;
      navPush("prof", function () {
        if (wasBoard) { rkView("board"); window.scrollTo(0, py); return; }  // 한국 랭킹에서 눌렀으면 랭킹 목록 그 위치로
        if (prev) rkProfile(prev, prevSea, prevReg);
        else { rkCur = null; RK_SEASON = null; rkSetReg(prevReg || "kr", false); document.getElementById("rk-prof").innerHTML = ""; document.getElementById("rk-q").value = ""; rkFavs(); }
        window.scrollTo(0, prev ? 0 : py);
      });
    }
    if (!isPbe && (sea || LIVE_SET_ID !== SET_ID) && !OLD) { RK_SEASON = sea; rkCur = riotId; rkCurReg = targetReg; rkSetReg(targetReg, false); document.getElementById("rk-prof").innerHTML = ""; document.getElementById("rk-prof").appendChild(el("p", "sub", "불러오는 중")); loadOld().then(function () { if (rkCur === riotId && RK_SEASON === sea && rkCurReg === targetReg) rkProfile(riotId, sea, targetReg, opt); }); return; }
    RK_SEASON = sea;
    rkCur = riotId;
    rkCurReg = targetReg;
    rkSetReg(targetReg, false);
    rkView("search");
    var out = document.getElementById("rk-prof"); out.innerHTML = "";
    document.getElementById("rk-q").value = riotId; document.getElementById("rk-sug").innerHTML = "";
    if (!LIVE) { out.appendChild(el("p", "sub", "전적 검색은 앱이나 PC 웹에서 볼 수 있어요")); return; }
    out.appendChild(el("p", "sub", (isPbe ? "[PBE] " : "") + riotId + " 불러오는 중"));
    var parts = riotId.split("#");
    if (!isPbe && !rkCut) getMT("public/promotion_thresholds/latest").then(function (d) { rkCut = d.filter(function (c) { return c.region.toLowerCase() === "kr"; })[0] || null; }).catch(function () {});
    dakProfile(riotId, { history: !isPbe, season: sea, reg: targetReg, puuid: opt && opt.puuid }).then(function (d) {
      if (rkCur !== riotId || RK_SEASON !== sea || rkCurReg !== targetReg) return;
      // 지난 세트 판이 섞여 있으면 그 세트 이름·시너지 사전(oldsets.json)을 먼저 받는다
      // (2026-12-02: 본섭과 공략 세트가 같아지자 선로딩이 꺼져 18시즌 판의 시너지가 비어 나왔다)
      if (!OLD && (d.matches || []).some(function (m) { return m.summary && !isGuideSet(detectMatchSet(m)); })) { loadOld().then(function () { if (rkCur === riotId && RK_SEASON === sea && rkCurReg === targetReg) rkProfile(riotId, sea, targetReg, opt); }); return; }
      var me = (d.summoner || {}).puuid;
      if (!isPbe && d._viaPuuid && d.summoner && d.summoner.riot_id && d.summoner.riot_id.toLowerCase() !== riotId.toLowerCase()) {
        var oldId = riotId;
        riotId = d.summoner.riot_id;
        rkCur = riotId;
        parts = riotId.split("#");
        document.getElementById("rk-q").value = riotId;
        try {
          var st = stars(), si = st.findIndex(function (x) { return x.toLowerCase() === oldId.toLowerCase(); });
          if (si >= 0) { st[si] = riotId; localStorage.setItem(RK_STAR, JSON.stringify(st.filter(function (x, i, a) { return a.findIndex(function (y) { return y.toLowerCase() === x.toLowerCase(); }) === i; }))); }
        } catch (e) {}
        setFavs(favs().filter(function (x) { return x.toLowerCase() !== oldId.toLowerCase(); }));
        if (typeof frMigrateId === "function") frMigrateId(oldId, riotId, me);
        toast(oldId.split("#")[0] + "님의 새 닉네임 " + riotId + "으로 불러왔어요");
      }
      out.innerHTML = "";
      if (sea) {  // 지난 시즌 보는 중: 맨 위 띠
        var sb = el("div", "rk-sea"); sb.appendChild(el("b", null, "S" + sea.replace("set", "") + " 기록"));
        var back = el("button", "tb-clear", "이번 시즌으로"); back.type = "button"; back.addEventListener("click", function () { rkProfile(riotId, null, targetReg); window.scrollTo(0, 0); });
        sb.appendChild(back); out.appendChild(sb);
      }
      if (isPbe) { var pf = pbeFavs().filter(function (x) { return x !== riotId; }); pf.unshift(riotId); setPbeFavs(pf); }
      else { var f = favs().filter(function (x) { return x !== riotId; }); f.unshift(riotId); setFavs(f); }
      var rk = d.ranked || {}, sr = d.server_rank;

      // 머리: 소환사 · 랭크 문장 · 시즌 성적 (롤체지지처럼)
      var card = el("div", "fcard rk-card");
      var top = el("div", "rk-top");
      var av = el("div", "rk-av");
      if (d.summoner && (d.summoner.profile_icon_url || d.summoner.profile_icon_id != null)) {
        var ai = el("img"); ai.alt = ""; ai.src = d.summoner.profile_icon_url || "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/profile-icons/" + d.summoner.profile_icon_id + ".jpg";
        ai.onerror = function () { ai.remove(); }; av.appendChild(ai);
      }
      if (d.summoner && d.summoner.summoner_level) av.appendChild(el("span", null, d.summoner.summoner_level));
      top.appendChild(av);
      var who = el("div", "rk-who");
      var h3 = el("h3", null, parts[0]); h3.appendChild(el("small", null, "#" + (parts[1] || ""))); if (!isPbe) h3.appendChild(starBtn(riotId)); who.appendChild(h3);
      if (d.summoner && d.summoner.last_refreshed) who.appendChild(liveText(el("p", "rk-upd"), function () { return ago(d.summoner.last_refreshed * 1000) + " 업데이트"; }));
      top.appendChild(who);
      var rf = el("button", "rk-rf", "전적 갱신"); rf.type = "button";
      rf.addEventListener("click", function () {
        rf.disabled = true; rf.textContent = "갱신 중";
        if (!isPbe) getMT("public/profile/refresh_by_riotid/KR/" + encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]) + "?source=full_profile&tier=1").catch(function () {});  // 지난 시즌 기록용
        dakSync(riotId, targetReg, me).then(function () { rkProfile(riotId, RK_SEASON, targetReg, { puuid: me }); });
      });
      top.appendChild(rf); card.appendChild(top);
      // 리그 판수보다 판 목록이 2판 이상 적으면 롤체지지 판 동기화가 밀린 상태 → PUUID로 한 번 자동 동기화
      if (!sea && !isPbe && me && d.ranked_plays && (d.ranked_plays - d._total >= 2 || (d._total === 0 && d.ranked_plays > 0)) && !RK_AUTOSYNC[me]) {
        RK_AUTOSYNC[me] = 1;
        rf.disabled = true; rf.textContent = "갱신 중";
        dakSync(riotId, targetReg, me).then(function () {
          if (rkCur === riotId && RK_SEASON === sea && rkCurReg === targetReg) rkProfile(riotId, sea, targetReg, { puuid: me });
        });
      }

      var tp = isPbe ? null : tierParts(rk.rating_text);
      var rb = el("div", "rk-rank"); if (tp) rb.style.setProperty("--tc", TIER_COLOR[tp[0]]);
      rb.appendChild(tierImg(tp && tp[0], "rk-bigemb"));
      var rt = el("div", "rk-rt");
      var seaNo = isPbe ? String(guideSetNum()) : (RK_SEASON ? RK_SEASON.replace("set", "") : LIVE_SET_ID.replace("TFTSet", "").replace("_2", ".5"));
      var sl = el("div", "rk-sl"); sl.appendChild(el("span", "rk-sb" + (RK_SEASON ? " old" : ""), isPbe ? "PBE · S" + seaNo : "S" + seaNo));
      sl.appendChild(el("small", null, isPbe ? seaNo + "시즌 PBE 테스트 서버 · 일반 게임" : (RK_SEASON ? "지난 시즌 랭크 게임" : (LIVE_SET_ID !== SET_ID ? "본섭 " + seaNo + "시즌 랭크 게임 · 12/2 19시즌 전환" : "이번 시즌 랭크 게임")))); rt.appendChild(sl);
      var tn = el("div", "rk-tn");
      var apexT = tp && /MASTER|CHALLENGER/.test(tp[0]);
      tn.appendChild(el("b", null, isPbe ? "PBE 테스트 서버" : (tp ? TIER_KO[tp[0]] + (tp[1] && !apexT ? " " + ROMAN[tp[1]] : "") : "언랭")));
      if (tp) tn.appendChild(el("span", null, tp[2] + " LP"));
      rt.appendChild(tn);
      if (!isPbe && sr && sr.rank) rt.appendChild(el("p", null, "한국 " + sr.rank.toLocaleString() + "위 · 상위 " + Math.max(0.01, sr.rank / sr.total * 100).toFixed(sr.rank / sr.total < 0.01 ? 2 : 1) + "%"));
      if (!isPbe && rk.peak_rating && rk.peak_rating !== rk.rating_text) rt.appendChild(el("p", "rk-peak", "시즌 최고 " + tierText(rk.peak_rating, true)));
      rb.appendChild(rt); card.appendChild(rb);

      var ss = (d.ranked_season_stats || {})["1100"];
      if (isPbe && !(ss && ss.total) && (d.matches || []).length) {
        var ppl = [0, 0, 0, 0, 0, 0, 0, 0], ptot = 0;
        d.matches.forEach(function (m) { if (m.placement >= 1 && m.placement <= 8) { ppl[m.placement - 1]++; ptot++; } });
        if (ptot) ss = { total: ptot, placements: ppl };
      }
      if ((ss && ss.total) || (!isPbe && d.ranked_league && d.ranked_league.plays > 0)) {
        var gr = el("div", "rk-grid");
        var R = isPbe ? {} : (d._pct || {}), pct = function (k) { var r = R[k]; return r && r.percent != null ? "상위 " + (r.percent < 1 ? r.percent.toFixed(2) : r.percent < 10 ? r.percent.toFixed(1) : Math.round(r.percent)) + "%" : ""; };
        var statRows;
        if (ss && ss.total) {
          var pl = ss.placements, tot = ss.total, t4 = pl.slice(0, 4).reduce(function (a, b) { return a + b; }, 0);
          var avg = pl.reduce(function (a, n, i) { return a + n * (i + 1); }, 0) / tot;
          statRows = [[isPbe && d._total > tot ? "최근 판수" : "판수", tot, pct("plays")], ["평균 등수", avg.toFixed(2), ""], ["1등", pl[0], pct("wins")], ["승률", (pl[0] / tot * 100).toFixed(1) + "%", pct("winrate")], ["순방", t4, pct("tops")], ["순방률", (t4 / tot * 100).toFixed(1) + "%", pct("toprate")]];
        } else {
          var rl0 = d.ranked_league;
          statRows = [["판수", rl0.plays, pct("plays")], ["평균 등수", rl0.avg > 0 ? rl0.avg.toFixed(2) : "-", ""], ["1등", rl0.wins, pct("wins")], ["승률", (rl0.wins / rl0.plays * 100).toFixed(1) + "%", pct("winrate")], ["순방", rl0.tops, pct("tops")], ["순방률", (rl0.tops / rl0.plays * 100).toFixed(1) + "%", pct("toprate")]];
        }
        statRows.forEach(function (x) {
          var c = el("div"); c.appendChild(el("span", null, x[0])); c.appendChild(el("b", null, x[1]));
          if (x[2]) c.appendChild(el("small", "rk-pct", x[2]));
          gr.appendChild(c);
        });
        card.appendChild(gr);
      }
      // 지난 시즌: 칸은 최종 티어, 누르면 시즌별 최종·최고 티어와 판수 표
      var hist = isPbe ? {} : (d.rating_history || {}), past = Object.keys(hist).filter(function (k) { return k !== LIVE_SET_ID && hist[k]["1100"] && (hist[k]["1100"].num_games || hist[k]["1100"].nolp); })
        .sort(function (a, b) { return setNo(b) - setNo(a); });
      function tname(text) { var p = tierParts(text); return p ? TIER_KO[p[0]] + (p[1] && !/MASTER|CHALLENGER/.test(p[0]) ? " " + p[1] : "") : (text || "-"); }
      function tcol(text) { var p = tierParts(text); return p ? "color-mix(in srgb, " + TIER_COLOR[p[0]] + " 70%, var(--ink))" : ""; }
      var nolp = false;
      function tcell(text, place, approx, extra) {  // place: 최종 한국 순위, approx: 최고 LP를 최종 순위표에 넣은 순위(밖이면 음수), extra: 아랫줄 (상위 %·날짜)
        var c = el("div", "rh-t"), p = tierParts(text); c.appendChild(tierImg(p && p[0]));
        var t = el("div"); var b = el("b", null, tname(text)); b.style.color = tcol(text); t.appendChild(b);
        if (p && !nolp) t.appendChild(el("small", null, p[2] + "LP" + (place ? " · " + place.toLocaleString() + "위" : approx > 0 ? " · ≈" + approx.toLocaleString() + "위" : "")));
        if (extra) t.appendChild(el("small", "rh-x", extra));
        c.appendChild(t); return c;
      }
      if (past.length) {
        var ps = el("div", "rk-past"), tbl = el("div", "rk-hist"), sel = null; tbl.hidden = true;
        function chips() { ps.innerHTML = "";
          // 이번 시즌 칩을 맨 앞에: 지금 보는 게 이번 시즌이면 강조, 지난 시즌을 보는 중이면 눌러서 돌아가기
          var cur = el("button", "rk-ps now" + (RK_SEASON ? "" : " on")); cur.type = "button";
          cur.appendChild(el("small", null, "S" + LIVE_SET_ID.replace("TFTSet", "").replace("_2", ".5")));
          if (!RK_SEASON) { var cp = tierParts(rk.rating_text); cur.appendChild(tierImg(cp && cp[0])); var cb = el("b", null, tname(rk.rating_text)); cb.style.color = tcol(rk.rating_text); cur.appendChild(cb); }
          else cur.appendChild(el("b", null, "이번 시즌"));
          cur.addEventListener("click", function () { if (RK_SEASON) { rkProfile(riotId, null); window.scrollTo(0, 0); } });
          ps.appendChild(cur);
          past.forEach(function (k) {
          var r = seasonRow(k), p = tierParts(r.rating_text), pk = tierParts(r.peak_rating), c = el("button", "rk-ps"); c.type = "button";
          c.appendChild(el("small", null, "S" + setNo(k))); c.appendChild(tierImg(p && p[0]));
          var b = el("b", null, tname(r.rating_text)); b.style.color = tcol(r.rating_text); c.appendChild(b);
          if (pk && p && pk[0] !== p[0]) { c.appendChild(el("i", null, "↑")); c.appendChild(tierImg(pk[0], "temb pk")); }  // 최고가 더 높았던 시즌
          c.addEventListener("click", function () { sel = sel === k ? null : k; drawHist(); });
          ps.appendChild(c);
        }); }
        chips();
        var sRank = null;  // 시즌별 최종 순위·LP·판수 (롤체지지, 표를 처음 열 때 받는다)
        // 최종은 롤체지지 기록을 먼저 (MetaTFT는 판이 빠지면 최종 티어가 틀린다), 최고는 둘 중 높은 쪽
        var sPeak = {}, sDist = {};  // 시즌별 최고점(롤체지지 판별 LP 기록: 점수·날짜), 시즌 끝 티어 분포
        function seasonRow(k) {
          var r = hist[k]["1100"], L = sRank && sRank[k], P = sPeak && sPeak[k];  // 칩을 처음 그릴 때는 아직 없음
          var fin = L ? L.tier + " " + (L.rank || "I") + " " + L.leaguePoints + " LP" : r.rating_text;
          var fv = L ? dakNum(L.tier, L.rank, L.leaguePoints) : null, pp = tierParts(r.peak_rating);
          var pv = pp && !r.nolp ? dakNum(pp[0], ROMAN[pp[1]] || "I", pp[2]) : null;
          var peak = pv != null && (fv == null || pv > fv) ? r.peak_rating : fin, peakV = Math.max(pv || 0, fv || 0), peakAt = null;
          if (P && P.v != null && P.v >= peakV) { peak = P.text; peakAt = P.t; }
          if (!L && !P) return r;
          return { rating_text: fin, peak_rating: peak, num_games: L ? L.plays : r.num_games, peakAt: peakAt, finPct: L && L.rating && L.rating.tier ? L.rating.tier.percent : null, nolp: r.nolp && !L };
        }
        function cacheGet(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } }
        function cacheSet(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }
        function loadPeakLogs(k) {  // 지난 시즌 기록은 안 바뀌니 기기에 저장
          var season = "set" + setNo(k), ck = "tft-guide-peak-" + riotId + "-" + season, c = cacheGet(ck);
          if (c) { sPeak[k] = c; return Promise.resolve(); }
          var acc = [];
          function page(p) {
            return dakGet(dakKey(riotId) + "/league-logs?queueId=1100&season=" + season + "&page=" + p + "&size=200&sort=desc").then(function (r) {
              acc = acc.concat(r.summonerLeagueLogs || []);
              if (r.meta && r.meta.totalCount > acc.length && p < 6 && (r.summonerLeagueLogs || []).length) return page(p + 1);
            });
          }
          return page(1).then(function () {
            var best = {};
            acc.forEach(function (x) { var v = dakNum(x[1], x[2], x[3]); if (v != null && (best.v == null || v > best.v)) best = { v: v, t: x[0], text: x[1] + " " + (x[2] || "I") + " " + x[3] + " LP" }; });
            sPeak[k] = best; cacheSet(ck, best);
          }).catch(function () {});
        }
        function loadDist(k) {
          var season = "set" + setNo(k), ck = "tft-guide-dist-" + season, c = cacheGet(ck);
          if (c) { sDist[k] = c; return Promise.resolve(); }
          return dakGet("leaderboards/tier-distributions/kr?season=" + season + "&queueId=1100").then(function (r) { if (r.tierDistributions && r.tierDistributions.length) { sDist[k] = r.tierDistributions; cacheSet(ck, r.tierDistributions); } }).catch(function () {});
        }
        function topPct(k, text, at) {  // 위 단계들 비율 + 그 단계 안에서 LP만큼 (예전엔 단계 전체를 넣어 93LP도 0LP와 같은 맨 아래로 잡혔다). 그날 분포를 저장해 뒀으면(시즌 18부터) 그걸로
          var d = sDist && sDist[k], p = tierParts(text), hd = DISTH && DISTH["set" + setNo(k)];
          if (hd && at) { var day = new Date(at).toISOString().slice(0, 10), best = null; Object.keys(hd).forEach(function (x) { if (x <= day && (!best || x > best)) best = x; }); if (best) d = hd[best]; }
          if (!d || !p) return null;
          var key = /MASTER|CHALLENGER/.test(p[0]) ? p[0] : p[0] + " " + ROMAN[p[1]], cum = 0;
          var lp = /MASTER|CHALLENGER/.test(p[0]) ? null : Math.max(0, Math.min(99, +p[2] || 0));
          for (var i = 0; i < d.length; i++) {
            if (d[i][0] === key) return (cum + d[i][1] * (lp == null ? 1 : 1 - lp / 100)) * 100;
            cum += d[i][1];
          }
          return null;
        }
        function pctText(x) { return "상위 " + (x < 1 ? x.toFixed(2) : x.toFixed(1)) + "%"; }
        function loadRanks() {
          sRank = {};
          Promise.all(past.map(function (k) {
            return dakGet(dakKey(riotId) + "/profile?season=set" + setNo(k)).then(function (r) {
              var L = (r.summonerLeagues || []).filter(function (x) { return x.queueId === 1100; })[0]; if (L) sRank[k] = L;
            }).catch(function () {});
          }).concat(past.map(loadPeakLogs), past.map(loadDist))).then(function () { chips(); drawHist(); loadPeaks(); });
        }
        var peakPos = {};
        function loadPeaks() {
          past.forEach(function (k) {
            var r = seasonRow(k), p = tierParts(r.peak_rating);
            if (!p || r.nolp || !/MASTER|CHALLENGER/.test(p[0])) return;
            ladderPos("set" + setNo(k), p[2]).then(function (pos) { if (pos) { peakPos[k] = pos; drawHist(); } });
          });
        }
        function drawHist() {
          ps.querySelectorAll(".rk-ps:not(.now)").forEach(function (c, i) { c.classList.toggle("on", past[i] === sel); });
          tbl.hidden = !sel; tbl.innerHTML = ""; if (!sel) return;
          if (!sRank && LIVE) loadRanks();
          var hd = el("div", "rh-row rh-hd"); ["시즌", "최종", "최고", "판"].forEach(function (x) { hd.appendChild(el("span", null, x)); }); tbl.appendChild(hd);
          past.forEach(function (k) {
            var r = hist[k]["1100"], row = el("div", "rh-row" + (k === sel ? " on" : "")), L = sRank && sRank[k];
            r = seasonRow(k);
            nolp = !!r.nolp;
            var place = L && L.rating && L.rating.tier && /MASTER|CHALLENGER/.test(L.tier) ? L.rating.tier.rank : null;
            var sn = el("div", "rh-s"); sn.appendChild(el("b", null, "S" + setNo(k))); var nm = SET_NAME[Math.floor(setNo(k))];
            if (nm && setNo(k) % 1 === 0) sn.appendChild(el("small", null, nm)); row.appendChild(sn);
            var fx = !place && r.finPct != null ? pctText(r.finPct) : "";
            var pk = peakPos[k], pp2 = topPct(k, r.peak_rating, r.peakAt), px = [];
            // 최고가 최종보다 높은데 %가 더 나쁘게 나오지 않게 (최종은 롤체지지 실제 순위 %, 최고는 분포로 계산이라 기준이 다르다)
            var fp = tierParts(r.rating_text), hp = tierParts(r.peak_rating);
            if (pp2 != null && r.finPct != null && fp && hp && dakNum(hp[0], ROMAN[hp[1]] || "I", hp[2]) >= dakNum(fp[0], ROMAN[fp[1]] || "I", fp[2])) pp2 = Math.min(pp2, r.finPct);
            if (!(pk > 0) && pp2 != null) px.push(pctText(pp2));
            if (r.peakAt) { var dt = new Date(r.peakAt); px.push(dt.getFullYear() % 100 + "." + (dt.getMonth() + 1) + "." + dt.getDate()); }
            row.appendChild(tcell(r.rating_text, place, null, fx)); row.appendChild(tcell(r.peak_rating, null, pk, px.join(" · ")));
            row.appendChild(el("div", "rh-n", r.num_games || "-"));
            // 누르면 그 시즌 그래프와 전적
            var season = "set" + setNo(k);
            row.classList.add("go"); if (RK_SEASON === season) row.classList.add("cur");
            row.setAttribute("role", "button"); row.setAttribute("aria-label", "S" + setNo(k) + " 기록 보기");
            row.addEventListener("click", function () { rkProfile(riotId, season); window.scrollTo(0, 0); });
            tbl.appendChild(row);
            var other = [["1160", "더블업"], ["1130", "초고속"]].filter(function (q) { return hist[k][q[0]] && hist[k][q[0]].num_games; });
            if (other.length) tbl.appendChild(el("div", "rh-o", other.map(function (q) { var x = hist[k][q[0]]; return q[1] + " " + (q[0] === "1130" ? x.rating_text.replace(/^(\w+) (\d+)$/, "$2점") : tierText(x.rating_text, true)) + " · " + x.num_games + "판"; }).join("  ·  ")));
          });
          tbl.appendChild(el("p", "rh-note", "시즌을 누르면 그 시즌 LP 그래프와 전적을 볼 수 있어요"));
          if (sRank) tbl.appendChild(el("p", "rh-note", "≈순위는 최고 LP를 그 시즌 마지막 순위표에 넣었을 때의 순위예요. 상위 %는 시즌 끝 티어 분포로 계산해요"));
        }
        card.appendChild(ps); card.appendChild(tbl);
      }
      out.appendChild(card);
      if (!isPbe) try { var ft = JSON.parse(localStorage.getItem(RK_FAVT) || "{}") || {}; ft[riotId] = rk.rating_text || ""; localStorage.setItem(RK_FAVT, JSON.stringify(ft)); } catch (e) {}

      // 범위 고르기: 최근 10 / 20 / 50 / 시즌, 랭크 / 전체
      var all = (d.matches || []).filter(function (m) { return m.summary; }).sort(function (a, b) { return b.match_timestamp - a.match_timestamp; });
      var lp = isPbe ? {} : lpOf(d); lp._cut = isPbe ? { c: [], g: [] } : cutSeries();
      if (sea || isPbe) delete lp._pending;  // 끝난 시즌·PBE엔 '방금 끝난 랭크 게임'이 없다
      // 판 기록이 아직 안 왔으면 1분마다 롤체지지 갱신 후 다시 (최대 8번)
      if (lp._pending && !sea && !isPbe) {
        RK_RETRY[riotId] = (RK_RETRY[riotId] || 0) + 1;
        if (RK_RETRY[riotId] <= 8) setTimeout(function () { if (rkCur === riotId && rkCurReg === "kr" && current === "rank") dakSync(riotId, "kr", me).then(function () { if (rkCur === riotId && rkCurReg === "kr") rkProfile(riotId, null, "kr", { puuid: me }); }); }, 60000);
      } else delete RK_RETRY[riotId];
      var pref = {}; try { pref = JSON.parse(localStorage.getItem(RK_RANGE) || "{}") || {}; } catch (e) {}
      var range = pref.n != null ? pref.n : 50, queue = isPbe ? "all" : (pref.q || "1100");
      var bar = el("div", "rk-range");
      var c1 = el("div", "mt-chips"), c2 = el("div", "mt-chips");
      [[10, "10판"], [20, "20판"], [50, "50판"], [0, "시즌 전체"]].forEach(function (x) {
        var b = el("button", x[0] === range ? "on" : null, x[1]); b.type = "button";
        b.addEventListener("click", function () { range = x[0]; c1.querySelectorAll("button").forEach(function (y) { y.classList.toggle("on", y === b); }); draw(); });
        c1.appendChild(b);
      });
      if (!isPbe) {
        [["1100", "랭크"], ["all", "전체"]].forEach(function (x) {
          var b = el("button", x[0] === queue ? "on" : null, x[1]); b.type = "button";
          b.addEventListener("click", function () { queue = x[0]; c2.querySelectorAll("button").forEach(function (y) { y.classList.toggle("on", y === b); }); draw(); });
          c2.appendChild(b);
        });
      }
      bar.appendChild(c1); if (!isPbe) bar.appendChild(c2); out.appendChild(bar);
      var body = el("div", "rk-body"); out.appendChild(body);

      var keepShown = 10;  // 다시 그릴 때 이만큼 펼쳐 둔다 ('10판 더 받기' 뒤)
      function draw() {
        if (!isPbe) try { localStorage.setItem(RK_RANGE, JSON.stringify({ n: range, q: queue })); } catch (e) {}
        body.innerHTML = "";
        var want = range ? range * (queue === "1100" ? 1.3 : 1) : 1e4;  // 시즌 전체면 다
        if (d._canMore && d._canMore(want) && !d._busy) {  // 고른 범위만큼 아직 안 받았으면 더 받고 다시 그림
          d._busy = true; body.appendChild(el("p", "sub", "불러오는 중"));
          d._more(want).then(function () { all = d.matches.filter(function (m) { return m.summary; }).sort(function (a, b) { return b.match_timestamp - a.match_timestamp; }); lp = isPbe ? {} : lpOf(d); if (sea || isPbe) delete lp._pending; lp._cut = isPbe ? { c: [], g: [] } : cutSeries(); d._busy = false; draw(); });
          return;
        }
        var list = all.filter(function (m) { return queue === "all" || String(m.queue_id) === queue; });
        if (range) list = list.slice(0, range);
        if (!list.length) { body.appendChild(el("p", "sub", isPbe ? "이번 PBE 시즌 판이 없어요. 전적 갱신을 눌러 보세요" : (queue === "1100" ? "이번 시즌 랭크 판이 없어요" : "판이 없어요"))); return; }
        var n = list.length, plc = [0, 0, 0, 0, 0, 0, 0, 0];
        list.forEach(function (m) { plc[m.placement - 1]++; });
        var avg = list.reduce(function (a, m) { return a + m.placement; }, 0) / n;
        var sum = 0, has = false;
        list.forEach(function (m) { var x = lp[m.riot_match_id]; if (x && x.diff != null) { sum += x.diff; has = true; } });

        var c = el("div", "fcard rk-sum");
        var h = el("h4", null, (range && all.length > n ? "최근 " : "") + n + "판" + (isPbe ? " · PBE" : (queue === "1100" ? " · 랭크" : "")));
        c.appendChild(h);
        if (n > 20) {  // 등수 줄은 최근 20판만, 나머지는 펼치기 (그래프·통계는 고른 범위 전체)
          var ps30 = plStr(list.slice(0, 20)), more30 = el("button", "pl-more", "+" + (n - 20) + "판 더 보기"); more30.type = "button";
          more30.addEventListener("click", function () { var all2 = plStr(list); all2.classList.add("sm"); ps30.replaceWith(all2); more30.remove(); });
          c.appendChild(ps30); c.appendChild(more30);
        } else c.appendChild(plStr(list));
        c.appendChild(kvBox([["평균 등수", avg.toFixed(2), avg <= 4 ? "good" : avg >= 5 ? "bad" : ""], ["순방", Math.round((plc[0] + plc[1] + plc[2] + plc[3]) / n * 100) + "%"], ["승률", Math.round(plc[0] / n * 100) + "%"],
          has ? ["LP", (sum >= 0 ? "+" : "") + sum, sum >= 0 ? "good" : "bad"] : ["판", n]]));
        if (!isPbe) {
          var ranked = list.filter(function (m) { return String(m.queue_id) === "1100"; }).slice().reverse();
          var chart = lpChart(ranked, lp);
          var s1 = sec("LP 그래프", chart ? "점을 누르면 게임별 LP" : "");
          if (chart) s1.appendChild(chart);
          else {
            // 롤체지지는 누군가 전적을 갱신할 때만 LP를 남긴다. 지난 시즌은 이제 갱신할 수 없어서 남은 기록 수를 같이 알려준다
            var nlog = (d._logs || []).length, t0 = ranked.length ? ranked[0].match_timestamp : 0;
            var inRange = (d._logs || []).filter(function (x) { return x[0] >= t0 - 36e5; }).length;
            s1.appendChild(el("p", "sub", nlog < 2 ? "롤체지지에 남은 " + (RK_SEASON ? "이 시즌 " : "") + "LP 기록이 " + nlog + "개뿐이라 그래프를 그릴 수 없어요. 롤체지지는 전적을 갱신할 때만 LP를 기록해요" + (RK_SEASON ? "" : ". 전적 갱신 후 다시 확인해 주세요")
              : inRange < 2 ? "이 기간에 남은 LP 기록이 " + inRange + "개뿐이에요. 시즌 전체를 누르면 LP 기록이 있는 판까지 볼 수 있어요"
              : "LP 기록과 판을 맞추지 못했어요. 전적 갱신 후 다시 확인해 주세요"));
          }
          c.appendChild(s1);
        }
        var s2 = sec("등수 분포"); s2.appendChild(placeBars(plc)); c.appendChild(s2);

        // 많이 한 덱 · 캐리 + 심층 리포트 (로비 보정 덱파워 대비 실제 등수 진단 + 모스트 챔피언·아이템·시너지 + 판별 검색 메타)
        var dk = {}, ca = {}, uStat = {}, iStat = {}, tStat = {};
        var pwN = 0, pwAct = 0, pwPred = 0, pwSum = 0;
        var lobN = 0, lobAct = 0, lobRelPred = 0, lobMyPw = 0, lobAvgPw = 0, lobBot4 = 0, lobStd = 0, lobSet = null, lobRealSum = 0, lobRealN = 0;
        var hbBotGoldN = 0, hbBotRich = 0, hbT4Lv = 0, hbT4N = 0, hbB4Lv = 0, hbB4N = 0, hbUtilN = 0, hbNoWound = 0, hbNoPen = 0;
        var matchMeta = [];
        list.forEach(function (m) {
          var mSet = detectMatchSet(m), old = !isGuideSet(mSet), board = mtBoard(m.summary.units, mSet), r = deckOfBoard(board, m.summary.traits, old, mSet);
          var syn = synOfMatch(m.summary.traits, board, mSet);
          var mLobSt = matchLobbyStep(m);
          if (mLobSt != null) { lobRealSum += mLobSt; lobRealN++; }
          if (m.summary && m.summary.level) {
            if (m.placement <= 4) { hbT4Lv += m.summary.level; hbT4N++; }
            else { hbB4Lv += m.summary.level; hbB4N++; }
          }
          if (m.placement >= 5 && m.summary && m.summary.gold_left != null) {
            hbBotGoldN++;
            if (m.summary.gold_left >= 20) hbBotRich++;
          }
          if (!old && board.length >= 4 && typeof deckUtilInfo === "function") {
            var ui = deckUtilInfo(board);
            hbUtilN++;
            if (!ui.wound.i.length && !ui.wound.u.length) hbNoWound++;
            if ((ui.needShred && !ui.shred.i.length && !ui.shred.u.length) || (ui.needSunder && !ui.sunder.i.length)) hbNoPen++;
          }
          var carry = board.filter(function (b) { return b.i.length >= 2; }).sort(function (a, b) { return b.i.length - a.i.length || b.cost - a.cost; })[0];
          var a = dk[r.name] = dk[r.name] || { n: 0, p: 0, t4: 0, d: r.d, u: r.d ? (mainOf(r.d) || {}).u : carry && carry.u, c: carry && carry.cost, ic: carry && carry.icon, old: old, set: mSet }; a.n++; a.p += m.placement; if (m.placement <= 4) a.t4++;
          var seenC = {}, seenU = {}, seenI = {}, seenT = {};
          var uNames = [], iNames = [], tNames = [];
          board.forEach(function (u) {
            uNames.push(u.u);
            if (!seenU[u.u]) {
              seenU[u.u] = 1;
              var xu = uStat[u.u] = uStat[u.u] || { n: 0, p: 0, t4: 0, icon: u.icon, cost: u.cost, old: old, set: mSet };
              xu.n++; xu.p += m.placement; if (m.placement <= 4) xu.t4++;
            }
            if (u.i.length >= 2 && !seenC[u.u]) {
              seenC[u.u] = 1;
              var x = ca[u.u] = ca[u.u] || { n: 0, p: 0, icon: u.icon, cost: u.cost, old: old, set: mSet };
              x.n++; x.p += m.placement;
            }
            (u._ii || u.i.map(function (inm) { return { name: inm, icon: !old && IDX.items[inm] ? IDX.items[inm].icon : "" }; })).forEach(function (it) {
              if (!it || !it.name) return;
              iNames.push(it.name);
              if (PARTS.indexOf(it.name) >= 0 || seenI[it.name]) return;
              seenI[it.name] = 1;
              var xi = iStat[it.name] = iStat[it.name] || { n: 0, p: 0, t4: 0, icon: it.icon || (!old && IDX.items[it.name] ? IDX.items[it.name].icon : ""), old: old };
              xi.n++; xi.p += m.placement; if (m.placement <= 4) xi.t4++;
            });
          });
          syn.forEach(function (tr) {
            if (tr.style === "unique" || seenT[tr.t]) return;
            seenT[tr.t] = 1; tNames.push(tr.t);
            var xt = tStat[tr.t] = tStat[tr.t] || { n: 0, p: 0, t4: 0, icon: tr.ic || tr.icon || (!old && IDX.traits[tr.t] ? IDX.traits[tr.t] : ""), old: old };
            xt.n++; xt.p += m.placement; if (m.placement <= 4) xt.t4++;
          });
          var lbs = typeof lobbyPowerStats === "function" ? lobbyPowerStats(m, me, mSet) : null;
          if (lbs && lbs.me && lbs.relPred != null) {
            lobN++; lobAct += m.placement; lobRelPred += lbs.relPred; lobMyPw += lbs.me.power; lobAvgPw += lbs.avg; lobBot4 += lbs.bot4; lobStd += lbs.std; if (!lobSet) lobSet = mSet;
            pwN++; pwAct += m.placement; pwPred += lbs.me.pred; pwSum += lbs.me.power;
          } else {
            var bp = pwOtherSet(m.patch, mSet) ? null : boardPower(m.summary.units, m.summary.traits, m.summary.level, mSet);
            if (bp && bp.pred != null && bp.power != null) { pwN++; pwAct += m.placement; pwPred += bp.pred; pwSum += bp.power; }
          }
          matchMeta.push({ m: m, dk: r.name, u: uNames, i: iNames, t: tNames });
        });
        var dkk = Object.keys(dk).sort(function (a, b) { return dk[b].n - dk[a].n || dk[a].p / dk[a].n - dk[b].p / dk[b].n; }).slice(0, 6);
        if (dkk.length) {
          var s3 = sec("많이 한 덱", "비슷한 메타 덱으로 묶음"), dl = el("div", "rk-dks");
          dkk.forEach(function (k) {
            var a = dk[k], row = el(a.d ? "button" : "div", "rk-dk"); if (a.d) row.type = "button";
            var ic = a.u && (a.old ? ((a.ic || OLD_UI[a.u]) ? { icon: a.ic || OLD_UI[a.u], cost: a.c || 1 } : null) : IDX.units[a.u]);
            if (ic && ic.icon) { var im = img(ic.icon, a.u); im.dataset.c = ic.cost; if (a.old) im.dataset.oldset = String(a.set || liveSetNum()); row.appendChild(im); }
            row.appendChild(el("b", null, k));
            var av = a.p / a.n;
            var stx = el("span", "st"); stx.appendChild(document.createTextNode(a.n + "판 · 평균 "));
            stx.appendChild(el("i", av <= 4 ? "good" : av >= 5 ? "bad" : null, av.toFixed(1)));
            stx.appendChild(document.createTextNode(" · 순방 " + Math.round(a.t4 / a.n * 100) + "%")); row.appendChild(stx);
            if (a.d) row.addEventListener("click", function () { openDeck(a.d.id); });
            dl.appendChild(row);
          });
          s3.appendChild(dl); c.appendChild(s3);
        }
        var ck = Object.keys(ca).sort(function (a, b) { return ca[b].n - ca[a].n; }).slice(0, 6);
        if (ck.length) {
          var s4 = sec("많이 쓴 캐리", "템 2개 이상 · 평균 등수"); var pc2 = el("div", "pchips");
          ck.forEach(function (k) { var a = ca[k], ch = el("span", "c"); ch.appendChild(unitChip(k, a)); var av = a.p / a.n; ch.appendChild(el("b", av <= 4 ? "good" : av >= 5 ? "bad" : null, a.n + "판 " + av.toFixed(1))); pc2.appendChild(ch); });
          s4.appendChild(pc2); c.appendChild(s4);
        }
        body.appendChild(c);

        // 심층 리포트 카드: 로비 보정 덱파워 대비 실제 성적 진단 + 모스트 챔피언·아이템·시너지 통계 (누르면 아래 전적 필터)
        var gFilterQ = "", gFilterPl = "all", applyFilter = function () {};
        if (n >= 2) {
          var rep = el("div", "fcard rk-rep");
          rep.appendChild(el("h4", null, "전적 심층 리포트"));
          if (lobN >= 3) {
            // v3.15.0: 판별 실제 로비 8명 기준 Plackett-Luce 상대 예상 등수로 저티어·물로비 착시 제거
            var aAct = lobAct / lobN, aPred = lobRelPred / lobN, aPw = lobMyPw / lobN, aLob = lobAvgPw / lobN, aBot = lobBot4 / lobN;
            var lobDiff = aPw - aLob, luck = aPred - aAct;
            rep.appendChild(kvBox([
              ["내 덱파워", String(Math.round(aPw)), lobDiff >= 4 ? "good" : lobDiff <= -4 ? "bad" : ""],
              ["로비 예상", aPred.toFixed(2)],
              ["실제 등수", aAct.toFixed(2), aAct <= 4 ? "good" : aAct >= 5 ? "bad" : ""],
              ["운영 지수", (luck >= 0 ? "+" : "") + luck.toFixed(2), luck >= 0.2 ? "good" : luck <= -0.2 ? "bad" : ""]
            ]));
            var realTierTxt = lobRealN ? lobbyTierText(lobRealSum / lobRealN) : "";
            var lbar = el("div", "rk-lobbar");
            var lbItems = [
              "로비 덱파워 <b>" + Math.round(aLob) + "</b>",
              "로비 대비 <b class='" + (lobDiff >= 4 ? "good" : lobDiff <= -4 ? "bad" : "") + "'>" + (lobDiff >= 0 ? "+" : "") + Math.round(lobDiff) + "</b>",
              "바닥(하위 4명) <b>" + Math.round(aBot) + "</b>"
            ];
            if (realTierTxt) lbItems.push("실제 로비 평균 <b class='rk-ltier'>" + realTierTxt + "</b>");
            lbar.innerHTML = lbItems.map(function (x) { return "<span>" + x + "</span>"; }).join("");
            rep.appendChild(lbar);
            var bTxt = lobDiff >= 4 ? "로비 평균(" + Math.round(aLob) + ")보다 +" + Math.round(lobDiff) + " 센 보드를 만들었고"
              : lobDiff <= -4 ? "로비 평균(" + Math.round(aLob) + ")보다 보드 힘은 " + Math.round(lobDiff) + " 낮았지만"
              : "로비 평균(" + Math.round(aLob) + ")과 비슷한 보드로";
            var oTxt = luck >= 0.25 ? " 로비 예상보다 평균 +" + luck.toFixed(2) + "등 높게 마감했어요. 배치와 체력 관리가 탄탄해요."
              : luck <= -0.25 ? " 로비 예상보다 평균 " + Math.abs(luck).toFixed(2) + "등 낮게 마감했어요. 중반 체력 관리와 핵심 캐리 배치를 점검해 보세요."
              : " 로비 보드 힘에 맞는 등수로 마감했어요. (" + lobN + "판 로비 보정 기준)";
            rep.appendChild(el("p", "sub rk-diag", bTxt + oTxt));
          } else if (pwN >= 3) {
            var aAct2 = pwAct / pwN, aPred2 = pwPred / pwN, aPw2 = pwSum / pwN, luck2 = aPred2 - aAct2;
            rep.appendChild(kvBox([
              ["평균 덱파워", String(Math.round(aPw2)), aPw2 >= 105 ? "good" : aPw2 <= 95 ? "bad" : ""],
              ["예상 등수", aPred2.toFixed(2)],
              ["실제 등수", aAct2.toFixed(2), aAct2 <= 4 ? "good" : aAct2 >= 5 ? "bad" : ""],
              ["운영 지수", (luck2 >= 0 ? "+" : "") + luck2.toFixed(2), luck2 >= 0.2 ? "good" : luck2 <= -0.2 ? "bad" : ""]
            ]));
            var diag2 = luck2 >= 0.25 ? "전체 평균 대비 보드 힘보다 " + luck2.toFixed(2) + "등 높게 마감했어요. (" + pwN + "판 기준)"
              : luck2 <= -0.25 ? "전체 평균 대비 보드 힘보다 " + Math.abs(luck2).toFixed(2) + "등 낮게 마감했어요. (" + pwN + "판 기준)"
              : "보드 힘과 실제 성적이 비슷하게 나오고 있어요. (" + pwN + "판 기준)";
            rep.appendChild(el("p", "sub rk-diag", diag2));
          }
          if (n >= 4) {
            var hbItems = [];
            if (hbBotGoldN >= 2) {
              var gCls = hbBotRich / hbBotGoldN >= 0.4 ? "bad" : hbBotRich === 0 ? "good" : "";
              hbItems.push(["하위 잔여 20골+", hbBotRich + "/" + hbBotGoldN + "판", gCls]);
            }
            if (hbT4N >= 1 && hbB4N >= 1) {
              hbItems.push(["평균 레벨", "순방 " + (hbT4Lv / hbT4N).toFixed(1) + " · 하위 " + (hbB4Lv / hbB4N).toFixed(1), ""]);
            }
            if (hbUtilN >= 3) {
              var wr = Math.round(hbNoWound / hbUtilN * 100), pr = Math.round(hbNoPen / hbUtilN * 100);
              hbItems.push(["치감 누락", wr + "%", wr >= 55 ? "bad" : wr <= 25 ? "good" : ""]);
              hbItems.push(["깎기 누락", pr + "%", pr >= 55 ? "bad" : pr <= 25 ? "good" : ""]);
            }
            if (hbItems.length) {
              var hb = el("div", "rk-habits");
              hbItems.forEach(function (x) {
                var sp = el("span", "rk-hb");
                sp.appendChild(el("small", null, x[0]));
                sp.appendChild(el("b", x[2] || null, x[1]));
                hb.appendChild(sp);
              });
              rep.appendChild(hb);
            }
          }
          var repTab = "u", rChips = el("div", "mt-chips rk-rtabs"), rList = el("div", "rk-rlist");
          function drawRepList() {
            rList.innerHTML = "";
            [].forEach.call(rChips.children, function (b) { b.classList.toggle("on", b.dataset.rk === repTab); });
            var map = repTab === "u" ? uStat : repTab === "i" ? iStat : tStat;
            var minN = n >= 6 ? 2 : 1;
            var keys = Object.keys(map).filter(function (k) { return map[k].n >= minN; });
            if (!keys.length) keys = Object.keys(map);
            keys.sort(function (a, b) { return map[b].n - map[a].n || (map[a].p / map[a].n) - (map[b].p / map[b].n); }).slice(0, 8).forEach(function (k) {
              var st = map[k], av = st.p / st.n, t4r = Math.round(st.t4 / st.n * 100);
              var row = el("button", "rk-rrow"); row.type = "button";
              if (st.icon) { var im = img(st.icon, ""); if (repTab === "u" && st.cost) im.dataset.c = st.cost; row.appendChild(im); }
              row.appendChild(el("b", "rk-rnm", k));
              row.appendChild(el("span", "rk-rn", st.n + "판"));
              row.appendChild(el("span", "rk-rav " + (av <= 4 ? "good" : av >= 5 ? "bad" : ""), av.toFixed(2)));
              row.appendChild(el("span", "rk-rt4", "순방 " + t4r + "%"));
              row.addEventListener("click", function () {
                gFilterQ = (gFilterQ === k) ? "" : k;
                var inp = document.getElementById("rk-gf-q"); if (inp) inp.value = gFilterQ;
                applyFilter();
                var glEl = document.querySelector("#rk-prof .rk-gf");
                if (glEl) glEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
              });
              rList.appendChild(row);
            });
            if (!rList.children.length) rList.appendChild(el("p", "sub", "표시할 통계가 부족해요"));
          }
          [["u", "모스트 챔피언"], ["i", "모스트 아이템"], ["t", "모스트 시너지"]].forEach(function (x) {
            var b = el("button", x[0] === repTab ? "on" : null, x[1]); b.type = "button"; b.dataset.rk = x[0];
            b.addEventListener("click", function () { repTab = x[0]; drawRepList(); });
            rChips.appendChild(b);
          });
          rep.appendChild(rChips); rep.appendChild(rList);
          drawRepList();
          body.appendChild(rep);
        }

        // 전적 판 필터 바
        var gf = el("div", "rk-gf");
        var gfInp = el("input", "rk-gf-q"); gfInp.id = "rk-gf-q"; gfInp.type = "search";
        gfInp.placeholder = "전적 내 덱·챔피언·아이템·시너지 검색";
        gfInp.setAttribute("aria-label", "전적 판 검색");
        var gfChips = el("div", "mt-chips rk-gf-pl");
        var gfCnt = el("span", "rk-gf-cnt");
        [["all", "전체"], ["win", "1등"], ["top4", "순방"], ["bot4", "하위"]].forEach(function (x) {
          var b = el("button", x[0] === gFilterPl ? "on" : null, x[1]); b.type = "button"; b.dataset.pl = x[0];
          b.addEventListener("click", function () {
            gFilterPl = x[0];
            [].forEach.call(gfChips.children, function (y) { y.classList.toggle("on", y.dataset.pl === gFilterPl); });
            applyFilter();
          });
          gfChips.appendChild(b);
        });
        gfInp.addEventListener("input", function () { gFilterQ = gfInp.value.trim(); applyFilter(); });
        gf.appendChild(gfInp);
        var gfRow = el("div", "rk-gf-row"); gfRow.appendChild(gfChips); gfRow.appendChild(gfCnt); gf.appendChild(gfRow);
        body.appendChild(gf);

        var gl = el("div", "rk-games"); body.appendChild(gl);
        var filtered = list, shown = 0;
        function canFetch() {  // 고른 범위를 다 봤는데 그 뒤 판이 더 있을 수 있나
          if (gFilterQ || gFilterPl !== "all") return false;
          var pool = all.filter(function (m) { return queue === "all" || String(m.queue_id) === queue; }).length;
          return range && (pool > n || (d._canMore && d._canMore(range * 1.3 + 13)));
        }
        function renderPend() {
          if (lp._pending && queue !== "x" && !gFilterQ && gFilterPl === "all") {
            var pd = lp._pending, pc = el("div", "rk-pend");
            pc.appendChild(el("b", null, pd.n > 1 ? "방금 " + pd.n + "게임 · 기록 대기 중" : "방금 끝난 게임 · 기록 대기 중"));
            var lpd = el("span", "lpd " + (pd.diff >= 0 ? "up" : "dn"), (pd.diff >= 0 ? "+" : "") + pd.diff + "LP"); pc.appendChild(lpd);
            pc.appendChild(el("small", null, lpText(pd.before) + " → " + lpText(pd.after) + " · 게임 기록은 몇 분 늦게 올라와요"));
            gl.appendChild(pc);
          }
        }
        function more() {
          var fn = filtered.length;
          if (shown >= fn && canFetch()) {  // 범위 넘어서 10판 더: 범위를 10 늘리고 (필요하면 받아서) 그 자리까지 펼친다
            keepShown = shown + 10; range += 10;
            c1.querySelectorAll("button").forEach(function (y) { y.classList.remove("on"); });
            draw(); return;
          }
          var upto = Math.max(shown + 10, Math.min(keepShown, fn));
          filtered.slice(shown, upto).forEach(function (m) { gl.appendChild(gameCard(m, lp, me)); });
          shown = Math.min(upto, fn); keepShown = 10;
          mb.hidden = shown >= fn && !canFetch();
          mb.textContent = "10판 더 보기";
        }
        applyFilter = function () {
          var q = gFilterQ;
          filtered = matchMeta.filter(function (x) {
            if (gFilterPl === "win" && x.m.placement !== 1) return false;
            if (gFilterPl === "top4" && x.m.placement > 4) return false;
            if (gFilterPl === "bot4" && x.m.placement <= 4) return false;
            if (!q) return true;
            return matches(x.dk, q) || x.u.some(function (s) { return matches(s, q); }) || x.i.some(function (s) { return matches(s, q); }) || x.t.some(function (s) { return matches(s, q); });
          }).map(function (x) { return x.m; });
          gfCnt.textContent = (q || gFilterPl !== "all") ? filtered.length + "/" + n + "판" : n + "판";
          gl.innerHTML = ""; shown = 0;
          renderPend();
          if (!filtered.length) { gl.appendChild(el("p", "empty", "조건에 맞는 판이 없어요")); mb.hidden = true; }
          else more();
        };
        var mb = el("button", "tb-clear rk-more", "10판 더 보기"); mb.type = "button"; mb.addEventListener("click", more);
        body.appendChild(mb); applyFilter();
      }
      draw();
    }).catch(function (e) {
      out.innerHTML = ""; out.appendChild(el("p", "sub", isPbe ? "PBE 소환사를 찾지 못했어요. 이름#태그를 확인해 주세요" : "소환사를 찾지 못했어요. 이름#태그를 확인해 주세요. 한국·PBE 서버를 지원해요"));
    });
  }

  /* ---- 친구: 판수별 LP 비교. 앱은 MetaTFT 실시간, claude.ai는 friends.json (scripts/build_friends.py) ---- */
  var FRIENDS = ["Synow#KR1", "이렐꼴1픽#KR1", "날씨가너무덥네요#KR1"], FR_KEY = "tft-guide-friends", FR_VIEW = "tft-guide-frview";
  var FR_COLORS = ["#e0b54e", "#4ea8de", "#45c486", "#e06d58", "#a78bfa", "#db7ab8", "#4cc9c0", "#e08a3c", "#7594ec", "#a3c454"];
  function frColorOf(f, fallbackIdx) {
    if (f && f._ci != null && f._ci >= 0) return FR_COLORS[f._ci % FR_COLORS.length];
    var key = (f && ((f.d && f.d.summoner && f.d.summoner.puuid) || f.id)) || "";
    if (key) {
      var h = 2166136261;
      for (var i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
      return FR_COLORS[(h >>> 0) % FR_COLORS.length];
    }
    return FR_COLORS[(fallbackIdx || 0) % FR_COLORS.length];
  }
  var frData = [], frX = "game", frZoom = 0;
