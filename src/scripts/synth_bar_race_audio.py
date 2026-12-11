#!/usr/bin/env python3
"""롤체(TFT) 티어 타임라인 바 차트 레이스용 프레임 정밀 효과음 합성기 (stdlib 전용).

사용법:
    python3 scripts/synth_bar_race_audio.py <race.html|data.json> <out.wav>
    python3 scripts/synth_bar_race_audio.py <race.html> <out.wav> --mux <in.mp4> <out.mp4>

사운드 디자인:
  - 모든 음계는 C 메이저 펜타토닉 기반 -> 일요일 폭주 구간에서도 불협화음 없이 리드미컬함 유지
  - 1등: 맑은 고음 차임(G5+D6 하모닉 페어)
  - 2~4등 순방: 따뜻한 마림바 틱(E5/D5/C5 + 4배음 목재 어택)
  - 5~8등: 부드럽게 감쇠된 저음 펠트 탭(낮은 볼륨으로 리듬감만 유지)
  - 합류(JOIN): 부드러운 2단 팝 / 추월(PASS): 상승 글라이드 블립
  - 티어 승급(TIERUP): 티어 높이에 따라 음정이 올라가는 3화음 아르페지오
  - 피날레(RACE_DUR): 최종 순위 고정 시 은은한 해결 화음
  - 밀집 구간 자동 게인 완화 + 28ms/39ms 미세 공간감 + tanh 소프트 리미터(-2dBFS)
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
import sys
import wave

SR = 48000
TWO_PI = 2.0 * math.pi
TIER_ORDER = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER"]


def load_race_data(src_path):
    txt = Path(src_path).read_text("utf-8")
    if str(src_path).endswith(".json"):
        return json.loads(txt)
    m = re.search(r"const DATA = (\{.*?\});\n", txt)
    if not m:
        raise RuntimeError(f"DATA JSON을 찾지 못했어요: {src_path}")
    return json.loads(m.group(1))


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


def add_stereo(buf_l, buf_r, start_idx, sig_l, sig_r, gain=1.0):
    n_tot = len(buf_l)
    n = len(sig_l)
    if start_idx >= n_tot or start_idx + n <= 0:
        return
    i0 = max(0, -start_idx)
    i1 = min(n, n_tot - start_idx)
    if gain == 1.0:
        for i in range(i0, i1):
            j = start_idx + i
            buf_l[j] += sig_l[i]
            buf_r[j] += sig_r[i]
    else:
        for i in range(i0, i1):
            j = start_idx + i
            buf_l[j] += sig_l[i] * gain
            buf_r[j] += sig_r[i] * gain


def pan_gains(pan):
    """pan in [-1.0 (left) .. +1.0 (right)] -> equal-power (gl, gr)."""
    ang = (max(-1.0, min(1.0, pan)) + 1.0) * (math.pi * 0.25)
    return math.cos(ang), math.sin(ang)


def synth_marimba_tick(freq, dur_s=0.095, tau_s=0.032, bright=0.35, click=0.08, seed=1):
    """목재 마림바/기계식 UI 틱 (기본음 + 3.98배음 고속 감쇠 + 미세 말렛 어택)."""
    n = int(dur_s * SR)
    rng = random.Random(seed)
    out = array("f", [0.0]) * n
    att = max(1, int(0.0018 * SR))
    inv_sr = 1.0 / SR
    tau_hi = tau_s * 0.24
    tau_clk = 0.0022
    ph1 = 0.0
    ph2 = 0.0
    for i in range(n):
        t = i * inv_sr
        env_a = (i / att) if i < att else 1.0
        # 어택 직후 살짝 피치 하강(+2.2% -> 0%)으로 타격감 부여
        f_inst = freq * (1.0 + 0.022 * math.exp(-t / 0.004))
        ph1 += TWO_PI * f_inst * inv_sr
        ph2 += TWO_PI * (f_inst * 3.98) * inv_sr
        body = math.sin(ph1) * math.exp(-t / tau_s)
        overtone = math.sin(ph2) * bright * math.exp(-t / tau_hi)
        mallet = (rng.random() * 2.0 - 1.0) * click * math.exp(-t / tau_clk)
        out[i] = env_a * (body + overtone + mallet)
    return out


def synth_muted_tap(freq, dur_s=0.055, tau_s=0.017, seed=7):
    """하위권(5~8등)용 차분한 저음 펠트 탭 (과하지 않은 리듬감)."""
    n = int(dur_s * SR)
    rng = random.Random(seed)
    out = array("f", [0.0]) * n
    att = max(1, int(0.002 * SR))
    inv_sr = 1.0 / SR
    ph = 0.0
    for i in range(n):
        t = i * inv_sr
        env_a = (i / att) if i < att else 1.0
        f_inst = freq * (1.0 + 0.045 * math.exp(-t / 0.0035))
        ph += TWO_PI * f_inst * inv_sr
        body = math.sin(ph) * math.exp(-t / tau_s)
        sub = 0.22 * math.sin(ph * 0.5) * math.exp(-t / (tau_s * 1.15))
        tap = (rng.random() * 2.0 - 1.0) * 0.045 * math.exp(-t / 0.0018)
        out[i] = env_a * (body + sub + tap)
    return out


def synth_bell_note(freq, dur_s=0.34, tau_s=0.115, shimmer=0.22):
    """맑은 유리/칼림바 차임 노트 (1등·티어 승급·피날레용)."""
    n = int(dur_s * SR)
    out = array("f", [0.0]) * n
    att = max(1, int(0.003 * SR))
    inv_sr = 1.0 / SR
    w1 = TWO_PI * freq
    w2 = TWO_PI * freq * 2.0
    w3 = TWO_PI * freq * 3.003
    for i in range(n):
        t = i * inv_sr
        env_a = (i / att) if i < att else 1.0
        s = (
            math.sin(w1 * t) * math.exp(-t / tau_s)
            + 0.30 * math.sin(w2 * t) * math.exp(-t / (tau_s * 0.52))
            + shimmer * math.sin(w3 * t) * math.exp(-t / (tau_s * 0.24))
        )
        out[i] = env_a * s * 0.78
    return out


def synth_overtake_blip():
    """순위 추월 시 부드러운 상승 글라이드 블립 (95ms)."""
    dur_s = 0.115
    n = int(dur_s * SR)
    out = array("f", [0.0]) * n
    inv_sr = 1.0 / SR
    f0, f1 = 415.0, 830.0
    ph = 0.0
    for i in range(n):
        t = i * inv_sr
        u = t / dur_s
        win = math.sin(math.pi * u) ** 1.35
        freq = f0 * ((f1 / f0) ** (u ** 0.78))
        ph += TWO_PI * freq * inv_sr
        out[i] = win * (0.85 * math.sin(ph) + 0.18 * math.sin(ph * 2.0))
    return out


def synth_join_pop():
    """신규 배치 합류 시 부드러운 2단 목재 팝."""
    a = synth_marimba_tick(392.00, dur_s=0.08, tau_s=0.028, bright=0.22, click=0.05, seed=11)  # G4
    b = synth_marimba_tick(523.25, dur_s=0.11, tau_s=0.042, bright=0.30, click=0.05, seed=12)  # C5
    off = int(0.036 * SR)
    n = max(len(a), off + len(b))
    out = array("f", [0.0]) * n
    for i in range(len(a)):
        out[i] += a[i] * 0.75
    for i in range(len(b)):
        out[off + i] += b[i] * 0.95
    return out


def make_stereo_pair(mono, pan=0.0, haas_ms=0.0):
    gl, gr = pan_gains(pan)
    hd = max(0, int(abs(haas_ms) * 0.001 * SR))
    n = len(mono) + hd
    l = array("f", [0.0]) * n
    r = array("f", [0.0]) * n
    if haas_ms >= 0:
        for i, v in enumerate(mono):
            l[i] = v * gl
            r[i + hd] = v * gr
    else:
        for i, v in enumerate(mono):
            l[i + hd] = v * gl
            r[i] = v * gr
    return l, r


def synthesize(data, out_wav):
    race_dur = float(data["duration"])
    hold_dur = float(data["hold"])
    total_dur = race_dur + hold_dur
    time_map = data["time_map"]
    players = data["players"]
    events = data["events"]

    total_samples = int(round(total_dur * SR))
    buf_l = array("f", [0.0]) * total_samples
    buf_r = array("f", [0.0]) * total_samples

    # 1) 효과음 프리캐시 (빠른 믹싱)
    top4_fx = {
        2: synth_marimba_tick(659.25, dur_s=0.095, tau_s=0.034, bright=0.34, click=0.07, seed=2),  # E5
        3: synth_marimba_tick(587.33, dur_s=0.095, tau_s=0.032, bright=0.30, click=0.07, seed=3),  # D5
        4: synth_marimba_tick(523.25, dur_s=0.095, tau_s=0.030, bright=0.26, click=0.07, seed=4),  # C5
    }
    bot4_fx = {
        5: synth_muted_tap(261.63, seed=5),  # C4
        6: synth_muted_tap(220.00, seed=6),  # A3
        7: synth_muted_tap(196.00, seed=7),  # G3
        8: synth_muted_tap(164.81, seed=8),  # E3
    }
    first_a = synth_bell_note(783.99, dur_s=0.30, tau_s=0.105, shimmer=0.24)   # G5
    first_b = synth_bell_note(1174.66, dur_s=0.32, tau_s=0.115, shimmer=0.18)  # D6
    join_fx = synth_join_pop()
    pass_fx = synth_overtake_blip()

    # 티어 승급별 코드(티어가 높을수록 한 단계씩 밝게 상승)
    tier_chords = {
        "BRONZE":   [392.00, 493.88, 587.33],           # G4 B4 D5
        "SILVER":   [440.00, 523.25, 659.25],           # A4 C5 E5 (Am7 feel -> warm!)
        "GOLD":     [523.25, 659.25, 783.99, 1046.50],  # C5 E5 G5 C6
        "PLATINUM": [587.33, 739.99, 880.00, 1174.66],  # D5 F#5 A5 D6
        "EMERALD":  [659.25, 783.99, 987.77, 1318.51],  # E5 G5 B5 E6
        "DIAMOND":  [698.46, 880.00, 1046.50, 1396.91], # F5 A5 C6 F6
        "MASTER":   [783.99, 987.77, 1174.66, 1567.98], # G5 B5 D6 G6
    }

    # 2) 이벤트 타임라인 시뮬레이션 (bar_race_template.html과 동일 정렬 규칙)
    p_state = {}
    prev_rank = {}
    recent_secs = []
    last_pass_sec = -9.0
    last_tierup_sec = -9.0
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
        # 상위권일수록 살짝 중앙-좌/우 분산 (스테레오 폭 절제: -0.28..+0.28)
        pan = -0.26 + 0.52 * (min(rk, 5) / 5.0)

        # 최근 0.18초 밀집도 계산 -> 폭주 구간에서 볼륨 자동 완화(깨끗한 리듬 유지)
        recent_secs = [s for s in recent_secs if sec - s <= 0.18]
        dens_gain = 1.0 / math.sqrt(1.0 + 0.42 * len(recent_secs))
        recent_secs.append(sec)

        # (A) 매 판 배치/등수 틱
        pl = ev.get("pl")
        if pl == 1:
            l1, r1 = make_stereo_pair(first_a, pan=pan * 0.7, haas_ms=3.0)
            l2, r2 = make_stereo_pair(first_b, pan=-pan * 0.5, haas_ms=-2.0)
            add_stereo(buf_l, buf_r, idx, l1, r1, gain=0.28 * dens_gain)
            add_stereo(buf_l, buf_r, idx + int(0.024 * SR), l2, r2, gain=0.22 * dens_gain)
            stats["first"] += 1
        elif pl in (2, 3, 4):
            l, r = make_stereo_pair(top4_fx[pl], pan=pan)
            add_stereo(buf_l, buf_r, idx, l, r, gain=0.24 * dens_gain)
            stats["tick"] += 1
        else:
            k = pl if pl in bot4_fx else 6
            l, r = make_stereo_pair(bot4_fx[k], pan=pan * 0.6)
            add_stereo(buf_l, buf_r, idx, l, r, gain=0.14 * dens_gain)
            stats["tick"] += 1

        # (B) 신규 합류 / 티어 승급 / 순위 추월
        if not was_active:
            l, r = make_stereo_pair(join_fx, pan=pan * 0.5)
            add_stereo(buf_l, buf_r, idx, l, r, gain=0.24)
            stats["join"] += 1
        else:
            old_ti = TIER_ORDER.index(old_tier) if old_tier in TIER_ORDER else 0
            new_ti = TIER_ORDER.index(ev["tier"]) if ev["tier"] in TIER_ORDER else 0
            if new_ti > old_ti and (sec - last_tierup_sec) >= 0.14:
                notes = tier_chords.get(ev["tier"], tier_chords["SILVER"])
                n_notes = len(notes)
                for ni, f in enumerate(notes):
                    note_sig = synth_bell_note(f, dur_s=0.40, tau_s=0.145, shimmer=0.20)
                    np_pan = -0.32 + (0.64 * ni / max(1, n_notes - 1))
                    nl, nr = make_stereo_pair(note_sig, pan=np_pan, haas_ms=2.0)
                    add_stereo(buf_l, buf_r, idx + int(ni * 0.044 * SR), nl, nr, gain=0.24)
                last_tierup_sec = sec
                stats["tierup"] += 1

            if rk < prev_rank.get(pid, 99) and (sec - last_pass_sec) >= 0.18:
                l, r = make_stereo_pair(pass_fx, pan=pan * 0.4, haas_ms=2.5)
                add_stereo(buf_l, buf_r, idx, l, r, gain=0.20)
                last_pass_sec = sec
                stats["pass"] += 1

        prev_rank = cur_rank

    # 3) 피날레 완료음 (RACE_DUR 시점, 최종 순위 확정 여운)
    fin_idx = int(round(race_dur * SR))
    fin_notes = [(261.63, -0.25, 0.13), (392.00, 0.20, 0.12), (587.33, -0.15, 0.11), (659.25, 0.25, 0.13)]
    for ni, (f, p, g) in enumerate(fin_notes):
        sig = synth_bell_note(f, dur_s=1.65, tau_s=0.52, shimmer=0.12)
        # 부드러운 페이드인(18ms)
        fi = int(0.018 * SR)
        for k in range(min(fi, len(sig))):
            sig[k] *= k / fi
        l, r = make_stereo_pair(sig, pan=p, haas_ms=3.0)
        add_stereo(buf_l, buf_r, fin_idx + int(ni * 0.032 * SR), l, r, gain=g)

    # 4) 미세 공간감(짧은 스테레오 룸 리플렉션) + 부드러운 페이드아웃 + tanh 소프트 리미터
    d_l = int(0.028 * SR)
    d_r = int(0.039 * SR)
    wet = 0.12
    # 원신호 복사 후 크로스 리플렉션(로우패스 1차 필터 포함)
    orig_l = array("f", buf_l)
    orig_r = array("f", buf_r)
    lp_l = 0.0
    lp_r = 0.0
    alpha = 0.28
    for i in range(total_samples):
        if i >= d_l:
            lp_l += alpha * (orig_r[i - d_l] - lp_l)
            buf_l[i] += lp_l * wet
        if i >= d_r:
            lp_r += alpha * (orig_l[i - d_r] - lp_r)
            buf_r[i] += lp_r * wet

    # 끝 0.25초 부드러운 페이드아웃
    fo = min(total_samples, int(0.25 * SR))
    for k in range(fo):
        fac = k / fo
        j = total_samples - 1 - k
        buf_l[j] *= fac
        buf_r[j] *= fac

    # 피크 정규화 -> 소프트 리미터(-2.0 dBFS 타깃, 0.794)
    peak = 1e-6
    for i in range(total_samples):
        a = abs(buf_l[i])
        b = abs(buf_r[i])
        if a > peak:
            peak = a
        if b > peak:
            peak = b

    target_pre = 1.28
    scale = min(3.2, target_pre / peak)
    out_peak = 0.0
    pcm = bytearray(total_samples * 4)
    pack = struct.pack_into
    for i in range(total_samples):
        sl = math.tanh(buf_l[i] * scale) * 0.86
        sr = math.tanh(buf_r[i] * scale) * 0.86
        if abs(sl) > out_peak:
            out_peak = abs(sl)
        if abs(sr) > out_peak:
            out_peak = abs(sr)
        pack("<hh", pcm, i * 4, int(max(-32767, min(32767, round(sl * 32767)))), int(max(-32767, min(32767, round(sr * 32767)))))

    out_path = Path(out_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm)

    db = 20.0 * math.log10(max(1e-6, out_peak))
    print(
        f"효과음 WAV 생성: {out_path} ({total_dur:.1f}s @ 48kHz stereo, peak {db:.1f}dBFS | "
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
    ap = argparse.ArgumentParser(description="롤체 티어 타임라인 바 차트 레이스 효과음 합성기")
    ap.add_argument("src", help="race HTML 또는 payload JSON 경로")
    ap.add_argument("out_wav", help="출력 WAV 경로")
    ap.add_argument("--mux", nargs=2, metavar=("IN_MP4", "OUT_MP4"), help="생성된 WAV를 MP4에 AAC로 합치기")
    args = ap.parse_args()

    data = load_race_data(args.src)
    synthesize(data, args.out_wav)
    if args.mux:
        mux_mp4(args.mux[0], args.out_wav, args.mux[1])


if __name__ == "__main__":
    main()
