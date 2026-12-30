"""Bake the Malayalam NPC clips locally. See docs/npc-voices.md for provenance."""
from pathlib import Path
import json
import hashlib
import subprocess
import sys

import numpy as np
import onnxruntime as ort
from scipy.signal import butter, sosfilt


def main():
    from piper_tts import PiperVoice, PiperConfig, SynthesisConfig

    folder = Path(sys.argv[1])
    model = folder/'ml_IN-google-medium.onnx'
    config = model.with_suffix('.onnx.json')
    for file, digest in [(model, '90df3ca12e95b2365ea656621682164859a75899b3cecf3ed5daea0875959f90'),
                         (config, '8c41c977efee87a354ed0c89390f6ce58928b71f04778e00bcdb218b210c8958')]:
        if hashlib.sha256(file.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Check model revision for {file}')
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    ort.set_seed(719)
    session = ort.InferenceSession(str(model), options, providers=['CPUExecutionProvider'])
    voice = PiperVoice(session, PiperConfig.from_dict(json.loads(config.read_text(encoding='utf8'))))
    rate = voice.config.sample_rate
    cut = butter(2, 85, fs=rate, btype='highpass', output='sos')
    lines = json.loads(Path('frontend/src/dialogue.json').read_text(encoding='utf8'))
    destination = Path('frontend/public/dialogue')
    destination.mkdir(exist_ok=True)
    banks = []
    for speaker in range(voice.config.num_speakers):
        preset = SynthesisConfig(speaker_id=speaker)
        audio = bytearray()
        times = [0]
        for pairs in lines.values():
            for text, _ in pairs:
                samples = []
                for chunk in voice.synthesize(text, preset):
                    if samples:
                        samples.append(np.zeros(int(rate * .14)))
                    samples.append(chunk.audio_float_array)
                x = sosfilt(cut, np.concatenate(samples))
                voiced = np.flatnonzero(np.abs(x) > .006)
                if not len(voiced):
                    raise ValueError(f'Empty voice {speaker} for {text}')
                x = x[max(0, voiced[0]-1100):voiced[-1]+1850]
                if not .25 < len(x)/rate < 6:
                    raise ValueError(f'Unexpected duration {len(x)/rate}s for {text}')
                x *= min(.122 / np.sqrt(np.mean(x*x)), 1.5 / np.max(np.abs(x)))
                x = np.tanh(x)
                x[:110] *= np.linspace(0, 1, 110)
                x[-220:] *= np.linspace(1, 0, 220)
                # Independent, padded regions avoid neighbouring speech even
                # when the browser retains the MP3 encoder delay.
                audio.extend((np.pad(x, 1720)*30000).astype('<i2').tobytes())
                times.append(round(1000*len(audio)/2/rate))
        name = destination/f'{speaker}.mp3'
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(rate),
                        '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '48k', str(name)],
                       input=audio, check=True)
        banks.append(times)
        print(speaker, times[-1]/1000, name.stat().st_size, flush=True)
    manifest = {'topics': list(lines), 'ms': banks}
    Path('frontend/src/dialogueTimes.json').write_text(json.dumps(manifest, separators=(',', ':'))+'\n')


if __name__ == '__main__':
    main()
