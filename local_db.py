"""
Local/offline database for development without Supabase credentials.

This module implements the small part of the Supabase client API that main.py
uses (tables, query builder, storage).  It stores rows in a JSON file next to
this script and files in `.local_storage/`, so the backend, the mobile app and
all test scripts work without an internet connection or a Supabase account.

Enable it by setting LOCAL_DB=1 in .env (it is also auto-enabled when the
SUPABASE_URL / SUPABASE_KEY values are still the .env.example placeholders).
"""
import copy
import json
import os
import threading
import uuid
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
# LOCAL_DB_PATH lets a deployed server point this file at a mounted persistent
# disk (e.g. /var/data/local_db.json on Render) so accounts survive restarts.
DATA_FILE = os.path.abspath(os.getenv("LOCAL_DB_PATH", "").strip()) if os.getenv("LOCAL_DB_PATH", "").strip() else os.path.join(ROOT, ".local_db.json")
STORAGE_DIR = os.getenv("LOCAL_STORAGE_PATH", "").strip() or os.path.join(os.path.dirname(DATA_FILE), ".local_storage")
LOCK = threading.RLock()

TABLES = (
    "users", "emergency_contacts", "sos_alerts", "location_history",
    "incident_reports", "safety_checkins",
)


def _now():
    return datetime.now(timezone.utc).isoformat()


def _uid():
    return str(uuid.uuid4())


# Defaults mirror schema.sql so responses contain the same fields.
DEFAULTS = {
    "users": lambda: {
        "id": _uid(), "name": "User", "phone": "", "email": None,
        "password_hash": "", "fcm_token": None, "created_at": _now(),
        "updated_at": _now(), "email_verified": False,
        "verification_token": None, "verification_expires": None,
        "reset_token": None, "reset_expires": None, "blood_group": None,
        "medical_info": None, "emergency_notes": None, "address": None,
        "profile_photo_url": None, "phone_verified": False,
        "otp_hash": None, "otp_expires": None, "otp_attempts": 0,
        "google_id": None, "role": "user",
    },
    "emergency_contacts": lambda: {
        "id": _uid(), "user_id": "", "name": "", "phone": "",
        "relation": "", "created_at": _now(),
        "is_priority": False, "is_guardian": False,
    },
    "sos_alerts": lambda: {
        "id": _uid(), "user_id": "", "trigger_type": "button",
        "status": "active", "track_token": "", "lat": None, "lng": None,
        "started_at": _now(), "ended_at": None,
    },
    "location_history": lambda: {
        "id": 0, "alert_id": "", "lat": 0, "lng": 0, "ts": _now(),
    },
    "incident_reports": lambda: {
        "id": _uid(), "user_id": "", "alert_id": None, "description": "",
        "media_url": None, "media_type": None, "created_at": _now(),
        "lat": None, "lng": None, "status": "open", "is_anonymous": False,
    },
    "safety_checkins": lambda: {
        "id": _uid(), "user_id": "", "lat": 0, "lng": 0, "risk_level": 0,
        "hour": None, "day": None, "crowd": None, "light": None,
        "note": "", "created_at": _now(),
    },
}

UNIQUE = {"users": ("phone",), "sos_alerts": ("track_token",)}


def _load():
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                return data
        except Exception:  # noqa: BLE001 - corrupt file: start fresh
            pass
    return {}


def _mtime():
    try:
        return os.path.getmtime(DATA_FILE)
    except OSError:
        return 0.0


def _state():
    global _ROWS, _COUNTERS, _LAST_MTIME
    with LOCK:
        disk_mtime = _mtime()
        if _ROWS is None or (disk_mtime and disk_mtime > _LAST_MTIME):
            saved = _load()
            _ROWS = {t: saved.get(t, []) for t in TABLES}
            _COUNTERS = saved.get("_counters", {})
            _LAST_MTIME = disk_mtime
        return _ROWS


_ROWS = None
_COUNTERS = {}
_LAST_MTIME = 0.0


def _save():
    global _LAST_MTIME
    with LOCK:
        payload = dict(_state())
        payload["_counters"] = _COUNTERS
        folder = os.path.dirname(DATA_FILE)
        if folder:
            os.makedirs(folder, exist_ok=True)
        tmp = DATA_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1, default=str)
        os.replace(tmp, DATA_FILE)
        _LAST_MTIME = _mtime()


def _copy(row):
    return copy.deepcopy(row)


class Result:
    def __init__(self, data=None, count=None):
        self.data = data or []
        self.count = count


class Query:
    """Small Supabase PostgREST-compatible query builder."""

    def __init__(self, table):
        self.table = table
        self._columns = "*"
        self._filters = []
        self._orders = []
        self._limit = None
        self._count = None
        self._pending = None

    # ---- builder ---------------------------------------------------------
    def select(self, columns="*", count=None):
        self._columns = columns
        self._count = count
        return self

    def eq(self, column, value):
        self._filters.append(lambda r: r.get(column) == value)
        return self

    def ilike(self, column, pattern):
        import re
        raw = str(pattern or "")
        if "%" in raw or "_" in raw:
            rx = re.compile(
                "^" + "".join(".*" if c == "%" else "." if c == "_" else re.escape(c) for c in raw) + "$",
                re.IGNORECASE,
            )
            self._filters.append(lambda r: bool(rx.match(str(r.get(column) or ""))))
        else:
            needle = raw.lower()
            self._filters.append(lambda r: str(r.get(column) or "").lower() == needle)
        return self

    def in_(self, column, values):
        values = set(values or [])
        self._filters.append(lambda r: r.get(column) in values)
        return self

    def order(self, column, desc=False):
        self._orders.append((column, bool(desc)))
        return self

    def limit(self, n):
        self._limit = int(n)
        return self

    # ---- terminal --------------------------------------------------------
    def execute(self):
        if self._pending is not None:
            op, payload = self._pending
            self._pending = None
            if op == "insert":
                return self._do_insert(payload)
            if op == "update":
                return self._do_update(payload)
            if op == "delete":
                return self._do_delete()
        with LOCK:
            rows = _state()[self.table]
            for pred in self._filters:
                rows = [r for r in rows if pred(r)]
            total = len(rows)
            for column, desc in reversed(self._orders):
                rows = sorted(
                    rows,
                    key=lambda r, c=column: (r.get(c) is None, r.get(c)),
                    reverse=desc,
                )
            if self._limit is not None:
                rows = rows[:self._limit]
            if self._columns == "*":
                out = [_copy(r) for r in rows]
            else:
                cols = [c.strip() for c in str(self._columns).split(",")]
                out = [{c: _copy(r.get(c)) for c in cols} for r in rows]
            return Result(out, total if self._count else None)

    def insert(self, payload):
        self._pending = ("insert", payload)
        return self

    def update(self, payload):
        self._pending = ("update", payload)
        return self

    def delete(self):
        self._pending = ("delete", None)
        return self

    def _do_insert(self, payload):
        with LOCK:
            rows = _state()[self.table]
            items = payload if isinstance(payload, list) else [payload]
            added = []
            for item in items:
                row = DEFAULTS[self.table]()
                if self.table == "location_history":
                    n = int(_COUNTERS.get("location_history", 0)) + 1
                    _COUNTERS["location_history"] = n
                    row["id"] = n
                row.update(item)
                for col in UNIQUE.get(self.table, ()):
                    if any(r.get(col) == row.get(col) for r in rows):
                        raise ValueError(f"duplicate value for {col}")
                rows.append(row)
                added.append(_copy(row))
            _save()
            return Result(added)

    def _do_update(self, payload):
        with LOCK:
            rows = _state()[self.table]
            changed = []
            for row in rows:
                if all(pred(row) for pred in self._filters):
                    row.update(payload)
                    changed.append(_copy(row))
            _save()
            return Result(changed)

    def _do_delete(self):
        with LOCK:
            rows = _state()[self.table]
            removed = [r for r in rows if all(pred(r) for pred in self._filters)]
            _state()[self.table] = [r for r in rows if r not in removed]
            _save()
            return Result([_copy(r) for r in removed])


class StorageBucket:
    def __init__(self, name):
        self.name = name
        os.makedirs(STORAGE_DIR, exist_ok=True)

    def upload(self, path, file, file_options=None):
        with LOCK:
            target = os.path.join(STORAGE_DIR, path.replace("/", os.sep))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as fh:
                fh.write(file.read() if hasattr(file, "read") else file)
            return {"Key": path}

    def create_signed_url(self, path, seconds=3600):
        return {"signedURL": f"/local-storage/{path}"}


class Storage:
    def from_(self, name):
        return StorageBucket(name)


class Client:
    def __init__(self):
        self.storage = Storage()

    def table(self, name):
        if name not in TABLES:
            raise ValueError(f"unknown table: {name}")
        return Query(name)


def create_client(*_args, **_kwargs):
    """Same signature as supabase.create_client so main.py can swap it in."""
    return Client()


def local_file(path):
    """Returns an absolute path inside the storage dir, or None if unsafe."""
    target = os.path.abspath(os.path.join(STORAGE_DIR, path.replace("/", os.sep)))
    if not target.startswith(os.path.abspath(STORAGE_DIR) + os.sep):
        return None
    return target if os.path.isfile(target) else None
