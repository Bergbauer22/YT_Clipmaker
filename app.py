"""
ClipForge - lokaler YouTube-Ausschnitt-Downloader mit Web-UI.

Backend: FastAPI. Ruft die bereits installierten Binaries yt-dlp und ffmpeg auf.
Start:  python app.py    ->  http://127.0.0.1:8321
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

APP_DIR = Path(__file__).parent.resolve()
STATIC_DIR = APP_DIR / "static"
SETTINGS_FILE = APP_DIR / "settings.json"

PORT = 8321

# Auf Windows verhindert das aufblitzende Konsolenfenster bei jedem Subprozess.
NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")

DEFAULT_SETTINGS: dict[str, Any] = {
    "language": "en",            # en | de
    "theme": "orange-dark",      # orange-dark | orange-light | green-dark | green-light
    "resolution": 1080,
    "output_dir": str(Path.home() / "Documents" / "Video" / "Clips"),
    "container": "mp4",          # mp4 | dnxhr | prores | audio
    "prefer_h264": True,         # no VP9/AV1 -> Resolve friendly
    "force_keyframes": True,     # exact cut edges
    "restrict_filenames": True,  # ASCII-safe file names
    "concurrent_fragments": 4,
    "volume": 0.85,
    "show_frames": True,
    "fav_resolutions": [],       # starred export options, sorted to the top
    "fav_containers": [],
    "recents": [],
}

CONTAINER_LABELS = {
    "mp4": "MP4 (H.264/AAC)",
    "dnxhr": "MOV (DNxHR HQ + PCM)",
    "prores": "MOV (ProRes 422 + PCM)",
    "audio": "Audio only (M4A)",
}


# --------------------------------------------------------------------------- #
# Settings
# --------------------------------------------------------------------------- #

_settings_lock = threading.Lock()


def load_settings() -> dict[str, Any]:
    data = dict(DEFAULT_SETTINGS)
    if SETTINGS_FILE.exists():
        try:
            data.update(json.loads(SETTINGS_FILE.read_text(encoding="utf-8")))
        except (json.JSONDecodeError, OSError):
            pass
    return data


def save_settings(data: dict[str, Any]) -> dict[str, Any]:
    with _settings_lock:
        current = load_settings()
        current.update({k: v for k, v in data.items() if k in DEFAULT_SETTINGS})
        SETTINGS_FILE.write_text(json.dumps(current, indent=2), encoding="utf-8")
    return current


# --------------------------------------------------------------------------- #
# Binaries
# --------------------------------------------------------------------------- #

def find_binary(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise HTTPException(500, f"'{name}' was not found in PATH.")
    return path


# --------------------------------------------------------------------------- #
# Jobs
# --------------------------------------------------------------------------- #

#: Sprachneutrale Phasen-Keys - die UI übersetzt sie selbst.
PHASE_TEXT = {
    "queued": "Queued",
    "downloading": "Downloading",
    "muxing": "Muxing streams",
    "converting": "Converting",
    "done": "Done",
    "error": "Failed",
    "cancelled": "Cancelled",
}


class Job:
    def __init__(self, spec: dict[str, Any]) -> None:
        self.id = uuid.uuid4().hex[:10]
        self.spec = spec
        self.title: str = spec.get("title") or spec["url"]
        self.status: str = "queued"
        self.progress: float = 0.0
        self.phase_key: str = "queued"
        self.speed: str = ""
        self.eta: str = ""
        self.file: str | None = None
        self.error: str | None = None
        self.created = time.time()
        self.proc: subprocess.Popen | None = None
        self.cancelled = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "status": self.status,
            "progress": round(self.progress, 1),
            "phase_key": self.phase_key,
            "phase": PHASE_TEXT.get(self.phase_key, self.phase_key),
            "speed": self.speed,
            "eta": self.eta,
            "file": self.file,
            "error": self.error,
            "created": self.created,
            "start": self.spec.get("start"),
            "end": self.spec.get("end"),
            "container": self.spec.get("container"),
            "resolution": self.spec.get("resolution"),
        }


JOBS: dict[str, Job] = {}
JOB_ORDER: list[str] = []
JOB_QUEUE: "queue.Queue[str]" = queue.Queue()


def hhmmss(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    h, rest = divmod(seconds, 3600)
    m, s = divmod(rest, 60)
    return f"{int(h):02d}:{int(m):02d}:{s:06.3f}"


def tag_time(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    h, rest = divmod(int(seconds), 3600)
    m, s = divmod(rest, 60)
    return f"{h:02d}-{m:02d}-{s:02d}" if h else f"{m:02d}-{s:02d}"


def format_selector(resolution: int, prefer_h264: bool, audio_only: bool) -> str:
    if audio_only:
        return "ba[ext=m4a]/ba/b"
    h = int(resolution)
    parts = []
    if prefer_h264:
        parts.append(f"bv*[vcodec^=avc1][height<={h}]+ba[ext=m4a]")
        parts.append(f"bv*[vcodec^=avc1][height<={h}]+ba")
    parts.append(f"bv*[height<={h}]+ba")
    parts.append(f"b[height<={h}]")
    parts.append("bv*+ba/b")
    return "/".join(parts)


def build_ytdlp_cmd(job: Job) -> list[str]:
    s = job.spec
    audio_only = s["container"] == "audio"
    out_dir = Path(s["output_dir"])
    out_dir.mkdir(parents=True, exist_ok=True)

    # Bei --restrict-filenames bereinigt yt-dlp nur die Metadaten-Felder,
    # nicht die literalen Teile des Templates - die also selbst ASCII halten.
    tag = f"{tag_time(s['start'])}_bis_{tag_time(s['end'])}"
    if s.get("restrict_filenames"):
        outtmpl = f"%(title).70B_%(id)s_{tag}.%(ext)s"
    else:
        outtmpl = f"%(title).70B [%(id)s] {tag}.%(ext)s"

    cmd = [
        find_binary("yt-dlp"),
        "--no-colors",
        "--newline",
        "--no-playlist",
        "--no-simulate",
        "--progress-template",
        "@@PROG@@|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s",
        "--print",
        "after_move:@@FILE@@%(filepath)s",
        "--download-sections",
        f"*{hhmmss(s['start'])}-{hhmmss(s['end'])}",
        "-f",
        format_selector(s["resolution"], s["prefer_h264"], audio_only),
        "--concurrent-fragments",
        str(max(1, int(s.get("concurrent_fragments", 4)))),
        "-P",
        str(out_dir),
        "-o",
        outtmpl,
    ]
    if s.get("force_keyframes") and not audio_only:
        cmd.append("--force-keyframes-at-cuts")
    if s.get("restrict_filenames"):
        cmd.append("--restrict-filenames")
    if audio_only:
        cmd += ["-x", "--audio-format", "m4a"]
    else:
        cmd += ["--merge-output-format", "mp4"]
    cmd.append(s["url"])
    return cmd


def run_ytdlp(job: Job) -> Path:
    cmd = build_ytdlp_cmd(job)
    job.status = "downloading"
    job.phase_key = "downloading"
    job.proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        creationflags=NO_WINDOW,
    )
    produced: list[str] = []
    tail: list[str] = []

    assert job.proc.stdout is not None
    for raw in job.proc.stdout:
        line = ANSI_RE.sub("", raw.rstrip("\r\n"))
        if not line:
            continue
        if line.startswith("@@PROG@@"):
            _, pct, speed, eta = (line.split("|") + ["", "", ""])[:4]
            try:
                job.progress = float(pct.strip().rstrip("%"))
            except ValueError:
                pass
            job.speed = speed.strip()
            job.eta = eta.strip()
        elif "@@FILE@@" in line:
            produced.append(line.split("@@FILE@@", 1)[1].strip())
        else:
            tail.append(line)
            del tail[:-15]
            if "[Merger]" in line or "[VideoRemuxer]" in line:
                job.phase_key = "muxing"

    code = job.proc.wait()
    job.proc = None
    if job.cancelled:
        raise RuntimeError("Cancelled by user")
    if code != 0 or not produced:
        raise RuntimeError("\n".join(tail[-6:]) or f"yt-dlp exited with code {code}")
    return Path(produced[-1])


def run_ffmpeg_convert(job: Job, src: Path) -> Path:
    container = job.spec["container"]
    if container == "dnxhr":
        vopts = ["-c:v", "dnxhd", "-profile:v", "dnxhr_hq", "-pix_fmt", "yuv422p"]
        suffix = "_dnxhr.mov"
    else:
        vopts = ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le"]
        suffix = "_prores.mov"

    dst = src.with_name(src.stem + suffix)
    duration = max(0.1, float(job.spec["end"]) - float(job.spec["start"]))

    job.status = "converting"
    job.phase_key = "converting"
    job.progress = 0.0
    job.speed = ""
    job.eta = ""

    cmd = [
        find_binary("ffmpeg"), "-hide_banner", "-nostats", "-y",
        "-i", str(src),
        *vopts,
        "-c:a", "pcm_s16le",
        "-progress", "pipe:1",
        str(dst),
    ]
    job.proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        creationflags=NO_WINDOW,
    )
    assert job.proc.stdout is not None
    for line in job.proc.stdout:
        line = line.strip()
        if line.startswith("out_time_ms="):
            try:
                done = int(line.split("=", 1)[1]) / 1_000_000
                job.progress = min(99.0, done / duration * 100)
            except ValueError:
                pass
        elif line.startswith("speed="):
            job.speed = line.split("=", 1)[1].strip()

    code = job.proc.wait()
    job.proc = None
    if job.cancelled:
        raise RuntimeError("Cancelled by user")
    if code != 0:
        raise RuntimeError(f"ffmpeg exited with code {code}")

    if job.spec.get("keep_source") is False:
        try:
            src.unlink()
        except OSError:
            pass
    return dst


def worker() -> None:
    while True:
        job_id = JOB_QUEUE.get()
        job = JOBS.get(job_id)
        if job is None or job.cancelled:
            JOB_QUEUE.task_done()
            continue
        try:
            result = run_ytdlp(job)
            if job.spec["container"] in ("dnxhr", "prores"):
                result = run_ffmpeg_convert(job, result)
            job.file = str(result)
            job.progress = 100.0
            job.status = "done"
            job.phase_key = "done"
            job.speed = ""
            job.eta = ""
        except Exception as exc:  # noqa: BLE001 - Fehler landet in der UI
            job.status = "cancelled" if job.cancelled else "error"
            job.phase_key = "cancelled" if job.cancelled else "error"
            job.error = str(exc)
        finally:
            JOB_QUEUE.task_done()


threading.Thread(target=worker, daemon=True, name="clipforge-worker").start()


# --------------------------------------------------------------------------- #
# API
# --------------------------------------------------------------------------- #

app = FastAPI(title="ClipForge")


class InfoRequest(BaseModel):
    url: str


class JobRequest(BaseModel):
    url: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    title: str | None = None
    resolution: int | None = None
    container: Literal["mp4", "dnxhr", "prores", "audio"] | None = None


class PathRequest(BaseModel):
    path: str | None = None


YT_ID_RE = re.compile(
    r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/|v/))([A-Za-z0-9_-]{11})"
)


def extract_video_id(url: str) -> str | None:
    url = url.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", url):
        return url
    m = YT_ID_RE.search(url)
    return m.group(1) if m else None


@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    data = load_settings()
    data["containers"] = CONTAINER_LABELS
    return data


@app.post("/api/settings")
def post_settings(payload: dict[str, Any]) -> dict[str, Any]:
    data = save_settings(payload)
    data["containers"] = CONTAINER_LABELS
    return data


@app.post("/api/info")
def video_info(req: InfoRequest) -> dict[str, Any]:
    video_id = extract_video_id(req.url)
    if not video_id:
        raise HTTPException(400, "No valid YouTube URL or video ID recognised.")

    url = f"https://www.youtube.com/watch?v={video_id}"
    cmd = [find_binary("yt-dlp"), "-J", "--no-warnings", "--no-playlist", url]
    proc = subprocess.run(
        cmd, capture_output=True, text=True, encoding="utf-8",
        errors="replace", creationflags=NO_WINDOW, timeout=90,
    )
    if proc.returncode != 0:
        msg = (proc.stderr or "").strip().splitlines()
        raise HTTPException(400, msg[-1] if msg else "yt-dlp could not read the video.")

    meta = json.loads(proc.stdout)
    heights, fps_by_height = set(), {}
    for f in meta.get("formats") or []:
        h = f.get("height")
        if h and f.get("vcodec") not in (None, "none"):
            heights.add(int(h))
            if f.get("fps"):
                fps_by_height[int(h)] = max(fps_by_height.get(int(h), 0), float(f["fps"]))

    fps = meta.get("fps") or (max(fps_by_height.values()) if fps_by_height else 30.0)

    settings = load_settings()
    recents = [r for r in settings.get("recents", []) if r.get("id") != video_id]
    recents.insert(0, {
        "id": video_id,
        "title": meta.get("title") or video_id,
        "duration": meta.get("duration") or 0,
        "thumb": meta.get("thumbnail"),
    })
    save_settings({"recents": recents[:12]})

    return {
        "id": video_id,
        "url": url,
        "title": meta.get("title") or video_id,
        "uploader": meta.get("uploader") or meta.get("channel") or "",
        "duration": float(meta.get("duration") or 0),
        "fps": round(float(fps), 3),
        "thumbnail": meta.get("thumbnail"),
        "heights": sorted(heights, reverse=True),
        "chapters": [
            {"title": c.get("title", ""), "start": c.get("start_time", 0), "end": c.get("end_time", 0)}
            for c in (meta.get("chapters") or [])
        ],
    }


@app.delete("/api/recents/{video_id}")
def delete_recent(video_id: str) -> dict[str, Any]:
    recents = [r for r in load_settings().get("recents", []) if r.get("id") != video_id]
    save_settings({"recents": recents})
    return {"recents": recents}


@app.delete("/api/recents")
def clear_recents() -> dict[str, Any]:
    save_settings({"recents": []})
    return {"recents": []}


@app.get("/api/jobs")
def list_jobs() -> dict[str, Any]:
    return {"jobs": [JOBS[i].as_dict() for i in JOB_ORDER if i in JOBS]}


@app.post("/api/jobs")
def create_job(req: JobRequest) -> dict[str, Any]:
    if req.end <= req.start:
        raise HTTPException(400, "End time must be after start time.")
    video_id = extract_video_id(req.url)
    if not video_id:
        raise HTTPException(400, "No valid YouTube URL recognised.")

    settings = load_settings()
    spec = {
        "url": f"https://www.youtube.com/watch?v={video_id}",
        "start": req.start,
        "end": req.end,
        "title": req.title,
        "resolution": req.resolution or settings["resolution"],
        "container": req.container or settings["container"],
        "output_dir": settings["output_dir"],
        "prefer_h264": settings["prefer_h264"],
        "force_keyframes": settings["force_keyframes"],
        "restrict_filenames": settings["restrict_filenames"],
        "concurrent_fragments": settings["concurrent_fragments"],
        "keep_source": True,
    }
    job = Job(spec)
    JOBS[job.id] = job
    JOB_ORDER.insert(0, job.id)
    JOB_QUEUE.put(job.id)
    return job.as_dict()


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found.")
    job.cancelled = True
    if job.proc and job.proc.poll() is None:
        job.proc.terminate()
    elif job.status == "queued":
        job.status = "cancelled"
        job.phase_key = "cancelled"
    return job.as_dict()


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str) -> dict[str, Any]:
    job = JOBS.pop(job_id, None)
    if job and job.proc and job.proc.poll() is None:
        job.cancelled = True
        job.proc.terminate()
    if job_id in JOB_ORDER:
        JOB_ORDER.remove(job_id)
    return {"ok": True}


@app.post("/api/reveal")
def reveal(req: PathRequest) -> dict[str, Any]:
    settings = load_settings()
    target = Path(req.path) if req.path else Path(settings["output_dir"])
    if sys.platform != "win32":
        raise HTTPException(400, "Only available on Windows.")
    if target.is_file():
        subprocess.Popen(["explorer", "/select,", str(target)])
    else:
        target.mkdir(parents=True, exist_ok=True)
        subprocess.Popen(["explorer", str(target)])
    return {"ok": True}


@app.post("/api/pick-folder")
def pick_folder() -> dict[str, Any]:
    """Öffnet einen nativen Ordner-Dialog (läuft lokal, daher unproblematisch)."""
    script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "$d = New-Object System.Windows.Forms.FolderBrowserDialog;"
        "if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }"
    )
    proc = subprocess.run(
        ["powershell", "-NoProfile", "-STA", "-Command", script],
        capture_output=True, text=True, creationflags=NO_WINDOW, timeout=300,
    )
    path = (proc.stdout or "").strip()
    return {"path": path or None}


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "yt_dlp": shutil.which("yt-dlp"),
        "ffmpeg": shutil.which("ffmpeg"),
    }


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


if __name__ == "__main__":
    import uvicorn
    import webbrowser

    Path(load_settings()["output_dir"]).mkdir(parents=True, exist_ok=True)
    threading.Timer(1.2, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}")).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning")
