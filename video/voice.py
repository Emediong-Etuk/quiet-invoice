"""Narration with Kokoro (Apache-2.0). Usage: voice.py <model dir> <out dir> <pitch|technical>. Writes audio, captions and scene timings."""
import json, re, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
model, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
voices = out / f'{sys.argv[3]}.npz'; np.savez(voices, v=np.fromfile(model / 'af_heart.bin', dtype=np.float32).reshape(-1, 1, 256))
k, rate = Kokoro(str(model / 'model.onnx'), str(voices)), 24000
SAY = [('QuietInvoice', 'Quiet Invoice'), ('Next.js', 'Next J S'), ('PostgreSQL', 'Postgres'), ('BNB', 'B N B'), ('USDT', 'U S D T'), ('USDC', 'U S D C'), ('API', 'A P I')]
quiet = lambda s: np.zeros(int(s * rate), dtype=np.float32)
def speak(t):
    for a, b in SAY: t = t.replace(a, b)
    a, _ = k.create(t, voice='v', speed=0.95, lang='en-us'); return np.asarray(a, dtype=np.float32).ravel()
stamp = lambda s: f'{int(s // 3600):02}:{int(s // 60 % 60):02}:{s % 60:06.3f}'
timings = {}
for name, scenes in [(n, s) for n, s in json.loads(Path(__file__).with_name('script.json').read_text()).items() if n == sys.argv[3]]:
    audio, clock, vtt, timings[name] = [], 0.0, ['WEBVTT', ''], []
    def add(a):
        global clock
        audio.append(a); clock += len(a) / rate
    for i, sc in enumerate(scenes):
        start, cues = clock, []; add(quiet(0.6))
        for line in sc['say']:
            cues.append(round(clock - start, 3)); a = speak(line); t, dur = clock, len(a) / rate; add(a)
            # Captions: one sentence or clause at a time, timed by its share of the text.
            parts = [p for p in re.split(r'(?<=[.:,]) (?=\S)', line)]; merged = []
            for p in parts:
                if merged and len(merged[-1]) + len(p) < 70: merged[-1] += ' ' + p
                else: merged.append(p)
            for p in merged:
                d = dur * len(p) / sum(map(len, merged)); vtt += [f'{stamp(t)} --> {stamp(t + d)}', p, '']; t += d
            add(quiet(0.55))
        add(quiet(2.2 if i == len(scenes) - 1 else 0.25)); timings[name].append({'id': sc['id'], 'start': round(start, 3), 'length': round(clock - start, 3), 'cues': cues})
    sf.write(out / f'{name}.wav', np.concatenate(audio), rate); (out / f'{name}.vtt').write_text('\n'.join(vtt)); print(name, round(clock, 1), 's')
(out / f'{sys.argv[3]}.json').write_text(json.dumps(timings[sys.argv[3]], indent=1))
