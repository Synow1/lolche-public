#!/usr/bin/env python3
"""롤체(TFT) 티어 타임라인 바 차트 레이스용 프레임 정밀 효과음 합성기 (v4 소프트 우드 + CC0 추월 · stdlib 전용).

사용법:
    python3 scripts/synth_bar_race_audio.py <race.html|data.json> <out.wav>
    python3 scripts/synth_bar_race_audio.py <race.html> <out.wav> --mux <in.mp4> <out.mp4>

사운드 디자인 (Warm Acoustic Studio v4):
  - One Hero Per Beat: 승급 > 합류 > (1등 별도음 옵션) > 추월 > 일반 판 순으로 한 박자당 1개 큐만 재생
  - 1등 별도음은 기본 꺼짐 -> 1등도 순방 상위 음정(E5)으로 자연스럽게 통일 (--first-cue로 켜기 가능)
  - 순방(1~4등): 노이즈 클릭 0%의 둥근 로즈우드 마림바 톤 (E5/D5/C5 × 티어 스케일)
  - 하위(5~8등): 부드럽고 낮은 목재 탭 (B3/A3/G3/F3)
  - 합류(JOIN): 잔잔한 목재 2음 상승 (G4 -> C5)
  - 추월(PASS): Kenney UI Audio CC0 실샘플(maximize-008, 2.4kHz 웜 로우패스) — 휙휙 노이즈 없음
  - 티어 승급(TIERUP): 브론즈·실버는 담백한 2음 마림바, 골드+는 포근한 2음 펠트 피아노 5도 케이던스
  - 피날레(RACE_DUR): 따뜻한 어쿠스틱 펠트 피아노 오픈 Csus2 해결 화음
  - 마스터 체인: 45Hz HP -> 4kHz 웜 LP(Q=0.65) -> 0.40s 목재 룸 리버브 -> 소프트 컴프레서
"""
import argparse
from array import array
import json
import math
from pathlib import Path
import random
import re
import struct
import subprocess
import wave

SR = 48000
TWO_PI = 2.0 * math.pi
TIER_ORDER = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER"]
HIGH_TIERS = {"GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"}
TIER_SCALE = {
    "IRON": 0.94, "BRONZE": 0.97, "SILVER": 1.00, "GOLD": 1.04,
    "PLATINUM": 1.08, "EMERALD": 1.12, "DIAMOND": 1.16, "MASTER": 1.20,
    "GRANDMASTER": 1.20, "CHALLENGER": 1.20,
}
TIER_ROOT = {
    "BRONZE": 261.63, "SILVER": 293.66, "GOLD": 329.63,
    "PLATINUM": 392.00, "EMERALD": 440.00, "DIAMOND": 493.88,
    "MASTER": 523.25, "GRANDMASTER": 523.25, "CHALLENGER": 523.25,
}
SFX_DIR = Path(__file__).resolve().parent / "sfx"
CC0_PASS_WAV = SFX_DIR / "kenney_maximize_008.wav"


def load_race_data(src_path):
    txt = Path(src_path).read_text("utf-8")
    if str(src_path).endswith(".json"):
        return json.loads(txt)
    m = re.search(r"const DATA = (\{.*?\});\n", txt)
    if not m:
        raise RuntimeError(f"DATA JSON을 찾지 못했어요: {src_path}")
    return json.loads(m.group(1))


def load_mono_wav(wav_path):
    """16-bit PCM WAV를 [-1.0..1.0] mono float 배열과 샘플레이트로 로드."""
    p = Path(wav_path)
    if not p.exists():
        return None, SR
    with wave.open(str(p), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        n = wf.getnframes()
        raw = wf.readframes(n)
    if sw != 2:
        raise RuntimeError(f"지원하지 않는 WAV 비트 깊이({sw * 8}-bit): {p}")
    vals = struct.unpack(f"<{n * ch}h", raw)
    inv = 1.0 / 32768.0
    if ch == 1:
        return array("f", (v * inv for v in vals)), sr
    out = array("f", [0.0]) * n
    for i in range(n):
        acc = 0.0
        base = i * ch
        for c in range(ch):
            acc += vals[base + c]
        out[i] = (acc / ch) * inv
    return out, sr


def epoch_to_sec(ms, time_map, race_dur):
    if ms <= time_map[0][1]:
        return 0.0
    if ms >= time_map[-1][1]:
        return float(race_dur)
    lo, hi = 0, len(time_map) - 1
    while lo + 1 < hi:
        mid = (lo + hi) >> 1
        if time_map[mid][1] <= ms:
            lo = mid
        else:
            hi = mid
    s0, t0 = time_map[lo]
    s1, t1 = time_map[hi]
    u = (ms - t0) / (t1 - t0) if t1 > t0 else 0.0
    return s0 + (s1 - s0) * u


def pan_gains(pan):
    """Web Audio StereoPannerNode (clamped [-0.45..+0.45]) equal-power gains."""
    p = max(-0.45, min(0.45, pan))
    ang = (p + 1.0) * (math.pi * 0.25)
    return math.cos(ang), math.sin(ang)


def mix_mono_routed(dry_l, dry_r, rev_l, rev_r, start_idx, sig, pan=0.0, send=0.16):
    """모노 신호를 드라이(패닝 적용) + 룸 리버브 센드 버스에 동시 믹싱."""
    n_tot = len(dry_l)
    n = len(sig)
    if start_idx >= n_tot or start_idx + n <= 0:
        return
    i0 = max(0, -start_idx)
    i1 = min(n, n_tot - start_idx)
    gl, gr = pan_gains(pan)
    if send > 0.0:
        sl = gl * send
        sr = gr * send
        for i in range(i0, i1):
            v = sig[i]
            j = start_idx + i
            dry_l[j] += v * gl
            dry_r[j] += v * gr
            rev_l[j] += v * sl
            rev_r[j] += v * sr
    else:
        for i in range(i0, i1):
            v = sig[i]
            j = start_idx + i
            dry_l[j] += v * gl
            dry_r[j] += v * gr


def biquad_coeffs(ftype, fc, q=0.70710678):
    fc_c = max(15.0, min(fc, SR * 0.45))
    w0 = TWO_PI * fc_c / SR
    cosw = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * max(0.05, q))
    if ftype == "lp":
        b0 = (1.0 - cosw) * 0.5
        b1 = 1.0 - cosw
        b2 = b0
    else:  # hp
        b0 = (1.0 + cosw) * 0.5
        b1 = -(1.0 + cosw)
        b2 = b0
    a0 = 1.0 + alpha
    a1 = -2.0 * cosw
    a2 = 1.0 - alpha
    inv_a0 = 1.0 / a0
    return b0 * inv_a0, b1 * inv_a0, b2 * inv_a0, a1 * inv_a0, a2 * inv_a0


def apply_biquad_inplace(buf, ftype, fc, q=0.70710678):
    b0, b1, b2, a1, a2 = biquad_coeffs(ftype, fc, q)
    z1 = 0.0
    z2 = 0.0
    for i in range(len(buf)):
        x = buf[i]
        y = b0 * x + z1
        z1 = b1 * x - a1 * y + z2
        z2 = b2 * x - a2 * y
        buf[i] = y


def synth_wood_tone(freq, dur=0.095, gain=0.18, overtone=0.13, attack=0.0035, bend=1.018):
    """v4 둥근 로즈우드 마림바 톤 (노이즈 0%, 부드러운 3.5ms 어택, 3.98배음 선택)."""
    n = max(8, int(round(dur * SR)))
    att = max(1, int(round(attack * SR)))
    bend_n = max(1, int(round(min(0.014, dur * 0.25) * SR)))
    inv_sr = 1.0 / SR

    # Web Audio exponentialRampToValueAtTime(0.0001, dur) 정확 재현
    dec_len = max(1, n - att)
    dec_mult = (0.0001 / max(1e-4, gain)) ** (1.0 / dec_len)
    bend_mult = (1.0 / bend) ** (1.0 / bend_n) if bend != 1.0 else 1.0

    body = array("f", [0.0]) * n
    ph = 0.0
    f_cur = freq * bend
    env = 0.0001
    att_step = (gain - 0.0001) / att
    for i in range(n):
        if i < att:
            env += att_step
        else:
            env *= dec_mult
        if i < bend_n and bend != 1.0:
            f_cur *= bend_mult
        else:
            f_cur = freq
        ph += TWO_PI * f_cur * inv_sr
        body[i] = math.sin(ph) * env

    ov = None
    if overtone > 0.0 and freq * 3.98 < 3800.0:
        d2 = max(0.022, dur * 0.28)
        n2 = max(8, int(round(d2 * SR)))
        ov = array("f", [0.0]) * n2
        g2 = gain * overtone
        att2 = min(att, max(1, n2 - 1))
        dec2 = (0.0001 / max(1e-4, g2)) ** (1.0 / max(1, n2 - att2))
        w2 = TWO_PI * (freq * 3.98) * inv_sr
        e2 = 0.0001
        st2 = (g2 - 0.0001) / att2
        for i in range(n2):
            if i < att2:
                e2 += st2
            else:
                e2 *= dec2
            ov[i] = math.sin(w2 * i) * e2

    return body, ov


def synth_felt_note(freq, dur=0.45, gain=0.13, attack=0.010, lp=1450.0):
    """v4 펠트 해머 피아노 톤 (트라이앵글 + 서브 옥타브 사인 -> 스윕 2차 로우패스)."""
    n = max(16, int(round(dur * SR)))
    att = max(1, int(round(attack * SR)))
    dec_len = max(1, n - att)
    dec_mult = (0.0001 / max(1e-4, gain)) ** (1.0 / dec_len)
    lp_end = max(360.0, lp * 0.35)
    lp_ratio = lp_end / lp
    inv_sr = 1.0 / SR

    out = array("f", [0.0]) * n
    ph_u = 0.0
    ph_sub = 0.0
    du = freq * inv_sr
    d_sub = TWO_PI * (freq * 0.5) * inv_sr

    b0, b1, b2, a1, a2 = biquad_coeffs("lp", lp, 0.7)
    z1 = 0.0
    z2 = 0.0
    env = 0.0001
    att_step = (gain - 0.0001) / att

    for i in range(n):
        if (i & 15) == 0 and i > 0:
            fc = lp * (lp_ratio ** (i / n))
            b0, b1, b2, a1, a2 = biquad_coeffs("lp", fc, 0.7)
        if i < att:
            env += att_step
        else:
            env *= dec_mult

        # Web Audio triangle (0에서 +1로 상승) + 0.38 서브 옥타브 사인
        u = (ph_u + 0.25) % 1.0
        tri = 1.0 - 4.0 * abs(u - 0.5)
        raw = tri + 0.38 * math.sin(ph_sub)
        ph_u += du
        ph_sub += d_sub

        y = b0 * raw + z1
        z1 = b1 * raw - a1 * y + z2
        z2 = b2 * raw - a2 * y
        out[i] = y * env

    return out


def render_cc0_pass(wav_samples, wav_sr, rate=1.04, gain=0.105, lp_freq=2400.0):
    """Kenney CC0 maximize-008 실샘플을 선형 리샘플링 + 2.4kHz 웜 로우패스 처리."""
    step = max(0.55, min(1.8, rate)) * (wav_sr / SR)
    src_len = len(wav_samples)
    out_n = max(8, int((src_len - 1) / step))
    out = array("f", [0.0]) * out_n
    pos = 0.0
    for i in range(out_n):
        idx = int(pos)
        frac = pos - idx
        s0 = wav_samples[idx]
        s1 = wav_samples[idx + 1] if idx + 1 < src_len else 0.0
        out[i] = (s0 + (s1 - s0) * frac) * gain
        pos += step
    if lp_freq > 0.0:
        apply_biquad_inplace(out, "lp", lp_freq, 0.70710678)
    return out


def apply_warm_wood_reverb(dry_l, dry_r, rev_l, rev_r, ret_gain=0.52):
    """포근한 0.40s 목재 룸 리버브 (7ms 프리딜레이 + 4채널 댐핑 Hadamard FDN)."""
    n = len(dry_l)
    pre = int(round(0.007 * SR))
    # 서로 소수에 가까운 목재 룸 딜레이 탭 (19~49ms)
    lens = (897, 1263, 1781, 2337)
    d0 = array("f", [0.0]) * lens[0]
    d1 = array("f", [0.0]) * lens[1]
    d2 = array("f", [0.0]) * lens[2]
    d3 = array("f", [0.0]) * lens[3]
    p0 = p1 = p2 = p3 = 0
    l0, l1, l2, l3 = lens
    lp0 = lp1 = lp2 = lp3 = 0.0
    damp = 0.20   # ~1.7kHz 따뜻한 목재 고역 감쇠
    fb = 0.62     # ~0.40s 자연 감쇠 (Web Audio ConvolverNode 목재 룸과 동일 체감)
    inv2 = 0.5

    for i in range(n):
        if i >= pre:
            in_l = rev_l[i - pre]
            in_r = rev_r[i - pre]
        else:
            in_l = 0.0
            in_r = 0.0

        y0 = d0[p0]
        y1 = d1[p1]
        y2 = d2[p2]
        y3 = d3[p3]

        lp0 += damp * (y0 - lp0)
        lp1 += damp * (y1 - lp1)
        lp2 += damp * (y2 - lp2)
        lp3 += damp * (y3 - lp3)

        # 직교 4x4 Hadamard 피드백 행렬
        h0 = (lp0 + lp1 + lp2 + lp3) * inv2
        h1 = (lp0 - lp1 + lp2 - lp3) * inv2
        h2 = (lp0 + lp1 - lp2 - lp3) * inv2
        h3 = (lp0 - lp1 - lp2 + lp3) * inv2

        d0[p0] = in_l * 0.68 + h0 * fb
        d1[p1] = in_r * 0.68 + h1 * fb
        d2[p2] = in_l * 0.48 + in_r * 0.25 + h2 * fb
        d3[p3] = in_r * 0.48 + in_l * 0.25 + h3 * fb

        p0 += 1
        if p0 == l0:
            p0 = 0
        p1 += 1
        if p1 == l1:
            p1 = 0
        p2 += 1
        if p2 == l2:
            p2 = 0
        p3 += 1
        if p3 == l3:
            p3 = 0

        dry_l[i] += (lp0 + lp2) * (0.5 * ret_gain)
        dry_r[i] += (lp1 + lp3) * (0.5 * ret_gain)


def apply_stereo_compressor(buf_l, buf_r, threshold_db=-12.0, ratio=4.0, attack_s=0.005, release_s=0.12):
    """Web Audio DynamicsCompressorNode 계열 스테레오 링크 소프트 컴프레서."""
    thr = 10.0 ** (threshold_db / 20.0)
    slope = 1.0 - (1.0 / ratio)
    att_c = math.exp(-1.0 / max(1.0, attack_s * SR))
    rel_c = math.exp(-1.0 / max(1.0, release_s * SR))
    env = 0.0
    for i in range(len(buf_l)):
        lv = abs(buf_l[i])
        rv = abs(buf_r[i])
        pk = lv if lv > rv else rv
        if pk > env:
            env = att_c * env + (1.0 - att_c) * pk
        else:
            env = rel_c * env + (1.0 - rel_c) * pk
        if env > thr:
            gr = (thr / env) ** slope
            buf_l[i] *= gr
            buf_r[i] *= gr


def synthesize(data, out_wav, first_cue=False, pass_style="max8"):
    race_dur = float(data["duration"])
    hold_dur = float(data["hold"])
    total_dur = race_dur + hold_dur
    time_map = data["time_map"]
    players = data["players"]
    events = data["events"]

    total_samples = int(round(total_dur * SR))
    dry_l = array("f", [0.0]) * total_samples
    dry_r = array("f", [0.0]) * total_samples
    rev_l = array("f", [0.0]) * total_samples
    rev_r = array("f", [0.0]) * total_samples

    pass_wav, pass_wav_sr = load_mono_wav(CC0_PASS_WAV) if pass_style == "max8" else (None, SR)
    rng = random.Random(20261211)

    def hum(cents=14.0, v_pct=0.05):
        hp = 2.0 ** (((rng.random() * 2.0 - 1.0) * cents) / 1200.0)
        hv = 1.0 + (rng.random() * 2.0 - 1.0) * v_pct
        return hp, hv

    def emit_wood(idx, freq, dur=0.095, gain=0.18, pan=0.0, send=0.16, overtone=0.13, attack=0.0035, bend=1.018):
        body, ov = synth_wood_tone(freq, dur=dur, gain=gain, overtone=overtone, attack=attack, bend=bend)
        mix_mono_routed(dry_l, dry_r, rev_l, rev_r, idx, body, pan=pan, send=send)
        if ov is not None:
            mix_mono_routed(dry_l, dry_r, rev_l, rev_r, idx, ov, pan=pan, send=send * 0.7)

    def emit_felt(idx, freq, dur=0.45, gain=0.13, pan=0.0, send=0.26, attack=0.010, lp=1450.0):
        sig = synth_felt_note(freq, dur=dur, gain=gain, attack=attack, lp=lp)
        mix_mono_routed(dry_l, dry_r, rev_l, rev_r, idx, sig, pan=pan, send=send)

    # 이벤트 타임라인 시뮬레이션 (bar_race_template.html과 동일 정렬 + One Hero Per Beat)
    p_state = {}
    prev_rank = {}
    recent_ticks = []
    last_tick_sec = -9.0
    last_pass_sec = -9.0
    last_tier_sec = -9.0
    stats = {"tick": 0, "first": 0, "join": 0, "tierup": 0, "pass": 0}

    for ev in events:
        sec = epoch_to_sec(ev["t"], time_map, race_dur)
        idx = int(round(sec * SR))
        pid = ev["pid"]
        was_active = pid in p_state
        old_tier = p_state[pid]["tier"] if was_active else None

        p_state[pid] = {
            "score": ev["score"],
            "plays": ev["g"],
            "tier": ev["tier"],
            "name": players[pid]["name"],
        }
        ranked = sorted(
            p_state.keys(),
            key=lambda i: (-p_state[i]["score"], -p_state[i]["plays"], p_state[i]["name"]),
        )
        cur_rank = {p: r for r, p in enumerate(ranked)}
        rk = cur_rank[pid]
        pan = -0.26 + 0.52 * (min(rk, 5) / 5.0)

        old_ti = TIER_ORDER.index(old_tier) if old_tier in TIER_ORDER else 0
        new_ti = TIER_ORDER.index(ev["tier"]) if ev["tier"] in TIER_ORDER else 0
        did_tier_up = was_active and (new_ti > old_ti)
        did_pass = was_active and (rk < prev_rank.get(pid, 99))
        pl = ev.get("pl")
        tier = ev.get("tier") or "SILVER"

        # One Hero Per Beat: 승급 > 합류 > (1등 별도음) > 추월 > 일반 판
        if did_tier_up:
            if (sec - last_tier_sec) >= 0.16:
                last_tier_sec = sec
                root = TIER_ROOT.get(tier, 329.63)
                if tier not in HIGH_TIERS:
                    emit_wood(idx, root, dur=0.18, gain=0.16, pan=-0.15, send=0.22, overtone=0.08)
                    emit_wood(idx + int(0.062 * SR), root * 1.5, dur=0.25, gain=0.18, pan=0.15, send=0.26, overtone=0.09)
                else:
                    emit_felt(idx, root, dur=0.42, gain=0.16, pan=-0.18, send=0.28, attack=0.012, lp=1320.0)
                    emit_felt(idx + int(0.074 * SR), root * 1.5, dur=0.54, gain=0.18, pan=0.18, send=0.32, attack=0.012, lp=1520.0)
                stats["tierup"] += 1
        elif not was_active:
            hp, _ = hum(12.0, 0.04)
            emit_wood(idx, 392.0 * hp, dur=0.085, gain=0.155, pan=pan * 0.5, send=0.16, overtone=0.08)
            emit_wood(idx + int(0.046 * SR), 523.25 * hp, dur=0.12, gain=0.195, pan=pan * 0.5, send=0.20, overtone=0.10)
            stats["join"] += 1
        elif pl == 1 and first_cue:
            hp, hv = hum(10.0, 0.04)
            ts = TIER_SCALE.get(tier, 1.0)
            f = 783.99 * ts * hp
            emit_wood(idx, f, dur=0.22, gain=0.18 * hv, pan=pan * 0.55, send=0.26, overtone=0.08, attack=0.004, bend=1.012)
            emit_wood(idx, f * 0.5, dur=0.20, gain=0.15 * hv, pan=pan * 0.35, send=0.20, overtone=0.0, attack=0.005, bend=1.0)
            stats["first"] += 1
        elif did_pass:
            if (sec - last_pass_sec) >= 0.18:
                last_pass_sec = sec
                hp, hv = hum(12.0, 0.04)
                if pass_wav is not None:
                    sig = render_cc0_pass(pass_wav, pass_wav_sr, rate=1.04 * hp, gain=0.185 * hv, lp_freq=2400.0)
                    mix_mono_routed(dry_l, dry_r, rev_l, rev_r, idx, sig, pan=pan * 0.4, send=0.20)
                else:
                    emit_wood(idx, 440.0 * hp, dur=0.085, gain=0.145 * hv, pan=pan * 0.4, send=0.18, overtone=0.08)
                    emit_wood(idx + int(0.046 * SR), 587.33 * hp, dur=0.12, gain=0.165 * hv, pan=pan * 0.4, send=0.22, overtone=0.10)
                stats["pass"] += 1
        else:
            if (sec - last_tick_sec) >= 0.062:
                last_tick_sec = sec
                recent_ticks = [t for t in recent_ticks if sec - t <= 0.22]
                dg = 1.0 / math.sqrt(1.0 + 0.52 * len(recent_ticks))
                recent_ticks.append(sec)

                hp, hv = hum(14.0, 0.05)
                ts = TIER_SCALE.get(tier, 1.0)
                lp_diff = ev.get("diff")
                energy = min(1.12, 0.92 + min(80.0, abs(lp_diff if lp_diff is not None else 20.0)) / 360.0)

                if pl is not None and pl <= 4:
                    base = 659.25 if pl <= 2 else (587.33 if pl == 3 else 523.25)
                    emit_wood(
                        idx, base * ts * hp,
                        dur=0.095, gain=0.19 * dg * energy * hv,
                        pan=pan, send=0.16, overtone=0.12, attack=0.0035, bend=1.018,
                    )
                else:
                    base = {5: 246.94, 6: 220.0, 7: 196.0, 8: 174.61}.get(pl, 220.0)
                    emit_wood(
                        idx, base * hp,
                        dur=0.056, gain=0.088 * dg * hv,
                        pan=pan * 0.5, send=0.06, overtone=0.0, attack=0.0045, bend=1.05,
                    )
                stats["tick"] += 1

        prev_rank = cur_rank

    # 피날레 (RACE_DUR 시점): 포근한 어쿠스틱 펠트 피아노 오픈 Csus2
    fin_idx = int(round(race_dur * SR))
    for ni, (f, p, g) in enumerate(((261.63, -0.22, 0.145), (392.0, 0.16, 0.132), (587.33, 0.0, 0.120))):
        emit_felt(fin_idx + int(round(ni * 0.028 * SR)), f, dur=1.32, gain=g, pan=p, send=0.34, attack=0.022, lp=1280.0)

    # 마스터 체인: 포근한 0.40s 목재 룸 리버브 -> 45Hz HP -> 4kHz 웜 LP(Q=0.65) -> 메이크업 & 컴프레서
    apply_warm_wood_reverb(dry_l, dry_r, rev_l, rev_r, ret_gain=0.52)
    apply_biquad_inplace(dry_l, "hp", 45.0, 0.70710678)
    apply_biquad_inplace(dry_r, "hp", 45.0, 0.70710678)
    apply_biquad_inplace(dry_l, "lp", 4000.0, 0.65)
    apply_biquad_inplace(dry_r, "lp", 4000.0, 0.65)

    # Web Audio v4 체인(makeup 1.9 * masterVol 0.78) + 디스코드 재생 적정 음량 캘리브레이션 (-21.5 LUFS / -2.8 dBFS 목표)
    pre_gain = 1.9 * 0.78 * 2.45
    for i in range(total_samples):
        dry_l[i] *= pre_gain
        dry_r[i] *= pre_gain

    apply_stereo_compressor(dry_l, dry_r, threshold_db=-7.6, ratio=3.5, attack_s=0.005, release_s=0.12)

    # 끝 0.25초 부드러운 페이드아웃
    fo = min(total_samples, int(0.25 * SR))
    for k in range(fo):
        fac = k / fo
        j = total_samples - 1 - k
        dry_l[j] *= fac
        dry_r[j] *= fac

    # 부드러운 트루피크 세이프티(최대 -2.0 dBFS 이내 유지, 클리핑 0%)
    peak = 1e-6
    for i in range(total_samples):
        a = abs(dry_l[i])
        b = abs(dry_r[i])
        if a > peak:
            peak = a
        if b > peak:
            peak = b
    ceiling = 0.794  # -2.0 dBFS
    post_scale = (ceiling / peak) if peak > ceiling else 1.0

    out_peak = 0.0
    pcm = bytearray(total_samples * 4)
    pack = struct.pack_into
    for i in range(total_samples):
        sl = dry_l[i] * post_scale
        sr = dry_r[i] * post_scale
        if abs(sl) > out_peak:
            out_peak = abs(sl)
        if abs(sr) > out_peak:
            out_peak = abs(sr)
        pack(
            "<hh", pcm, i * 4,
            int(max(-32767, min(32767, round(sl * 32767)))),
            int(max(-32767, min(32767, round(sr * 32767)))),
        )

    out_path = Path(out_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm)

    db = 20.0 * math.log10(max(1e-6, out_peak))
    pass_lbl = "CC0 글라이드" if pass_wav is not None else "우드 2음"
    print(
        f"효과음 WAV 생성: {out_path} ({total_dur:.1f}s @ 48kHz stereo, peak {db:.1f}dBFS | "
        f"소프트 우드 · 추월={pass_lbl} · 1등별도음={'ON' if first_cue else 'OFF'} | "
        f"틱 {stats['tick']} · 1등 {stats['first']} · 합류 {stats['join']} · 승급 {stats['tierup']} · 추월 {stats['pass']})"
    )


def mux_mp4(in_mp4, wav_path, out_mp4):
    tmp_out = Path(out_mp4).with_suffix(".mux_tmp.mp4")
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(in_mp4),
        "-i", str(wav_path),
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "copy",
        "-c:a", "aac",
        "-b:a", "128k",
        "-ar", str(SR),
        "-shortest",
        "-movflags", "+faststart",
        str(tmp_out),
    ]
    subprocess.run(cmd, check=True)
    tmp_out.replace(out_mp4)
    mb = Path(out_mp4).stat().st_size / (1024 * 1024)
    print(f"오디오 믹싱 완료: {out_mp4} ({mb:.2f}MB)")


def main():
    ap = argparse.ArgumentParser(description="롤체 티어 타임라인 바 차트 레이스 효과음 합성기 (v4 소프트 우드 + CC0 추월)")
    ap.add_argument("src", help="race HTML 또는 payload JSON 경로")
    ap.add_argument("out_wav", help="출력 WAV 경로")
    ap.add_argument("--first-cue", action="store_true", help="1등 별도음 활성화 (기본 꺼짐)")
    ap.add_argument("--pass-style", choices=["max8", "wood2"], default="max8", help="추월음 스타일 (기본 max8 CC0 글라이드)")
    ap.add_argument("--mux", nargs=2, metavar=("IN_MP4", "OUT_MP4"), help="생성된 WAV를 MP4에 AAC로 합치기")
    args = ap.parse_args()

    data = load_race_data(args.src)
    synthesize(data, args.out_wav, first_cue=args.first_cue, pass_style=args.pass_style)
    if args.mux:
        mux_mp4(args.mux[0], args.out_wav, args.mux[1])


if __name__ == "__main__":
    main()
