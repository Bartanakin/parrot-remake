"""Turns an OBS recording of a film into one transcript for the parrot-from-transcript skill.

The recording has two audio tracks: 1 = the PC's sound (FILM), 2 = the microphone (ME).
Everything runs on this computer; the sound is not sent anywhere.

    .whisper/Scripts/python scripts/film/transcribe.py "C:/Users/me/Videos/2026-12-24 20-15-00.mp4"

Writes transcripts/<recording name>.txt, which git ignores.
"""

import argparse
import os
import sys
import time
from pathlib import Path

RATE = 16000  # what Whisper listens to
PAUSE = 4  # seconds of silence between two requests
SILENT = 0.003  # a track whose loudest sample is below this has nothing on it
ROOT = Path(__file__).resolve().parents[2]


def clock(seconds):
    s = int(seconds)
    return f"{s // 3600:02}:{s // 60 % 60:02}:{s % 60:02}"


def merge(film, me):
    """Two lists of (start, text) as one transcript, in order of time. At the same second FILM comes first."""
    lines = [(start, 0, "FILM", text) for start, text in film] + [(start, 1, "ME", text) for start, text in me]
    lines.sort(key=lambda line: (int(line[0]), line[1], line[0]))
    return "".join(f"[{clock(start)}] {who}: {text}\n" for start, _, who, text in lines)


def track_problem(count, film_peak, me_peak):
    """Why this recording can't be used, or None."""
    if count < 2:
        return "The recording has one audio track, not two. Check the audio tracks in OBS."
    if film_peak < SILENT:
        return "Track 1 (the film) is silent. Check that Desktop Audio in OBS is on track 1 and its meter moves."
    if me_peak < SILENT:
        return "Track 2 (your voice) is silent. Check that Mic/Aux in OBS is on track 2 and its meter moves."
    return None


def read_track(path, index):
    import av
    import numpy as np

    parts = []
    with av.open(str(path)) as file:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        for frame in file.decode(file.streams.audio[index]):
            parts += [f.to_ndarray().reshape(-1) for f in resampler.resample(frame)]
        parts += [f.to_ndarray().reshape(-1) for f in resampler.resample(None)]
    sound = np.concatenate(parts) if parts else np.zeros(1, np.int16)
    return sound.astype(np.float32) / 32768


def transcribe(model, sound, language, name):
    total = len(sound) / RATE
    segments, _ = model.transcribe(
        sound,
        language=language,
        vad_filter=True,  # skips silence, where Whisper tends to make words up
        condition_on_previous_text=False,  # one mistake doesn't spread to the next lines
    )
    found = []
    for s in segments:
        if s.text.strip():
            found.append((s.start, s.text.strip()))
        print(f"\r{name}: {clock(s.end)} of {clock(total)}", end="", flush=True)
    print(f"\r{name}: {len(found)} lines" + " " * 20)
    return found


def split_requests(words):
    """(start, end, word) for everything said, as (start, text) lines: a new one after each long pause."""
    lines, last = [], None
    for start, end, word in words:
        if last is None or start - last > PAUSE:
            lines.append((start, word))
        else:
            lines[-1] = (lines[-1][0], lines[-1][1] + word)
        last = end
    return [(start, text.strip()) for start, text in lines if text.strip()]


def transcribe_requests(model, sound, language):
    """The microphone is silent between requests, and Whisper joins requests minutes apart into one line. They are
    split by the time of each word. Transcribing each one alone hears the words worse: there is too little to go on."""
    segments, _ = model.transcribe(
        sound, language=language, vad_filter=True, word_timestamps=True, condition_on_previous_text=False
    )
    found = split_requests((float(w.start), float(w.end), w.word) for s in segments for w in s.words)
    print(f"ME: {len(found)} lines")
    return found


def find_nvidia_libraries():
    """Lets Whisper find them, and says whether they are installed (requirements-nvidia.txt)."""
    folders = list(Path(sys.prefix).glob("Lib/site-packages/nvidia/*/bin"))
    for folder in folders:
        os.environ["PATH"] = f"{folder}{os.pathsep}{os.environ['PATH']}"
    return bool(folders)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ask = argparse.ArgumentParser(description="Transcribe an OBS film recording with two audio tracks.")
    ask.add_argument("recording", type=Path)
    ask.add_argument("--film-language", default="en")
    ask.add_argument("--my-language", default="en", help="what you speak when you ask for a word: en or pl")
    ask.add_argument("--model", default="large-v3-turbo")
    ask.add_argument("--cpu", action="store_true", help="don't use the graphics card even if its libraries are installed")
    args = ask.parse_args()
    if not args.recording.is_file():
        sys.exit(f"No such file: {args.recording}")

    import av

    began = time.time()
    with av.open(str(args.recording)) as file:
        count = len(file.streams.audio)
    film = read_track(args.recording, 0) if count > 0 else None
    me = read_track(args.recording, 1) if count > 1 else None
    peak = lambda sound: 0 if sound is None else float(abs(sound).max())
    problem = track_problem(count, peak(film), peak(me))
    if problem:
        sys.exit(problem)

    graphics_card = find_nvidia_libraries() and not args.cpu
    from faster_whisper import WhisperModel

    model = WhisperModel(
        args.model,
        device="cuda" if graphics_card else "cpu",
        compute_type="int8_float16" if graphics_card else "int8",
        download_root=str(ROOT / ".whisper" / "models"),
    )
    text = merge(
        transcribe(model, film, args.film_language, "FILM"),
        transcribe_requests(model, me, args.my_language),
    )
    out = ROOT / "transcripts" / f"{args.recording.stem}.txt"
    out.parent.mkdir(exist_ok=True)
    out.write_text(text, encoding="utf-8")
    print(f"Wrote {out} in {time.time() - began:.0f} s, for {clock(len(film) / RATE)} of sound")


if __name__ == "__main__":
    main()
