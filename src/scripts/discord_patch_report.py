#!/usr/bin/env python3
"""TFT 본섭 패치 노트(정규·B/C) & PBE 변경 감지 디스코드 자동 리포트.

두 가지 소스를 추적해 변경이 감지되면 요약 PNG 한 장과 상세 PDF를 메시지 하나로 보낸다.
1. 본섭 패치 (정규 · B/C 추가 패치): 롤체지지 공개 패치노트 API (tft.dakgg.io/api/v1/patch-notes)
2. PBE 변경 감지 (다음 패치 예고): MetaTFT 한국어 PBE 원문 (TFTSet{N}_pbe_ko_kr.json) 빌드별 증분 diff

사용법:
    # 자동 감지 (GitHub Actions 주기 실행용)
    python3 scripts/discord_patch_report.py --mode auto

    # 변경 여부만 빠르게 확인 (exit 0 = 변경 있음, exit 10 = 변경 없음; CI fast-path)
    python3 scripts/discord_patch_report.py --mode auto --check-only

    # 시안 미리보기 (디스코드 전송 없이 PNG와 PDF만 생성)
    python3 scripts/discord_patch_report.py --mode live --live-id 588 --dry-run --no-save --out-dir /tmp/patch_preview
    python3 scripts/discord_patch_report.py --mode pbe-demo --dry-run --no-save --out-dir /tmp/patch_preview

    # 최초 기준선(현재 본섭·현재 PBE 스냅샷)만 저장 (과거 패치 중복 발송 방지)
    python3 scripts/discord_patch_report.py --init-baseline
"""

import argparse
import difflib
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import setinfo  # noqa: E402
import tft_detail as D  # noqa: E402

DATA_DIR = ROOT / "data" / "discord"
STATE_FILE = DATA_DIR / "patch_state.json"
PBE_SNAP_FILE = DATA_DIR / "pbe_snapshot.json"
ICONS_INDEX_FILE = ROOT / "site" / "icons" / "index.json"
S19_FILE = ROOT / "site" / "s19.json"

DAK = "https://tft.dakgg.io/api/v1/"
MT_LOOKUP = "https://data.metatft.com/lookups/TFTSet{n}_{kind}_ko_kr.json"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
KST = timezone(timedelta(hours=9))

# 비게임플레이/마케팅 섹션 필터 (본섭 패치노트에서 제외)
SKIP_SECTION_KW = (
    "감사 임무", "모바일 패치", "개발 인사이드", "신호", "투어 컬렉션", "장식 요소",
    "성능 개선", "알려진 문제", "배틀패스", "상점", "꼬마 전설이", "미니 챔피언",
    "결투장", "차원문 장식", "이벤트", "로테이션 상점", "보물 왕국", "패스+",
    "전략가", "마무리 효과", "펑펑 효과", "커뮤니티",
)

# 낮아질수록 상향(버프)인 지표 키워드
INVERTED_STAT_KW = (
    "최대 마나", "마나 소모", "필요한", "필요 ", "목표", "데시벨", "재사용 대기시간",
    "쿨다운", "대기시간", "잃는", "손실", "경험치", "단계", "지연", "소요",
    "피해 흡수량", "물리 피해량", "마법 피해량",  # 프리즘 퀘스트 '필요한 ...' 문맥은 '필요한'에 잡힘
)
INVERTED_STRICT_KW = (
    "최대 마나", "마나 소모량:", "필요한 마나", "필요한 ", "필요 ", "목표", "데시벨",
    "재사용 대기시간", "쿨다운", "대기시간", "잃는", "상실", "손실", "필요 경험치",
    "레벨당 필요", "필요 시전", "회 사용", "번 사용", "소요", "달성 조건", "요구",
)

# PBE 기본 스탯 한국어 매핑 (stat_key, label, higher_is_buff, is_percent)
UNIT_STAT_SPECS = [
    ("hp", "체력", True, False),
    ("armor", "방어력", True, False),
    ("magicResist", "마법 저항력", True, False),
    ("damage", "공격력", True, False),
    ("attackSpeed", "공격 속도", True, False),
    ("range", "사거리", True, False),
]

# PBE curveTable 폴백용 영문 키 → 한국어 라벨
CURVE_TOKEN_KO = [
    ("OnHitEffectivenessPerFlurryArrow", "연발 화살 적중 시 효과", True),
    ("OnHitEffectiveness", "적중 시 효과", True),
    ("AttackSpeed", "공격 속도", True),
    ("ArmorPen", "방어구 관통력", True),
    ("MagicResistShred", "마법 저항력 감소", True),
    ("ArmorShred", "방어력 감소", True),
    ("Durability", "내구력", True),
    ("DamageReduction", "피해량 감소", True),
    ("DamageAmp", "피해 증폭", True),
    ("Omnivamp", "모든 피해 흡혈", True),
    ("CritChance", "치명타 확률", True),
    ("CritDamage", "치명타 피해량", True),
    ("StunDuration", "기절 지속시간", False),
    ("Duration", "지속시간", False),
    ("Shield", "보호막", False),
    ("Heal", "체력 회복량", False),
    ("Mana", "마나", False),
    ("Damage", "피해량", False),
    ("Health", "체력", False),
    ("Armor", "방어력", False),
    ("MagicResist", "마법 저항력", False),
    ("Range", "사거리", False),
    ("Count", "횟수", False),
    ("Bonus", "추가 효과", False),
]

IMG_ICON_KO = {
    "icon.ad": "공격력", "icon.ap": "주문력", "icon.as": "공속",
    "icon.armor": "방어력", "icon.mr": "마저", "icon.health": "체력",
    "icon.mana": "마나", "icon.manaregen": "마나 재생", "icon.crit": "치명타",
    "icon.critchance": "치명타", "icon.omnivamp": "모든 피해 흡혈",
    "icon.dura": "내구력", "icon.da": "피해 증폭", "icon.damageamp": "피해 증폭",
}

CAT_ORDER = {
    "체계": 0,
    "시너지": 1,
    "챔피언": 2,
    "아이템": 3,
    "증강": 4,
    "신규·삭제": 5,
    "버그 수정": 6,
}


def now_kst():
    return datetime.now(KST)


def get_json(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def sha256_obj(obj):
    raw = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def load_icon_registry():
    """site/icons/index.json + site/s19.json에서 한국어 이름 → 아이콘·코스트 맵 구성."""
    reg = {"units": {}, "traits": {}, "items": {}, "augments": {}, "all_names": []}
    if ICONS_INDEX_FILE.exists():
        idx = json.loads(ICONS_INDEX_FILE.read_text("utf-8"))
        for name, v in (idx.get("units") or {}).items():
            if isinstance(v, dict) and v.get("icon"):
                reg["units"][name] = {"icon": v["icon"], "cost": v.get("cost")}
                # 괄호 없는/띄어쓰기 없는 별칭도 등록 (예: '아칼리(True Damage)' ↔ '아칼리 (True Damage)')
                reg["units"][name.replace(" ", "")] = {"icon": v["icon"], "cost": v.get("cost")}
        for name, v in (idx.get("traits") or {}).items():
            if isinstance(v, str) and v:
                reg["traits"][name] = {"icon": v}
                reg["traits"][name.replace(" ", "")] = {"icon": v}
        for name, v in (idx.get("items") or {}).items():
            ic = v.get("icon") if isinstance(v, dict) else v
            if isinstance(ic, str) and ic:
                reg["items"][name] = {"icon": ic}
                reg["items"][name.replace(" ", "")] = {"icon": ic}
        for name, v in (idx.get("augments") or {}).items():
            ic = v.get("icon") if isinstance(v, dict) else v
            if isinstance(ic, str) and ic:
                reg["augments"][name] = {"icon": ic}
                reg["augments"][name.replace(" ", "")] = {"icon": ic}

    if S19_FILE.exists():
        s19 = json.loads(S19_FILE.read_text("utf-8"))
        for u in s19.get("units") or []:
            if u.get("n") and u.get("img") and u["n"] not in reg["units"]:
                reg["units"][u["n"]] = {"icon": u["img"], "cost": u.get("c")}
        for t in s19.get("traits") or []:
            if t.get("n") and t.get("img") and t["n"] not in reg["traits"]:
                reg["traits"][t["n"]] = {"icon": t["img"]}

    # 긴 이름 우선 매칭 목록 (인라인 문장에서 엔티티 추출용)
    name_cat = {}
    for cat_key, bucket in (("챔피언", "units"), ("시너지", "traits"), ("아이템", "items"), ("증강", "augments")):
        for nm in reg[bucket]:
            if " " in nm or nm not in name_cat:
                # 원본 공백 포함 이름만 매칭 목록에
                pass
    # 공백 유지된 실제 이름만 수집
    if ICONS_INDEX_FILE.exists():
        idx = json.loads(ICONS_INDEX_FILE.read_text("utf-8"))
        for cat_key, bucket in (("챔피언", "units"), ("시너지", "traits"), ("아이템", "items"), ("증강", "augments")):
            for nm in (idx.get(bucket) or {}).keys():
                if len(nm) >= 2:
                    name_cat[nm] = cat_key
                    compact = nm.replace(" ", "")
                    if compact != nm:
                        name_cat[compact] = cat_key
    reg["all_names"] = sorted(name_cat.items(), key=lambda kv: -len(kv[0]))
    return reg


def lookup_icon(reg, name, cat_hint=None):
    """엔티티 이름과 카테고리 힌트로 (icon_rel_path, cost_or_None) 반환."""
    clean = re.sub(r"\s*\((?:유물|찬란한|상징|지원|고유)\)\s*$", "", name).strip()
    cands = [name, clean, name.replace(" ", ""), clean.replace(" ", "")]
    # '아칼리(True Damage)' -> '아칼리 (True Damage)'
    m_par = re.match(r"^([^\s(]+)\(([^)]+)\)$", clean)
    if m_par:
        cands.append(f"{m_par.group(1)} ({m_par.group(2)})")
    # '3성 세라핀' -> '세라핀'
    m_star = re.match(r"^\d성\s+(.+)$", clean)
    if m_star:
        cands.append(m_star.group(1).strip())

    order_map = {
        "챔피언": ("units", "traits", "items", "augments"),
        "시너지": ("traits", "units", "items", "augments"),
        "아이템": ("items", "augments", "traits", "units"),
        "증강": ("augments", "items", "traits", "units"),
    }
    buckets = order_map.get(cat_hint, ("units", "traits", "items", "augments"))
    for b in buckets:
        d = reg.get(b) or {}
        for c in cands:
            if c in d:
                return d[c].get("icon"), d[c].get("cost")
    return None, None


# ---------------------------------------------------------------------------
# 숫자 비교 및 상향/하향 판정
# ---------------------------------------------------------------------------

ARROW_RE = re.compile(r"\s*(?:→|>>>|⇒|->)\s*")
NUM_SEQ_RE = re.compile(r"(?<!\w)(\d+(?:,\d{3})*(?:\.\d+)?(?:/\d+(?:,\d{3})*(?:\.\d+)?)*)\s*(%|초|골드|골|칸)?")


def parse_nums(text):
    """문자열에서 숫자 리스트 추출 (콤마 제거)."""
    out = []
    for m in re.finditer(r"\d+(?:,\d{3})*(?:\.\d+)?", text):
        try:
            out.append(float(m.group(0).replace(",", "")))
        except ValueError:
            pass
    return out


def infer_line_dir(line):
    """'항목: A → B' 한 줄에서 buff / nerf / adjust / neutral 추론."""
    if not ARROW_RE.search(line):
        if "제공하지 않습니다" in line or "지급하지 않습니다" in line:
            return "nerf"
        if "필요합니다" in line or "달성 조건" in line:
            return "adjust"
        if any(k in line for k in ("상향", "증가", "강화", "완화", "추가되었습니다")):
            return "buff"
        if any(k in line for k in ("하향", "감소", "약화", "삭제")):
            return "nerf"
        return "neutral"

    parts = ARROW_RE.split(line, maxsplit=1)
    left_full, right_full = parts[0].strip(), parts[1].strip()
    label = left_full.rsplit(":", 1)[0] if ":" in left_full else left_full

    if "제공 라운드" in label:
        return "adjust"

    # 범위는 양 끝을 비교한다. 0~18% → 0~24%에서 18과 0을 비교하지 않는다.
    interval = r"(\d+(?:\.\d+)?)%?\s*~\s*(\d+(?:\.\d+)?)%?"
    before = re.search(interval + "$", left_full)
    after = re.match(interval, right_full)
    if before and after:
        left_full = "/".join(before.groups())
        right_full = "/".join(after.groups())

    # 화살표 바로 앞 숫자 묶음(마지막)과 바로 뒤 숫자 묶음(첫 번째)만 추출해 (4), 0.35 같은 문맥 숫자 혼입 차단
    m_l = list(NUM_SEQ_RE.finditer(left_full))
    m_r = list(NUM_SEQ_RE.finditer(right_full))
    left_val = m_l[-1].group(1) if m_l else ""
    right_val = m_r[0].group(1) if m_r else ""
    # '4단계 유닛 2명 → 4단계 유닛 1명 + 3단계 유닛 1명'처럼 양쪽 숫자 단위가 어긋나면 텍스트 조정으로 처리
    if m_l and m_r:
        tail_l = left_full[m_l[-1].end():m_l[-1].end() + 2].strip()
        tail_r = right_full[m_r[0].end():m_r[0].end() + 2].strip()
        if ("명" in tail_l and "단계" in tail_r) or ("단계" in tail_l and "명" in tail_r):
            return "adjust"

    # 특수 케이스: 시작 마나/최대 마나: 40/180 → 50/180
    if "마나" in label and not (before and after) and "/" in left_val and "/" in right_val:
        ln = parse_nums(left_val)
        rn = parse_nums(right_val)
        if len(ln) == 2 and len(rn) == 2:
            d0 = rn[0] - ln[0]  # 시작 마나: 높을수록 버프
            d1 = ln[1] - rn[1]  # 최대 마나: 낮을수록 버프
            if (d0 > 0 and d1 >= 0) or (d0 >= 0 and d1 > 0):
                return "buff"
            if (d0 < 0 and d1 <= 0) or (d0 <= 0 and d1 < 0):
                return "nerf"
            if d0 != 0 or d1 != 0:
                return "adjust"

    ln = parse_nums(left_val)
    rn = parse_nums(right_val)
    if not ln or not rn:
        if any(k in right_full for k in ("완화", "증가", "상향")):
            return "buff"
        if any(k in right_full for k in ("하향", "감소")):
            return "nerf"
        return "adjust"

    if len(ln) == len(rn):
        ups = sum(1 for a, b in zip(ln, rn) if b > a + 1e-9)
        downs = sum(1 for a, b in zip(ln, rn) if b < a - 1e-9)
    else:
        avg_l = sum(ln) / len(ln)
        avg_r = sum(rn) / len(rn)
        ups = 1 if avg_r > avg_l + 1e-9 else 0
        downs = 1 if avg_r < avg_l - 1e-9 else 0

    if ups == 0 and downs == 0:
        return "neutral"
    if ups > 0 and downs > 0:
        return "adjust"

    inverted = any(k in line for k in INVERTED_STRICT_KW)
    if re.search(r"(?:^|\s)마나\s*$", label.strip()) and "회복" not in label and "재생" not in label and "시작" not in label:
        inverted = True
    # '감소율' 자체는 수치가 높을수록 버프 ('마나 소모량 감소: 10% → 8%'는 너프!)
    if any(k in line for k in ("소모량 감소", "소모량 0.", "피해 감소", "피해량 감소", "마법 저항력 감소", "방어력 감소")):
        inverted = False
    # 예외: '피해 흡수량/물리 피해량/마법 피해량'이 '필요한'과 같이 있으면 낮을수록 버프
    if "필요한" in line or "필요 " in line:
        inverted = True

    if ups > 0:
        return "nerf" if inverted else "buff"
    return "buff" if inverted else "nerf"


def aggregate_dirs(dirs):
    s = {d for d in dirs if d in ("buff", "nerf", "adjust")}
    if not s:
        return "neutral"
    if s == {"buff"}:
        return "buff"
    if s == {"nerf"}:
        return "nerf"
    return "adjust"


def normalize_arrow_line(line):
    """화살표 표기를 깔끔한 '→'로 통일하고 군더더기 공백 정리."""
    s = ARROW_RE.sub(" → ", line.strip())
    s = re.sub(r"\s{2,}", " ", s)
    return s


# ---------------------------------------------------------------------------
# 1. 본섭 패치 노트 (tft.dakgg.io/api/v1/patch-notes)
# ---------------------------------------------------------------------------

def fetch_live_patch_list():
    d = get_json(f"{DAK}patch-notes?hl=ko")
    return d.get("patchNotes") or []


def fetch_live_patch_detail(patch_id):
    d = get_json(f"{DAK}patch-notes/{patch_id}?hl=ko")
    return d.get("patchNote") or {}


def classify_dak_section(sec_title):
    t = sec_title.strip()
    for kw in SKIP_SECTION_KW:
        if kw in t:
            return None
    if "버그 수정" in t or "버그" in t:
        return "버그 수정"
    if "특성" in t or "시너지" in t:
        return "시너지"
    if "유닛" in t or "챔피언" in t or re.search(r"\d단계", t):
        return "챔피언"
    if "아이템" in t or "유물" in t:
        return "아이템"
    if "증강" in t:
        return "증강"
    if "체계" in t or "조우자" in t or "시스템" in t or "경험치" in t or "공동 선택" in t or "PvE" in t or "훈련 봇" in t:
        return "체계"
    if "밸런스" in t or "변경" in t:
        return "MIXED"
    return None


def split_inline_entity(line, reg, fallback_cat):
    """단일 줄('요네 주 대상 피해량: 185/280 → 200/300')에서 (entity, detail, cat) 추출."""
    s = line.strip()
    # '3성 세라핀 스킬 피해량: ...'
    star_prefix = ""
    ms = re.match(r"^(\d성)\s+(.+)$", s)
    if ms:
        star_prefix = ms.group(1) + " "
        s_body = ms.group(2)
    else:
        s_body = s

    # '이름: 내용' 형태에서 앞부분이 짧고 콜론 뒤에 변경점이 있으면
    if ":" in s_body:
        head, tail = s_body.split(":", 1)
        head_s = head.strip()
        # '케일: 검당 추가 스킬 피해량: ...' 같은 이중 콜론
        if ":" in tail and len(head_s) <= 22:
            cat = fallback_cat
            if cat == "MIXED":
                for nm, nm_cat in reg["all_names"]:
                    if head_s == nm or head_s.startswith(nm + "(") or head_s.startswith(nm + " "):
                        cat = nm_cat
                        break
                else:
                    cat = "챔피언" if head_s in reg["units"] else "체계"
            return head_s, (star_prefix + tail.strip()).strip(), cat

    # 알려진 이름 사전으로 최장 접두사 매칭
    for nm, nm_cat in reg["all_names"]:
        if s_body.startswith(nm):
            rest = s_body[len(nm):]
            if not rest or rest[0] in (" ", ":", "(", "·"):
                # '(유물)' 같은 꼬리표 포함
                m_tag = re.match(r"^\((?:유물|찬란한|True Damage|K/DA|인디)\)", rest)
                ent = nm
                if m_tag:
                    ent = nm + m_tag.group(0)
                    rest = rest[len(m_tag.group(0)):]
                rest = rest.lstrip(": ").strip()
                detail = (star_prefix + rest).strip() if rest else s
                cat = nm_cat if fallback_cat == "MIXED" else fallback_cat
                return ent, detail, cat

    # 콜론 앞을 항목명으로 사용
    if ":" in s_body:
        head, tail = s_body.split(":", 1)
        if len(head.strip()) <= 24:
            return head.strip(), (star_prefix + tail.strip()).strip(), (fallback_cat if fallback_cat != "MIXED" else "체계")
    return None, s, (fallback_cat if fallback_cat != "MIXED" else "체계")


def parse_live_patch_content(content, reg, only_sections=None):
    """dak.gg patchNote.content를 카드 렌더링용 구조로 변환."""
    # 카테고리별 엔티티 순서 보존 맵: cat -> list of {name, icon, cost, dir, lines}
    cat_entries = {}
    bug_lines = []

    def add_entry(cat, name, line_str):
        if cat not in cat_entries:
            cat_entries[cat] = []
        # 같은 카테고리에서 동일 엔티티가 이미 있으면 병합
        for e in cat_entries[cat]:
            if e["name"] == name:
                if line_str not in e["lines"]:
                    e["lines"].append(line_str)
                return
        ic, cost = lookup_icon(reg, name, cat)
        cat_entries[cat].append({
            "name": name,
            "icon": ic,
            "cost": cost,
            "lines": [line_str],
        })

    for sec_title, sec_obj in (content or {}).items():
        if only_sections is not None and sec_title not in only_sections:
            continue
        if not isinstance(sec_obj, dict):
            continue
        descs = [x.strip() for x in (sec_obj.get("descs") or []) if isinstance(x, str) and x.strip()]
        if not descs:
            continue

        cat = classify_dak_section(sec_title)
        if not cat:
            continue

        if cat == "버그 수정":
            for ln in descs:
                # 지나치게 잡다한 결제/UI/설정 버그만 제외하고 실전 버그 유지
                if any(k in ln for k in ("배틀패스 레벨 구매", "보상 추적기", "장식 요소 설정", "사용자 설정이 유지", "시각 효과 누수", "점수판에서")):
                    continue
                bug_lines.append(ln.lstrip("-• ").strip())
            continue

        # 계층형('엔티티' + '- 상세')인지 인라인형인지 판별하며 순회
        cur_ent = None
        sub_prefix = ""
        mixed_cat = None
        star = ""
        for i, ln in enumerate(descs):
            if cat == "증강" and ln in ("신규 증강", "프리즘 퀘스트", "챔피언 증강", "증강"):
                cur_ent = None
                sub_prefix = ""
                continue
            if cat == "MIXED":
                # 소규모 변경은 증강과 챔피언이 한 섹션에 섞여 있고 성급도 소제목에만 나온다.
                tier = re.fullmatch(r"\d+단계(?: (\d+성))?(?: 유닛)?", ln)
                if tier or ln in ("챔피언", "증강", "문장 및 왕관 증강", "아이템", "시너지"):
                    mixed_cat = "챔피언" if tier else "증강" if ln.endswith("증강") else ln
                    star = tier.group(1) if tier else ""
                    cur_ent = None
                    sub_prefix = ""
                    continue
            if ln.startswith("-") or ln.startswith("•"):
                body = normalize_arrow_line(ln.lstrip("-• ").strip())
                if not body:
                    continue
                # 하위 소제목(예: '- 더블 업 달성 조건:')
                if body.endswith(":") and not ARROW_RE.search(body):
                    sub_prefix = body.rstrip(":").replace(" 달성 조건", "").strip()
                    continue
                if sub_prefix:
                    body = f"[{sub_prefix}] {body}"
                if cur_ent:
                    target_cat = cat
                    if cat == "MIXED":
                        target_cat = mixed_cat or next((c for n, c in reg["all_names"] if n == cur_ent), "기타")
                        if star:
                            body = f"[{star}] {body}"
                    add_entry(target_cat, cur_ent, body)
                else:
                    ent, det, tcat = split_inline_entity(body, reg, cat)
                    add_entry(tcat, ent or sec_title, det)
                continue

            # '-'로 시작하지 않는 줄: 다음 줄이 '-'이면 엔티티 헤더!
            next_is_child = (i + 1 < len(descs)) and (descs[i + 1].startswith("-") or descs[i + 1].startswith("•"))
            if next_is_child and not ARROW_RE.search(ln):
                cur_ent = ln.rstrip(":").strip()
                sub_prefix = ""
                continue

            # 단독 인라인 줄
            cur_ent = None
            sub_prefix = ""
            norm = normalize_arrow_line(ln)
            if cat == "체계":
                # '체계 변경 사항 - 레벨당 필요 경험치:' 같은 섹션명 활용
                short_sec = re.sub(r"^.*?(?:체계 변경 사항|대규모 변경 사항)\s*-\s*", "", sec_title).rstrip(":").strip()
                if short_sec and short_sec != sec_title and not norm.startswith(short_sec):
                    add_entry("체계", short_sec, norm)
                else:
                    ent, det, _ = split_inline_entity(norm, reg, "체계")
                    add_entry("체계", ent or "체계", det)
            else:
                ent, det, tcat = split_inline_entity(norm, reg, cat)
                if ent:
                    add_entry(tcat, ent, det)
                else:
                    add_entry(cat if cat != "MIXED" else "체계", sec_title.split("-")[-1].strip(), norm)

    sections = []
    for cat in sorted(cat_entries.keys(), key=lambda c: CAT_ORDER.get(c, 99)):
        items = []
        for e in cat_entries[cat]:
            dirs = [infer_line_dir(ln) for ln in e["lines"]]
            d = aggregate_dirs(dirs)
            items.append({
                "name": e["name"],
                "icon": e["icon"],
                "cost": e["cost"],
                "dir": d,
                "lines": [{"text": ln, "dir": ld} for ln, ld in zip(e["lines"], dirs)],
            })
        if items:
            sections.append({"title": cat, "items": items})

    if bug_lines:
        # 버그 수정은 컴팩트하게 최대 8건 + 초과분 카운트
        shown = bug_lines[:8]
        extra = len(bug_lines) - len(shown)
        sections.append({
            "title": "버그 수정",
            "compact": True,
            "items": [{"name": "", "dir": "fix", "lines": [{"text": b, "dir": "fix"}]} for b in shown],
            "extra_count": extra,
        })

    return sections


def build_live_patch_payload(entry, detail, reg, only_sections=None):
    ver = str(entry.get("patchVersion") or "").strip()
    reg_ms = entry.get("registeredAt")
    if reg_ms:
        dt = datetime.fromtimestamp(reg_ms / 1000, KST)
        date_lbl = f"{dt.month}/{dt.day:02d}"
    else:
        dt = now_kst()
        date_lbl = f"{dt.month}/{dt.day:02d}"

    is_mid = bool(re.search(r"[a-z]$", ver, re.I)) or (only_sections is not None)
    badge = "추가 패치" if is_mid else "본섭 패치"
    title = f"TFT {ver} 패치 노트" if ver else "TFT 패치 노트"
    sections = parse_live_patch_content(detail.get("content") or {}, reg, only_sections=only_sections)
    return {
        "kind": "live",
        "title": title,
        "badge": badge,
        "date_label": date_lbl,
        "meta_right": f"{date_lbl} 기준 · 출처 롤체지지",
        "footer_left": "본섭 적용 기준 · 실전 밸런스 및 주요 변경 요약",
        "sections": sections,
    }


# ---------------------------------------------------------------------------
# 2. PBE 변경 감지 (MetaTFT TFTSet{N}_pbe_ko_kr.json)
# ---------------------------------------------------------------------------

def fill_ko_clean(text, obj, stars=False):
    """tft_detail.fill()을 기반으로 아이콘 태그를 한국어로 살리고 빈 괄호·더미 물음표를 정리."""
    if not text:
        return ""
    # <img id="Icon.ad"/> 등이 괄호 안에 들어있으면 빈 '()' 대신 능력치 이름이나 깔끔한 공백으로
    def img_rep(m):
        attrs = dict(D.ATTR.findall(m.group(1)))
        ic = (attrs.get("id") or attrs.get("src") or "").strip().lower()
        ko = IMG_ICON_KO.get(ic)
        return f" {ko}" if ko else ""

    pre = re.sub(r"<img\b([^>]*)/?>", img_rep, text)
    s = D.fill(pre, obj, stars=stars)
    # 정리: '( 공격력)', '()' 등 다듬기 (콤마 뒤 공백은 유지!)
    s = re.sub(r"\(\s*\)", "", s)
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"\s+\)", ")", s)
    s = re.sub(r"\s*([=+])\s*", lambda m: m.group(1), s)
    s = re.sub(r"\s+,", ",", s)
    s = re.sub(r",(?=\S)", ", ", s)
    s = re.sub(r"\s{2,}", " ", s).strip()
    # 런타임 누적 카운터('현재: ? ...', '골드 획득량: ?') 제거
    parts = [p.strip() for p in s.split(" / ") if p.strip() and "?" not in p]
    return " / ".join(parts)


def fmt_num(x):
    if isinstance(x, bool) or x is None:
        return ""
    if isinstance(x, (int, float)):
        v = round(float(x), 2)
        return str(int(v)) if float(v).is_integer() else f"{v:g}"
    return str(x)


def fmt_curve_vals(pairs, is_pct=False):
    if not pairs:
        return ""
    ps = sorted(pairs, key=lambda p: p[0])
    # 1~3성 값 우선
    vals = []
    for n in (1, 2, 3):
        v = D.at(ps, n)
        if is_pct and isinstance(v, (int, float)) and abs(v) <= 2.5:
            vals.append(fmt_num(v * 100) + "%")
        else:
            vals.append(fmt_num(v))
    if len(set(vals)) == 1:
        return vals[0]
    return "/".join(vals)


def fetch_latest_pbe_lookup():
    """다음 세트 PBE가 열려 있으면 우선, 없으면 현재 세트 PBE 한국어 원문을 받는다."""
    for n in (setinfo.NUM + 1, setinfo.NUM):
        url = MT_LOOKUP.format(n=n, kind="pbe")
        try:
            d = get_json(url, timeout=60)
            if d and d.get("units"):
                return n, d
        except Exception:
            continue
    return None, None


def extract_pbe_snapshot(lk, set_num):
    """MetaTFT 한국어 원문에서 결정적(deterministic) 게임플레이 스냅샷 생성."""
    meta = lk.get("_metadata") or {}
    release = str(meta.get("release") or "")
    snap = {
        "set": set_num,
        "release": release,
        "generated": str(meta.get("generated") or ""),
        "units": {},
        "traits": {},
        "items": {},
        "augments": {},
    }

    # 1) 플레이 가능 유닛
    for u in lk.get("units") or []:
        api = u.get("apiName") or ""
        name = (u.get("name") or "").strip()
        cost = u.get("cost") or 0
        traits = u.get("traits") or []
        if not api or not name or cost <= 0 or not traits:
            continue
        if any(x in api for x in ("Dummy", "Prop", "Summon", "Minion", "Boss", "Clone")):
            continue

        st = u.get("stats") or {}
        stats_clean = {}
        for sk in ("hp", "armor", "magicResist", "damage", "attackSpeed", "mana", "initialMana", "range"):
            v = st.get(sk)
            if isinstance(v, (int, float)):
                stats_clean[sk] = round(float(v), 3)

        ab = u.get("ability") or {}
        merged = dict(u)
        merged["attributeValues"] = ab.get("attributeValues") or u.get("attributeValues") or {}
        footers = []
        for f in ab.get("footer") or []:
            if not f.get("show", True):
                continue
            txt = fill_ko_clean(f.get("desc") or "", merged, stars=True)
            if txt and ":" in txt:
                lbl, val = txt.split(":", 1)
                # '240/360/585=180/270/450 공격력+60/90/135 주문력' -> 기본값만 깔끔히 추출
                primary = val.split("=")[0].strip()
                footers.append([lbl.strip(), primary, val.strip()])
        desc = fill_ko_clean(ab.get("desc") or "", merged, stars=True)

        # curveTable 숫자 요약 (폴백 감지용 — 1~3성 기준)
        curves = {}
        for ck, cv in (u.get("curveTable") or {}).items():
            if isinstance(cv, list) and cv:
                curves[ck] = [[p[0], round(float(p[1]), 4)] for p in cv if isinstance(p, list) and len(p) >= 2 and isinstance(p[1], (int, float))]

        snap["units"][api] = {
            "name": name,
            "cost": int(cost),
            "stats": stats_clean,
            "footers": footers,
            "desc": desc,
            "curves": curves,
        }

    # 2) 시너지
    for t in lk.get("traits") or []:
        api = t.get("apiName") or ""
        name = (t.get("name") or "").strip()
        if not api or not name:
            continue
        tiers = []
        for e in t.get("effects") or []:
            m = e.get("minUnits") or 0
            if m <= 0:
                continue
            dtxt = fill_ko_clean(e.get("desc") or "", t)
            if dtxt:
                tiers.append([int(m), dtxt])
        desc = fill_ko_clean(t.get("desc") or "", t)
        post = fill_ko_clean(t.get("postTierDesc") or "", t)
        if not tiers and not desc:
            continue
        snap["traits"][api] = {
            "name": name,
            "desc": desc,
            "tiers": tiers,
            "post": post,
        }

    # 3) 아이템 (조합·유물·찬란·상징·지원)
    for it in lk.get("items") or []:
        api = it.get("apiName") or ""
        name = (it.get("name") or "").strip()
        if not api or not name:
            continue
        grp = D.item_group(it)
        tags = " ".join(it.get("tags") or [])
        if grp == "기타" and "Support" not in tags:
            continue
        stat_ln = fill_ko_clean(it.get("statLine") or "", it)
        desc = fill_ko_clean(it.get("desc") or "", it)
        if not stat_ln and not desc:
            continue
        snap["items"][api] = {
            "name": name,
            "group": grp,
            "stat": stat_ln,
            "desc": desc,
        }

    # 4) 증강
    for ag in lk.get("augments") or []:
        api = ag.get("apiName") or ""
        name = (ag.get("name") or "").strip()
        if not api or not name:
            continue
        desc = fill_ko_clean(ag.get("desc") or "", ag)
        if not desc:
            continue
        snap["augments"][api] = {
            "name": name,
            "desc": desc,
        }

    return snap


def extract_text_diff_clauses(old_text, new_text):
    """두 한국어 설명문에서 숫자가 실제로 바뀐 핵심 구절만 '문맥 A → B' 형태로 추출."""
    if not old_text or not new_text or old_text == new_text:
        return []
    # ' / ' 줄 구분자 및 문장 끝으로 분리 (320/440/2000 같은 성급 수치의 '/'는 절대 쪼개지 않음!)
    old_sents = [x.strip() for x in re.split(r"\s+/\s+|(?<=[.!?])\s+", old_text) if x.strip()]
    new_sents = [x.strip() for x in re.split(r"\s+/\s+|(?<=[.!?])\s+", new_text) if x.strip()]

    changes = []
    sm_s = difflib.SequenceMatcher(a=old_sents, b=new_sents, autojunk=False)
    for tag, i1, i2, j1, j2 in sm_s.get_opcodes():
        if tag == "equal":
            continue
        if tag == "replace" and (i2 - i1) == (j2 - j1):
            for s1, s2 in zip(old_sents[i1:i2], new_sents[j1:j2]):
                c = _diff_single_sentence(s1, s2)
                if c:
                    changes.extend(c)
        elif tag == "replace":
            s1 = " / ".join(old_sents[i1:i2])
            s2 = " / ".join(new_sents[j1:j2])
            c = _diff_single_sentence(s1, s2)
            if c:
                changes.extend(c)
            elif len(s2) <= 95:
                changes.append(f"효과 변경: {s2}")
        elif tag == "insert":
            added = " / ".join(new_sents[j1:j2])
            if re.search(r"\d", added) and len(added) <= 90:
                changes.append(f"추가: {added}")
        elif tag == "delete":
            removed = " / ".join(old_sents[i1:i2])
            if re.search(r"\d", removed) and len(removed) <= 90:
                changes.append(f"삭제: {removed}")
    return changes


def _diff_single_sentence(s1, s2):
    """한 문장 내에서 토큰(성급 숫자열 포함) diff를 추출해 읽기 쉬운 한국어 한 줄로 요약."""
    if re.sub(r"[\s.,·]+", "", s1) == re.sub(r"[\s.,·]+", "", s2):
        return []
    # 성급 숫자열(320/440/2000% 등)은 하나의 원자 토큰으로, 콤마/괄호는 숫자에 붙지 않게 분리
    tok_re = re.compile(r"\d+(?:,\d{3})*(?:\.\d+)?(?:/\d+(?:,\d{3})*(?:\.\d+)?)*%?|[^\s,()]+|[(),]")
    t1 = tok_re.findall(s1)
    t2 = tok_re.findall(s2)
    sm = difflib.SequenceMatcher(a=t1, b=t2, autojunk=False)
    diffs = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        a = " ".join(t1[i1:i2]).strip(" ,")
        b = " ".join(t2[j1:j2]).strip(" ,")
        if not a and not b:
            continue
        if not re.search(r"\d", a) and not re.search(r"\d", b):
            continue
        # 문맥 추출: 앞쪽 2~4단어 + 뒤쪽 1~2단어 (고립된 괄호/콤마 정리)
        pre_toks = [x for x in t2[max(0, j1 - 4):j1] if x not in (",", "(", ")")]
        post_toks = [x for x in t2[j2:min(len(t2), j2 + 2)] if x not in (",", "(", ")")]
        ctx_pre = " ".join(pre_toks).strip()
        ctx_post = " ".join(post_toks).strip()
        ctx_pre = re.sub(r"^(?:기본 지속 효과:|사용 시:|고유:|전투 시작:)\s*", "", ctx_pre).strip()
        if ctx_pre and ctx_post:
            snippet = f"{ctx_pre} {a} → {b} {ctx_post}"
        elif ctx_pre:
            snippet = f"{ctx_pre} {a} → {b}"
        else:
            snippet = f"{a} → {b} {ctx_post}".strip()
        snippet = re.sub(r"\s{2,}", " ", snippet).strip(" .,")
        if snippet and snippet not in diffs:
            diffs.append(snippet)
    return diffs


def translate_curve_key(ck):
    for tok, ko, is_pct in CURVE_TOKEN_KO:
        if tok.lower() in ck.lower():
            return ko, is_pct
    return ck, False


def diff_pbe_snapshots(old_snap, new_snap, reg):
    """두 PBE(또는 본섭↔PBE) 스냅샷의 게임플레이 증분 diff를 카드 섹션 구조로 반환."""
    sections_map = {"시너지": [], "챔피언": [], "아이템": [], "증강": [], "신규·삭제": []}

    # 1) 시너지 diff
    old_tr = old_snap.get("traits") or {}
    new_tr = new_snap.get("traits") or {}
    for api, nt in sorted(new_tr.items(), key=lambda kv: kv[1]["name"]):
        ot = old_tr.get(api)
        if not ot:
            continue
        lines = []
        o_tiers = {m: d for m, d in ot.get("tiers") or []}
        n_tiers = {m: d for m, d in nt.get("tiers") or []}
        for m in sorted(set(o_tiers) | set(n_tiers)):
            d1 = re.sub(r"^\(\d+\)\s*", "", o_tiers.get(m, "")).strip()
            d2 = re.sub(r"^\(\d+\)\s*", "", n_tiers.get(m, "")).strip()
            if d1 != d2:
                if d1 and d2:
                    cl = extract_text_diff_clauses(d1, d2)
                    if cl:
                        for c in cl:
                            lines.append(f"({m}) {c}")
                    elif re.search(r"\d", d1 + d2):
                        lines.append(f"({m}) {d2[:85]}")
                elif d2:
                    lines.append(f"({m}) 추가: {d2[:80]}")
        for field in ("desc", "post"):
            if ot.get(field) != nt.get(field):
                lines.extend(extract_text_diff_clauses(ot.get(field) or "", nt.get(field) or ""))
        # 중복 제거
        lines = list(dict.fromkeys(lines))
        if lines:
            ic, _ = lookup_icon(reg, nt["name"], "시너지")
            dirs = [infer_line_dir(ln) for ln in lines]
            sections_map["시너지"].append({
                "name": nt["name"],
                "icon": ic,
                "cost": None,
                "dir": aggregate_dirs(dirs),
                "lines": [{"text": ln, "dir": ld} for ln, ld in zip(lines[:5], dirs[:5])],
            })

    # 2) 챔피언 diff
    old_u = old_snap.get("units") or {}
    new_u = new_snap.get("units") or {}
    for api, nu in sorted(new_u.items(), key=lambda kv: (kv[1].get("cost", 9), kv[1]["name"])):
        ou = old_u.get(api)
        if not ou:
            continue
        lines = []
        os_, ns_ = ou.get("stats") or {}, nu.get("stats") or {}

        # 마나 묶어서 표기
        om0, om = os_.get("initialMana"), os_.get("mana")
        nm0, nm = ns_.get("initialMana"), ns_.get("mana")
        if (om0, om) != (nm0, nm) and nm is not None:
            lines.append(f"마나: {fmt_num(om0)}/{fmt_num(om)} → {fmt_num(nm0)}/{fmt_num(nm)}")

        # 나머지 기본 스탯
        for sk, lbl, _, _ in UNIT_STAT_SPECS:
            v1, v2 = os_.get(sk), ns_.get(sk)
            if v1 != v2 and v1 is not None and v2 is not None:
                lines.append(f"{lbl}: {fmt_num(v1)} → {fmt_num(v2)}")

        # 스킬 footer 수치 diff
        of_map = {f[0]: f for f in (ou.get("footers") or [])}
        nf_map = {f[0]: f for f in (nu.get("footers") or [])}
        footer_covered_pairs = []
        footer_covered_nums = set()
        for lbl, nf in nf_map.items():
            of = of_map.get(lbl)
            if of and of[1] != nf[1]:
                lines.append(f"{lbl}: {of[1]} → {nf[1]}")
                footer_covered_pairs.append((of[1], nf[1]))
                footer_covered_nums.add(of[1])
                footer_covered_nums.add(nf[1])
                for p in of[1].split("/") + nf[1].split("/"):
                    if p:
                        footer_covered_nums.add(p)
            elif of and of[1] == nf[1] and of[2] != nf[2]:
                if re.search(r"\d", of[2]) and re.search(r"\d", nf[2]):
                    lines.append(f"{lbl}: {of[2]} → {nf[2]}")

        # 스킬 desc diff (footer에 이미 나온 숫자는 중복 생략)
        if ou.get("desc") != nu.get("desc"):
            for cl in extract_text_diff_clauses(ou.get("desc") or "", nu.get("desc") or ""):
                # footer에 이미 같은 A → B 수치(또는 슬래시 전체)가 나왔으면 스킵
                if any(f"{a} → {b}" in cl for a, b in footer_covered_pairs):
                    continue
                if any(num in cl for num in footer_covered_nums if "/" in num):
                    continue
                # 화살표 양쪽 숫자가 모두 footer 슬래시 성분이면 중복
                m_lr = ARROW_RE.split(cl, maxsplit=1)
                if len(m_lr) == 2:
                    ml = list(NUM_SEQ_RE.finditer(m_lr[0]))
                    mr = list(NUM_SEQ_RE.finditer(m_lr[1]))
                    if ml and mr and ml[-1].group(1) in footer_covered_nums and mr[0].group(1) in footer_covered_nums:
                        continue
                lines.append(cl)

        # 폴백: stats + footer + desc 변화가 없는데 curveTable 숫자가 바뀐 경우 (예: 애쉬 12/12)
        if not lines:
            oc, nc = ou.get("curves") or {}, nu.get("curves") or {}
            for ck in sorted(set(oc) | set(nc)):
                if oc.get(ck) == nc.get(ck):
                    continue
                v1_str = fmt_curve_vals(oc.get(ck), is_pct=False)
                v2_str = fmt_curve_vals(nc.get(ck), is_pct=False)
                if v1_str == v2_str or not v1_str or not v2_str:
                    continue
                ko_lbl, is_pct = translate_curve_key(ck)
                if is_pct:
                    v1_str = fmt_curve_vals(oc.get(ck), is_pct=True)
                    v2_str = fmt_curve_vals(nc.get(ck), is_pct=True)
                lines.append(f"{ko_lbl}: {v1_str} → {v2_str}")

        lines = list(dict.fromkeys(lines))
        if lines:
            # 변신 폼 등으로 한국어 이름이 같은 유닛(예: 쉬바나)은 기존 항목에 병합
            existing = next((x for x in sections_map["챔피언"] if x["name"] == nu["name"]), None)
            if existing:
                seen_txt = {ln["text"] for ln in existing["lines"]}
                for ln in lines:
                    if ln not in seen_txt and len(existing["lines"]) < 5:
                        existing["lines"].append({"text": ln, "dir": infer_line_dir(ln)})
                        seen_txt.add(ln)
                existing["dir"] = aggregate_dirs([ln["dir"] for ln in existing["lines"]])
            else:
                ic, cost = lookup_icon(reg, nu["name"], "챔피언")
                dirs = [infer_line_dir(ln) for ln in lines]
                sections_map["챔피언"].append({
                    "name": nu["name"],
                    "icon": ic,
                    "cost": cost or nu.get("cost"),
                    "dir": aggregate_dirs(dirs),
                    "lines": [{"text": ln, "dir": ld} for ln, ld in zip(lines[:5], dirs[:5])],
                })

    # 3) 아이템 diff
    old_i = old_snap.get("items") or {}
    new_i = new_snap.get("items") or {}
    for api, ni in sorted(new_i.items(), key=lambda kv: (kv[1].get("group", ""), kv[1]["name"])):
        oi = old_i.get(api)
        if not oi:
            continue
        lines = []
        if oi.get("stat") != ni.get("stat"):
            lines.extend(extract_text_diff_clauses(oi.get("stat") or "", ni.get("stat") or ""))
        if oi.get("desc") != ni.get("desc"):
            lines.extend(extract_text_diff_clauses(oi.get("desc") or "", ni.get("desc") or ""))
        lines = list(dict.fromkeys(lines))
        if lines:
            ic, _ = lookup_icon(reg, ni["name"], "아이템")
            dirs = [infer_line_dir(ln) for ln in lines]
            sections_map["아이템"].append({
                "name": ni["name"],
                "icon": ic,
                "cost": None,
                "dir": aggregate_dirs(dirs),
                "lines": [{"text": ln, "dir": ld} for ln, ld in zip(lines[:4], dirs[:4])],
            })

    # 4) 증강 diff + 신규/삭제
    old_a = old_snap.get("augments") or {}
    new_a = new_snap.get("augments") or {}
    for api, na in sorted(new_a.items(), key=lambda kv: kv[1]["name"]):
        oa = old_a.get(api)
        if not oa:
            ic, _ = lookup_icon(reg, na["name"], "증강")
            sections_map["신규·삭제"].append({
                "name": na["name"],
                "icon": ic,
                "cost": None,
                "dir": "buff",
                "lines": [{"text": f"신규 증강: {na['desc'][:95]}", "dir": "buff"}],
            })
            continue
        if oa.get("desc") != na.get("desc"):
            lines = list(dict.fromkeys(extract_text_diff_clauses(oa.get("desc") or "", na.get("desc") or "")))
            if lines:
                ic, _ = lookup_icon(reg, na["name"], "증강")
                dirs = [infer_line_dir(ln) for ln in lines]
                sections_map["증강"].append({
                    "name": na["name"],
                    "icon": ic,
                    "cost": None,
                    "dir": aggregate_dirs(dirs),
                    "lines": [{"text": ln, "dir": ld} for ln, ld in zip(lines[:4], dirs[:4])],
                })

    for api, oa in sorted(old_a.items(), key=lambda kv: kv[1]["name"]):
        if api not in new_a:
            ic, _ = lookup_icon(reg, oa["name"], "증강")
            sections_map["신규·삭제"].append({
                "name": oa["name"],
                "icon": ic,
                "cost": None,
                "dir": "nerf",
                "lines": [{"text": "증강 제거됨", "dir": "nerf"}],
            })

    sections = []
    for cat in sorted(sections_map.keys(), key=lambda c: CAT_ORDER.get(c, 99)):
        if sections_map[cat]:
            sections.append({"title": cat, "items": sections_map[cat]})
    return sections


def parse_pbe_release_label(release):
    """'rls-19.2.0.6133309.Set19.Shipping.pbe' -> ('19.2', '6133309')"""
    m = re.search(r"rls-(\d+\.\d+)\.\d+\.(\d+)", release or "")
    if m:
        return m.group(1), m.group(2)
    m2 = re.search(r"(\d+\.\d+)", release or "")
    return (m2.group(1) if m2 else f"{setinfo.NUM}.x"), ""


def build_pbe_payload(release, sections, baseline_note=None):
    ver, build_no = parse_pbe_release_label(release)
    dt = now_kst()
    date_lbl = f"{dt.month}/{dt.day:02d}"
    meta_parts = [date_lbl]
    if build_no:
        meta_parts.append(f"빌드 {build_no}")
    if baseline_note:
        meta_parts.append(baseline_note)
    return {
        "kind": "pbe",
        "title": f"TFT {ver} PBE 변경 감지",
        "badge": "PBE 예고",
        "date_label": " · ".join(meta_parts),
        "meta_right": f"{dt.strftime('%H:%M')} 감지 · 출처 MetaTFT PBE",
        "footer_left": "PBE 테스트 서버 자동 감지 · 본섭 적용 시 수치가 달라질 수 있음",
        "sections": sections,
    }


# ---------------------------------------------------------------------------
# 페이지 분할 (긴 패치도 디스코드에서 선명하게 보이도록 균형 분할)
# ---------------------------------------------------------------------------

def group_changes(sections):
    """대상별 변경 내역은 함께 유지하고 방향 → 종류 순으로 정렬한다."""
    groups = {key: [] for key in ("buff", "nerf", "adjust", "roster")}
    fixes = []
    for sec in sections:
        if sec.get("compact"):
            fixes.append(sec)
            continue
        buckets = {}
        for item in sec["items"]:
            direction = item.get("dir")
            if sec["title"] == "신규·삭제":
                direction = "roster"
            elif direction not in ("buff", "nerf"):
                direction = "adjust"
            buckets.setdefault(direction, []).append(item)
        for direction, items in buckets.items():
            groups[direction].append({**sec, "group": direction, "items": items})
    order = {"챔피언": 0, "시너지": 1, "아이템": 2, "증강": 3}
    return [s for group in groups.values() for s in sorted(group, key=lambda s: order.get(s["title"], 4))] + fixes


def paginate_payload(payload, max_weight=34):
    """카드 1장이 너무 세로로 길어지거나 마지막 장이 지나치게 비지 않게 균형 분할."""
    sections = group_changes(payload.get("sections") or [])
    if not sections:
        return []

    def item_weight(it, compact=False):
        if compact:
            return 0.65
        return 0.85 + 0.65 * max(1, len(it.get("lines") or []))

    # 큰 패치는 방향이 바뀔 때 새 장을 쓰고, 짧은 추가 패치는 한 장에 담는다.
    import math
    from itertools import groupby

    def weight(sec):
        return 1.3 + sum(item_weight(it, sec.get("compact")) for it in sec["items"])

    limit = max_weight * 1.18
    batches = []
    for _, group in groupby(sections, key=lambda s: s.get("group")):
        group = list(group)
        size = sum(map(weight, group))
        if batches and (sum(map(weight, batches[-1])) + size <= limit or size < max_weight * 0.35):
            batches[-1].extend(group)
        else:
            batches.append(group)

    pages = []
    for batch in batches:
        remaining = sum(map(weight, batch))
        page = []
        used = 0
        for sec in batch:
            compact = bool(sec.get("compact"))
            items = sec["items"]
            start = 0
            while start < len(items):
                rest = 1.3 + sum(item_weight(it, compact) for it in items[start:])
                # 같은 종류를 되도록 통째로 넘겨 마지막 한두 행만 다음 장에 남기지 않는다.
                if page and used + rest > limit and (rest <= limit or used >= max_weight * 0.7):
                    pages.append(page)
                    remaining -= used
                    page, used = [], 0
                end = start
                if used + rest <= limit:
                    end = len(items)
                    used += rest
                else:
                    target = remaining / max(1, math.ceil(remaining / max_weight))
                    used += 1.3
                    while end < len(items):
                        w = item_weight(items[end], compact)
                        if end > start and used + w > target:
                            break
                        used += w
                        end += 1
                part = {**sec, "items": items[start:end]}
                if start:
                    part["title"] += " (계속)"
                if end < len(items):
                    part.pop("extra_count", None)
                page.append(part)
                start = end
                if start < len(items):
                    pages.append(page)
                    remaining += 1.3 - used
                    page, used = [], 0
        if page:
            pages.append(page)

    out = []
    tot = len(pages)
    # 실제 분할이 끝난 후 목차를 계산해 모든 카드에서 원하는 장을 바로 찾게 한다.
    index = {}
    for pi, secs in enumerate(pages, 1):
        for sec in secs:
            key = sec.get("group", "fix")
            entry = index.setdefault(key, {"count": 0, "first": pi, "last": pi})
            entry["count"] += len(sec["items"]) + sec.get("extra_count", 0)
            entry["last"] = pi
    for pi, secs in enumerate(pages, 1):
        p = dict(payload)
        p["sections"] = secs
        p["group_index"] = index
        p["page"] = pi
        p["total_pages"] = tot
        out.append(p)
    return out


# ---------------------------------------------------------------------------
# 렌더링 & 웹후크 전송
# ---------------------------------------------------------------------------

def patch_brief(payload):
    """한 화면에 담을 변경. 본섭 공략의 덱 이름은 노출 순서에만 사용한다."""
    items = [(s["title"], it) for s in payload["sections"] if not s.get("compact") for it in s["items"]]
    by_name = {it["name"]: it for _, it in items}
    # 19.2 정규 공지용 편집본. 추가 패치나 원문 수치가 바뀐 경우에는 자동 요약으로 돌아간다.
    if payload.get("kind") == "live" and payload.get("title") == "TFT 19.2 패치 노트" and payload.get("badge") == "본섭 패치":
        checks = {
            "애쉬": ["적중 시 효과 계수: 60% → 45%"],
            "그레이브즈": ["적중 시 효과 계수: 60% → 40%"],
            "케일": ["스킬 지속시간: 4초 → 4.5초"],
            "징크스": ["미사일당 피해량: 공격력 43/65 → 공격력 45/68"],
            "잭스": ["EDM 레이저 피해량: 주문력 50/75/115 → 주문력 42/63/100"],
            "클래식": ["체력 회복량: 10% → 8%", "피해 증폭: 35% → 38%"],
            "별의 힘": ["일시적으로 비활성화되었습니다. 19.3 패치에서 개편될 예정입니다."],
        }
        if all(any(phrase in ln["text"] for ln in by_name.get(n, {}).get("lines", []))
               for n, phrases in checks.items() for phrase in phrases):
            return {
                "headline": "애쉬·그레이브즈, 적중 효과 하향",
                "lead": "스킬로 쏘는 화살과 탄환의 적중 시 효과 계수가 애쉬는 60% → 45%, 그레이브즈는 60% → 40%로 줄어요.",
                "rows": [
                    {"group": key, "icon": by_name[name]["icon"], "name": label, "text": text}
                    for key, name, label, text in [
                        ("buff", "케일", "신속타격대·펜타킬 케일", "스킬 지속시간 4초 → 4.5초"),
                        ("buff", "징크스", "재즈·Ionic Spark 징크스", "2성 미사일 한 발당 공격력 계수 65 → 68"),
                        ("nerf", "잭스", "경호대 잭스", "3성 EDM 레이저 주문력 계수 115 → 100"),
                        ("adjust", "클래식", "클래식", "4명은 회복량 10% → 8%, 6명은 피해 증폭 35% → 38%"),
                        ("adjust", "별의 힘", "별의 힘", "19.3 개편 전까지 증강 선택지에서 빠져요."),
                    ]
                ],
            }

    # 자동 공지에는 원문에 없는 승률·순위 예측을 넣지 않는다. 수치가 없는 설명 조각은 이름만 요약한다.
    meta_file = ROOT / "site" / "meta.json"
    decks = json.loads(meta_file.read_text("utf-8"))["decks"] if meta_file.exists() else []

    def usable(line):
        left, arrow, right = line.partition(" → ")
        return arrow and re.search(r"\d", left.split(":")[-1]) and re.search(r"\d", right)

    rows = []
    for cat, it in items:
        name = it["name"]
        lines = [ln["text"] for ln in it["lines"]]
        group = it.get("dir")
        if cat == "신규·삭제":
            group = "roster"
        elif group not in ("buff", "nerf"):
            group = "adjust"
        numeric = [ln for ln in lines if usable(ln) and len(ln) <= 60]
        mixed = {ln["dir"] for ln in it["lines"]} >= {"buff", "nerf"}
        text = next((ln for ln in lines if "비활성화" in ln and len(ln) <= 60), "")
        if not text and mixed:
            pair = [next((ln["text"] for ln in it["lines"] if ln["dir"] == direction
                          and len(ln["text"]) <= 38), "") for direction in ("buff", "nerf")]
            text = " · ".join(pair) if all(pair) else "상향과 하향이 함께 적용돼요."
        if not text and numeric:
            text = numeric[0]
        if not text and payload["kind"] == "live":
            text = next((ln for ln in lines if len(ln) <= 58 and ln.endswith(("다.", "삭제", "제거"))), "")
        if not text:
            if group == "roster":
                text = "신규 증강" if it.get("dir") == "buff" else "증강 삭제"
            else:
                text = f"{cat} 설명 변경"
                group = "adjust"
        # 대표 덱의 캐리와 특성, 명확한 수치 변화, 일시 비활성화를 우선한다.
        related = [d for d in decks if cat in ("챔피언", "시너지") and f" {name} " in (" " + d["name"] + " ")
                   and (cat == "시너지" or any(b.get("u") == name for b in d["board"]))]
        popular = max(related, key=lambda d: d.get("n", 0), default=None)
        priority = (int("비활성화" in text), bool(numeric), not text.startswith("[3성]"),
                    bool(popular), (popular or {}).get("n", 0), cat in ("챔피언", "시너지"))
        label = popular["name"] if popular and numeric and cat == "챔피언" and len(popular["name"]) <= 18 else name
        rows.append((priority, {"group": group, "name": label, "icon": it.get("icon"), "text": text}))
    ranked = [r for _, r in sorted(rows, key=lambda pair: pair[0], reverse=True)]
    order = ["buff", "nerf", "adjust", "roster"]
    # 1차로 방향마다 한 항목씩 확보하고 남은 자리를 채운다.
    chosen = []
    for row in ranked:
        if not any(r["group"] == row["group"] for r in chosen):
            chosen.append(row)
    chosen += [r for r in ranked if r not in chosen][:5 - len(chosen)]
    chosen.sort(key=lambda row: order.index(row["group"]))
    if not chosen:
        bugs = [i["lines"][0]["text"] for s in payload["sections"] for i in s["items"]]
        return {"headline": "버그 수정", "lead": "", "rows": [
            {"group": "fix", "name": "버그 수정", "text": text if len(text) <= 90 else text[:89] + "…"} for text in bugs[:3]]}
    labels = {"buff": "상향", "nerf": "하향", "adjust": "조정", "roster": "신규·삭제"}
    top = ranked[0]
    other = next((r for r in ranked if r["group"] != top["group"]), None)
    headline = f"{top['name']} {labels[top['group']]}"
    if other:
        headline += f" · {other['name']} {labels[other['group']]}"
    if all(r["text"].endswith("설명 변경") for r in ranked):
        headline = "설명 변경 · 수치 비교 불가"
        chosen = [{"group": "adjust", "name": cat, "text": " · ".join(
            it["name"] for c, it in items if c == cat
        )} for cat in dict.fromkeys(c for c, _ in items)]
        for row in chosen:
            if len(row["text"]) > 60:
                row["text"] = row["text"][:55].rsplit(" · ", 1)[0] + " 등"
        chosen = chosen[:5]
    return {"headline": headline, "lead": "", "rows": chosen}


def render_patch_cards(payload, out_dir, prefix):
    pages = paginate_payload(payload)
    if not pages:
        return []
    out_dir.mkdir(parents=True, exist_ok=True)
    src = out_dir / f"{prefix}_payload.json"
    png = out_dir / f"{prefix}_brief.png"
    pdf = out_dir / f"{prefix}_details.pdf"
    src.write_text(json.dumps({"brief": patch_brief(payload), "pages": pages}, ensure_ascii=False), "utf-8")
    subprocess.run(["node", str(ROOT / "scripts" / "render_patch_card.js"), str(src), str(png), str(pdf)], check=True)
    return [png, pdf]


def post_discord_report(webhook_url, files):
    """패치당 메시지 하나. 요약 이미지만 바로 보이고 상세 PDF는 필요할 때 연다."""
    boundary = f"----LolchePatch{time.time_ns()}"
    body = bytearray()
    body.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="payload_json"\r\n'.encode())
    body.extend(b'Content-Type: application/json\r\n\r\n')
    body.extend(json.dumps({"attachments": [
        {"id": idx, "filename": f.name, "description": "핵심 요약" if f.suffix == ".png" else "상향·하향·조정 상세 내역"}
        for idx, f in enumerate(files)
    ]}).encode())
    body.extend(b"\r\n")
    for idx, path in enumerate(files):
        mime = {".png": "image/png", ".pdf": "application/pdf"}[path.suffix]
        body.extend(f"--{boundary}\r\n".encode())
        body.extend(f'Content-Disposition: form-data; name="files[{idx}]"; filename="{path.name}"\r\n'.encode())
        body.extend(f"Content-Type: {mime}\r\n\r\n".encode())
        body.extend(path.read_bytes())
        body.extend(b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(webhook_url, data=bytes(body), headers={
        "Content-Type": f"multipart/form-data; boundary={boundary}",
        "User-Agent": "LolcheNotePatchBot/1.0",
    }, method="POST")
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.status


# ---------------------------------------------------------------------------
# 상태 저장 · 메인 오케스트레이션
# ---------------------------------------------------------------------------

def load_state():
    if STATE_FILE.exists():
        return json.loads(STATE_FILE.read_text("utf-8"))
    return {}


def save_state(st):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(st, ensure_ascii=False, indent=2) + "\n", "utf-8")


def load_pbe_snap():
    if PBE_SNAP_FILE.exists():
        return json.loads(PBE_SNAP_FILE.read_text("utf-8"))
    return None


def save_pbe_snap(snap):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PBE_SNAP_FILE.write_text(json.dumps(snap, ensure_ascii=False, separators=(",", ":")), "utf-8")


def main():
    ap = argparse.ArgumentParser(description="TFT 본섭 패치 노트 & PBE 변경 감지 디스코드 리포트")
    ap.add_argument("--mode", choices=["auto", "live", "pbe", "pbe-demo"], default="auto",
                    help="auto(본섭+PBE 자동감지) / live(본섭 강제) / pbe(PBE 감지) / pbe-demo(MetaTFT live↔PBE 시안)")
    ap.add_argument("--live-id", type=int, default=None, help="특정 롤체지지 패치노트 ID 강제 지정 (예: 588)")
    ap.add_argument("--check-only", action="store_true",
                    help="변경 여부만 검사 (변경 있음: exit 0, 변경 없음: exit 10)")
    ap.add_argument("--init-baseline", action="store_true",
                    help="현재 최신 본섭 패치 ID와 PBE 스냅샷을 기준선으로만 저장 (전송 안 함)")
    ap.add_argument("--dry-run", action="store_true", help="디스코드 전송 없이 PNG와 PDF만 렌더링")
    ap.add_argument("--no-save", action="store_true", help="patch_state.json / pbe_snapshot.json 저장 생략")
    ap.add_argument("--out-dir", default="/tmp/discord-patch", help="PNG 출력 디렉토리")
    args = ap.parse_args()

    out_dir = Path(args.out_dir)
    reg = load_icon_registry()
    state = load_state()

    # 0) 기준선 초기화 모드
    if args.init_baseline:
        plist = fetch_live_patch_list()
        if plist:
            top = plist[0]
            det = fetch_live_patch_detail(top["id"])
            state["last_live_id"] = top["id"]
            state["last_live_version"] = top.get("patchVersion") or ""
            state["last_live_hash"] = sha256_obj(det.get("content") or {})
            state["last_live_sections"] = list((det.get("content") or {}).keys())
            print(f"본섭 기준선 저장: id={top['id']} ({top.get('patchVersion')})")
        sn, lk = fetch_latest_pbe_lookup()
        if lk:
            snap = extract_pbe_snapshot(lk, sn)
            save_pbe_snap(snap)
            state["last_pbe_set"] = sn
            state["last_pbe_release"] = snap["release"]
            state["last_pbe_hash"] = sha256_obj({k: snap[k] for k in ("units", "traits", "items", "augments")})
            print(f"PBE 기준선 저장: set{sn} {snap['release']}")
        state["updated_kst"] = now_kst().isoformat(timespec="seconds")
        save_state(state)
        return

    # 시안 전용: MetaTFT latest(19.1) vs pbe(19.2) 비교 카드 생성
    if args.mode == "pbe-demo":
        sn, pbe_lk = fetch_latest_pbe_lookup()
        live_lk = get_json(MT_LOOKUP.format(n=sn, kind="latest"), timeout=60)
        old_snap = extract_pbe_snapshot(live_lk, sn)
        new_snap = extract_pbe_snapshot(pbe_lk, sn)
        sections = diff_pbe_snapshots(old_snap, new_snap, reg)
        payload = build_pbe_payload(new_snap["release"], sections, baseline_note="본섭 대비")
        files = render_patch_cards(payload, out_dir, "pbe_demo")
        print(f"PBE DEMO 완료: 파일 {len(files)}개 -> {[str(p) for p in files]}")
        return

    jobs = []  # list of (prefix, payload, on_success_updater)
    silent_updates = False

    # 1) 본섭 패치 확인
    if args.mode in ("auto", "live"):
        try:
            plist = fetch_live_patch_list()
        except Exception as e:
            print(f"[경고] 롤체지지 패치 목록 조회 실패: {e}", file=sys.stderr)
            plist = []

        if plist:
            target = None
            if args.live_id is not None:
                target = next((x for x in plist if x.get("id") == args.live_id), {"id": args.live_id, "patchVersion": ""})
            else:
                target = plist[0]

            tid = target["id"]
            last_id = state.get("last_live_id")
            force = args.mode == "live"

            if force or last_id is None or tid > last_id:
                det = fetch_live_patch_detail(tid)
                content = det.get("content") or {}
                chash = sha256_obj(content)
                if last_id is None and not force:
                    # 최초 실행: 기준선만 기록
                    state["last_live_id"] = tid
                    state["last_live_version"] = target.get("patchVersion") or ""
                    state["last_live_hash"] = chash
                    state["last_live_sections"] = list(content.keys())
                    silent_updates = True
                    print(f"본섭 최초 기준선 설정: id={tid} ({target.get('patchVersion')})")
                else:
                    payload = build_live_patch_payload(target, det, reg)
                    if payload["sections"]:
                        def _upd_live(tid=tid, ver=target.get("patchVersion") or "", chash=chash, keys=list(content.keys())):
                            state["last_live_id"] = tid
                            state["last_live_version"] = ver
                            state["last_live_hash"] = chash
                            state["last_live_sections"] = keys
                        jobs.append((f"live_{tid}", payload, _upd_live))
                    else:
                        state["last_live_id"] = tid
                        state["last_live_version"] = target.get("patchVersion") or ""
                        state["last_live_hash"] = chash
                        state["last_live_sections"] = list(content.keys())
                        silent_updates = True
            elif tid == last_id:
                # 같은 패치 ID에 추가 패치 섹션이 덧붙여졌는지 확인
                det = fetch_live_patch_detail(tid)
                content = det.get("content") or {}
                chash = sha256_obj(content)
                if state.get("last_live_hash") and chash != state["last_live_hash"]:
                    prev_secs = set(state.get("last_live_sections") or [])
                    new_secs = [k for k in content.keys() if k not in prev_secs]
                    if new_secs:
                        payload = build_live_patch_payload(target, det, reg, only_sections=set(new_secs))
                        if payload["sections"]:
                            def _upd_live_append(chash=chash, keys=list(content.keys())):
                                state["last_live_hash"] = chash
                                state["last_live_sections"] = keys
                            jobs.append((f"live_{tid}_upd", payload, _upd_live_append))
                        else:
                            state["last_live_hash"] = chash
                            state["last_live_sections"] = list(content.keys())
                            silent_updates = True
                    else:
                        state["last_live_hash"] = chash
                        silent_updates = True

    # 2) PBE 변경 감지 확인
    if args.mode in ("auto", "pbe"):
        sn, pbe_lk = fetch_latest_pbe_lookup()
        if pbe_lk:
            new_snap = extract_pbe_snapshot(pbe_lk, sn)
            new_rel = new_snap["release"]
            new_hash = sha256_obj({k: new_snap[k] for k in ("units", "traits", "items", "augments")})
            old_snap = load_pbe_snap()

            if old_snap is None:
                if not args.no_save and not args.check_only:
                    save_pbe_snap(new_snap)
                state["last_pbe_set"] = sn
                state["last_pbe_release"] = new_rel
                state["last_pbe_hash"] = new_hash
                silent_updates = True
                print(f"PBE 최초 기준선 설정: set{sn} {new_rel}")
            elif new_rel != state.get("last_pbe_release") or new_hash != state.get("last_pbe_hash"):
                # 세트가 바뀌었으면 새 세트 PBE 시작 — 전부 diff하면 너무 길어지므로 기준선 갱신
                if old_snap.get("set") != sn:
                    if not args.no_save and not args.check_only:
                        save_pbe_snap(new_snap)
                    state["last_pbe_set"] = sn
                    state["last_pbe_release"] = new_rel
                    state["last_pbe_hash"] = new_hash
                    silent_updates = True
                    print(f"새 세트 PBE 감지 (set{sn} {new_rel}) -> 기준선 전환")
                else:
                    sections = diff_pbe_snapshots(old_snap, new_snap, reg)
                    if sections:
                        payload = build_pbe_payload(new_rel, sections)
                        def _upd_pbe(snap=new_snap, sn=sn, rel=new_rel, nh=new_hash):
                            if not args.no_save:
                                save_pbe_snap(snap)
                            state["last_pbe_set"] = sn
                            state["last_pbe_release"] = rel
                            state["last_pbe_hash"] = nh
                        jobs.append((f"pbe_{parse_pbe_release_label(new_rel)[1] or 'new'}", payload, _upd_pbe))
                    else:
                        print(f"PBE 빌드 변경({new_rel}) 감지됐으나 게임플레이 수치 변화 없음 -> 알림 생략")
                        if not args.no_save and not args.check_only:
                            save_pbe_snap(new_snap)
                        state["last_pbe_set"] = sn
                        state["last_pbe_release"] = new_rel
                        state["last_pbe_hash"] = new_hash
                        silent_updates = True

    if args.check_only:
        if jobs:
            print("변경 감지됨:", [f"{p} ({pl['title']})" for p, pl, _ in jobs])
            sys.exit(0)
        if silent_updates and not args.no_save:
            state["updated_kst"] = now_kst().isoformat(timespec="seconds")
            save_state(state)
        print("새로운 본섭 패치 또는 PBE 게임플레이 변경 없음")
        sys.exit(10)

    if not jobs:
        if silent_updates and not args.no_save:
            state["updated_kst"] = now_kst().isoformat(timespec="seconds")
            save_state(state)
        print("전송할 새 패치·PBE 변경 없음")
        return

    webhook_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    if not args.dry_run and not webhook_url:
        print("오류: DISCORD_WEBHOOK_URL 환경변수가 없어요 (--dry-run 으로 확인 가능)", file=sys.stderr)
        sys.exit(1)

    all_files = []
    for prefix, payload, updater in jobs:
        files = render_patch_cards(payload, out_dir, prefix)
        print(f"렌더링 완료 ({payload['title']}): 파일 {len(files)}개")
        if not args.dry_run and files:
            status = post_discord_report(webhook_url, files)
            print(f"디스코드 전송 완료 ({payload['title']}): HTTP {status}")
        updater()
        sent_log = state.get("sent_log") or []
        sent_log.insert(0, {
            "at": now_kst().isoformat(timespec="seconds"),
            "kind": payload["kind"],
            "title": payload["title"],
            "pages": 1, "details": "pdf",
            "dry_run": bool(args.dry_run),
        })
        state["sent_log"] = sent_log[:30]
        all_files.extend(files)

    if not args.no_save:
        state["updated_kst"] = now_kst().isoformat(timespec="seconds")
        save_state(state)

    if args.dry_run:
        print(f"DRY RUN 완료: {[str(p) for p in all_files]}")


if __name__ == "__main__":
    main()
