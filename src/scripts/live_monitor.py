"""Read-only checks for scheduled chats without a mounted worktree."""
import html
import io
import json
import re
import time
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone

import apac_standings as apac
import build_esports as esports

RAW = "https://raw.githubusercontent.com/Synow1/lolche-public/main/"
WEB = "https://synow1.github.io/lolche-public/"
NEWS = "https://teamfighttactics.leagueoflegends.com/ko-kr/news/"
NOW = datetime.now(timezone(timedelta(hours=9)))


def read(url):
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=18) as res:
                return res.read()
        except OSError:
            if i == 2:
                raise
            time.sleep(2 + i)


def version(v):
    m = re.fullmatch(r"(\d+)\.(\d+)([a-z]?)", v)
    return int(m[1]), int(m[2]), m[3]


def surface(get):
    page = get("index.html").decode()
    patches = [json.loads(get(name + ".json"))["patch"] for name in ("meta", "db", "guides")]
    latest = max(patches, key=version)
    base = latest.rstrip("abcdefghijklmnopqrstuvwxyz")
    notes = re.findall(r"<h2>(" + re.escape(base) + r"[a-z]?)\s", page)
    return {"version": json.loads(get("version.json"))["version"],
            "patch": max(notes + patches, key=version), "note": notes[0] if notes else None,
            "label_calls": page.count("currentPatchLabel()"), "tables": page.count("circuitBoard(")}, json.loads(get("esports.json"))


def check_patch(result):
    meta = json.loads(read("https://api-hc.metatft.com/tft-stat-api/patch"))
    live = meta["patch"] + (meta.get("b_patch_version") or "")
    result["metatft"] = live
    links = []
    for path in ("game-updates/", "notices/", ""):
        links.extend(re.findall(r'href="(/ko-kr/news/[^"]*(?:patch|hotfix|notices/)[^"]*)"', read(NEWS + path).decode())[:3])
    links = list(dict.fromkeys(links))
    result["riot_links"] = links[:6]
    path = next(p for p in links if "/game-updates/teamfight-tactics-patch-" in p)
    article = read("https://teamfighttactics.leagueoflegends.com" + path.rstrip("/") + "/").decode()
    clean = re.sub(r"<(script|style).*?</\1>", " ", article, flags=re.S)
    text = " ".join(html.unescape(re.sub("<[^>]*>", " ", clean)).split())
    if len(text) < 300:
        raise ValueError("라이엇 패치 본문 누락")
    result["riot_edits"] = re.findall(r".{0,22}(?:추가 패치|긴급 패치|긴급 수정|\d+\.\d+[b-z] 패치).{0,75}", text)[:8]
    for target in ("app", "web"):
        info = result[target]
        if version(live) > version(info["patch"]) or info["note"] != info["patch"] or not info["label_calls"]:
            result["review"].append(target + " patch")


def score(stages):
    return [[(r["n"], r["pts"], r.get("rank"), r.get("p"), r["out"], r.get("adv"), bool(r.get("winner")))
             for r in stage["table"]] for stage in stages]


def check_cups(result, app, web):
    season = int(result["app"]["patch"].split(".")[0])
    if app != web or not all(result[k]["tables"] for k in ("app", "web")):
        result["review"].append("app/web esports")
    cache = json.loads(read(RAW + "apac-live.json"))
    points = json.loads(esports.get(esports.API + "pro_players"))["data"]
    pts = [p["points"] for player in points for p in player.get("points") or [] if p["season"] == f"S{season}"]
    result["metatft_max_points"] = max(pts, default=None)
    published = app["propoints"]
    result["points"] = list(published)
    valid = published.copy()
    apac.filter_points(valid, app["tournaments"], season)
    if valid != published:
        result["review"].append("points")
    now = NOW.date()
    for t in app["tournaments"]:
        if t["kind"] != "tpc" or t["set"] != season:
            continue
        for e in t["events"]:
            if not e.get("start") or not e.get("end") or not (e["start"] <= now.isoformat() and
                    (now - timedelta(days=3)).isoformat() <= e["end"]):
                continue
            key = t["region"] + " " + e["ev"]
            record = result["cups"][key] = {"start": e["start"], "end": e["end"]}
            try:
                if e.get("sheet"):
                    url = "https://competetft.com/en-US/tournament/" + e["ct"] + "/overview"
                    if e["sheet"] not in read(url).decode():
                        result["review"].append(key + " sheet")
                    stages = esports.circuit_tables(e)
                elif t["region"] == "APAC" and e.get("slug"):
                    stages = apac.collect(season, e["slug"])
                    feed = cache.get(str(season) + "/" + e["slug"], {})
                    record["feed_matches"] = score(stages) == score(feed.get("stages", []))
                    if stages and not record["feed_matches"]:
                        result["review"].append(key + " feed")
                else:
                    result["review"].append(key + " source")
                    continue
                record["snapshot_matches"] = score(stages) == score(e["stages"])
                record["games"] = [max(r["g"] for r in stage["table"]) for stage in stages]
                record["winner"] = next((r["n"] for s in stages for r in s["table"] if r.get("winner")), None)
                if e["end"] < now.isoformat() and (not record["snapshot_matches"] or not e.get("champion")):
                    result["review"].append(key + " final")
            except Exception as exc:
                result["errors"].append(key + " " + str(exc)[:140])


def main():
    result = dict(checked_kst=NOW.isoformat(timespec="seconds"), review=[], errors=[], cups={})
    try:
        manifest = json.loads(read(RAW + "manifest.json"))
        with zipfile.ZipFile(io.BytesIO(read(RAW + "data.zip"))) as z:
            result["app"], app = surface(z.read)
        result["web"], web = surface(lambda f: read(WEB + f))
        if result["web"] != result["app"] or result["app"]["version"] != manifest["version"]:
            result["review"].append("release")
    except Exception as exc:
        result["errors"].append("release " + str(exc)[:140])
    for check in [check_patch, lambda r: check_cups(r, app, web)]:
        try:
            check(result)
        except Exception as exc:
            result["errors"].append(check.__name__ + " " + str(exc)[:140])
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
