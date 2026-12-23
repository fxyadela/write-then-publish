#!/usr/bin/env python3
"""Serve Write Then Publish and relay confirmed articles to WeChat drafts."""

from __future__ import annotations

import base64
import binascii
import email.parser
import email.policy
import html as html_module
import io
import ipaddress
import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile
from datetime import datetime
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

try:
    import cgi  # type: ignore[deprecated]
except ModuleNotFoundError:  # Python 3.13+ PEP 594
    cgi = None  # type: ignore[assignment]


class _MultipartField:
    def __init__(self, name: str, raw_bytes: bytes, filename: str | None) -> None:
        self.name = name
        self.filename = filename
        if filename is not None:
            self.file: io.BytesIO | None = io.BytesIO(raw_bytes)
            self.value: Any = raw_bytes
        else:
            self.file = None
            self.value = raw_bytes.decode("utf-8", errors="replace")


class _MultipartForm:
    def __init__(self, fields: list[_MultipartField]) -> None:
        self.list = fields
        self._by_name: dict[str, list[_MultipartField]] = {}
        for item in fields:
            self._by_name.setdefault(item.name, []).append(item)

    def __contains__(self, key: object) -> bool:
        return isinstance(key, str) and key in self._by_name

    def __getitem__(self, key: str) -> _MultipartField | list[_MultipartField]:
        items = self._by_name[key]
        return items[0] if len(items) == 1 else items

    def getfirst(self, key: str, default: Any = None) -> Any:
        items = self._by_name.get(key)
        if not items:
            return default
        return items[0].value


def parse_multipart_form(rfile: Any, headers: Any, content_type: str, length: int) -> Any:
    if cgi is not None:
        return cgi.FieldStorage(
            fp=rfile,
            headers=headers,
            environ={
                "REQUEST_METHOD": "POST",
                "CONTENT_TYPE": content_type,
                "CONTENT_LENGTH": str(length),
            },
            keep_blank_values=True,
        )
    raw_body = rfile.read(length)
    header_block = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8")
    msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(header_block + raw_body)
    if not msg.is_multipart():
        raise ValueError("实况导出请求不是有效的 multipart 表单。")
    fields: list[_MultipartField] = []
    for part in msg.iter_parts():
        if part.get_content_disposition() != "form-data":
            continue
        field_name = part.get_param("name", header="content-disposition")
        if not field_name:
            continue
        filename = part.get_filename()
        payload = part.get_payload(decode=True) or b""
        fields.append(_MultipartField(str(field_name), payload, filename))
    return _MultipartForm(fields)


ROOT = Path(__file__).resolve().parent
CONFIG_PATH = Path(
    os.environ.get(
        "KOUBO_WECHAT_CONFIG",
        "~/.config/koubo-script-writer/wechat.json",
    )
).expanduser()
KEYCHAIN_SERVICE = "koubo-script-writer.wechat-official-account"
RELAY_LABEL = "com.iamcora.koubo-wechat-relay"
ENQUEUE_SCRIPT = Path(
    "~/.codex/skills/koubo-script-writer/scripts/enqueue_wechat_draft.py"
).expanduser()
MAX_REQUEST_BYTES = 80 * 1024 * 1024
MAX_IMAGE_BYTES = 30 * 1024 * 1024
MAX_LIVE_PHOTO_REQUEST_BYTES = 700 * 1024 * 1024
MAX_LIVE_OVERLAY_BYTES = 12 * 1024 * 1024
MAX_BATCH_EXPORT_BYTES = 300 * 1024 * 1024
LIVE_PHOTO_OUTPUT_ROOT = Path(
    os.environ.get(
        "WRITE_THEN_PUBLISH_LIVE_OUTPUT",
        "~/Downloads/写了就发/Live Photo",
    )
).expanduser()
BATCH_OUTPUT_ROOT = Path(
    os.environ.get(
        "WRITE_THEN_PUBLISH_BATCH_OUTPUT",
        "~/Downloads/写了就发/批量导出",
    )
).expanduser()
LIVE_PHOTO_LOCK = threading.Lock()
AIR_DROP_LOCK = threading.Lock()
LIVE_PHOTO_JOBS: dict[str, dict[str, Any]] = {}
BATCH_EXPORTS: dict[str, dict[str, Any]] = {}
AIR_DROP_HELPER_SOURCE = ROOT / "scripts" / "airdrop_share.swift"
AIR_DROP_HELPER_BINARY = Path("/private/tmp/write-then-publish-airdrop-share")
ALLOWED_ORIGINS = {
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "null",
}
DATA_IMAGE_PATTERN = re.compile(
    r"^data:(image/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)

LIVE_PHOTO_DURATIONS = (3.0, 5.0, 8.0)
LIVE_PHOTO_SPEEDS = (1.0, 1.5, 2.0, 3.0)
# 老客户端只会传 platform，按时长映射过来。
LIVE_PHOTO_PLATFORMS = {
    "xhs": {"duration": 5.0},
    "wechat": {"duration": 3.0},
}
# 实况成片参数：30fps 与 iPhone 原生实况一致；CRF 18 / medium 相对 CRF 10 / slow
# 实测 VMAF 96.7（视觉无损），编码快约 3 倍、体积小约一半，上传下载同步减半。
LIVE_PHOTO_MAX_FPS = 30.0
LIVE_PHOTO_CRF = "18"
LIVE_PHOTO_PRESET = "medium"


def redact_error(value: str) -> str:
    return re.sub(
        r"([?&](?:secret|access_token)=)[^&\s]+",
        r"\1[REDACTED]",
        str(value),
        flags=re.IGNORECASE,
    )


def command_path(name: str) -> str:
    return shutil.which(name) or ""


def make_stored_zip(archive_path: Path, root_dir: Path, entries: list[Path]) -> Path:
    """Archive already-compressed media without duplicating compression work."""
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    # macOS 的 /var 是 /private/var 的软链，调用方传进来的路径可能一边解析过一边没有，
    # 两边都归一化后再算相对路径，否则 relative_to 会直接抛错。
    resolved_root = root_dir.resolve()
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as archive:
        for entry in entries:
            if not entry.exists():
                continue
            paths = [entry] if entry.is_file() else [path for path in entry.rglob("*") if path.is_file()]
            for path in paths:
                archive.write(path, path.resolve().relative_to(resolved_root))
    os.chmod(archive_path, 0o600)
    return archive_path


def live_photo_status() -> dict[str, Any]:
    tools = {name: command_path(name) for name in ("ffmpeg", "ffprobe", "uvx")}
    missing = [name for name, path in tools.items() if not path]
    macos = sys.platform == "darwin"
    ready = macos and not missing
    if not macos:
        message = "Live Photo 发布包需要在 macOS 本地版生成。"
    elif missing:
        message = f"本机缺少生成工具：{', '.join(missing)}。"
    else:
        message = "本机 Live Photo 生成服务已就绪。首次生成会准备打包组件。"
    return {
        "ok": True,
        "ready": ready,
        "macos": macos,
        "missing": missing,
        "message": message,
        "output_root": str(LIVE_PHOTO_OUTPUT_ROOT),
    }


def local_lan_ip() -> str:
    for interface in ("en0", "en1"):
        try:
            result = subprocess.run(
                ["/usr/sbin/ipconfig", "getifaddr", interface],
                capture_output=True,
                text=True,
                timeout=2,
                check=False,
            )
            address = result.stdout.strip()
            if address.startswith("10.") or address.startswith("192.168.") or re.match(r"^172\.(1[6-9]|2\d|3[01])\.", address):
                return address
        except (OSError, subprocess.TimeoutExpired):
            pass
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        probe.connect(("8.8.8.8", 80))
        address = str(probe.getsockname()[0])
    except OSError:
        try:
            address = socket.gethostbyname(socket.gethostname())
        except OSError:
            return ""
    finally:
        probe.close()
    return address if address and not address.startswith("127.") else ""


def parse_float(value: Any, label: str, minimum: float, maximum: float) -> float:
    try:
        number = float(str(value).strip())
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{label}格式错误。") from exc
    if number < minimum or number > maximum:
        raise ValueError(f"{label}需要在 {minimum:g} 到 {maximum:g} 之间。")
    return number


def safe_live_photo_stem(value: str, fallback: str) -> str:
    cleaned = re.sub(r"[^\w\u3400-\u9fff-]+", "-", str(value or ""), flags=re.UNICODE)
    cleaned = re.sub(r"-+", "-", cleaned).strip("-_")
    return (cleaned[:36] or fallback).strip("-_")


def write_uploaded_file(field: Any, destination: Path, max_bytes: int, kind: str) -> bytes:
    source = getattr(field, "file", None)
    if source is None:
        raise ValueError(f"{kind}没有可读取的文件数据。")
    source.seek(0)
    header = source.read(16)
    source.seek(0)
    written = 0
    with destination.open("wb") as target:
        while True:
            chunk = source.read(1024 * 1024)
            if not chunk:
                break
            written += len(chunk)
            if written > max_bytes:
                raise ValueError(f"{kind}过大。")
            target.write(chunk)
    if written <= 0:
        raise ValueError(f"{kind}为空。")
    os.chmod(destination, 0o600)
    return header


def validate_video_header(header: bytes) -> str:
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return ".mov"
    if header.startswith(b"\x1aE\xdf\xa3"):
        return ".webm"
    raise ValueError("视频格式无法识别，请上传 MP4、MOV 或 WebM。")


def run_media_command(command: list[str], timeout: int, failure_message: str) -> subprocess.CompletedProcess[str]:
    process = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    if process.returncode != 0:
        detail = redact_error(process.stderr or process.stdout).strip()
        raise ValueError(f"{failure_message}{f'：{detail[-600:]}' if detail else ''}")
    return process


def probe_video(path: Path) -> dict[str, Any]:
    process = run_media_command(
        [
            command_path("ffprobe"),
            "-v",
            "error",
            "-show_entries",
            "format=duration:stream=codec_type,width,height,avg_frame_rate",
            "-of",
            "json",
            str(path),
        ],
        45,
        "无法读取视频信息",
    )
    try:
        payload = json.loads(process.stdout)
        duration = float(payload.get("format", {}).get("duration", 0))
        video_stream = next(stream for stream in payload.get("streams", []) if stream.get("codec_type") == "video")
    except (json.JSONDecodeError, TypeError, ValueError, StopIteration) as exc:
        raise ValueError("视频缺少可用画面轨道。") from exc
    if duration <= 0 or duration > 1800:
        raise ValueError("视频时长需要大于 0 秒且不超过 30 分钟。")
    try:
        numerator, denominator = str(video_stream.get("avg_frame_rate", "0/0")).split("/", 1)
        fps = float(numerator) / float(denominator)
    except (ValueError, ZeroDivisionError):
        fps = 30.0
    fps = min(60.0, max(1.0, fps))
    return {
        "duration": duration,
        "width": int(video_stream.get("width") or 0),
        "height": int(video_stream.get("height") or 0),
        "fps": fps,
    }


def package_live_photo(jpg_path: Path, mov_path: Path) -> dict[str, Any]:
    script = """
import json
import sys
from pathlib import Path
from makelive import is_live_photo_pair, live_id, save_live_photo_pair_as_pvt

asset_id, package_path = save_live_photo_pair_as_pvt(sys.argv[1], sys.argv[2])
package = Path(package_path)
photo = next(path for path in package.iterdir() if path.suffix.lower() in {'.jpg', '.jpeg'})
movie = next(path for path in package.iterdir() if path.suffix.lower() == '.mov')
valid = bool(is_live_photo_pair(str(photo), str(movie)))
photo_id = str(live_id(str(photo)))
movie_id = str(live_id(str(movie)))
print(json.dumps({
    'asset_id': str(asset_id),
    'package_path': str(package),
    'valid': valid and photo_id == movie_id == str(asset_id),
    'photo_id': photo_id,
    'movie_id': movie_id,
}))
""".strip()
    cache_dir = Path(os.environ.get("UV_CACHE_DIR") or "/private/tmp/write-then-publish-uv-cache")
    tool_dir = Path(os.environ.get("UV_TOOL_DIR") or "/private/tmp/write-then-publish-uv-tools")
    cache_dir.mkdir(parents=True, exist_ok=True)
    tool_dir.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["UV_CACHE_DIR"] = str(cache_dir)
    env["UV_TOOL_DIR"] = str(tool_dir)
    # 云端 runner 会预先把 makelive 装进一个可缓存的解释器里；makelive 拖着整套 pyobjc，
    # 冷装一次要十几秒，而 setup-uv 的缓存会 prune 掉纯 wheel，等于每个任务都白装一遍。
    prepared_python = str(os.environ.get("WRITE_THEN_PUBLISH_MAKELIVE_PYTHON") or "").strip()
    if prepared_python and Path(prepared_python).is_file():
        command = [prepared_python, "-c", script, str(jpg_path), str(mov_path)]
    else:
        command = [
            command_path("uvx"),
            "--from",
            "makelive==0.7.0",
            "python",
            "-c",
            script,
            str(jpg_path),
            str(mov_path),
        ]
    process = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=240,
        check=False,
        env=env,
    )
    if process.returncode != 0:
        detail = redact_error(process.stderr or process.stdout).strip()
        raise ValueError(f"Live Photo 打包失败{f'：{detail[-600:]}' if detail else ''}")
    try:
        result = json.loads(process.stdout.strip().splitlines()[-1])
    except (IndexError, json.JSONDecodeError) as exc:
        raise ValueError("Live Photo 打包完成，但没有返回有效校验结果。") from exc
    package_path = Path(str(result.get("package_path", ""))).resolve()
    if not result.get("valid") or not package_path.is_dir():
        raise ValueError("Live Photo 配对校验失败，没有生成可发布的实况包。")
    return result


def render_live_photo(form: Any) -> dict[str, Any]:
    status = live_photo_status()
    if not status["ready"]:
        raise ValueError(status["message"])

    platform_key = str(form.getfirst("platform", "xhs")).strip().lower()
    fallback = LIVE_PHOTO_PLATFORMS.get(platform_key, {"duration": 5.0})
    raw_duration = form.getfirst("duration")
    if raw_duration not in (None, ""):
        duration_value = parse_float(str(raw_duration), "实况时长", 0.5, 60.0)
    else:
        duration_value = float(fallback["duration"])
    raw_speed = form.getfirst("speed")
    speed_value = float(raw_speed) if raw_speed not in (None, "") else 1.0
    if speed_value not in LIVE_PHOTO_SPEEDS:
        raise ValueError("倍速只能是 1、1.5、2 或 3。")
    platform = {"duration": duration_value, "speed": speed_value}
    start = parse_float(form.getfirst("start", "0"), "开始时间", 0, 1800)
    cover_offset = parse_float(
        form.getfirst("cover_offset", "0.2"),
        "封面帧",
        0,
        float(platform["duration"]) - 0.05,
    )
    focus_x = parse_float(form.getfirst("focus_x", "50"), "横向画面位置", 0, 100)
    focus_y = parse_float(form.getfirst("focus_y", "50"), "纵向画面位置", 0, 100)
    crop_values: tuple[float, float, float, float] | None = None
    if all(name in form for name in ("crop_x", "crop_y", "crop_width", "crop_height")):
        crop_x = parse_float(form.getfirst("crop_x", "0"), "裁剪横向位置", 0, 1)
        crop_y = parse_float(form.getfirst("crop_y", "0"), "裁剪纵向位置", 0, 1)
        crop_width = parse_float(form.getfirst("crop_width", "1"), "裁剪宽度", 0.01, 1)
        crop_height = parse_float(form.getfirst("crop_height", "1"), "裁剪高度", 0.01, 1)
        if crop_x + crop_width > 1.0001 or crop_y + crop_height > 1.0001:
            raise ValueError("裁剪框超出了视频画面，请返回编辑器重新调整。")
        crop_values = (crop_x, crop_y, crop_width, crop_height)
    title = str(form.getfirst("title", "")).strip()[:48]
    reveal = str(form.getfirst("reveal", "1")).strip() != "0"
    keep_sound = str(form.getfirst("sound", "1")).strip() != "0"
    raw_grid_cells = form.getfirst("grid_cells", "")
    is_grid_request = bool(str(raw_grid_cells or "").strip())
    video_field = form["video"] if "video" in form else None
    if not is_grid_request and (video_field is None or isinstance(video_field, list)):
        raise ValueError("请选择一个视频。")

    job_id = uuid.uuid4().hex[:12]
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    stem = safe_live_photo_stem(title, "live-photo")
    speed_tag = "" if platform["speed"] == 1 else f"_{platform['speed']:g}X".replace(".", "_")
    dur_tag = f"{platform['duration']:.1f}".rstrip("0").rstrip(".").replace(".", "_")
    file_stem = f"{stem}_{dur_tag}S{speed_tag}_LIVE"
    job_dir = LIVE_PHOTO_OUTPUT_ROOT / f"{timestamp}-{job_id[:6]}-{stem}"
    job_dir.mkdir(parents=True, mode=0o700, exist_ok=False)

    try:
        with tempfile.TemporaryDirectory(prefix="write-then-publish-live-") as temp_name:
            temp_dir = Path(temp_name)
            target_duration = float(platform["duration"])
            speed = float(platform["speed"])
            mov_path = job_dir / f"{file_stem}.MOV"
            jpg_path = job_dir / f"{file_stem}.JPG"

            overlay_path: Path | None = None
            if "overlay" in form:
                overlay_field = form["overlay"]
                if not isinstance(overlay_field, list) and getattr(overlay_field, "file", None):
                    overlay_path = temp_dir / "overlay.png"
                    overlay_header = write_uploaded_file(
                        overlay_field,
                        overlay_path,
                        MAX_LIVE_OVERLAY_BYTES,
                        "标题图层",
                    )
                    if not overlay_header.startswith(b"\x89PNG\r\n\x1a\n"):
                        raise ValueError("标题图层不是有效 PNG。")

            if is_grid_request:
                try:
                    parsed_cells = json.loads(str(raw_grid_cells))
                except json.JSONDecodeError as exc:
                    raise ValueError("拼图视频配置格式错误。") from exc
                if not isinstance(parsed_cells, list) or not (1 <= len(parsed_cells) <= 4):
                    raise ValueError("拼图视频数量需要在 1 到 4 段之间。")
                if "page" not in form or isinstance(form["page"], list) or not getattr(form["page"], "file", None):
                    raise ValueError("拼图实况缺少卡片底图。")
                page_path = temp_dir / "page.png"
                page_header = write_uploaded_file(form["page"], page_path, MAX_LIVE_OVERLAY_BYTES, "卡片页面")
                if not page_header.startswith(b"\x89PNG\r\n\x1a\n"):
                    raise ValueError("卡片页面不是有效 PNG。")

                command = [
                    command_path("ffmpeg"),
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-loop",
                    "1",
                    "-i",
                    str(page_path),
                ]
                filter_parts = ["[0:v]scale=1080:1440:flags=lanczos,format=rgba[bg0]"]
                input_cursor = 1
                output_fps = LIVE_PHOTO_MAX_FPS
                primary_cell_normal_speed = True

                for idx, cell_spec in enumerate(parsed_cells):
                    if not isinstance(cell_spec, dict):
                        raise ValueError("拼图单格参数格式错误。")
                    v_key = f"video_{idx}"
                    v_field = form[v_key] if v_key in form else None
                    if v_field is None or isinstance(v_field, list):
                        raise ValueError(f"第 {idx + 1} 格缺少视频文件。")
                    temp_upload = temp_dir / f"source_{idx}.upload"
                    v_header = write_uploaded_file(v_field, temp_upload, MAX_LIVE_PHOTO_REQUEST_BYTES, f"第 {idx + 1} 段视频")
                    v_ext = validate_video_header(v_header)
                    v_path = temp_upload.with_suffix(v_ext)
                    temp_upload.rename(v_path)
                    v_media = probe_video(v_path)
                    output_fps = min(output_fps, float(v_media["fps"]))

                    c_start = parse_float(cell_spec.get("start", 0), f"第 {idx + 1} 段起点", 0, 1800)
                    c_start = min(c_start, max(0.0, float(v_media["duration"]) - 0.05))
                    raw_end = cell_spec.get("end")
                    nominal_span = target_duration * speed
                    if raw_end is not None and str(raw_end).strip() != "":
                        c_end = parse_float(raw_end, f"第 {idx + 1} 段终点", c_start + 0.05, 1805)
                    else:
                        c_end = c_start + nominal_span
                    c_end = min(float(v_media["duration"]), max(c_start + 0.05, c_end))
                    clip_span = max(0.05, c_end - c_start)
                    eff_speed = (clip_span / target_duration) if (raw_end is not None and clip_span > nominal_span + 0.05) else speed
                    if idx == 0 and abs(eff_speed - 1.0) > 0.02:
                        primary_cell_normal_speed = False

                    wx = round(parse_float(cell_spec.get("well_x", 0), "格横向位置", 0, 1080))
                    wy = round(parse_float(cell_spec.get("well_y", 0), "格纵向位置", 0, 1440))
                    ww = round(parse_float(cell_spec.get("well_width", 240), "格宽度", 24, 1080))
                    wh = round(parse_float(cell_spec.get("well_height", 240), "格高度", 24, 1440))
                    if wx + ww > 1080 or wy + wh > 1440:
                        raise ValueError("拼图画面超出卡片范围，请返回编辑器调整。")

                    vid_input_idx = input_cursor
                    input_cursor += 1
                    command.extend(["-ss", f"{c_start:.3f}", "-to", f"{c_end:.3f}", "-i", str(v_path)])

                    mask_input_idx: int | None = None
                    m_key = f"mask_{idx}"
                    if m_key in form and not isinstance(form[m_key], list) and getattr(form[m_key], "file", None):
                        m_path = temp_dir / f"mask_{idx}.png"
                        m_header = write_uploaded_file(form[m_key], m_path, MAX_LIVE_OVERLAY_BYTES, "拼图圆角遮罩")
                        if not m_header.startswith(b"\x89PNG\r\n\x1a\n"):
                            raise ValueError("拼图圆角遮罩不是有效 PNG。")
                        mask_input_idx = input_cursor
                        input_cursor += 1
                        command.extend(["-loop", "1", "-i", str(m_path)])

                    c_spd = "" if abs(eff_speed - 1.0) < 1e-4 else f"setpts=PTS/{eff_speed:.6f},"
                    pad_dur = max(0.0, target_duration - (clip_span / eff_speed) + 0.25)
                    tpad_part = f",tpad=stop_mode=clone:stop_duration={pad_dur:.3f}" if pad_dur > 0.02 else ""
                    if all(k in cell_spec for k in ("crop_x", "crop_y", "crop_width", "crop_height")) and cell_spec.get("crop_width"):
                        cx = parse_float(cell_spec["crop_x"], "裁剪 X", 0, 1)
                        cy = parse_float(cell_spec["crop_y"], "裁剪 Y", 0, 1)
                        cw = parse_float(cell_spec["crop_width"], "裁剪宽", 0.01, 1)
                        ch = parse_float(cell_spec["crop_height"], "裁剪高", 0.01, 1)
                        cell_vf = (
                            f"crop=iw*{cw:.8f}:ih*{ch:.8f}:iw*{cx:.8f}:ih*{cy:.8f},"
                            f"scale={ww}:{wh}:flags=lanczos,{c_spd}fps={{FPS}},setsar=1{tpad_part}"
                        )
                    else:
                        fx = parse_float(cell_spec.get("focus_x", 50), "焦点 X", 0, 100)
                        fy = parse_float(cell_spec.get("focus_y", 50), "焦点 Y", 0, 100)
                        cell_vf = (
                            f"scale={ww}:{wh}:force_original_aspect_ratio=increase:flags=lanczos,"
                            f"crop={ww}:{wh}:(iw-{ww})*{fx / 100:.6f}:(ih-{wh})*{fy / 100:.6f},"
                            f"{c_spd}fps={{FPS}},setsar=1{tpad_part}"
                        )

                    if mask_input_idx is not None:
                        filter_parts.append(f"[{vid_input_idx}:v]{cell_vf},format=rgba[raw{idx}]")
                        filter_parts.append(f"[{mask_input_idx}:v]scale={ww}:{wh}:flags=lanczos,format=gray[msk{idx}]")
                        filter_parts.append(f"[raw{idx}][msk{idx}]alphamerge[cell{idx}]")
                    else:
                        filter_parts.append(f"[{vid_input_idx}:v]{cell_vf},format=rgba[cell{idx}]")
                    filter_parts.append(f"[bg{idx}][cell{idx}]overlay={wx}:{wy}:format=auto[bg{idx + 1}]")

                last_label = f"bg{len(parsed_cells)}"
                if overlay_path is not None:
                    ov_idx = input_cursor
                    input_cursor += 1
                    command.extend(["-loop", "1", "-i", str(overlay_path)])
                    filter_parts.append(f"[{ov_idx}:v]scale=1080:1440:flags=lanczos,format=rgba[topov]")
                    filter_parts.append(f"[{last_label}][topov]overlay=0:0:format=auto,fps={{FPS}},format=yuv420p[outv]")
                else:
                    filter_parts.append(f"[{last_label}]fps={{FPS}},format=yuv420p[outv]")

                filter_graph = ";".join(filter_parts).replace("{FPS}", f"{output_fps:.6f}")
                if speed != 1 or not primary_cell_normal_speed:
                    keep_sound = False
                command.extend(["-filter_complex", filter_graph, "-map", "[outv]"])
                command.extend(["-map", "1:a?"] if keep_sound else ["-an"])
            else:
                temporary_source = temp_dir / "source.upload"
                header = write_uploaded_file(
                    video_field,
                    temporary_source,
                    MAX_LIVE_PHOTO_REQUEST_BYTES,
                    "视频",
                )
                source_extension = validate_video_header(header)
                source_path = temporary_source.with_suffix(source_extension)
                temporary_source.rename(source_path)

                page_path: Path | None = None
                mask_path: Path | None = None
                well_geometry: tuple[int, int, int, int] | None = None
                if "page" in form:
                    page_field = form["page"]
                    if not isinstance(page_field, list) and getattr(page_field, "file", None):
                        page_path = temp_dir / "page.png"
                        page_header = write_uploaded_file(
                            page_field,
                            page_path,
                            MAX_LIVE_OVERLAY_BYTES,
                            "卡片页面",
                        )
                        if not page_header.startswith(b"\x89PNG\r\n\x1a\n"):
                            raise ValueError("卡片页面不是有效 PNG。")
                        well_x = round(parse_float(form.getfirst("well_x", "0"), "实况横向位置", 0, 1080))
                        well_y = round(parse_float(form.getfirst("well_y", "0"), "实况纵向位置", 0, 1440))
                        well_width = round(parse_float(form.getfirst("well_width", "1080"), "实况宽度", 40, 1080))
                        well_height = round(parse_float(form.getfirst("well_height", "1440"), "实况高度", 40, 1440))
                        if well_x + well_width > 1080 or well_y + well_height > 1440:
                            raise ValueError("实况素材超出卡片页面，请返回编辑器调整尺寸。")
                        well_geometry = (well_x, well_y, well_width, well_height)
                        if "mask" in form:
                            mask_field = form["mask"]
                            if not isinstance(mask_field, list) and getattr(mask_field, "file", None):
                                mask_path = temp_dir / "mask.png"
                                mask_header = write_uploaded_file(
                                    mask_field,
                                    mask_path,
                                    MAX_LIVE_OVERLAY_BYTES,
                                    "实况圆角遮罩",
                                )
                                if not mask_header.startswith(b"\x89PNG\r\n\x1a\n"):
                                    raise ValueError("实况圆角遮罩不是有效 PNG。")

                media = probe_video(source_path)
                raw_single_end = form.getfirst("end")
                has_explicit_end = raw_single_end not in (None, "")
                source_span = target_duration * speed
                output_fps = min(LIVE_PHOTO_MAX_FPS, float(media["fps"]))
                if has_explicit_end:
                    single_end = min(float(media["duration"]), parse_float(raw_single_end, "结束时间", start + 0.05, 1805))
                    clip_span = max(0.05, single_end - start)
                    effective_speed = (clip_span / target_duration) if clip_span > source_span + 0.05 else speed
                else:
                    single_end = None
                    effective_speed = speed
                    if start + source_span > media["duration"] + 0.35:
                        raise ValueError(
                            f"所选片段需要 {source_span:g} 秒素材，但视频从当前起点只剩 "
                            f"{max(0, media['duration'] - start):.2f} 秒。"
                        )
                    clip_span = min(source_span, max(0.05, float(media["duration"]) - start))

                speed_filter = "" if abs(effective_speed - 1.0) < 1e-4 else f"setpts=PTS/{effective_speed:.6f},"
                if abs(effective_speed - 1.0) > 0.02:
                    keep_sound = False
                pad_dur = max(0.0, target_duration - (clip_span / effective_speed) + 0.25)
                tpad_suffix = f",tpad=stop_mode=clone:stop_duration={pad_dur:.3f}" if pad_dur > 0.02 else ""
                output_width = well_geometry[2] if well_geometry else 1080
                output_height = well_geometry[3] if well_geometry else 1440
                if crop_values:
                    crop_x, crop_y, crop_width, crop_height = crop_values
                    base_filter = (
                        f"crop=iw*{crop_width:.8f}:ih*{crop_height:.8f}:iw*{crop_x:.8f}:ih*{crop_y:.8f},"
                        f"scale={output_width}:{output_height}:flags=lanczos,"
                        f"{speed_filter}fps={output_fps:.6f},setsar=1{tpad_suffix}"
                    )
                else:
                    base_filter = (
                        f"scale={output_width}:{output_height}:force_original_aspect_ratio=increase:flags=lanczos,"
                        f"crop={output_width}:{output_height}:(iw-{output_width})*{focus_x / 100:.6f}:"
                        f"(ih-{output_height})*{focus_y / 100:.6f},{speed_filter}fps={output_fps:.6f},setsar=1{tpad_suffix}"
                    )
                command = [
                    command_path("ffmpeg"),
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-ss",
                    f"{start:.3f}",
                ]
                if single_end is not None:
                    command.extend(["-to", f"{single_end:.3f}"])
                command.extend(["-i", str(source_path)])
                if page_path and well_geometry:
                    well_x, well_y, well_width, well_height = well_geometry
                    command.extend(["-loop", "1", "-i", str(page_path)])
                    if mask_path:
                        command.extend(["-loop", "1", "-i", str(mask_path)])
                        page_filter = (
                            f"[0:v]{base_filter},format=rgba[well];"
                            f"[2:v]scale={well_width}:{well_height}:flags=lanczos,format=gray[mask];"
                            "[well][mask]alphamerge[rounded];"
                            "[1:v]scale=1080:1440:flags=lanczos,format=rgba[page];"
                            f"[page][rounded]overlay={well_x}:{well_y}:format=auto"
                        )
                        if overlay_path is not None:
                            command.extend(["-loop", "1", "-i", str(overlay_path)])
                            page_filter += f"[tmp];[3:v]scale=1080:1440:flags=lanczos,format=rgba[topov];[tmp][topov]overlay=0:0:format=auto,fps={output_fps:.6f},format=yuv420p[outv]"
                        else:
                            page_filter += f",fps={output_fps:.6f},format=yuv420p[outv]"
                    else:
                        page_filter = (
                            f"[0:v]{base_filter}[well];[1:v]scale=1080:1440:flags=lanczos,format=rgba[page];"
                            f"[page][well]overlay={well_x}:{well_y}:format=auto,fps={output_fps:.6f},format=yuv420p[outv]"
                        )
                    command.extend(
                        [
                            "-filter_complex",
                            page_filter,
                            "-map",
                            "[outv]",
                        ]
                    )
                elif overlay_path:
                    command.extend(["-loop", "1", "-i", str(overlay_path)])
                    command.extend(
                        [
                            "-filter_complex",
                            f"[0:v]{base_filter}[base];[1:v]format=rgba[overlay];"
                            "[base][overlay]overlay=0:0:format=auto,format=yuv420p[outv]",
                            "-map",
                            "[outv]",
                        ]
                    )
                else:
                    command.extend(["-vf", base_filter, "-map", "0:v:0"])
                # 实况默认带声音；用户在编辑器里关掉时整条音轨都不写进成片。
                command.extend(["-map", "0:a?"] if keep_sound else ["-an"])
            command.extend(
                [
                    "-t",
                    f"{target_duration:.3f}",
                    "-c:v",
                    "libx264",
                    "-preset",
                    LIVE_PHOTO_PRESET,
                    "-crf",
                    LIVE_PHOTO_CRF,
                    "-pix_fmt",
                    "yuv420p",
                ]
            )
            if keep_sound:
                command.extend(["-c:a", "aac", "-b:a", "192k"])
            command.extend(["-movflags", "+faststart", str(mov_path)])
            run_media_command(command, 600, "实况视频生成失败")
            run_media_command(
                [
                    command_path("ffmpeg"),
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-ss",
                    f"{cover_offset:.3f}",
                    "-i",
                    str(mov_path),
                    "-frames:v",
                    "1",
                    "-q:v",
                    "2",
                    str(jpg_path),
                ],
                90,
                "封面帧生成失败",
            )

            packaged = package_live_photo(jpg_path, mov_path)
            package_path = Path(str(packaged["package_path"])).resolve()
            # .pvt 里已经各有一份，这两个中间产物留在导出目录只会让用户以为
            # 自己拿到的是「一张图 + 一段视频」，而不是一张实况。
            jpg_path.unlink(missing_ok=True)
            mov_path.unlink(missing_ok=True)
        archive_path = make_stored_zip(
            job_dir.with_name(f"{job_dir.name}-实况照片.zip"),
            job_dir,
            [package_path],
        )
        handoff_token = uuid.uuid4().hex
        LIVE_PHOTO_JOBS[job_id] = {
            "package_path": package_path,
            "archive_path": archive_path,
            "job_dir": job_dir,
            "token": handoff_token,
            "platform_label": f"{platform['duration']:g} 秒",
            "duration": target_duration,
        }
        if reveal:
            subprocess.Popen(
                ["/usr/bin/open", "-R", str(package_path)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        lan_ip = local_lan_ip()
        return {
            "ok": True,
            "job_id": job_id,
            "platform": platform_key,
            "platform_label": f"{platform['duration']:g} 秒",
            "duration": target_duration,
            "asset_id": packaged["asset_id"],
            "output_dir": str(job_dir),
            "package_path": str(package_path),
            "photo_path": str(package_path / jpg_path.name),
            "movie_path": str(package_path / mov_path.name),
            "archive_name": archive_path.name,
            "archive_url": f"/api/live-photo/download/{handoff_token}",
            "archive_bytes": archive_path.stat().st_size,
            "handoff_url": f"http://{lan_ip}:5173/live/{handoff_token}" if lan_ip else "",
        }
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise


def reveal_live_photo(job_id: str) -> dict[str, Any]:
    job = LIVE_PHOTO_JOBS.get(str(job_id or ""))
    package_path = Path(str(job.get("package_path", ""))) if job else None
    if not package_path or not package_path.is_dir():
        raise ValueError("生成记录已经失效，请重新生成发布包。")
    subprocess.Popen(
        ["/usr/bin/open", "-R", str(package_path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return {"ok": True, "package_path": str(package_path)}


def ensure_airdrop_helper() -> Path:
    if not AIR_DROP_HELPER_SOURCE.is_file():
        raise ValueError("AirDrop 辅助程序缺失，请重新下载本地版。")
    needs_compile = not AIR_DROP_HELPER_BINARY.is_file()
    if not needs_compile:
        needs_compile = AIR_DROP_HELPER_BINARY.stat().st_mtime < AIR_DROP_HELPER_SOURCE.stat().st_mtime
    if needs_compile:
        compiler = command_path("xcrun")
        if not compiler:
            raise ValueError("本机缺少 macOS 开发工具，无法打开 AirDrop 分享面板。")
        with AIR_DROP_LOCK:
            if not AIR_DROP_HELPER_BINARY.is_file() or AIR_DROP_HELPER_BINARY.stat().st_mtime < AIR_DROP_HELPER_SOURCE.stat().st_mtime:
                process = subprocess.run(
                    [compiler, "swiftc", str(AIR_DROP_HELPER_SOURCE), "-framework", "AppKit", "-o", str(AIR_DROP_HELPER_BINARY)],
                    capture_output=True,
                    text=True,
                    timeout=90,
                    check=False,
                )
                if process.returncode != 0:
                    detail = redact_error(process.stderr or process.stdout).strip()
                    raise ValueError(f"AirDrop 辅助程序准备失败{f'：{detail[-400:]}' if detail else ''}")
                os.chmod(AIR_DROP_HELPER_BINARY, 0o700)
    return AIR_DROP_HELPER_BINARY


def airdrop_live_photo(job_id: str) -> dict[str, Any]:
    job = LIVE_PHOTO_JOBS.get(str(job_id or ""))
    package_path = Path(str(job.get("package_path", ""))) if job else None
    if not package_path or not package_path.is_dir():
        raise ValueError("生成记录已经失效，请重新生成发布包。")
    helper = ensure_airdrop_helper()
    subprocess.Popen(
        [str(helper), str(package_path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    return {"ok": True, "package_path": str(package_path)}


def prepare_live_photo_batch(form: Any) -> dict[str, Any]:
    try:
        requested_jobs = json.loads(str(form.getfirst("jobs", "[]")))
    except json.JSONDecodeError as exc:
        raise ValueError("批量实况记录格式错误。") from exc
    if not isinstance(requested_jobs, list) or len(requested_jobs) > 24:
        raise ValueError("批量导出最多支持 24 页。")

    live_items: list[tuple[int, dict[str, Any]]] = []
    seen_pages: set[int] = set()
    for item in requested_jobs:
        if not isinstance(item, dict):
            raise ValueError("批量实况记录格式错误。")
        job_id = str(item.get("job_id", ""))
        try:
            page_index = int(item.get("page_index", -1))
        except (TypeError, ValueError) as exc:
            raise ValueError("批量页码格式错误。") from exc
        job = LIVE_PHOTO_JOBS.get(job_id)
        package_path = Path(str(job.get("package_path", ""))) if job else None
        if page_index < 0 or page_index > 999 or page_index in seen_pages:
            raise ValueError("批量页码重复或超出范围。")
        if not package_path or not package_path.is_dir():
            raise ValueError("部分实况生成记录已经失效，请重新导出。")
        seen_pages.add(page_index)
        live_items.append((page_index, job))

    static_fields: list[tuple[int, Any]] = []
    for field in form.list or []:
        name = str(getattr(field, "name", ""))
        if not name.startswith("static_"):
            continue
        try:
            page_index = int(name.removeprefix("static_"))
        except ValueError as exc:
            raise ValueError("普通图片页码格式错误。") from exc
        if page_index < 0 or page_index > 999 or page_index in seen_pages:
            raise ValueError("批量页码重复或超出范围。")
        seen_pages.add(page_index)
        static_fields.append((page_index, field))

    if not live_items and not static_fields:
        raise ValueError("没有可整理的导出内容。")
    if len(live_items) + len(static_fields) > 24:
        raise ValueError("批量导出最多支持 24 页。")

    title = safe_live_photo_stem(str(form.getfirst("title", "")), "写了就发")
    batch_id = uuid.uuid4().hex[:12]
    token = uuid.uuid4().hex
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    batch_dir = BATCH_OUTPUT_ROOT / f"{timestamp}-{batch_id[:6]}-{title}"
    batch_dir.mkdir(parents=True, mode=0o700, exist_ok=False)
    airdrop_paths: list[Path] = []

    try:
        for page_index, job in sorted(live_items, key=lambda item: item[0]):
            package_path = Path(str(job["package_path"]))
            destination = batch_dir / f"{page_index + 1:02d}-实况.pvt"
            shutil.copytree(package_path, destination)
            airdrop_paths.append(destination)

        for page_index, field in sorted(static_fields, key=lambda item: item[0]):
            destination = batch_dir / f"{page_index + 1:02d}-图片.png"
            header = write_uploaded_file(field, destination, MAX_IMAGE_BYTES, f"第 {page_index + 1} 页图片")
            if not header.startswith(b"\x89PNG\r\n\x1a\n"):
                raise ValueError(f"第 {page_index + 1} 页不是有效 PNG。")
            airdrop_paths.append(destination)

        archive_path = make_stored_zip(
            batch_dir.with_suffix(".zip"),
            batch_dir,
            sorted(batch_dir.iterdir()),
        )
    except Exception:
        shutil.rmtree(batch_dir, ignore_errors=True)
        raise

    BATCH_EXPORTS[batch_id] = {
        "batch_dir": batch_dir,
        "archive_path": archive_path,
        "airdrop_paths": airdrop_paths,
        "token": token,
    }
    return {
        "ok": True,
        "batch_id": batch_id,
        "output_dir": str(batch_dir),
        "archive_name": archive_path.name,
        "archive_url": f"/api/live-photo/batch-download/{token}",
        "archive_bytes": archive_path.stat().st_size,
        "count": len(airdrop_paths),
    }


def live_photo_batch_by_token(token: str) -> dict[str, Any] | None:
    clean_token = str(token or "").strip()
    if not re.fullmatch(r"[a-f0-9]{32}", clean_token):
        return None
    return next((batch for batch in BATCH_EXPORTS.values() if batch.get("token") == clean_token), None)


def reveal_live_photo_batch(batch_id: str) -> dict[str, Any]:
    batch = BATCH_EXPORTS.get(str(batch_id or ""))
    batch_dir = Path(str(batch.get("batch_dir", ""))) if batch else None
    if not batch_dir or not batch_dir.is_dir():
        raise ValueError("批量导出记录已经失效，请重新导出。")
    subprocess.Popen(
        ["/usr/bin/open", str(batch_dir)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return {"ok": True, "output_dir": str(batch_dir)}


def airdrop_live_photo_batch(batch_id: str) -> dict[str, Any]:
    batch = BATCH_EXPORTS.get(str(batch_id or ""))
    paths = [Path(str(path)) for path in batch.get("airdrop_paths", [])] if batch else []
    if not paths or any(not path.exists() for path in paths):
        raise ValueError("批量导出记录已经失效，请重新导出。")
    helper = ensure_airdrop_helper()
    subprocess.Popen(
        [str(helper), *[str(path) for path in paths]],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    return {"ok": True, "count": len(paths)}


def live_photo_job_by_token(token: str) -> dict[str, Any] | None:
    clean_token = str(token or "").strip()
    if not re.fullmatch(r"[a-f0-9]{32}", clean_token):
        return None
    return next((job for job in LIVE_PHOTO_JOBS.values() if job.get("token") == clean_token), None)


def load_appid() -> str:
    try:
        payload = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return ""
    return str(payload.get("appid", "")).strip() if isinstance(payload, dict) else ""


def has_keychain_secret(appid: str) -> bool:
    if not appid:
        return False
    result = subprocess.run(
        [
            "/usr/bin/security",
            "find-generic-password",
            "-a",
            appid,
            "-s",
            KEYCHAIN_SERVICE,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return result.returncode == 0


def relay_is_loaded() -> bool:
    result = subprocess.run(
        [
            "/bin/launchctl",
            "print",
            f"gui/{os.getuid()}/{RELAY_LABEL}",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return result.returncode == 0


def check_wechat_access() -> tuple[bool, str]:
    try:
        process = subprocess.run(
            [sys.executable, str(ENQUEUE_SCRIPT), "check", "--wait", "45"],
            cwd=ENQUEUE_SCRIPT.parent,
            capture_output=True,
            text=True,
            timeout=55,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return False, "公众号连通检查超时，请稍后重试。"
    try:
        envelope = json.loads(process.stdout) if process.stdout.strip() else {}
    except json.JSONDecodeError:
        envelope = {}
    nested = envelope.get("result", {}) if isinstance(envelope, dict) else {}
    ready = process.returncode == 0 and envelope.get("status") == "succeeded" and nested.get("exit_code") == 0
    if ready:
        return True, ""
    message = nested.get("stderr") or process.stderr or "公众号接口暂时不可用。"
    return False, redact_error(str(message)).strip()[:500]


def wechat_status(check_remote: bool = True) -> dict[str, Any]:
    appid = load_appid()
    configured = bool(appid and has_keychain_secret(appid))
    relay_loaded = relay_is_loaded()
    local_ready = configured and relay_loaded and ENQUEUE_SCRIPT.is_file()
    remote_ready = False
    error = ""
    if local_ready and check_remote:
        remote_ready, error = check_wechat_access()
    return {
        "ok": True,
        "configured": configured,
        "relay_loaded": relay_loaded,
        "local_ready": local_ready,
        "remote_checked": bool(local_ready and check_remote),
        "remote_ready": remote_ready,
        "ready": local_ready and (remote_ready if check_remote else True),
        "error": error,
    }


def decode_image_data_url(source: str, directory: Path, stem: str) -> Path:
    match = DATA_IMAGE_PATTERN.fullmatch(str(source or "").strip())
    if not match:
        raise ValueError("图片不是可同步的 PNG、JPG、WebP 或 GIF，请重新上传。")
    try:
        raw = base64.b64decode(re.sub(r"\s+", "", match.group(2)), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("图片数据损坏，请重新上传。") from exc
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        raise ValueError("单张图片过大，请控制在 30MB 以内。")
    mime_type = match.group(1).lower()
    signatures = {
        "image/png": (raw.startswith(b"\x89PNG\r\n\x1a\n"), ".png"),
        "image/jpeg": (raw.startswith(b"\xff\xd8\xff"), ".jpg"),
        "image/jpg": (raw.startswith(b"\xff\xd8\xff"), ".jpg"),
        "image/webp": (raw.startswith(b"RIFF") and raw[8:12] == b"WEBP", ".webp"),
        "image/gif": (raw.startswith((b"GIF87a", b"GIF89a")), ".gif"),
    }
    valid, extension = signatures.get(mime_type, (False, ""))
    if not valid:
        raise ValueError("图片数据与格式不匹配，请重新上传。")
    path = directory / f"{stem}{extension}"
    path.write_bytes(raw)
    os.chmod(path, 0o600)
    return path


class ArticleImageLocalizer(HTMLParser):
    def __init__(self, assets: Path) -> None:
        super().__init__(convert_charrefs=False)
        self.assets = assets
        self.parts: list[str] = []
        self.image_index = 0

    def render_tag(self, tag: str, attrs: list[tuple[str, str | None]], closing: str) -> None:
        rendered_attrs = []
        for name, value in attrs:
            if value is None:
                rendered_attrs.append(name)
            else:
                rendered_attrs.append(f'{name}="{html_module.escape(value, quote=True)}"')
        suffix = f" {' '.join(rendered_attrs)}" if rendered_attrs else ""
        self.parts.append(f"<{tag}{suffix}{closing}>")

    def localize_attrs(self, tag: str, attrs: list[tuple[str, str | None]]) -> list[tuple[str, str | None]]:
        if tag.lower() != "img":
            return attrs
        localized = []
        found_source = False
        for name, value in attrs:
            if name.lower() != "src":
                localized.append((name, value))
                continue
            found_source = True
            source = str(value or "")
            if source.startswith("data:"):
                self.image_index += 1
                local = decode_image_data_url(source, self.assets, f"article-{self.image_index:02d}")
                localized.append((name, f"assets/{local.name}"))
            elif source.startswith("https://mmbiz.qpic.cn/"):
                localized.append((name, source))
            else:
                raise ValueError("正文存在无法直接同步的网络图片，请先在编辑器中重新上传。")
        if not found_source:
            raise ValueError("正文图片缺少来源。")
        return localized

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.render_tag(tag, self.localize_attrs(tag, attrs), "")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.render_tag(tag, self.localize_attrs(tag, attrs), " /")

    def handle_endtag(self, tag: str) -> None:
        self.parts.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)

    def handle_entityref(self, name: str) -> None:
        self.parts.append(f"&{name};")

    def handle_charref(self, name: str) -> None:
        self.parts.append(f"&#{name};")

    def handle_comment(self, data: str) -> None:
        self.parts.append(f"<!--{data}-->")

    def handle_decl(self, decl: str) -> None:
        self.parts.append(f"<!{decl}>")


def prepare_article_html(article_html: str, directory: Path) -> Path:
    if not article_html.strip():
        raise ValueError("长文内容为空。")
    assets = directory / "assets"
    assets.mkdir(mode=0o700)
    parser = ArticleImageLocalizer(assets)
    try:
        parser.feed(article_html)
        parser.close()
    except (ValueError, TypeError) as exc:
        raise ValueError(str(exc) or "长文 HTML 无法解析。") from exc
    path = directory / "article.html"
    path.write_text("".join(parser.parts), encoding="utf-8")
    os.chmod(path, 0o600)
    return path


def sync_wechat_draft(payload: dict[str, Any]) -> dict[str, Any]:
    status = wechat_status(check_remote=False)
    if not status["ready"]:
        raise ValueError("本机公众号同步服务尚未配置完整。")
    title = str(payload.get("title", "")).strip()
    if not title:
        raise ValueError("请填写公众号标题。")
    if len(title) > 64:
        raise ValueError("公众号标题不能超过 64 个字符。")
    author = str(payload.get("author", "")).strip()[:32]
    slug = re.sub(r"[^A-Za-z0-9_-]+", "-", str(payload.get("slug", ""))).strip("-")
    if not slug:
        slug = "write-then-publish"
    article_html = str(payload.get("html", ""))
    cover_source = str(payload.get("cover", ""))

    with tempfile.TemporaryDirectory(prefix="write-then-publish-wechat-") as temp_name:
        temp_dir = Path(temp_name)
        article_path = prepare_article_html(article_html, temp_dir)
        cover_path = decode_image_data_url(cover_source, temp_dir, "cover")
        command = [
            sys.executable,
            str(ENQUEUE_SCRIPT),
            "sync",
            "--html",
            str(article_path),
            "--title",
            title,
            "--slug",
            slug,
            "--cover",
            str(cover_path),
            "--title-confirmed",
            "--cover-confirmed",
            "--wait",
            "240",
        ]
        if author:
            command.extend(["--author", author])
        process = subprocess.run(
            command,
            cwd=ENQUEUE_SCRIPT.parent,
            capture_output=True,
            text=True,
            timeout=280,
            check=False,
        )
    try:
        envelope = json.loads(process.stdout) if process.stdout.strip() else {}
    except json.JSONDecodeError:
        envelope = {}
    if process.returncode != 0 or envelope.get("status") != "succeeded":
        nested = envelope.get("result", {}) if isinstance(envelope, dict) else {}
        message = nested.get("stderr") or process.stderr or "公众号草稿同步失败。"
        raise ValueError(redact_error(str(message)))
    nested = envelope.get("result", {})
    draft = nested.get("stdout", {}) if isinstance(nested, dict) else {}
    if not isinstance(draft, dict):
        draft = {}
    return {
        "ok": True,
        "status": str(draft.get("status", "created")),
        "title": str(draft.get("title", title)),
    }


MAX_IMPORT_FETCH_BYTES = 8 * 1024 * 1024
MAX_IMPORT_MEDIA_ASSETS = 24
MAX_IMPORT_TXT_ASSETS = 4
FEISHU_DOC_PATH_RE = re.compile(r"/(docx|wiki|docs)/([A-Za-z0-9_-]{8,})", re.IGNORECASE)


def find_lark_cli_binary() -> str:
    found = shutil.which("lark-cli")
    if found:
        return found
    for candidate in (
        Path("~/.npm-global/bin/lark-cli").expanduser(),
        Path("/opt/homebrew/bin/lark-cli"),
        Path("/usr/local/bin/lark-cli"),
        Path("~/.local/bin/lark-cli").expanduser(),
    ):
        if candidate.is_file() and os.access(candidate, os.X_OK):
            return str(candidate)
    return ""


def import_service_status() -> dict[str, Any]:
    lark_bin = find_lark_cli_binary()
    return {
        "ok": True,
        "ready": True,
        "lark_cli": bool(lark_bin),
        "message": "已连接本机链接导入服务（已检测到 lark-cli，可直接拉取有权限的飞书文档与图片）。"
        if lark_bin
        else "已连接本机链接导入服务（支持公开飞书链接、Markdown 链接与网页导入）。",
    }


def validate_public_http_url(raw_url: str) -> str:
    url = str(raw_url or "").strip()
    if not url:
        raise ValueError("请输入要导入的链接。")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme.lower() not in {"http", "https"}:
        raise ValueError("只支持 http:// 或 https:// 开头的链接。")
    if not parsed.hostname:
        raise ValueError("链接缺少有效的域名。")
    if parsed.username or parsed.password:
        raise ValueError("链接不能包含账号密码信息。")
    host = parsed.hostname
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise ValueError(f"无法解析链接域名：{host}") from exc
    if not infos:
        raise ValueError(f"无法解析链接域名：{host}")
    for info in infos:
        addr_str = str(info[4][0]).split("%", 1)[0]
        ip = ipaddress.ip_address(addr_str)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_unspecified
            or ip.is_reserved
        ):
            raise ValueError("出于安全保护，不允许请求内网或本机地址。")
    return url


class SafePublicRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> Any:
        resolved = urllib.parse.urljoin(req.full_url, newurl)
        validate_public_http_url(resolved)
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def fetch_public_url_bytes(url: str, max_bytes: int = MAX_IMPORT_FETCH_BYTES) -> tuple[bytes, str, str]:
    safe_url = validate_public_http_url(url)
    opener = urllib.request.build_opener(SafePublicRedirectHandler())
    request = urllib.request.Request(
        safe_url,
        headers={
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
            "Accept": "text/markdown,text/plain,text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        },
    )
    try:
        with opener.open(request, timeout=20) as response:
            final_url = str(response.geturl() or safe_url)
            validate_public_http_url(final_url)
            content_type = str(response.headers.get("Content-Type", "") or "")
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = response.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError("目标链接内容过大（超过 8MB），请直接导出 Markdown 导入。")
                chunks.append(chunk)
            return b"".join(chunks), content_type, final_url
    except urllib.error.HTTPError as exc:
        raise ValueError(f"链接请求失败（HTTP {exc.code}），请检查链接是否可访问。") from exc
    except urllib.error.URLError as exc:
        raise ValueError(f"无法访问该链接：{redact_error(str(exc.reason))}") from exc


def is_feishu_doc_url(url: str) -> bool:
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").lower()
    if "/page/" in parsed.path.lower():
        return False
    if FEISHU_DOC_PATH_RE.search(parsed.path):
        return True
    return any(domain in host for domain in ("feishu.cn", "larksuite.com", "larkoffice.com", "feishu.net"))


def resolve_lark_ref_attrs(tag_text: str, reference_map: dict[str, Any]) -> dict[str, str]:
    attrs = {m.group(1).lower(): html_module.unescape(m.group(2)) for m in re.finditer(r'([a-zA-Z0-9_:-]+)\s*=\s*"([^"]*)"', tag_text)}
    if not isinstance(reference_map, dict):
        return attrs
    for candidate_key in ("ref", "src", "token", "href"):
        ref_val = attrs.get(candidate_key, "")
        if not ref_val:
            continue
        for group_val in reference_map.values():
            if isinstance(group_val, dict) and ref_val in group_val and isinstance(group_val[ref_val], dict):
                merged = dict(attrs)
                for k, v in group_val[ref_val].items():
                    merged[str(k).lower()] = str(v)
                return merged
    return attrs


def download_lark_media_as_data_url(lark_bin: str, token: str, temp_dir: Path, index: int, media_type: str = "media") -> tuple[str, str] | None:
    clean_token = str(token or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,120}", clean_token):
        return None
    out_base = temp_dir / f"lark_asset_{index}"
    cmd = [lark_bin, "docs", "+media-download", "--as", "user", "--token", clean_token, "--output", str(out_base)]
    if media_type == "whiteboard":
        cmd.extend(["--type", "whiteboard"])
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    matches = sorted(temp_dir.glob(f"lark_asset_{index}*"))
    if proc.returncode != 0 or not matches:
        return None
    target = matches[0]
    if not target.is_file() or target.stat().st_size <= 0 or target.stat().st_size > MAX_IMAGE_BYTES:
        return None
    mime, _ = mimetypes.guess_type(str(target))
    raw = target.read_bytes()
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif raw.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    elif raw.startswith((b"GIF87a", b"GIF89a")):
        mime = "image/gif"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        mime = "image/webp"
    if not mime or not mime.startswith("image/"):
        return None
    encoded = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{encoded}", target.name


def download_lark_txt_attachment(lark_bin: str, token: str, name: str, temp_dir: Path, index: int) -> dict[str, Any] | None:
    clean_token = str(token or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,120}", clean_token):
        return None
    out_path = temp_dir / f"lark_txt_{index}.txt"
    cmd = [lark_bin, "docs", "+media-download", "--as", "user", "--token", clean_token, "--output", str(out_path)]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=25, check=False)
    if proc.returncode != 0 or not out_path.is_file():
        return None
    size = out_path.stat().st_size
    if size <= 0 or size > 512 * 1024:
        return None
    raw_bytes = out_path.read_bytes()
    text = raw_bytes.decode("utf-8", errors="replace")
    return {
        "fileName": name or f"附件-{index + 1}.txt",
        "byteSize": size,
        "rawText": text[:20000],
    }


def fetch_feishu_via_lark_cli(url: str, lark_bin: str) -> dict[str, Any]:
    env = os.environ.copy()
    extra_paths = ["/opt/homebrew/bin", "/usr/local/bin", str(Path("~/.npm-global/bin").expanduser())]
    env["PATH"] = ":".join([*extra_paths, env.get("PATH", "")])
    proc = subprocess.run(
        [lark_bin, "docs", "+fetch", "--as", "user", "--doc", url, "--doc-format", "xml", "--detail", "full"],
        capture_output=True,
        text=True,
        timeout=45,
        check=False,
        env=env,
    )
    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    payload: dict[str, Any] = {}
    if stdout:
        for candidate in (stdout, stdout.splitlines()[-1]):
            try:
                parsed = json.loads(candidate)
                if isinstance(parsed, dict):
                    payload = parsed
                    break
            except json.JSONDecodeError:
                continue

    if proc.returncode != 0 or not payload.get("ok"):
        err_detail = ""
        if isinstance(payload.get("error"), dict):
            err_detail = str(payload["error"].get("message") or payload["error"].get("code") or "")
        elif payload.get("error"):
            err_detail = str(payload.get("error"))
        err_text = redact_error(err_detail or stderr or stdout or "lark-cli 读取失败")
        raise RuntimeError(err_text[:400])

    doc = payload.get("data", {}).get("document", {}) if isinstance(payload.get("data"), dict) else {}
    content = str(doc.get("content") or "")
    if not content.strip():
        raise RuntimeError("飞书文档内容为空。")
    reference_map = doc.get("reference_map") if isinstance(doc.get("reference_map"), dict) else {}

    title_match = re.search(r"<title[^>]*>([\s\S]*?)</title>", content, flags=re.IGNORECASE)
    raw_title = re.sub(r"<[^>]+>", "", title_match.group(1)).strip() if title_match else ""
    title = html_module.unescape(raw_title)

    assets: list[dict[str, str]] = []
    txt_attachments: list[dict[str, Any]] = []

    with tempfile.TemporaryDirectory(prefix="wtp-lark-import-") as tmp_name:
        temp_dir = Path(tmp_name)
        img_counter = 0
        txt_counter = 0

        def replace_img(match: re.Match[str]) -> str:
            nonlocal img_counter
            tag_full = match.group(0)
            attrs = resolve_lark_ref_attrs(tag_full, reference_map)
            caption = attrs.get("caption") or attrs.get("alt") or attrs.get("name") or "飞书图片"
            token = attrs.get("token") or attrs.get("src") or ""
            href = attrs.get("href") or attrs.get("url") or ""
            if img_counter >= MAX_IMPORT_MEDIA_ASSETS:
                return tag_full
            if token and not token.startswith(("http://", "https://", "data:")):
                downloaded = download_lark_media_as_data_url(lark_bin, token, temp_dir, img_counter, "media")
                if downloaded:
                    data_url, filename = downloaded
                    asset_key = f"feishu_asset_{img_counter}"
                    img_counter += 1
                    assets.append({"key": asset_key, "name": attrs.get("name") or filename, "dataUrl": data_url})
                    return f'<img data-import-asset="{asset_key}" alt="{html_module.escape(caption, quote=True)}" />'
            if href.startswith("https://"):
                try:
                    raw_img, ctype, _ = fetch_public_url_bytes(href, max_bytes=MAX_IMAGE_BYTES)
                    if ctype.lower().startswith("image/"):
                        b64 = base64.b64encode(raw_img).decode("ascii")
                        asset_key = f"feishu_asset_{img_counter}"
                        img_counter += 1
                        assets.append({"key": asset_key, "name": caption, "dataUrl": f"data:{ctype.split(';', 1)[0]};base64,{b64}"})
                        return f'<img data-import-asset="{asset_key}" alt="{html_module.escape(caption, quote=True)}" />'
                except Exception:
                    pass
            return tag_full

        def replace_whiteboard(match: re.Match[str]) -> str:
            nonlocal img_counter
            tag_full = match.group(0)
            attrs = resolve_lark_ref_attrs(tag_full, reference_map)
            token = attrs.get("token") or attrs.get("src") or ""
            if token and img_counter < MAX_IMPORT_MEDIA_ASSETS:
                downloaded = download_lark_media_as_data_url(lark_bin, token, temp_dir, img_counter, "whiteboard")
                if downloaded:
                    data_url, filename = downloaded
                    asset_key = f"feishu_asset_{img_counter}"
                    img_counter += 1
                    assets.append({"key": asset_key, "name": filename or "飞书画板.png", "dataUrl": data_url})
                    return f'<img data-import-asset="{asset_key}" alt="飞书画板" />'
            return tag_full

        def replace_source(match: re.Match[str]) -> str:
            nonlocal txt_counter
            tag_full = match.group(0)
            attrs = resolve_lark_ref_attrs(tag_full, reference_map)
            name = attrs.get("name") or attrs.get("title") or ""
            token = attrs.get("token") or attrs.get("src") or ""
            if name.lower().endswith((".txt", ".prompt")) and token and txt_counter < MAX_IMPORT_TXT_ASSETS:
                txt_item = download_lark_txt_attachment(lark_bin, token, name, temp_dir, txt_counter)
                if txt_item:
                    txt_key = f"feishu_txt_{txt_counter}"
                    txt_counter += 1
                    txt_item["key"] = txt_key
                    txt_attachments.append(txt_item)
                    return f'<source data-import-txt="{txt_key}" name="{html_module.escape(name, quote=True)}" />'
            return tag_full

        content = re.sub(r"<img\b[^>]*/?>", replace_img, content, flags=re.IGNORECASE)
        content = re.sub(r"<whiteboard\b[^>]*>(?:[\s\S]*?</whiteboard>)?|<whiteboard\b[^>]*/?>", replace_whiteboard, content, flags=re.IGNORECASE)
        content = re.sub(r"<source\b[^>]*/?>", replace_source, content, flags=re.IGNORECASE)

    return {
        "ok": True,
        "provider": "lark-cli",
        "source_type": "feishu-xml",
        "title": title,
        "content": content,
        "assets": assets,
        "txt_attachments": txt_attachments,
    }


def extract_feishu_public_ssr_text(html_text: str) -> tuple[str, str] | None:
    """Attempt to extract title + structured blocks if a public Feishu page embeds SSR clientVars/DATA."""
    title_match = re.search(r"<title[^>]*>([\s\S]*?)</title>", html_text, flags=re.IGNORECASE)
    page_title = html_module.unescape(re.sub(r"\s*[-|–]\s*(飞书云文档|Feishu Docs|Lark Docs).*$", "", title_match.group(1).strip())) if title_match else ""
    # Detect login wall / empty SPA shell
    if re.search(r"accounts\.feishu\.cn|passport\.feishu\.cn|passport\.larksuite\.com", html_text) and len(re.sub(r"<[^>]+>", "", html_text).strip()) < 300:
        return None
    # Check if SSR block map exists in script tags
    block_texts: list[str] = []
    for m in re.finditer(r'"text"\s*:\s*\{\s*"initialAttributedTexts"\s*:\s*\{\s*"text"\s*:\s*\{\s*"0"\s*:\s*"((?:[^"\\]|\\.)*)"', html_text):
        try:
            decoded = json.loads(f'"{m.group(1)}"')
            if decoded.strip():
                block_texts.append(decoded)
        except Exception:
            continue
    if block_texts:
        md_lines = [f"# {page_title}\n"] if page_title and (not block_texts or block_texts[0].strip() != page_title.strip()) else []
        md_lines.extend(block_texts)
        return page_title, "\n\n".join(md_lines)
    return None


def fetch_import_link(payload: dict[str, Any]) -> dict[str, Any]:
    raw_url = str(payload.get("url") or "").strip()
    safe_url = validate_public_http_url(raw_url)
    parsed = urllib.parse.urlsplit(safe_url)
    if "/page/" in parsed.path.lower() and any(d in (parsed.hostname or "").lower() for d in ("feishu", "lark", "doubao")):
        raise ValueError("该链接是飞书妙搭应用页面（/page/），不是飞书云文档；请提供 /docx/ 或 /wiki/ 文档链接。")

    feishu_like = is_feishu_doc_url(safe_url)
    lark_bin = find_lark_cli_binary()
    lark_error = ""

    if feishu_like and lark_bin:
        try:
            return fetch_feishu_via_lark_cli(safe_url, lark_bin)
        except Exception as exc:
            lark_error = str(exc)

    # Fallback: direct public HTTP(S) fetch
    raw_bytes, content_type, final_url = fetch_public_url_bytes(safe_url)
    text = raw_bytes.decode("utf-8", errors="replace")
    lower_ct = content_type.lower()
    lower_path = urllib.parse.urlsplit(final_url).path.lower()

    if "text/markdown" in lower_ct or "text/x-markdown" in lower_ct or lower_path.endswith((".md", ".markdown")):
        return {
            "ok": True,
            "provider": "http-markdown",
            "source_type": "markdown",
            "title": Path(urllib.parse.unquote(lower_path)).stem,
            "content": text,
            "assets": [],
            "txt_attachments": [],
        }

    if "text/plain" in lower_ct and not text.lstrip().lower().startswith(("<!doctype html", "<html")):
        return {
            "ok": True,
            "provider": "http-text",
            "source_type": "markdown",
            "title": Path(urllib.parse.unquote(lower_path)).stem or "导入文本",
            "content": text,
            "assets": [],
            "txt_attachments": [],
        }

    if feishu_like:
        ssr = extract_feishu_public_ssr_text(text)
        if ssr:
            page_title, md_text = ssr
            return {
                "ok": True,
                "provider": "feishu-public",
                "source_type": "feishu-markdown",
                "title": page_title,
                "content": md_text,
                "assets": [],
                "txt_attachments": [],
            }
        hint = (
            f"（本机 lark-cli 返回：{lark_error}；可在终端执行 lark-cli auth login 登录飞书账号后一键直连）"
            if lark_error
            else "（飞书文档默认需要登录态加载；也可直接打开飞书页面按 ⌘A → ⌘C 复制全文，切到旁边「Markdown / 飞书粘贴」直接适配！）"
        )
        raise ValueError(f"无法匿名直接读取该飞书链接的正文{hint}")

    title_match = re.search(r"<title[^>]*>([\s\S]*?)</title>", text, flags=re.IGNORECASE)
    page_title = html_module.unescape(re.sub(r"<[^>]+>", "", title_match.group(1)).strip()) if title_match else ""
    return {
        "ok": True,
        "provider": "http-html",
        "source_type": "html",
        "title": page_title,
        "content": text,
        "base_url": final_url,
        "assets": [],
        "txt_attachments": [],
    }


class AppHandler(SimpleHTTPRequestHandler):
    server_version = "WriteThenPublish/1.0"

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        origin = str(self.headers.get("Origin", ""))
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(encoded)

    def do_OPTIONS(self) -> None:
        path = self.path.split("?", 1)[0]
        origin = str(self.headers.get("Origin", ""))
        client_ip = str(self.client_address[0])
        if client_ip not in {"127.0.0.1", "::1"} or not path.startswith(("/api/live-photo/", "/api/import/")) or origin not in ALLOWED_ORIGINS:
            self.send_error(403, "Local request only")
            return
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Vary", "Origin")
        self.end_headers()

    def send_live_photo_handoff(self, token: str, job: dict[str, Any]) -> None:
        package_path = Path(str(job.get("package_path", "Live-Photo.pvt")))
        platform_label = html_module.escape(str(job.get("platform_label", "发布平台")))
        duration = html_module.escape(f"{float(job.get('duration', 0)):g}")
        safe_token = html_module.escape(token, quote=True)
        page = f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>领取 Live Photo</title><style>
body{{margin:0;background:#f4f6f8;color:#17202f;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}}
main{{max-width:560px;margin:0 auto;padding:28px 20px 48px}}.card{{background:#fff;border:1px solid #e3e7ec;border-radius:18px;padding:24px;box-shadow:0 16px 40px rgba(20,30,45,.08)}}
.badge{{display:inline-flex;padding:6px 9px;border-radius:999px;background:#17202f;color:#fff;font-size:12px;font-weight:800}}h1{{font-size:25px;margin:16px 0 8px}}p{{line-height:1.7;color:#556172}}a{{display:block;margin:20px 0 12px;padding:15px 18px;border-radius:12px;background:#17202f;color:#fff;text-decoration:none;text-align:center;font-weight:800}}
.warn{{padding:14px;border-radius:12px;background:#fff5d8;color:#6b4b00;font-size:14px;line-height:1.65}}ol{{padding-left:22px;line-height:1.8}}small{{display:block;color:#7a8797;line-height:1.6}}
</style></head><body><main><div class="card"><span class="badge">LIVE</span><h1>Live Photo 已生成</h1>
<p>{platform_label} · {duration} 秒 · {html_module.escape(package_path.name)}</p>
<div class="warn">扫码下载的是完整备份 ZIP，不会仅凭网页下载就自动进入 iPhone 相册。要保留“实况”识别，推荐在 Mac 的 Finder 中把整个 .pvt 通过 AirDrop 发到 iPhone。</div>
<a href="/api/live-photo/download/{safe_token}">下载 JPG + MOV + .pvt 备份</a>
<ol><li>回到 Mac，在导出完成弹窗点击“Finder 中显示”。</li><li>选中整个 .pvt，使用 AirDrop 发送到 iPhone。</li><li>在照片中确认左上角显示“实况”后，再去平台发布。</li></ol>
<small>本页面只在当前局域网和本次写了就发进程运行期间有效。</small></div></main></body></html>"""
        encoded = page.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def send_live_photo_archive(self, job: dict[str, Any]) -> None:
        archive_path = Path(str(job.get("archive_path", "")))
        if not archive_path.is_file():
            self.send_error(404, "Live Photo backup not found")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/zip")
        self.send_header("Content-Length", str(archive_path.stat().st_size))
        self.send_header("Content-Disposition", f'attachment; filename="{archive_path.name.encode("ascii", "ignore").decode() or "live-photo-backup.zip"}"')
        self.send_header("Cache-Control", "no-store")
        origin = str(self.headers.get("Origin", ""))
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
            self.send_header("Vary", "Origin")
        self.end_headers()
        with archive_path.open("rb") as source:
            shutil.copyfileobj(source, self.wfile)

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path.startswith("/live/"):
            token = path.removeprefix("/live/")
            job = live_photo_job_by_token(token)
            if not job:
                self.send_error(404, "Live Photo handoff expired")
                return
            self.send_live_photo_handoff(token, job)
            return
        if path.startswith("/api/live-photo/download/"):
            token = path.removeprefix("/api/live-photo/download/")
            job = live_photo_job_by_token(token)
            if not job:
                self.send_error(404, "Live Photo handoff expired")
                return
            self.send_live_photo_archive(job)
            return
        if path.startswith("/api/live-photo/batch-download/"):
            token = path.removeprefix("/api/live-photo/batch-download/")
            batch = live_photo_batch_by_token(token)
            if not batch:
                self.send_error(404, "Batch export expired")
                return
            self.send_live_photo_archive(batch)
            return
        client_ip = str(self.client_address[0])
        if client_ip not in {"127.0.0.1", "::1"}:
            self.send_error(403, "Local handoff only")
            return
        if path == "/api/wechat/status":
            self.send_json(200, wechat_status())
            return
        if path == "/api/live-photo/status":
            self.send_json(200, live_photo_status())
            return
        if path == "/api/import/status":
            self.send_json(200, import_service_status())
            return
        super().do_GET()

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path not in {
            "/api/wechat/drafts",
            "/api/import/link",
            "/api/live-photo/render",
            "/api/live-photo/reveal",
            "/api/live-photo/airdrop",
            "/api/live-photo/batch",
            "/api/live-photo/batch-reveal",
            "/api/live-photo/batch-airdrop",
        }:
            self.send_json(404, {"ok": False, "error": "接口不存在。"})
            return
        if str(self.client_address[0]) not in {"127.0.0.1", "::1"}:
            self.send_json(403, {"ok": False, "error": "只允许在当前 Mac 上生成和管理发布包。"})
            return
        origin = str(self.headers.get("Origin", ""))
        if origin not in ALLOWED_ORIGINS:
            self.send_json(403, {"ok": False, "error": "只允许从本机写了就发页面同步。"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if path == "/api/live-photo/render":
            request_limit = MAX_LIVE_PHOTO_REQUEST_BYTES + MAX_LIVE_OVERLAY_BYTES + 1024 * 1024
        elif path == "/api/live-photo/batch":
            request_limit = MAX_BATCH_EXPORT_BYTES
        else:
            request_limit = MAX_REQUEST_BYTES
        if length <= 0 or length > request_limit:
            if path == "/api/live-photo/render":
                message = "视频上传内容为空或超过 350MB。"
            elif path == "/api/live-photo/batch":
                message = "批量导出内容为空或超过 300MB。"
            else:
                message = "同步内容为空或超过 80MB。"
            self.send_json(413, {"ok": False, "error": message})
            return
        try:
            if path in {"/api/live-photo/render", "/api/live-photo/batch"}:
                content_type = str(self.headers.get("Content-Type", ""))
                if not content_type.lower().startswith("multipart/form-data"):
                    raise ValueError("实况导出请求格式错误。")
                if not LIVE_PHOTO_LOCK.acquire(blocking=False):
                    self.send_json(409, {"ok": False, "error": "已有实况导出正在处理，请稍后再试。"})
                    return
                try:
                    form = parse_multipart_form(self.rfile, self.headers, content_type, length)
                    result = render_live_photo(form) if path == "/api/live-photo/render" else prepare_live_photo_batch(form)
                finally:
                    LIVE_PHOTO_LOCK.release()
            else:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("请求格式错误。")
                if path == "/api/live-photo/reveal":
                    result = reveal_live_photo(str(payload.get("job_id", "")))
                elif path == "/api/live-photo/airdrop":
                    result = airdrop_live_photo(str(payload.get("job_id", "")))
                elif path == "/api/live-photo/batch-reveal":
                    result = reveal_live_photo_batch(str(payload.get("batch_id", "")))
                elif path == "/api/live-photo/batch-airdrop":
                    result = airdrop_live_photo_batch(str(payload.get("batch_id", "")))
                elif path == "/api/import/link":
                    result = fetch_import_link(payload)
                else:
                    result = sync_wechat_draft(payload)
        except subprocess.TimeoutExpired:
            message = "实况照片处理超时，没有生成发布包。" if path.startswith("/api/live-photo/") else "同步等待超时，请稍后检查公众号草稿箱。"
            self.send_json(504, {"ok": False, "error": message})
            return
        except (UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
            self.send_json(400, {"ok": False, "error": redact_error(str(exc))})
            return
        except Exception as exc:
            self.log_message("%s failed: %s", path, redact_error(str(exc)))
            message = "本机实况照片服务异常，没有生成发布包。" if path.startswith("/api/live-photo/") else "本机同步服务异常，没有确认草稿写入。"
            self.send_json(500, {"ok": False, "error": message})
            return
        self.send_json(200, result)

    def log_message(self, format_string: str, *args: Any) -> None:
        sys.stderr.write(f"[write-then-publish] {format_string % args}\n")


def main() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", 5173), AppHandler)
    print("写了就发已启动：http://127.0.0.1:5173/", flush=True)
    lan_ip = local_lan_ip()
    if lan_ip:
        print(f"手机交接地址：http://{lan_ip}:5173/（只开放带随机口令的实况领取页）", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
