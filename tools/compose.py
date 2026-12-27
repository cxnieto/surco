"""Writes the songs of Surco: twelve original pieces, note by note, without samples or anybody else's melodies.

python tools/compose.py [name…]   (needs numpy, scipy and ffmpeg)
"""

import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

R = 44100
OUT = Path(__file__).parent.parent / "public/originals"
SCALES = {"major": [0, 2, 4, 5, 7, 9, 11], "minor": [0, 2, 3, 5, 7, 8, 10], "dorian": [0, 2, 3, 5, 7, 9, 10], "lydian": [0, 2, 4, 6, 7, 9, 11], "harmonic": [0, 2, 3, 5, 7, 8, 11], "mixo": [0, 2, 4, 5, 7, 9, 10]}


def hz(n):
    return 440 * 2 ** ((n - 69) / 12)


def env(n, a, d, s, r, hold):
    t = np.arange(n) / R
    e = np.minimum(1, t / max(a, 1e-4)) * (s + (1 - s) * np.exp(-np.maximum(0, t - a) / d))
    return e * np.where(t > hold, np.exp(-(t - hold) / r), 1)


def low(x, f, order=2):
    return sosfilt(butter(order, min(f, R * 0.45), fs=R, output="sos"), x)


def high(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=R, output="sos"), x)


def saw(f, t, voices=1, spread=0.0):
    out = np.zeros_like(t)
    for k in range(voices):
        g = f * 2 ** ((k - (voices - 1) / 2) * spread / 1200)
        p = (g * t + k * 0.37) % 1
        x = 2 * p - 1
        # Rounds the jump of the wave, so that high notes do not sound like glass.
        d = g / R
        x -= np.where(p < d, 2 * p / d - (p / d) ** 2 - 1, 0) + np.where(p > 1 - d, ((p - 1) / d) ** 2 + 2 * (p - 1) / d + 1, 0)
        out += x
    return out / voices**0.6


# Every instrument gets a note, how long it lasts and how hard it is played.
def piano(n, long, v):
    f, m = hz(n), int((long + 1.2) * R)
    t = np.arange(m) / R
    bell = np.sin(2 * np.pi * f * 14 * t) * np.exp(-t * 26) * 0.35 * v
    return np.sin(2 * np.pi * f * t + (1.1 * v * np.exp(-t * 3.2)) * np.sin(2 * np.pi * f * t) + bell) * env(m, 0.003, 1.3, 0.12, 0.18, long) * v * 0.5


def guitar(n, long, v):
    """A plucked string: noise that goes around in a loop and loses its edge at each turn."""
    f, m = hz(n), int((long + 0.5) * R)
    period = max(2, int(R / f))
    # The loop only has whole sizes, so the string is made slightly off and stretched to its real pitch.
    ratio = f * (period + 0.5) / R
    line = low(np.random.default_rng(n).uniform(-1, 1, max(period, 8)), 2200 + 5200 * v)
    line = line[:period] - line[:period].mean()
    turns = []
    for _ in range(int(m * ratio / period) + 2):
        turns.append(line)
        line = (0.996 - 0.00002 * f) * 0.5 * (line + np.roll(line, 1))
    raw = np.concatenate(turns)
    out = np.interp(np.arange(m) * ratio, np.arange(len(raw)), raw)
    return out * env(m, 0.002, 9, 0.6, 0.09, long) * v * 0.95


def marimba(n, long, v):
    f, m = hz(n), int(1.1 * R)
    t = np.arange(m) / R
    return (np.sin(2 * np.pi * f * t) * np.exp(-t * 6) + 0.35 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 20) + 0.12 * np.sin(2 * np.pi * f * 9.2 * t) * np.exp(-t * 48)) * env(m, 0.002, 3, 1, 0.3, 9) * v * 0.55


def pad(n, long, v, bright=1100):
    m = int((long + 1.4) * R)
    t = np.arange(m) / R
    return low(saw(hz(n), t, 5, 9), bright) * env(m, min(0.5, long / 3), 4, 0.85, 0.55, long) * v * 0.26


def strings(n, long, v):
    m = int((long + 0.8) * R)
    t = np.arange(m) / R
    shake = 1 + 0.0035 * np.sin(2 * np.pi * 5.4 * t) * np.minimum(1, t * 2)
    p = np.cumsum(hz(n) * shake) / R
    return low((2 * (p % 1) - 1) + 0.6 * (2 * ((p * 1.003) % 1) - 1), 2600) * env(m, 0.12, 5, 0.9, 0.28, long) * v * 0.2


def lead(n, long, v):
    m = int((long + 0.3) * R)
    t = np.arange(m) / R
    f = hz(n) * (1 + 0.004 * np.sin(2 * np.pi * 5.6 * t) * np.clip(t * 3 - 0.5, 0, 1))
    p = np.cumsum(f) / R
    x = np.sign(np.sin(2 * np.pi * p)) * 0.4 + (2 * (p % 1) - 1) * 0.6
    return low(x, 3000) * env(m, 0.012, 1.2, 0.65, 0.12, long) * v * 0.24


def flute(n, long, v):
    m = int((long + 0.3) * R)
    t = np.arange(m) / R
    f = hz(n) * (1 + 0.005 * np.sin(2 * np.pi * 5 * t) * np.clip(t * 2.5 - 0.4, 0, 1))
    p = 2 * np.pi * np.cumsum(f) / R
    air = low(high(np.random.default_rng(n).normal(size=m), 1500), 6000) * 0.05
    return (np.sin(p) + 0.22 * np.sin(2 * p) + 0.08 * np.sin(3 * p) + air) * env(m, 0.05, 3, 0.85, 0.09, long) * v * 0.36


def accordion(n, long, v):
    m = int((long + 0.12) * R)
    t = np.arange(m) / R
    f = hz(n)
    x = sum(np.sign(np.sin(2 * np.pi * f * k * t)) * a for k, a in ((1, 0.5), (1.006, 0.4), (2.004, 0.22)))
    return low(high(x, 260), 3600) * env(m, 0.025, 4, 0.9, 0.05, long) * v * 0.2


def chip(n, long, v):
    m = int((long + 0.05) * R)
    t = np.arange(m) / R
    return low(np.where((hz(n) * t) % 1 < 0.25, 1.0, -1.0) + 0.5, 9000) * env(m, 0.002, 0.5, 0.45, 0.03, long) * v * 0.16


def bass(n, long, v, bright=420):
    m = int((long + 0.12) * R)
    t = np.arange(m) / R
    f = hz(n)
    return (low(saw(f, t), bright + 900 * v) * 0.45 + np.sin(2 * np.pi * f * t) * 0.65) * env(m, 0.006, 0.9, 0.6, 0.05, long) * v * 0.62


def upright(n, long, v):
    m = int((long + 0.3) * R)
    t = np.arange(m) / R
    f = hz(n)
    return (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t) * np.exp(-t * 5) + 0.18 * np.sin(6 * np.pi * f * t) * np.exp(-t * 9)) * env(m, 0.008, 0.9, 0.25, 0.08, long) * v * 0.62


def noise(m, seed=1):
    return np.random.default_rng(seed).normal(size=m)


def kick(v=1, deep=48, long=0.32):
    t = np.arange(int(long * 1.6 * R)) / R
    return (np.sin(2 * np.pi * (deep * t + 9 * (1 - np.exp(-t * 34)) * deep / 48)) * np.exp(-t / (long * 0.45)) + high(noise(len(t)), 2000) * np.exp(-t * 420) * 0.14) * v * 0.95


def snare(v=1):
    t = np.arange(int(0.28 * R)) / R
    return (high(noise(len(t), 2), 1400) * np.exp(-t * 19) * 0.32 + np.sin(2 * np.pi * 188 * t) * np.exp(-t * 26) * 0.55) * v * 0.75


def rim(v=1):
    t = np.arange(int(0.09 * R)) / R
    return (np.sin(2 * np.pi * 1700 * t) + np.sin(2 * np.pi * 830 * t)) * np.exp(-t * 75) * v * 0.32


def clap(v=1):
    t = np.arange(int(0.3 * R)) / R
    x = high(low(noise(len(t), 3), 5200), 900)
    return x * (sum(np.where(t > d, np.exp(-(t - d) * 160), 0) for d in (0, 0.011, 0.022)) * 0.5 + np.where(t > 0.03, np.exp(-(t - 0.03) * 17), 0)) * v * 0.42


def hat(v=1, open_=False):
    t = np.arange(int((0.3 if open_ else 0.07) * R)) / R
    return high(noise(len(t), 4), 7600, 4) * np.exp(-t * (13 if open_ else 72)) * v * 0.24


def ride(v=1):
    t = np.arange(int(0.6 * R)) / R
    return (high(noise(len(t), 31), 5200) * 0.09 + sum(np.sin(2 * np.pi * f * t) for f in (3170, 4410, 5630)) * 0.012) * np.exp(-t * 8) * v


def shaker(v=1):
    t = np.arange(int(0.1 * R)) / R
    return high(noise(len(t), 5), 5200) * np.sin(np.pi * np.minimum(1, t / 0.09)) ** 2 * v * 0.13


def guiro(v=1, long=0.2):
    t = np.arange(int(long * R)) / R
    return high(low(noise(len(t), 6), 7000), 2300) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * 62 * t))) * np.minimum(1, t * 40) * np.minimum(1, (long - t) * 30) * v * 0.15


def conga(v=1, f=200):
    t = np.arange(int(0.34 * R)) / R
    return (np.sin(2 * np.pi * f * (t + 0.004 * np.exp(-t * 60))) * np.exp(-t * 13) + low(noise(len(t), 7), 2600) * np.exp(-t * 110) * 0.35) * v * 0.55


def tom(v=1, f=90):
    t = np.arange(int(0.6 * R)) / R
    return np.sin(2 * np.pi * (f * t + 3 * (1 - np.exp(-t * 18)))) * np.exp(-t * 6.5) * v * 0.75


class Song:
    def __init__(self, bpm, bars, key, scale, beats=4, swing=0.0, seed=1):
        self.beat, self.beats, self.bars, self.key, self.scale, self.swing = 60 / bpm, beats, bars, key, SCALES[scale], swing
        self.size = int((bars * beats * self.beat + 4) * R)
        self.tracks: dict[str, np.ndarray] = {}
        self.pans: dict[str, tuple[float, float, float, float]] = {}
        self.luck = np.random.default_rng(seed)

    def track(self, name, level=1.0, pan=0.0, room=0.2, echo=0.0):
        self.tracks[name] = np.zeros(self.size)
        self.pans[name] = (level, pan, room, echo)

    def at(self, name, bar, beat, sound):
        off = beat % 1
        late = self.swing * self.beat if abs(off - 0.5) < 0.01 else self.swing * 0.5 * self.beat if abs(off % 0.5 - 0.25) < 0.01 else 0
        i = int(((bar * self.beats + beat) * self.beat + late + self.luck.normal(0, 0.0035)) * R)
        i = max(0, i)
        n = min(len(sound), self.size - i)
        if n > 0:
            self.tracks[name][i : i + n] += sound[:n]

    def play(self, name, voice, bar, beat, note, long, v=0.8, **k):
        self.at(name, bar, beat, voice(note, long * self.beat, v * self.luck.uniform(0.9, 1.06), **k))

    def degree(self, d, octave=0):
        return self.key + 12 * (octave + d // 7) + self.scale[d % 7]

    def chord(self, root, size=3, near=60):
        """The notes of a chord, moved to the octave where they are close to the previous ones."""
        notes = [self.degree(root + 2 * i) for i in range(size)]
        return sorted(n - 12 * round((n - near) / 12) for n in notes)

    def mix(self, duck=None):
        room_l, room_r = (noise(int(1.9 * R), s) * np.exp(-np.arange(int(1.9 * R)) / R * 3.4) for s in (11, 12))
        room_l, room_r = (high(low(x, 5200), 260) / np.sqrt(np.sum(x**2)) for x in (room_l, room_r))
        left, right, wet = np.zeros(self.size), np.zeros(self.size), np.zeros(self.size)
        for name, x in self.tracks.items():
            level, pan, room, echo = self.pans[name]
            x = x * level
            if duck and name in duck[1]:
                x = x * duck[0]
            if echo:
                d = int(self.beat * 0.75 * R)
                y = x.copy()
                for k in range(1, 5):
                    y[d * k :] += low(x, 2600)[: -d * k] * echo**k
                x = y
            left += x * np.cos((pan + 1) * np.pi / 4) * 1.414
            right += x * np.sin((pan + 1) * np.pi / 4) * 1.414
            wet += x * room
        out = np.stack([left + fftconvolve(wet, room_l)[: self.size] * 0.9, right + fftconvolve(wet, room_r)[: self.size] * 0.9])
        out = high(out, 28)
        end = int(self.bars * self.beats * self.beat * R)
        out[:, end:] *= np.exp(-np.arange(self.size - end) / R * 1.6)
        out /= np.percentile(np.abs(out), 99.7)
        return np.tanh(out * 0.95) * 0.86


def pulse(s, bars, beats=(0, 1, 2, 3), depth=0.7):
    """Everything breathes with the kick."""
    g = np.ones(s.size)
    n = int(s.beat * R)
    dip = 1 - depth * np.exp(-np.arange(n) / R * 9)
    for b in bars:
        for k in beats:
            i = int((b * s.beats + k) * s.beat * R)
            g[i : i + n] = np.minimum(g[i : i + n], dip[: max(0, len(g[i : i + n]))])
    return g


def tune(s, seed, rhythm, span=(0, 9), start=4):
    """A phrase that moves by small steps and lands on a stable note. The same seed gives the same phrase."""
    luck, d, out = np.random.default_rng(seed), start, []
    for i, (beat, long) in enumerate(rhythm):
        if i:
            d += int(luck.choice([-3, -2, -1, -1, 0, 1, 1, 2, 3, 4], p=[0.05, 0.1, 0.18, 0.12, 0.08, 0.12, 0.17, 0.1, 0.05, 0.03]))
        d = min(span[1], max(span[0], d))
        out.append([beat, long, d])
    return out


def sing(s, name, voice, bar, phrase, root, octave=1, v=0.8, shift=0, **k):
    """Plays a phrase. Long notes and the ones on strong beats go to the closest note of the chord."""
    inside = {(root + 2 * i) % 7 for i in range(3)}
    for beat, long, d in phrase:
        d += shift
        if long >= 1 or beat % 2 == 0:
            d = min((x for x in range(d - 3, d + 4) if x % 7 in inside), key=lambda x: (abs(x - d), x))
        s.play(name, voice, bar + int(beat // s.beats), beat % s.beats, s.degree(d, octave), long * 0.94, v * (1.06 if beat % 1 == 0 else 0.92), **k)


def aguacero():
    """Lo-fi with rain on a tin roof."""
    s = Song(78, 28, 53, "dorian", swing=0.09, seed=3)
    for n, *a in (("keys", 0.85, -0.12, 0.3), ("bass", 1.0, 0, 0.02), ("drums", 0.85, 0, 0.1), ("hat", 1.0, 0.25, 0.06), ("tune", 1.35, 0.2, 0.4, 0.34), ("rain", 1.7, 0, 0)):
        s.track(n, *a)
    t = np.arange(s.size) / R
    rain = low(high(noise(s.size, 21), 900), 6500) * (0.017 + 0.005 * np.sin(t * 0.7))
    for i in s.luck.integers(0, s.size - 3000, 900):
        rain[i : i + 1200] += np.sin(2 * np.pi * s.luck.uniform(1500, 4200) * t[:1200]) * np.exp(-t[:1200] * 190) * s.luck.uniform(0.004, 0.03)
    s.tracks["rain"] += rain
    roots, phrase = [0, 3, 6, 2], [tune(s, 5, [(0.5, 0.5), (1, 0.5), (1.5, 1), (3, 0.5), (3.5, 1.5), (5.5, 0.5), (6, 2)], (2, 11)), tune(s, 8, [(0, 0.75), (1, 0.5), (1.5, 0.5), (2.5, 1.5), (4.5, 0.5), (5, 0.5), (5.5, 2.2)], (2, 11))]
    near = 60
    for b in range(28):
        r = roots[(b // 1) % 4]
        c = s.chord(r, 5, near)
        for hit, long, v in ((0, 1.6, 0.6), (2.5, 1.2, 0.45)):
            for i, n in enumerate(c):
                s.play("keys", piano, b, hit + i * 0.02, n, long, v)
        if b >= 4:
            low_ = s.degree(r, -2) + 12
            low_ = low_ if low_ < 47 else low_ - 12
            for beat, long, v in ((0, 1.3, 0.85), (1.75, 0.6, 0.6), (2.5, 1.2, 0.75)):
                s.play("bass", upright, b, beat, low_ + (12 if beat == 1.75 else 0), long, v)
            for beat in (0, 2.5) + ((3.75,) if b % 4 == 3 else ()):
                s.at("drums", b, beat, kick(0.75, 50))
            for beat in (1, 3):
                s.at("drums", b, beat + 0.03, snare(0.6))
            for k in range(8):
                s.at("hat", b, k / 2, hat(0.35 + 0.3 * (k % 2)))
        if b >= 8 and b % 2 == 0 and b < 26:
            sing(s, "tune", guitar, b, phrase[(b // 2) % 2], r, 1, 0.7)
    return s.mix()


def casco():
    """A slow bolero for two guitars."""
    s = Song(92, 32, 57, "harmonic", swing=0.02, seed=4)
    for n, *a in (("arp", 0.8, -0.3, 0.3), ("bass", 0.95, 0, 0.05), ("tune", 1.3, 0.22, 0.42, 0.2), ("perc", 0.8, 0.1, 0.18), ("strings", 0.7, -0.05, 0.5)):
        s.track(n, *a)
    roots = [0, 0, 3, 3, 4, 4, 0, 0, 5, 5, 3, 3, 4, 4, 0, 4]
    a = [tune(s, 12, [(0, 1.5), (1.5, 0.5), (2, 1), (3, 1), (4, 3)], (2, 11)), tune(s, 15, [(0.5, 0.5), (1, 0.5), (1.5, 0.5), (2, 1.5), (3.5, 0.5), (4, 2.5)], (2, 12), 7)]
    for b in range(32):
        r = roots[b % 16]
        c = s.chord(r, 3, 60) + [s.chord(r, 3, 67)[1]]
        for k in range(8):
            s.play("arp", guitar, b, k / 2, c[[0, 1, 2, 3, 2, 1, 2, 1][k]], 0.9, 0.5 + 0.12 * (k % 4 == 0))
        n = s.degree(r, -1)
        n = n if n < 52 else n - 12
        for beat, long, d in ((0, 1.4, 0), (2, 0.9, 7), (3, 0.9, 0)):
            s.play("bass", upright, b, beat, n + (d if n + d < 55 else d - 12), long, 0.8)
        if b >= 4:
            for k in range(8):
                s.at("perc", b, k / 2, shaker(0.9 if k % 2 == 0 else 0.55))
            for beat, f in ((0.5, 260), (1, 260), (2.5, 260), (3, 190), (3.5, 190)):
                s.at("perc", b, beat, conga(0.34, f))
        if b >= 4 and b % 2 == 0 and b < 30:
            sing(s, "tune", guitar, b, a[(b // 2) % 2], r, 1, 0.92)
        if b >= 16:
            for n in s.chord(r, 3, 66):
                s.play("strings", strings, b, 0, n, 3.9, 0.5)
    return s.mix()


def tranque():
    """Dembow at rush hour, with a marimba that insists."""
    s = Song(96, 36, 50, "minor", seed=5)
    for n, *a in (("drums", 1.0, 0, 0.05), ("bass", 0.95, 0, 0), ("pluck", 0.75, -0.25, 0.25, 0.25), ("tune", 0.8, 0.2, 0.25, 0.3), ("pad", 0.75, 0, 0.4), ("top", 0.8, 0.3, 0.1)):
        s.track(n, *a)
    roots = [0, 5, 2, 6]
    hook = [tune(s, 31, [(0, 0.5), (0.75, 0.5), (1.5, 0.5), (2, 0.5), (2.75, 0.5), (3.5, 0.5), (4, 0.75), (5.5, 0.5), (6, 1.4)], (0, 9)), tune(s, 36, [(0, 0.25), (0.5, 0.25), (0.75, 0.75), (2, 0.5), (3, 0.5), (3.5, 0.5), (4, 1), (5.5, 0.5), (6, 1.5)], (0, 9), 7)]
    for b in range(36):
        r, full = roots[(b // 2) % 4], 4 <= b < 16 or 20 <= b < 34
        for k, i in zip((0, 0.75, 1.5, 2, 2.75, 3.5), (0, 1, 2, 0, 2, 1), strict=True):
            s.play("pluck", marimba, b, k, s.chord(r, 3, 67)[i], 0.4, 0.62)
        for n in s.chord(r, 4, 60):
            s.play("pad", pad, b, 0, n, 3.8, 0.55 if full else 0.8, bright=700 + 60 * (b % 8))
        if full:
            for beat in range(4):
                s.at("drums", b, beat, kick(0.95, 46))
            for beat in (0.75, 1.5, 2.75, 3.5):
                s.at("drums", b, beat, snare(0.72))
            for k in range(16):
                s.at("top", b, k / 4, shaker(0.9 if k % 4 == 2 else 0.45))
            n = s.degree(r, -1)
            n = n if n < 46 else n - 12
            for beat, long in ((0, 0.7), (0.75, 0.6), (1.5, 0.4), (2, 0.7), (2.75, 0.6), (3.5, 0.4)):
                s.play("bass", bass, b, beat, n, long, 0.85)
        elif b >= 16:
            s.at("top", b, 3, clap(0.6))
        if b >= 8 and b % 2 == 0 and b < 34:
            sing(s, "tune", lead if b >= 20 else flute, b, hook[(b // 2) % 2], r, 1, 0.85)
    return s.mix((pulse(s, [*range(4, 16), *range(20, 34)], depth=0.45), {"pad", "pluck"}))


def cumbia():
    """Cumbia for a patio with colored bulbs."""
    s = Song(98, 36, 57, "minor", swing=0.03, seed=6)
    for n, *a in (("perc", 1.7, 0.15, 0.12), ("low", 0.95, 0, 0.05), ("bass", 1.0, 0, 0.02), ("chop", 0.8, -0.3, 0.15), ("tune", 1.25, 0.15, 0.25), ("answer", 0.75, -0.2, 0.35)):
        s.track(n, *a)
    roots = [0, 0, 3, 3, 4, 4, 0, 0]
    a = [tune(s, 41, [(0, 0.5), (0.5, 0.5), (1, 0.5), (1.5, 0.5), (2, 1), (3, 0.5), (3.5, 0.5), (4, 1.5), (6, 0.5), (6.5, 0.5), (7, 0.9)], (0, 10)), tune(s, 47, [(0, 1), (1, 0.5), (1.5, 0.5), (2, 0.5), (2.5, 0.5), (3, 1), (4, 0.5), (4.5, 0.5), (5, 2.4)], (0, 10), 6)]
    for b in range(36):
        r = roots[b % 8]
        for beat in (0, 2):
            s.at("perc", b, beat, guiro(1.0, 0.3))
            s.at("perc", b, beat + 1, guiro(0.75, 0.09))
            s.at("perc", b, beat + 1.5, guiro(0.75, 0.09))
            s.at("low", b, beat, tom(0.62, 78))
            s.at("low", b, beat + 1, conga(0.5, 230))
            s.at("low", b, beat + 1.5, conga(0.62, 300))
        for beat in (1, 1.5, 3, 3.5) if b >= 2 else ():
            for n in s.chord(r, 3, 64):
                s.play("chop", accordion if b >= 20 else guitar, b, beat, n, 0.22, 0.6)
        n = s.degree(r, -1)
        n = n if n < 50 else n - 12
        fifth = n + 7 if n + 7 < 53 else n - 5
        for beat, note, long in ((0, n, 0.95), (1, fifth, 0.45), (1.5, n + 12 if n < 40 else fifth, 0.45), (2, n, 0.95), (3, fifth, 0.9)):
            s.play("bass", upright, b, beat, note, long, 0.9)
        if b >= 4 and b % 2 == 0 and b < 34:
            sing(s, "tune", accordion, b, a[(b // 2) % 2], r, 1, 1.0)
        if b >= 20 and b % 4 == 3:
            sing(s, "answer", flute, b, tune(s, 52, [(0.5, 0.5), (1, 0.5), (1.5, 0.5), (2, 1.6)], (4, 12), 8), r, 1, 0.8)
    return s.mix()


def esclusas():
    """Water going up very slowly."""
    s = Song(60, 24, 50, "lydian", seed=7)
    for n, *a in (("pad", 1.0, 0, 0.8), ("deep", 0.7, 0, 0.2), ("bells", 0.7, 0.25, 0.9, 0.5), ("tune", 0.55, -0.2, 0.9, 0.4), ("water", 1.0, 0, 0.3)):
        s.track(n, *a)
    t = np.arange(s.size) / R
    s.tracks["water"] += low(noise(s.size, 23), 420) * (0.05 + 0.04 * np.sin(2 * np.pi * t / 11)) * 0.7
    roots = [0, 4, 1, 5, 3, 0]
    for b in range(0, 24, 2):
        r = roots[(b // 2) % 6]
        for n in s.chord(r, 5, 62):
            s.play("pad", pad, b, 0, n, 7.8, 0.72, bright=500 + 900 * np.sin(np.pi * b / 24))
        n = s.degree(r, -1)
        s.play("deep", pad, b, 0, n if n < 48 else n - 12, 7.6, 0.9, bright=260)
        for k in range(7):
            if s.luck.random() < 0.72:
                s.play("bells", marimba, b, k + float(s.luck.choice([0, 0.5])), s.degree(r + 2 * int(s.luck.integers(0, 5)), 1), 1, 0.5)
        if b >= 6 and b < 22:
            sing(s, "tune", flute, b, tune(s, 60 + b % 4, [(0, 3), (3, 1), (4, 3.4)], (2, 10)), r, 0, 0.6)
    return s.mix()


def corredor():
    """Synthwave for the highway at night."""
    s = Song(104, 40, 52, "minor", seed=8)
    for n, *a in (("drums", 1.0, 0, 0.12), ("bass", 0.85, 0, 0), ("arp", 0.8, 0.35, 0.2, 0.3), ("pad", 0.85, 0, 0.4), ("tune", 1.75, -0.08, 0.35, 0.3), ("hat", 0.7, -0.25, 0.05)):
        s.track(n, *a)
    roots = [0, 5, 2, 6]
    a = [tune(s, 71, [(0, 1.5), (1.5, 0.5), (2, 1), (3, 1), (4, 2), (6, 1), (7, 1)], (2, 11), 7), tune(s, 75, [(0, 2), (2, 1), (3, 0.5), (3.5, 0.5), (4, 3.4)], (3, 12), 9)]
    for b in range(40):
        r, full = roots[(b // 2) % 4], 4 <= b < 20 or 24 <= b < 38
        for n in s.chord(r, 3, 62):
            s.play("pad", pad, b, 0, n, 3.9, 0.8, bright=900 + 90 * (b % 8))
        up = s.chord(r, 3, 72)
        for k in range(16):
            s.play("arp", chip, b, k / 4, [*up, up[0] + 12][[0, 1, 2, 3, 2, 1, 0, 2][k % 8]], 0.2, 0.55 if b >= 2 else 0.35)
        n = s.degree(r, -1)
        n = n if n < 50 else n - 12
        if b >= 2:
            for k in range(8):
                s.play("bass", bass, b, k / 2, n + (12 if k % 2 else 0), 0.42, 0.72, bright=380 + 500 * (b % 8) / 8)
        if full:
            for beat in (0, 2, 2.5):
                s.at("drums", b, beat, kick(0.95, 50))
            for beat in (1, 3):
                s.at("drums", b, beat, snare(1.0))
                s.at("drums", b, beat, clap(0.5))
            for k in range(8):
                s.at("hat", b, k / 2, hat(0.5, k == 7))
        if b % 20 == 3 or b == 23:
            for k, f in enumerate((160, 160, 120, 120, 90, 90)):
                s.at("drums", b, 2.5 + k / 4, tom(0.75, f))
        if full and b % 2 == 0:
            sing(s, "tune", lead, b, a[(b // 2) % 2], r, 1, 1.0)
    return s.mix((pulse(s, [*range(4, 20), *range(24, 38)], (0, 2), 0.4), {"pad", "arp"}))


def azotea():
    """House with a piano, for a rooftop."""
    s = Song(122, 48, 57, "dorian", seed=9)
    for n, *a in (("drums", 1.0, 0, 0.03), ("hat", 1.0, 0.2, 0.05), ("bass", 0.9, 0, 0), ("keys", 0.85, -0.1, 0.25, 0.2), ("pad", 0.7, 0, 0.4), ("tune", 0.7, 0.22, 0.4, 0.35), ("clap", 0.85, 0, 0.2)):
        s.track(n, *a)
    roots = [0, 3, 5, 4]
    for b in range(48):
        r, full = roots[(b // 2) % 4], 8 <= b < 24 or 28 <= b < 46
        if b >= 4 and not 24 <= b < 28:
            for beat in range(4):
                s.at("drums", b, beat, kick(1.0, 49, 0.28))
            for beat in range(4):
                s.at("hat", b, beat + 0.5, hat(0.75, True))
        for k in range(16) if b >= 8 else ():
            s.at("hat", b, k / 4, shaker(0.7 if k % 2 else 0.4))
        if full:
            for beat in (1, 3):
                s.at("clap", b, beat, clap(0.9))
            n = s.degree(r, -1)
            n = n if n < 48 else n - 12
            for beat, d in ((0.5, 0), (0.75, 0), (1.5, 12), (2.5, 0), (3.25, 7), (3.5, 12)):
                s.play("bass", bass, b, beat, n + d, 0.24, 0.85, bright=520)
        c = s.chord(r, 4, 64)
        for beat, v in ((0, 0.8), (0.75, 0.6), (1.5, 0.75), (2.5, 0.7), (3.25, 0.55)) if b % 2 == 0 else ((0.5, 0.7), (1.25, 0.6), (2, 0.8), (3, 0.6)):
            for n in c:
                s.play("keys", piano, b, beat, n, 0.4, v * 0.85)
        for n in c[1:]:
            s.play("pad", pad, b, 0, n, 3.9, 0.6, bright=600 + 1500 * ((b % 16) / 16))
        if b >= 16 and b % 4 == 0 and b < 46:
            sing(s, "tune", flute, b, tune(s, 81 + (b // 4) % 2, [(0.5, 1), (1.5, 0.5), (2, 1.5), (4.5, 1), (5.5, 0.5), (6, 2.2)], (3, 12), 7), r, 1, 0.8)
    return s.mix((pulse(s, [b for b in range(4, 48) if not 24 <= b < 28], depth=0.62), {"pad", "keys", "bass"}))


def colibri():
    """Drum and bass as quick as its wings."""
    s = Song(172, 64, 52, "minor", seed=10)
    for n, *a in (("drums", 1.0, 0, 0.06), ("hat", 0.7, 0.2, 0.05), ("bass", 0.95, 0, 0), ("pad", 0.85, 0, 0.6), ("bells", 0.68, -0.25, 0.5, 0.35), ("tune", 0.7, 0.2, 0.5, 0.3)):
        s.track(n, *a)
    roots = [0, 5, 3, 6]
    for b in range(64):
        r, full = roots[(b // 4) % 4], 16 <= b < 36 or 40 <= b < 62
        if b % 4 == 0:
            for n in s.chord(r, 5, 62):
                s.play("pad", pad, b, 0, n, 15.6, 0.75, bright=900)
        up = s.chord(r, 4, 74)
        for k in (0, 1.5, 3) if b % 2 == 0 else (0.5, 2, 3.5):
            s.play("bells", marimba, b, k, up[int(k * 2 + b) % 4], 0.5, 0.6)
        if full:
            for beat in (0, 2.5):
                s.at("drums", b, beat, kick(1.0, 52, 0.22))
            for beat in (1, 3):
                s.at("drums", b, beat, snare(1.05))
            for beat, v in ((1.75, 0.28), (2.25, 0.32), (3.75, 0.26)):
                s.at("drums", b, beat, snare(v))
            for k in range(8):
                s.at("hat", b, k / 2, hat(0.7 if k % 2 == 0 else 0.4, k == 5))
            n = s.degree(r, -1)
            n = n if n < 46 else n - 12
            for beat, long, d in ((0, 1.4, 0), (1.5, 0.5, 0), (2.5, 1.2, 0)) if b % 4 != 3 else ((0, 0.9, 0), (1, 0.9, 12), (2, 0.9, 7), (3, 0.9, 5)):
                s.play("bass", bass, b, beat, n + d, long, 0.95, bright=300)
        elif b >= 8:
            for k in range(8):
                s.at("hat", b, k / 2, hat(0.35))
        if b >= 24 and b % 4 == 0 and b < 60:
            sing(s, "tune", flute if b < 40 else lead, b, tune(s, 91 + (b // 4) % 2, [(0, 3), (3, 1), (4, 2), (6, 2), (8, 1.5), (9.5, 0.5), (10, 5)], (2, 11), 6), r, 1, 0.8)
    return s.mix((pulse(s, [*range(16, 36), *range(40, 62)], (0, 2.5), 0.4), {"pad"}))


def cafe():
    """A jazz waltz in no hurry."""
    s = Song(138, 48, 55, "major", beats=3, swing=0.13, seed=11)
    for n, *a in (("keys", 0.85, -0.2, 0.25), ("bass", 1.0, 0.05, 0.05), ("ride", 1.2, 0.3, 0.12), ("tune", 0.9, 0.12, 0.35), ("drums", 1.3, 0, 0.15)):
        s.track(n, *a)
    roots = [1, 4, 0, 5, 1, 4, 0, 0, 3, 3, 2, 5, 1, 4, 0, 0]
    a = [tune(s, 101, [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1), (3, 2), (5, 1), (6, 0.5), (6.5, 0.5), (7, 1), (8, 1), (9, 2.6)], (3, 13), 8), tune(s, 108, [(0.5, 0.5), (1, 0.5), (1.5, 0.5), (2, 1), (3, 1.5), (4.5, 0.5), (5, 1), (6, 3), (9, 0.5), (9.5, 0.5), (10, 1.8)], (3, 13), 7)]
    for b in range(48):
        r = roots[b % 16]
        c = s.chord(r, 5, 63)[:4]
        for beat, long, v in ((1, 0.8, 0.5), (2, 0.6, 0.42)) if b % 2 == 0 else ((0.5, 0.4, 0.45), (2, 0.9, 0.5)):
            for n in c:
                s.play("keys", piano, b, beat, n, long, v)
        n = s.degree(r, -1)
        n = min((n - 12, n), key=lambda x: abs(x - 42))
        for beat, note in ((0, n), (1, n + 7 if n < 45 else n - 5), (2, (n + s.degree(roots[(b + 1) % 16], -1) - 12) // 2 if b % 3 == 0 else n + 4 if n < 48 else n - 3)):
            s.play("bass", upright, b, beat, note, 0.9, 0.82)
        for beat, v in ((0, 0.7), (1, 0.5), (1.5, 0.35), (2, 0.6)):
            s.at("ride", b, beat, ride(v))
        s.at("drums", b, 1 if b % 4 != 3 else 1.5, rim(0.5))
        if b >= 8 and b % 4 == 0 and b < 44:
            sing(s, "tune", flute if 24 <= b < 36 else guitar, b, a[(b // 4) % 2], r, 0, 0.95)
    return s.mix()


def monedas():
    """Chiptune: a level with too many coins."""
    s = Song(150, 48, 60, "major", seed=12)
    for n, *a in (("a", 1.0, -0.15, 0.06, 0.2), ("b", 0.75, 0.3, 0.06), ("bass", 0.9, 0, 0), ("drums", 0.85, 0, 0.02)):
        s.track(n, *a)
    roots = [0, 4, 5, 3, 0, 4, 3, 4]
    a = [tune(s, 121, [(0, 0.5), (0.5, 0.5), (1, 0.5), (1.5, 0.5), (2, 1), (3, 0.5), (3.5, 0.5), (4, 0.5), (4.5, 0.5), (5, 1), (6, 1.8)], (0, 11), 7), tune(s, 127, [(0, 1), (1, 0.5), (1.5, 1), (2.5, 0.5), (3, 1), (4, 0.5), (4.5, 0.5), (5, 0.5), (5.5, 0.5), (6, 1.8)], (0, 11), 9)]
    for b in range(48):
        r = roots[(b // 1) % 8]
        c = s.chord(r, 3, 67)
        for k in range(16):
            s.play("b", chip, b, k / 4, c[k % 3], 0.2, 0.55)
        n = s.degree(r, -2)
        m = int(0.42 * s.beat * R)
        for k in range(8):
            f = hz(n + (12 if k % 2 else 0) + (0 if n > 38 else 12))
            tri = 2 * np.abs(2 * ((f * np.arange(m) / R) % 1) - 1) - 1
            s.at("bass", b, k / 2, tri * np.minimum(1, (m - np.arange(m)) / 600) * 0.42)
        if b >= 4:
            for beat in (0, 1.5, 2):
                s.at("drums", b, beat, kick(0.7, 60, 0.14))
            for beat in (1, 3):
                s.at("drums", b, beat, snare(0.6))
            for k in range(8):
                s.at("drums", b, k / 2, hat(0.45))
        if b >= 4 and b % 2 == 0 and b < 46 and not 24 <= b < 28:
            sing(s, "a", chip, b, a[(b // 2) % 2], r, 1, 1.15, shift=2 if b >= 36 else 0)
    return s.mix()


def cerro():
    """Guitars that climb until there is no more hill."""
    s = Song(84, 36, 50, "major", seed=13)
    for n, *a in (("clean", 1.1, -0.3, 0.5, 0.42), ("two", 1.3, 0.35, 0.5, 0.35), ("wall", 0.95, 0, 0.35), ("bass", 0.9, 0, 0.05), ("drums", 1.0, 0, 0.28), ("strings", 0.75, 0, 0.5)):
        s.track(n, *a)
    roots = [0, 0, 5, 5, 3, 3, 4, 4]
    for b in range(36):
        r, high_ = roots[b % 8], b >= 20 and b < 34
        c = s.chord(r, 4, 64)
        for k in range(8):
            s.play("clean", guitar, b, k / 2, [*c, c[1] + 12][[0, 2, 1, 3, 2, 4, 3, 1][k]], 1.4, 0.45 + 0.012 * b)
        if b >= 8 and b % 2 == 0:
            sing(s, "two", guitar, b, tune(s, 131 + (b // 2) % 2, [(0, 2), (2, 1), (3, 1), (4, 3), (7, 1)], (4, 12), 8), r, 1, 0.75)
        n = s.degree(r, -1)
        n = n if n < 48 else n - 12
        if b >= 12:
            for beat in (0, 2) if not high_ else (0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5):
                s.play("bass", bass, b, beat, n, 1.9 if not high_ else 0.48, 0.8)
            for beat in (0, 2.5) if not high_ else (0, 1.5, 2, 2.5):
                s.at("drums", b, beat, kick(0.9, 47))
            for beat in (2,) if not high_ else (1, 3):
                s.at("drums", b, beat, snare(0.7 if not high_ else 1.0))
            for k in range(4 if not high_ else 8):
                s.at("drums", b, k * (1 if not high_ else 0.5), hat(0.45 if not high_ else 0.75, high_))
        if b == 19:
            for k in range(8):
                s.at("drums", b, 2 + k / 4, tom(0.4 + k * 0.06, 150 - k * 10))
        if high_:
            for k in range(16):
                for note in (n + 12, n + 19, n + 24):
                    m = int(0.24 * s.beat * R)
                    s.at("wall", b, k / 4, low(np.tanh(saw(hz(note), np.arange(m) / R, 3, 14) * 5), 3300) * np.minimum(1, np.arange(m) / 300) * np.minimum(1, (m - np.arange(m)) / 700) * 0.12)
            for x in s.chord(r, 3, 74):
                s.play("strings", strings, b, 0, x, 3.9, 0.75)
    return s.mix()


def madrugada():
    """A piano when everybody is asleep."""
    s = Song(66, 24, 53, "minor", seed=14)
    for n, *a in (("left", 0.9, -0.15, 0.4), ("right", 1.0, 0.15, 0.5), ("strings", 0.6, 0, 0.7)):
        s.track(n, *a)
    roots = [0, 5, 2, 6, 3, 0, 1, 4]
    for b in range(24):
        r = roots[b % 8]
        n = s.degree(r, -1)
        n = n if n < 50 else n - 12
        c = [n, n + 7, *s.chord(r, 3, 60)]
        for k in range(8):
            s.play("left", piano, b, k / 2, c[[0, 1, 2, 3, 4, 3, 2, 1][k]], 1.6, 0.42 + 0.06 * (k == 0))
        if b >= 2 and b % 2 == 0 and b < 22:
            sing(s, "right", piano, b, tune(s, 141 + (b // 2) % 3, [(0, 1.5), (1.5, 0.5), (2, 1), (3, 1), (4, 1), (5, 0.5), (5.5, 0.5), (6, 1.9)], (3, 12), 7), r, 1, 0.72)
        if b >= 8:
            for x in s.chord(r, 3, 67):
                s.play("strings", strings, b, 0, x, 3.9, 0.45)
    return s.mix()


SONGS = {
    "aguacero": ("Aguacero en el zinc", "Lo-Fi", aguacero), "casco": ("Balcones del Casco", "Bolero", casco), "tranque": ("Hora pico", "Dembow", tranque), "cumbia": ("Patio con bombillos", "Cumbia", cumbia),
    "esclusas": ("Sube el agua", "Ambient", esclusas), "corredor": ("Corredor de noche", "Synthwave", corredor), "azotea": ("Azotea", "House", azotea), "colibri": ("Colibrí", "Drum & Bass", colibri),
    "cafe": ("Café de Boquete", "Jazz", cafe), "monedas": ("Bolsillo lleno", "Chiptune", monedas), "cerro": ("Hasta la bandera", "Post-rock", cerro), "madrugada": ("Madrugada", "Piano", madrugada),
}


COLORS = ["#f5b83d #2b1730", "#e2574c #fbe7c6", "#ff7a3d #1d2b4f", "#ffd45e #b3264a", "#7fd1c7 #12324a", "#ff5fa2 #1c1140", "#ffa94d #3a1d5c", "#4fd18b #0f2b35", "#d9a066 #2d1b17", "#7cf07a #20255e", "#f2f0e6 #35523f", "#a9b8ff #14162f"]


def cover(sound, colors):
    """The groove of the song itself, turned into rings: far from the center where it is loud."""
    a, b = colors.split()
    mono = np.abs(sound).mean(0)
    turns, points = 7, 132
    cells = np.array([c.mean() for c in np.array_split(mono, turns * points)])
    cells = np.convolve(cells / cells.max(), np.ones(3) / 3, "same")
    rings = []
    for k in range(turns):
        row = cells[k * points : (k + 1) * points]
        angle = np.arange(points) / points * 2 * np.pi - np.pi / 2
        r = 58 + k * 26 + row * 25
        rings.append("M" + "L".join(f"{240 + x:.0f} {240 + y:.0f}" for x, y in zip(np.cos(angle) * r, np.sin(angle) * r, strict=True)) + "Z")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480"><path fill="{b}" d="M0 0h480v480H0z"/><path fill="none" stroke="{a}" stroke-width="5" stroke-linejoin="round" d="{"".join(rings)}"/><circle cx="240" cy="240" r="38" fill="{a}"/><circle cx="240" cy="240" r="8" fill="{b}"/></svg>'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for i, (name, (title, genre, write)) in enumerate(SONGS.items(), 1):
        if len(sys.argv) > 1 and name not in sys.argv[1:]:
            continue
        sound = write()
        args = ["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(R), "-ac", "2", "-i", "-", "-af", "loudnorm=I=-15:TP=-1.2:LRA=11", "-ar", str(R)]
        tags = ["-metadata", f"title={title}", "-metadata", "artist=Surco", "-metadata", "album=Surco, lado A", "-metadata", f"genre={genre}", "-metadata", f"track={i}", "-metadata", "date=2026", "-metadata", "copyright=CC0 1.0"]
        subprocess.run([*args, *tags, "-c:a", "libmp3lame", "-q:a", "4", str(OUT / f"{name}.mp3")], input=sound.T.astype("<f4").tobytes(), check=True)
        (OUT / f"{name}.svg").write_text(cover(sound, COLORS[i - 1]))
        print(name, f"{sound.shape[1] / R:.0f} s", f"{(OUT / f'{name}.mp3').stat().st_size / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
