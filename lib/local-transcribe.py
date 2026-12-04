#!/usr/bin/env python3
"""Local word-level transcription for Creative Canvas.

This is deliberately a small, standalone adapter around faster-whisper rather
than the ``whisper`` command-line program.  It writes only JSON to stdout so
the Node route can consume it without relying on a network STT provider.
"""

import argparse
import json
import os
import sys
from pathlib import Path


LOCAL_BASE_MODEL = Path(__file__).resolve().parents[3] / ".local-data" / "creative-canvas" / "whisper-base"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("audio")
    # "auto" keeps the recognizer's language detection enabled.  The adapter
    # still accepts a concrete ISO-639-1 language for callers that know it.
    parser.add_argument("--language", default="pt")
    parser.add_argument("--model", default=os.environ.get("CREATIVE_CANVAS_STT_MODEL", "base"))
    parser.add_argument("--model-dir", default=os.environ.get("CREATIVE_CANVAS_STT_MODEL_DIR"))
    args = parser.parse_args()

    try:
        from faster_whisper import WhisperModel
    except ImportError as error:
        raise RuntimeError("faster-whisper não está disponível neste Runtime") from error

    model_source = args.model_dir or args.model
    if not args.model_dir and args.model == "base" and (LOCAL_BASE_MODEL / "model.bin").is_file():
        model_source = str(LOCAL_BASE_MODEL)
    try:
        model = WhisperModel(
            model_source,
            device="cpu",
            compute_type="int8",
            cpu_threads=max(1, min(4, os.cpu_count() or 1)),
            num_workers=1,
        )
    except Exception as error:
        raise RuntimeError(
            f"Não foi possível carregar o modelo Whisper ({args.model}). "
            "Verifique o modelo local ou o acesso do Runtime ao Hugging Face."
        ) from error
    segments, info = model.transcribe(
        args.audio,
        language=None if args.language in ("", "auto", "detect") else args.language,
        beam_size=5,
        temperature=0,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 400, "speech_pad_ms": 250},
        word_timestamps=True,
    )

    words = []
    for segment in segments:
        for word in segment.words or []:
            value = str(word.word or "").strip()
            if value:
                words.append({
                    "word": value,
                    "start": round(float(word.start), 3),
                    "end": round(float(word.end), 3),
                    "probability": float(word.probability),
                })

    if not words:
        raise RuntimeError("O áudio não possui palavras reconhecíveis")
    print(json.dumps({
        "engine": "faster-whisper-local",
        "language": getattr(info, "language", args.language),
        "text": " ".join(item["word"] for item in words),
        "words": words,
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.stderr.write(f"transcrição local: {error}\\n")
        sys.exit(1)
