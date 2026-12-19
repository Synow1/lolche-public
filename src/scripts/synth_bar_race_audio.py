#!/usr/bin/env python3
"""롤체(TFT) 티어 타임라인 바 차트 레이스용 프레임 정밀 효과음 합성기 (stdlib 전용)."""
import argparse
import base64
import sys
from array import array
import json
import math
from pathlib import Path
import re
import struct
import subprocess
import wave

SR = 48000
TWO_PI = 2.0 * math.pi
TIER_ORDER = {name: i for i, name in enumerate(
    "IRON BRONZE SILVER GOLD PLATINUM EMERALD DIAMOND MASTER GRANDMASTER CHALLENGER".split()
)}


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


# 길이, 최대 진폭, 페이드인, 음정 이동(반음), (주파수, 크기) 레이어.
# 서로 가까운 두 주파수로 천천히 맥동하는 패드를 만든다.
VOICES = {
    "lift": (.205, .19, .032, 1.15, [(329.63, 1), (493.88, .35), (331.4, .42)]),
    "rest": (.23, .2, .036, -.8, [(220, 1), (329.63, .34), (219, .32)]),
    "join": (.38, .215, .065, -1.5, [(246.94, 1), (369.99, .65), (371.5, .35)]),
    "pass": (.36, .233, .058, 5, [(392, 1), (395, .64), (587.33, .42), (784, .16)]),
    "tierup": (.74, .254, .072, .4, [(220, .64), (329.63, .8), (493.88, .6), (495.4, .4)]),
    "end": (1.8, .28, .14, 0, [(146.83, .6), (220, .86), (277.18, .58),
                                (329.63, .56), (368.9, .32), (370.5, .38)]),
}


def sound_bank():
    """동일한 위상 변조 신스 파형을 브라우저와 오프라인 믹스에 사용한다."""
    bank = {}
    for name, (duration, peak, attack, semitones, layers) in VOICES.items():
        samples = array("f")
        sweep = 2 ** (-semitones / 12) - 1
        glide = duration * .19
        for i in range(round(duration * SR)):
            t = i / SR
            # 주파수 변화를 적분해 음정이 움직일 때도 위상이 끊기지 않게 한다.
            phase = TWO_PI * (t + sweep * glide * (1 - math.exp(-t / glide)))
            onset = math.sin(.5 * math.pi * min(1, t / attack)) ** 2
            tail = max(0, (t - attack) / (duration - attack))
            env = onset * math.cos(.5 * math.pi * tail) ** 4
            mod = .22 * math.sin(phase * 110) * (1 - tail)
            value = sum(gain * math.sin(phase * freq + mod) for freq, gain in layers)
            # 느리게 떠오르는 배음으로 긴 소리에만 공간감을 더한다.
            if duration > .3:
                shimmer = math.sin(phase * layers[0][0] * 2.004 + .5 * math.sin(phase * 3))
                value += .52 * math.sin(math.pi * tail) * shimmer
            samples.append(value * env)
        scale = 32767 * peak / max(map(abs, samples))
        bank[name] = array("h", (round(x * scale) for x in samples))
    return bank


def encoded_sounds():
    bank = sound_bank()
    if sys.byteorder == "big":
        for pcm in bank.values():
            pcm.byteswap()
    return {"rate": SR, "pcm": {k: base64.b64encode(v).decode("ascii") for k, v in bank.items()}}


def plan_audio(data):
    """HTML과 MP4가 공유하는 초 단위 악보. 밀집한 추월은 마지막 위치에서 한 번만 울린다."""
    duration = float(data["duration"])
    state = {}
    ranks = {}
    accents = []
    ticks = []
    priority = {"join": 0, "pass": 1, "tierup": 2}
    for ev in data["events"]:
        sec = epoch_to_sec(ev["t"], data["time_map"], duration)
        pid = ev["pid"]
        old = state.get(pid)
        state[pid] = ev
        order = sorted(state, key=lambda i: (-state[i]["score"], -state[i]["g"], data["players"][i]["name"]))
        prev = ranks
        ranks = {p: i for i, p in enumerate(order)}
        if old is None:
            kind = "join"
        elif TIER_ORDER.get(ev["tier"], -1) > TIER_ORDER.get(old["tier"], -1):
            kind = "tierup"
        elif ranks[pid] < prev[pid]:
            kind = "pass"
        else:
            ticks.append((sec, "tick", ev.get("pl")))
            continue
        if accents and sec - accents[-1][0] < 0.155:
            if priority[kind] < priority[accents[-1][1]]:
                continue
            accents.pop()
        accents.append((sec, kind, None))

    cues = accents.copy()
    last = -1
    pos = 0
    for sec, kind, pl in ticks:
        while pos < len(accents) and accents[pos][0] <= sec:
            pos += 1
        if pos and sec - accents[pos-1][0] < 0.17:
            continue
        if pos < len(accents) and accents[pos][0] - sec < 0.105:
            continue
        if sec - last >= 0.19:
            cues.append((sec, kind, pl))
            last = sec

    notes = []
    last = -1
    for sec, kind, pl in sorted(cues):
        voice = kind
        gain = 1.0
        if kind == "tick":
            voice = "lift" if pl and pl <= 4 else "rest"
            if sec - last < .30:
                gain = .68
        notes.append(dict(time=sec, kind=kind, voice=voice, gain=gain))
        last = sec

    if data["hold"] >= .6:
        notes.append(dict(time=max(duration, last + .44), kind="end", voice="end", gain=1))
    return notes


def synthesize(data, out_wav):
    total_dur = float(data["duration"]) + float(data["hold"])
    total_samples = round(total_dur * SR)
    notes = plan_audio(data)
    bank = sound_bank()
    mix = array("f", [0]) * total_samples
    for note in notes:
        start = round(note["time"] * SR)
        for j, sample in enumerate(bank[note["voice"]], start):
            if j >= total_samples:
                break
            mix[j] += sample * note["gain"]

    pcm = bytearray(total_samples * 4)
    peak = max(map(abs, mix), default=0)
    scale = min(1, 26000 / max(1, peak))
    for i, x in enumerate(mix):
        v = round(x * scale * min(1, (total_samples - i) / (.05 * SR)))
        struct.pack_into("<hh", pcm, i * 4, v, v)
    out_peak = peak * scale / 32768

    out_path = Path(out_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm)

    db = 20.0 * math.log10(max(1e-6, out_peak))
    print(f"효과음 WAV 생성 {out_path} ({total_dur:.1f}s, peak {db:.1f}dBFS, {len(notes)} notes)")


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
