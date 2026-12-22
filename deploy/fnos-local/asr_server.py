#!/usr/bin/env python3
"""Small OpenAI-compatible speech-to-text bridge for the fnOS whisper.cpp image.

The service intentionally exposes only the audio transcription endpoint needed by
KeepMemo. It keeps the model and whisper.cpp binary outside the repository and
receives their paths through environment variables or read-only Docker mounts.
"""

from __future__ import annotations

import cgi
import json
import os
import subprocess
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any


HOST = os.environ.get("ASR_HOST", "0.0.0.0")
PORT = int(os.environ.get("ASR_PORT", "9000"))
WHISPER_CLI = os.environ.get("WHISPER_CLI", "/whisper/build/bin/whisper-cli")
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "/models/ggml-large-v3-turbo-q8_0.bin")
WHISPER_BUILD = os.environ.get("WHISPER_BUILD", "/whisper/build")
WHISPER_THREADS = os.environ.get("WHISPER_THREADS", "2")
WHISPER_LANGUAGE = os.environ.get("WHISPER_LANGUAGE", "zh")
WHISPER_PROMPT = os.environ.get("WHISPER_PROMPT", "以下是普通话内容，使用简体中文和标点。")


def library_path() -> str:
    paths = [
        Path(WHISPER_BUILD) / "bin",
        Path(WHISPER_BUILD) / "src",
        Path(WHISPER_BUILD) / "ggml" / "src",
        Path(WHISPER_BUILD) / "ggml" / "src" / "ggml-vulkan",
    ]
    return ":".join(str(path) for path in paths)


def transcribe(source: str) -> dict[str, Any]:
    timestamp = str(time.time_ns())
    wav_path = Path(tempfile.gettempdir()) / f"keepmemo-asr-{timestamp}.wav"
    output_prefix = Path(tempfile.gettempdir()) / f"keepmemo-asr-{timestamp}"
    output_json = Path(f"{output_prefix}.json")

    try:
        subprocess.run(
            [
                "ffmpeg", "-nostdin", "-loglevel", "error", "-y",
                "-i", source, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le",
                str(wav_path),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )

        command = [
            WHISPER_CLI,
            "-m", WHISPER_MODEL,
            "-f", str(wav_path),
            "-bs", "1",
            "-bo", "1",
            "-fa",
            "-mc", "0",
            "-t", WHISPER_THREADS,
            "-oj",
            "-of", str(output_prefix),
        ]
        if WHISPER_LANGUAGE:
            command.extend(["-l", WHISPER_LANGUAGE])
        if WHISPER_PROMPT:
            command.extend(["--prompt", WHISPER_PROMPT])

        environment = os.environ.copy()
        environment["LD_LIBRARY_PATH"] = ":".join(
            value for value in [library_path(), environment.get("LD_LIBRARY_PATH", "")] if value
        )
        environment.setdefault("VK_ICD_FILENAMES", "/usr/share/vulkan/icd.d/radeon_icd.json")
        subprocess.run(
            command,
            check=True,
            env=environment,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )

        data = json.loads(output_json.read_text(encoding="utf-8", errors="replace"))
        segments = []
        for segment in data.get("transcription", []):
            text = str(segment.get("text", "")).strip()
            if not text:
                continue
            offsets = segment.get("offsets", {})
            segments.append({
                "start": round(float(offsets.get("from", 0)) / 1000, 2),
                "end": round(float(offsets.get("to", 0)) / 1000, 2),
                "text": text,
            })

        return {
            "text": "".join(segment["text"] for segment in segments),
            "segments": segments,
            "language": WHISPER_LANGUAGE or None,
        }
    finally:
        for path in (wav_path, output_json, Path(f"{output_prefix}.wav")):
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass


class Handler(BaseHTTPRequestHandler):
    server_version = "KeepMemoASR/1.0"

    def log_message(self, format: str, *args: object) -> None:
        print(f"[keepmemo-asr] {format % args}", flush=True)

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        if self.path == "/health":
            self.send_json(200, {"status": "ok"})
            return
        self.send_json(404, {"error": {"message": "Not found", "type": "not_found"}})

    def do_POST(self) -> None:
        if self.path != "/v1/audio/transcriptions":
            self.send_json(404, {"error": {"message": "Not found", "type": "not_found"}})
            return

        try:
            content_type = self.headers.get("Content-Type", "")
            if not content_type.startswith("multipart/form-data"):
                raise ValueError("multipart/form-data is required")

            length = int(self.headers.get("Content-Length", "0"))
            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ={
                    "REQUEST_METHOD": "POST",
                    "CONTENT_TYPE": content_type,
                    "CONTENT_LENGTH": str(length),
                },
            )
            audio = form["file"] if "file" in form else None
            if audio is None or not getattr(audio, "file", None):
                raise ValueError("file is required")

            suffix = Path(getattr(audio, "filename", "audio.bin") or "audio.bin").suffix or ".bin"
            with tempfile.NamedTemporaryFile(prefix="keepmemo-upload-", suffix=suffix, delete=False) as temporary:
                temporary.write(audio.file.read())
                source = temporary.name

            try:
                self.send_json(200, transcribe(source))
            finally:
                Path(source).unlink(missing_ok=True)
        except Exception as error:
            self.log_message("transcription failed: %s", error)
            self.send_json(500, {"error": {"message": str(error), "type": "transcription_error"}})


if __name__ == "__main__":
    print(f"[keepmemo-asr] listening on {HOST}:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
