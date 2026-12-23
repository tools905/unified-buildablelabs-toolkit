#!/usr/bin/env python3
"""Fetches what a candidate linked, so it can be reviewed: the demo video (frames + transcript) or the
prompts file (text). Used by the bl-assess skills; run it with `python3 -I`.

    python3 -I review_media.py video   <file holding the url> <out-dir>
    python3 -I review_media.py prompts <file holding the url> <out-dir>

The url comes from a file so that nothing a candidate wrote is ever part of a shell command. Writes <out-dir>/result.json and prints it. status is one of:
  ok                 read it
  not_shared         the link is private, gone or not shared with "anyone with the link" (their side)
  blocked            this machine couldn't reach or was refused by the host (our side)
  unsupported        not a link or file type this reads
  too_large          over the size limit
  use_repo_snapshot  (prompts) it's a GitHub repository or folder: read it with fetch_repo_snapshot
  failed             something else; see notes

The files are untrusted. Nothing in them is ever run, only https links to the hosts below are opened
(redirects included; yt-dlp reaches its own sites, limited by the machine's allowlist), and ffmpeg is told the container format and may only read local files.
"""

import json
import os
import re
import resource
import shutil
import signal
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
import zipfile

# Keep in step with lib/utils/assessment-submission.ts and the task's network allowlist.
VIDEO_HOSTS = {"drive.google.com", "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "loom.com", "www.loom.com"}
PROMPT_HOSTS = {"drive.google.com", "docs.google.com", "github.com", "gist.github.com"}

MAX_VIDEO_BYTES = 500 * 1024 * 1024
MAX_PROMPT_BYTES = 5 * 1024 * 1024
MAX_SECONDS = 15 * 60
MAX_FRAMES = 40
PROMPT_CHARS = 60_000
MAX_DOCX_XML_BYTES = 2 * 1024 * 1024
# The whole run, kept under the longest a tool call may take (600 s).
DEADLINE_SECONDS = 560
# Where a download may be redirected to.
REDIRECT_HOSTS = {"drive.google.com", "drive.usercontent.google.com", "docs.google.com", "github.com", "gist.github.com", "raw.githubusercontent.com", "gist.githubusercontent.com"}


class Stop(Exception):
    def __init__(self, status, note):
        super().__init__(note)
        self.status = status
        self.note = note


class SafeRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        parsed = urllib.parse.urlsplit(new_url)
        host = parsed.hostname or ""
        # Google sends a private file to its sign-in page.
        if host == "accounts.google.com":
            raise Stop("not_shared", "It asks for a Google sign-in: it isn't shared with anyone with the link.")
        if parsed.scheme != "https" or not (host in REDIRECT_HOSTS or host.endswith(".googleusercontent.com")):
            raise Stop("blocked", f"The host redirected to somewhere this doesn't go: {host[:100]}")
        return super().redirect_request(request, fp, code, message, headers, new_url)


def check_url(url, hosts):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.username or parsed.password or (parsed.hostname or "") not in hosts:
        raise Stop("unsupported", "Not a link to a host this reads.")
    return parsed


def drive_id(parsed):
    found = re.search(r"/d/([\w-]{10,})", parsed.path)
    found = found.group(1) if found else urllib.parse.parse_qs(parsed.query).get("id", [""])[0]
    if "/folders/" in parsed.path or not re.fullmatch(r"[\w-]{10,}", found):
        raise Stop("unsupported", "Not a link to a single Drive file (a folder, perhaps).")
    return found


def download(url, path, limit):
    request = urllib.request.Request(url, headers={"User-Agent": "buildablelabs-assessment-review"})
    try:
        with urllib.request.build_opener(SafeRedirects).open(request, timeout=60) as response:
            kind = response.headers.get_content_type()
            # A private Drive or Docs file answers with a sign-in page instead of the file.
            if kind == "text/html":
                raise Stop("not_shared", "The host sent a web page instead of the file: it is probably not shared with anyone with the link.")
            size = 0
            with open(path, "wb") as out:
                while chunk := response.read(1 << 20):
                    size += len(chunk)
                    if size > limit:
                        raise Stop("too_large", f"Over {limit // (1024 * 1024)} MB.")
                    out.write(chunk)
            return kind
    except urllib.error.HTTPError as error:
        status = "not_shared" if error.code in (401, 404, 410) else "blocked"
        raise Stop(status, f"The host answered {error.code}.")
    except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
        raise Stop("blocked", f"Couldn't reach the host: {getattr(error, 'reason', error)}")


def container(path):
    """The ffmpeg format of a real video file, from its first bytes. Anything else is refused, so a
    playlist or script dressed up as a video never reaches ffmpeg."""
    with open(path, "rb") as handle:
        head = handle.read(16)
    if head[4:8] == b"ftyp":
        return "mov"
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "matroska"
    if head[:4] == b"RIFF" and head[8:12] == b"AVI ":
        return "avi"
    raise Stop("unsupported", "The file isn't an MP4, MOV, WebM, MKV or AVI video.")


def run(command, timeout, **options):
    return subprocess.run(command, capture_output=True, text=True, timeout=timeout, errors="replace", **options)


def single_video(parsed):
    """One YouTube or Loom video: not a channel, playlist or any other page yt-dlp would follow."""
    host, path = parsed.hostname, parsed.path.rstrip("/")
    if host == "youtu.be":
        return re.fullmatch(r"/[\w-]{11}", path)
    if host.endswith("loom.com"):
        return re.fullmatch(r"/share/[\w-]{20,80}", path)
    if path == "/watch":
        return re.fullmatch(r"[\w-]{11}", urllib.parse.parse_qs(parsed.query).get("v", [""])[0])
    return re.fullmatch(r"/(shorts|live)/[\w-]{11}", path)


def limit_file_size():
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_VIDEO_BYTES, MAX_VIDEO_BYTES))


def fetch_video(url, out):
    parsed = check_url(url, VIDEO_HOSTS)
    if parsed.hostname == "drive.google.com":
        path = os.path.join(out, "video")
        download(f"https://drive.usercontent.google.com/download?id={drive_id(parsed)}&export=download&confirm=t", path, MAX_VIDEO_BYTES)
        return path
    if not single_video(parsed):
        raise Stop("unsupported", "Not a link to one video.")
    if not shutil.which("yt-dlp"):
        raise Stop("blocked", "yt-dlp isn't installed here.")
    command = (
        ["yt-dlp", "--ignore-config", "--no-cache-dir", "--js-runtimes", "node", "--no-playlist", "--playlist-items", "1", "--no-progress", "--max-filesize", str(MAX_VIDEO_BYTES),
         "--use-extractors", "youtube,loom", "--match-filters", "!is_live",
         "-f", "bv*[height<=720]+ba/b[height<=720]/b", "--merge-output-format", "mp4", "-o", os.path.join(out, "video.%(ext)s"), "--", url]
    )
    # YouTube refuses cloud machines now and then; a second attempt usually gets through.
    for _ in range(2):
        done = run(command, timeout=DEADLINE_SECONDS, preexec_fn=limit_file_size)
        if done.returncode == 0 or "403" not in done.stderr:
            break
    files = [name for name in os.listdir(out) if re.fullmatch(r"video\.(mp4|mkv|webm|mov)", name)]
    if done.returncode == 0 and files:
        return os.path.join(out, files[0])
    message = (done.stderr or done.stdout).strip()[-600:]
    if re.search(r"private video|video unavailable|has been removed|members-only|password", message, re.I):
        raise Stop("not_shared", message)
    if re.search(r"larger than max-filesize", done.stdout + done.stderr, re.I):
        raise Stop("too_large", "Over the size limit.")
    raise Stop("blocked", message or "yt-dlp couldn't download it.")


def clock(seconds):
    return f"{int(seconds) // 60:02d}:{int(seconds) % 60:02d}"


def extract_frames(path, fmt, out, seconds):
    frames = os.path.join(out, "frames")
    os.makedirs(frames, exist_ok=True)
    every = max(5.0, seconds / MAX_FRAMES)
    # A frame at the start, at each clear screen change (3 s apart at least) and at least every `every` s.
    pick = f"isnan(prev_selected_t)+gt(scene\\,0.3)*gte(t-prev_selected_t\\,3)+gte(t-prev_selected_t\\,{every:.2f})"
    done = run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-protocol_whitelist", "file", "-f", fmt, "-t", str(MAX_SECONDS), "-i", path,
         "-vf", f"select='{pick}',scale='min(1280\\,iw)':-2,showinfo", "-fps_mode", "vfr", "-q:v", "4", os.path.join(frames, "%04d.jpg")],
        timeout=DEADLINE_SECONDS,
    )
    # Only the filter's own lines: the file's title and other metadata are printed here too.
    times = [float(value) for value in re.findall(r"^\[Parsed_showinfo[^\]]*\] n:.*?pts_time:(\d+(?:\.\d+)?)", done.stderr, re.M)]
    files = sorted(os.listdir(frames))
    if not files:
        raise Stop("failed", "No frames could be read from the video: " + done.stderr.strip()[-300:])
    pairs = list(zip(files, times))
    if len(pairs) > MAX_FRAMES:
        step = len(pairs) / MAX_FRAMES
        pairs = [pairs[int(index * step)] for index in range(MAX_FRAMES)]
    return [{"file": os.path.join(frames, name), "at": clock(at)} for name, at in pairs]


def transcribe(path, fmt, out, notes):
    audio = os.path.join(out, "audio.wav")
    done = run(["ffmpeg", "-nostdin", "-hide_banner", "-protocol_whitelist", "file", "-f", fmt, "-t", str(MAX_SECONDS), "-i", path, "-vn", "-ac", "1", "-ar", "16000", audio], timeout=600)
    if done.returncode != 0 or not os.path.exists(audio):
        notes.append("The video has no audio track that could be read.")
        return None
    lines = []
    try:
        from faster_whisper import WhisperModel

        model = WhisperModel(os.environ.get("WHISPER_MODEL", "base"), device="cpu", compute_type="int8")
        segments, _ = model.transcribe(audio, vad_filter=True)
        for segment in segments:
            lines.append(f"[{clock(segment.start)}] {segment.text.strip()}")
    except Exception as error:  # not installed, the model couldn't be downloaded, or out of time
        notes.append(f"Transcript {'cut short' if lines else 'missing'}: {type(error).__name__}: {str(error)[:200]}")
    if not lines:
        if not notes:
            notes.append("No speech was found in the video.")
        return None
    target = os.path.join(out, "transcript.txt")
    with open(target, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))
    return target


def video(url, out):
    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        raise Stop("blocked", "ffmpeg isn't installed here.")
    path = fetch_video(url, out)
    fmt = container(path)
    probe = run(["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", fmt, "-show_entries", "format=duration", "-of", "csv=p=0", path], timeout=120)
    try:
        seconds = float(probe.stdout.strip())
    except ValueError:
        seconds = 0.0
    notes = []
    if seconds > MAX_SECONDS:
        notes.append(f"The video is {clock(seconds)} long; only the first {clock(MAX_SECONDS)} were read.")
    if not seconds:
        notes.append("The video's length couldn't be read.")
    frames = extract_frames(path, fmt, out, min(seconds or MAX_SECONDS, MAX_SECONDS))
    return {"duration": clock(seconds), "frames": frames, "transcript": transcribe(path, fmt, out, notes), "notes": notes}


def docx_text(path):
    with zipfile.ZipFile(path) as archive:
        with archive.open("word/document.xml") as handle:
            raw = handle.read(MAX_DOCX_XML_BYTES + 1)
    if len(raw) > MAX_DOCX_XML_BYTES:
        raise Stop("too_large", "The document is too large.")
    # [^<>], not [^>]: the latter takes hours on a file full of "<".
    return re.sub(r"<[^<>]*>", "", raw.decode("utf-8", "replace").replace("</w:p>", "\n"))


def prompts(url, out):
    parsed = check_url(url, PROMPT_HOSTS)
    parts = [part for part in parsed.path.split("/") if part]
    if parsed.hostname == "docs.google.com":
        if parts[:1] != ["document"]:
            raise Stop("unsupported", "Only Google Docs documents (or a Drive or GitHub file) are read.")
        target = f"https://docs.google.com/document/d/{drive_id(parsed)}/export?format=txt"
    elif parsed.hostname == "drive.google.com":
        target = f"https://drive.usercontent.google.com/download?id={drive_id(parsed)}&export=download&confirm=t"
    elif parsed.hostname == "gist.github.com":
        if len(parts) < 2:
            raise Stop("unsupported", "Not a link to one gist.")
        target = f"https://gist.githubusercontent.com/{parts[0]}/{parts[1]}/raw"
    elif len(parts) >= 5 and parts[2] in ("blob", "raw"):
        target = "https://raw.githubusercontent.com/" + "/".join(parts[:2] + parts[3:])
    else:
        raise Stop("use_repo_snapshot", "A GitHub repository or folder: find the prompts with fetch_repo_snapshot.")

    path = os.path.join(out, "prompts.download")
    download(target, path, MAX_PROMPT_BYTES)
    with open(path, "rb") as handle:
        head = handle.read(8)
    if head.startswith(b"%PDF"):
        final = os.path.join(out, "prompts.pdf")
        os.replace(path, final)
        return {"file": final, "notes": []}
    if head.startswith(b"PK"):
        try:
            text = docx_text(path)
        except (KeyError, zipfile.BadZipFile):
            raise Stop("unsupported", "A zip or office file that isn't a Word document.")
    else:
        with open(path, "rb") as handle:
            raw = handle.read()
        if b"\x00" in raw:
            raise Stop("unsupported", "Not a text, PDF or Word file.")
        text = raw.decode("utf-8", "replace")
    notes = [f"Only the first {PROMPT_CHARS} characters were kept."] if len(text) > PROMPT_CHARS else []
    final = os.path.join(out, "prompts.txt")
    with open(final, "w", encoding="utf-8") as handle:
        handle.write(text[:PROMPT_CHARS])
    return {"file": final, "notes": notes}


def main(argv):
    if len(argv) != 4 or argv[1] not in ("video", "prompts"):
        print(__doc__, file=sys.stderr)
        return 2
    mode, out = argv[1], os.path.abspath(argv[3])
    with open(argv[2], encoding="utf-8", errors="replace") as handle:
        url = handle.read(4000).strip()
    os.makedirs(out, exist_ok=True)
    if os.listdir(out):
        print("The output folder must be new or empty.", file=sys.stderr)
        return 2
    def out_of_time(*_):
        raise TimeoutError("out of time")

    signal.signal(signal.SIGALRM, out_of_time)
    signal.alarm(DEADLINE_SECONDS)
    try:
        result = {"status": "ok", **(video if mode == "video" else prompts)(url, out)}
    except Stop as stop:
        result = {"status": stop.status, "notes": [stop.note]}
    except (subprocess.TimeoutExpired, TimeoutError):
        result = {"status": "failed", "notes": ["Took too long."]}
    except Exception as error:
        result = {"status": "failed", "notes": [f"{type(error).__name__}: {str(error)[:300]}"]}
    signal.alarm(0)
    text = json.dumps(result, indent=2)
    with open(os.path.join(out, "result.json"), "w", encoding="utf-8") as handle:
        handle.write(text)
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
