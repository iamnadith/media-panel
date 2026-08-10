#!/usr/bin/env python3
"""Resumable folder uploader for media-panel's Drive multipart API.

Uploads are staged only. The worker remains responsible for registration.
Credentials are never written to the state file.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import mimetypes
import os
import re
import shutil
import threading
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


STATE_VERSION = 1
DEFAULT_STATE_NAME = "upload-data.json"
DEFAULT_STATE_PATH = Path(__file__).resolve().parent / DEFAULT_STATE_NAME
PRINT_LOCK = threading.Lock()


class UploadError(RuntimeError):
    pass


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def format_bytes(value: int) -> str:
    amount = float(value)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if amount < 1024 or unit == "TB":
            return f"{amount:.1f} {unit}"
        amount /= 1024
    return f"{amount:.1f} TB"


def log(message: str) -> None:
    with PRINT_LOCK:
        print(message, flush=True)


def sanitize_file_name(name: str) -> str:
    path = Path(name)
    extension = re.sub(r"[^a-zA-Z0-9]", "", path.suffix.lstrip("."))[:8]
    stem = re.sub(r"[^a-zA-Z0-9._@-]+", "-", path.stem)
    stem = re.sub(r"\.{2,}", ".", stem).strip("-._@")[:120]
    if not stem or not re.match(r"^[a-zA-Z0-9]", stem):
        stem = uuid.uuid4().hex[:12]
    return f"{stem}.{extension.lower()}" if extension else stem


class StateStore:
    def __init__(self, path: Path, folder: Path, base_url: str) -> None:
        self.path = path
        self.backup_path = path.with_name(f"{path.name}.bak")
        if path.exists() or self.backup_path.exists():
            try:
                self.data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                self.data = json.loads(
                    self.backup_path.read_text(encoding="utf-8")
                )
                log(f"Recovered upload state from {self.backup_path}")
            if self.data.get("version") != STATE_VERSION:
                raise UploadError(f"Unsupported state version in {path}")
            recorded_folder = Path(str(self.data.get("folder", ""))).resolve()
            if recorded_folder != folder:
                raise UploadError(
                    f"{path} tracks {recorded_folder}, not {folder}. "
                    "Use --state with a different data file for another folder."
                )
            recorded_url = str(self.data.get("base_url", "")).rstrip("/")
            if recorded_url and recorded_url != base_url.rstrip("/"):
                raise UploadError(
                    f"{path} tracks {recorded_url}, not {base_url}. "
                    "Use the original URL or a different --state file."
                )
        else:
            self.data = {
                "version": STATE_VERSION,
                "folder": str(folder),
                "base_url": base_url,
                "created_at": utc_now(),
                "updated_at": utc_now(),
                "files": {},
            }

    def save(self) -> None:
        self.data["updated_at"] = utc_now()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_name(f"{self.path.name}.tmp")
        with temporary.open("w", encoding="utf-8", newline="\n") as output:
            json.dump(self.data, output, indent=2, sort_keys=True)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        if self.path.exists():
            shutil.copy2(self.path, self.backup_path)
        os.replace(temporary, self.path)


class StateLock:
    def __init__(self, state_path: Path) -> None:
        self.path = state_path.with_name(f"{state_path.name}.lock")
        self.acquired = False

    def __enter__(self) -> "StateLock":
        self.path.parent.mkdir(parents=True, exist_ok=True)
        descriptor: int | None = None
        for attempt in range(2):
            try:
                descriptor = os.open(
                    self.path,
                    os.O_CREAT | os.O_EXCL | os.O_WRONLY,
                )
                break
            except FileExistsError as error:
                try:
                    details = self.path.read_text(encoding="utf-8").strip()
                    match = re.search(r"PID\s+(\d+)", details)
                    pid = int(match.group(1)) if match else None
                    if attempt == 0 and pid and not process_is_running(pid):
                        self.path.unlink()
                        log(f"Removed stale uploader lock for PID {pid}")
                        continue
                except OSError:
                    details = "another uploader process"
                raise UploadError(
                    f"Uploader state is already locked by {details}. "
                    f"If no uploader is running, remove {self.path}."
                ) from error
        if descriptor is None:
            raise UploadError(f"Unable to acquire uploader lock {self.path}")
        with os.fdopen(descriptor, "w", encoding="utf-8") as lock_file:
            lock_file.write(f"PID {os.getpid()} since {utc_now()}\n")
            lock_file.flush()
            os.fsync(lock_file.fileno())
        self.acquired = True
        return self

    def __exit__(self, *_args: object) -> None:
        if self.acquired:
            try:
                self.path.unlink()
            except FileNotFoundError:
                pass


def process_is_running(pid: int) -> bool:
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except OSError:
        return False


class PanelClient:
    def __init__(self, base_url: str, cookie: str, timeout: int) -> None:
        self.endpoint = f"{base_url.rstrip('/')}/api/storage/multipart"
        self.cookie = cookie.strip()
        self.timeout = timeout

    def multipart(self, payload: dict[str, Any]) -> dict[str, Any]:
        request = urllib.request.Request(
            self.endpoint,
            data=json.dumps(payload).encode("utf-8"),
            method="POST",
            headers={
                "Content-Type": "application/json",
                "Cookie": self.cookie,
                "User-Agent": "media-panel-folder-uploader/1",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                body = response.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as error:
            body = error.read().decode("utf-8", errors="replace")
            raise UploadError(
                f"Panel API returned HTTP {error.code}: {body or error.reason}"
            ) from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise UploadError(f"Unable to reach panel API: {error}") from error
        try:
            data = json.loads(body or "{}")
        except json.JSONDecodeError as error:
            raise UploadError(f"Panel API returned invalid JSON: {body[:300]}") from error
        if data.get("error"):
            raise UploadError(str(data["error"]))
        return data


def put_part(
    client: PanelClient,
    file_path: Path,
    key: str,
    upload_id: str,
    part_number: int,
    start: int,
    length: int,
    retries: int,
) -> tuple[int, str, int]:
    last_error: Exception | None = None
    for attempt in range(retries + 1):
        try:
            part = client.multipart({
                "action": "part",
                "key": key,
                "uploadId": upload_id,
                "partNumber": part_number,
            })
            url = part.get("url")
            if not url:
                raise UploadError(f"No upload URL returned for part {part_number}")
            with file_path.open("rb") as source:
                source.seek(start)
                payload = source.read(length)
            if len(payload) != length:
                raise UploadError(
                    f"Part {part_number} read {len(payload)} bytes; expected {length}"
                )
            request = urllib.request.Request(
                str(url),
                data=payload,
                method="PUT",
                headers={"Content-Length": str(length)},
            )
            with urllib.request.urlopen(request, timeout=client.timeout) as response:
                response.read()
                etag = response.headers.get("ETag", "").strip()
            if not etag:
                raise UploadError(f"Part {part_number} completed without an ETag")
            return part_number, etag, length
        except Exception as error:
            last_error = error
            if attempt < retries:
                time.sleep(min(2 ** attempt, 8))
    raise UploadError(f"Part {part_number} failed: {last_error}")


def discover_files(
    folder: Path,
    state_path: Path,
    recursive: bool,
    cookie_path: Path | None = None,
) -> list[Path]:
    candidates = folder.rglob("*") if recursive else folder.glob("*")
    excluded = {
        state_path.resolve(),
        state_path.with_name(f"{state_path.name}.tmp").resolve(),
        state_path.with_name(f"{state_path.name}.bak").resolve(),
        state_path.with_name(f"{state_path.name}.lock").resolve(),
    }
    if cookie_path:
        excluded.add(cookie_path.resolve())
    return sorted(
        path for path in candidates
        if path.is_file()
        and not path.is_symlink()
        and path.resolve() not in excluded
    )


def source_matches_record(path: Path, record: dict[str, Any]) -> bool:
    stat = path.stat()
    fingerprint = record["fingerprint"]
    return (
        stat.st_size == int(fingerprint["size"])
        and stat.st_mtime_ns == int(fingerprint["mtime_ns"])
    )


def sync_manifest(store: StateStore, folder: Path, files: list[Path]) -> None:
    records: dict[str, dict[str, Any]] = store.data["files"]
    discovered: set[str] = set()
    for path in files:
        relative = path.relative_to(folder).as_posix()
        discovered.add(relative)
        stat = path.stat()
        fingerprint = {"size": stat.st_size, "mtime_ns": stat.st_mtime_ns}
        record = records.get(relative)
        if record and record.get("fingerprint") == fingerprint:
            record["present"] = True
            continue
        history = list(record.get("history", [])) if record else []
        if record:
            history.append({
                key: record.get(key)
                for key in (
                    "fingerprint",
                    "key",
                    "status",
                    "uploaded_bytes",
                    "attempts",
                    "completed_at",
                    "last_error",
                )
            })
        upload_token = uuid.uuid4().hex
        records[relative] = {
            "source": relative,
            "fingerprint": fingerprint,
            "content_type": mimetypes.guess_type(path.name)[0]
                or "application/octet-stream",
            "key": f"uploads/{upload_token}/{sanitize_file_name(path.name)}",
            "status": "pending",
            "present": True,
            "attempts": 0,
            "uploaded_bytes": 0,
            "parts": {},
            "history": history,
            "created_at": utc_now(),
        }
    for relative, record in records.items():
        if relative not in discovered:
            record["present"] = False
    store.save()


def upload_file(
    client: PanelClient,
    store: StateStore,
    folder: Path,
    record: dict[str, Any],
    part_size: int,
    part_workers: int,
    part_retries: int,
) -> None:
    path = folder / record["source"]
    if not source_matches_record(path, record):
        raise UploadError("Source file changed; it will be restarted next round")
    size = int(record["fingerprint"]["size"])
    record["attempts"] = int(record.get("attempts", 0)) + 1
    record.update(status="uploading", last_error=None, updated_at=utc_now())
    store.save()

    if not record.get("upload_id"):
        started = client.multipart({
            "action": "start",
            "key": record["key"],
            "contentType": record["content_type"],
        })
        upload_id = started.get("uploadId")
        if not upload_id:
            raise UploadError("Multipart start did not return an uploadId")
        record["upload_id"] = upload_id
        store.save()

    upload_id = str(record["upload_id"])
    part_count = max(1, (size + part_size - 1) // part_size)
    completed: dict[str, dict[str, Any]] = record.setdefault("parts", {})
    plans: list[tuple[int, int, int]] = []
    for index in range(part_count):
        part_number = index + 1
        if str(part_number) in completed:
            continue
        start = index * part_size
        plans.append((part_number, start, max(0, min(part_size, size - start))))

    completed_bytes = sum(int(part.get("size", 0)) for part in completed.values())
    log(
        f"UPLOAD {record['source']} "
        f"({format_bytes(completed_bytes)}/{format_bytes(size)})"
    )
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, part_workers)) as pool:
        futures = {
            pool.submit(
                put_part,
                client,
                path,
                record["key"],
                upload_id,
                part_number,
                start,
                length,
                part_retries,
            ): part_number
            for part_number, start, length in plans
        }
        failures: list[Exception] = []
        for future in concurrent.futures.as_completed(futures):
            try:
                part_number, etag, length = future.result()
                completed[str(part_number)] = {"etag": etag, "size": length}
                completed_bytes += length
                record["uploaded_bytes"] = min(size, completed_bytes)
                record["updated_at"] = utc_now()
                store.save()
                percent = 100 if size == 0 else completed_bytes * 100 / size
                log(
                    f"  {record['source']}: {percent:6.2f}% "
                    f"({format_bytes(completed_bytes)}/{format_bytes(size)})"
                )
            except Exception as error:
                failures.append(error)
        if failures:
            raise UploadError(
                f"{len(failures)} part(s) failed; completed parts were saved. "
                f"First error: {failures[0]}"
            )

    parts = []
    for part_number in range(1, part_count + 1):
        part = completed.get(str(part_number))
        if not part:
            raise UploadError(f"Missing completed part {part_number}")
        parts.append({"partNumber": part_number, "etag": part["etag"]})
    if not source_matches_record(path, record):
        raise UploadError("Source file changed before completion")
    # Only the storage completion response is authoritative. Registration is
    # intentionally left to the independent worker scan.
    completion = client.multipart({
        "action": "complete",
        "key": record["key"],
        "uploadId": upload_id,
        "parts": parts,
    })
    record.update(
        status="uploaded",
        uploaded_bytes=size,
        completed_at=utc_now(),
        updated_at=utc_now(),
        status_message="Uploaded; awaiting worker scan",
        storage_confirmation=completion,
        last_error=None,
    )
    store.save()
    log(f"DONE   {record['source']} ({format_bytes(size)})")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Upload every file in a folder with persistent resume state."
    )
    parser.add_argument("folder", type=Path, help="Folder containing files")
    parser.add_argument(
        "--base-url",
        default=os.getenv("MEDIA_PANEL_URL", ""),
        help="Media-panel URL (or MEDIA_PANEL_URL)",
    )
    parser.add_argument(
        "--cookie",
        default=os.getenv("MEDIA_PANEL_COOKIE", ""),
        help="Authenticated Cookie header (or MEDIA_PANEL_COOKIE)",
    )
    parser.add_argument("--cookie-file", type=Path)
    parser.add_argument("--state", type=Path, help="JSON state file path")
    parser.add_argument("--recursive", action="store_true")
    parser.add_argument("--part-size-mb", type=int, default=8)
    parser.add_argument("--part-workers", type=int, default=4)
    parser.add_argument("--part-retries", type=int, default=3)
    parser.add_argument("--request-timeout", type=int, default=120)
    parser.add_argument(
        "--max-rounds",
        type=int,
        default=5,
        help="Retry rounds for failed files; 0 retries until all finish",
    )
    parser.add_argument("--retry-delay", type=int, default=20)
    parser.add_argument("--dry-run", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    folder = args.folder.expanduser().resolve()
    if not folder.is_dir():
        raise UploadError(f"Folder does not exist: {folder}")
    state_path = (args.state or DEFAULT_STATE_PATH).expanduser().resolve()
    cookie_path = args.cookie_file.expanduser().resolve() if args.cookie_file else None
    files = discover_files(folder, state_path, args.recursive, cookie_path)
    if args.dry_run:
        log(f"Found {len(files)} file(s) in {folder}")
        for path in files:
            log(f"  {path.relative_to(folder)} ({format_bytes(path.stat().st_size)})")
        return 0
    if not args.base_url:
        raise UploadError("Set --base-url or MEDIA_PANEL_URL")
    cookie = args.cookie
    if cookie_path:
        cookie = cookie_path.read_text(encoding="utf-8").strip()
    if not cookie:
        raise UploadError(
            "Set --cookie, --cookie-file, or MEDIA_PANEL_COOKIE to an "
            "authenticated browser Cookie header"
        )
    cookie = re.sub(r"^cookie\s*:\s*", "", cookie.strip(), flags=re.I)
    if args.part_size_mb < 5:
        raise UploadError("--part-size-mb must be at least 5")

    with StateLock(state_path):
        return run_uploads(args, folder, state_path, cookie_path, files, cookie)


def run_uploads(
    args: argparse.Namespace,
    folder: Path,
    state_path: Path,
    cookie_path: Path | None,
    files: list[Path],
    cookie: str,
) -> int:
    store = StateStore(state_path, folder, args.base_url.rstrip("/"))
    sync_manifest(store, folder, files)
    client = PanelClient(args.base_url, cookie, args.request_timeout)
    round_number = 0
    while True:
        round_number += 1
        # Include files added during a long run and restart any file whose
        # bytes changed since its manifest entry was created.
        sync_manifest(
            store,
            folder,
            discover_files(folder, state_path, args.recursive, cookie_path),
        )
        pending = [
            record for record in store.data["files"].values()
            if record.get("present") and record.get("status") != "uploaded"
        ]
        if not pending:
            total = sum(
                1 for record in store.data["files"].values()
                if record.get("present")
            )
            log(f"All {total} file(s) uploaded; awaiting worker scan.")
            return 0
        log(f"Round {round_number}: {len(pending)} file(s) remaining")
        for record in pending:
            try:
                upload_file(
                    client,
                    store,
                    folder,
                    record,
                    args.part_size_mb * 1024 * 1024,
                    args.part_workers,
                    args.part_retries,
                )
            except KeyboardInterrupt:
                record.update(status="interrupted", updated_at=utc_now())
                store.save()
                raise
            except Exception as error:
                error_message = str(error)
                normalized_error = error_message.lower().replace(" ", "")
                if any(marker in normalized_error for marker in (
                    "nosuchupload",
                    "invaliduploadid",
                    "uploaddoesnotexist",
                    "multipartuploadnotfound",
                )):
                    # Storage discarded the old multipart session. Retain the
                    # stable destination key but start its parts again.
                    record.pop("upload_id", None)
                    record["parts"] = {}
                    record["uploaded_bytes"] = 0
                record.update(
                    status="error",
                    last_error=error_message,
                    updated_at=utc_now(),
                )
                store.save()
                log(f"ERROR  {record['source']}: {error}")
                continue
        remaining = [
            record for record in store.data["files"].values()
            if record.get("present") and record.get("status") != "uploaded"
        ]
        if not remaining:
            continue
        if args.max_rounds > 0 and round_number >= args.max_rounds:
            log(
                f"{len(remaining)} file(s) still failed after {round_number} "
                f"round(s). Re-run the same command to resume."
            )
            return 1
        log(f"Retrying unfinished files in {args.retry_delay} seconds...")
        time.sleep(max(1, args.retry_delay))


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        log("Interrupted. Completed parts are saved; run again to resume.")
        raise SystemExit(130)
    except (UploadError, OSError, json.JSONDecodeError) as error:
        log(f"Fatal: {error}")
        raise SystemExit(2)
