"""Logins for ASHAs and ANMs (supervisors): mobile number + 4-digit PIN -> signed token.

- Demo accounts only (synthetic people), seeded at start-up. PINs come from DEMO_ASHA_PIN and
  DEMO_ANM_PIN; an empty PIN switches those accounts off.
- The token is HMAC-signed (no server session), valid 30 days, so a phone that was offline for a
  week can still sync. The phone also keeps a salted hash of the PIN, so login works offline.
- Each ASHA belongs to one ANM. An ANM sees only her own ASHAs' visits.
- Wrong PINs: 5 in a minute lock that account for a minute; 30 in a minute lock every login.
"""
import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict, deque

from .config import get_settings
from .db import connect, is_postgres

TOKEN_DAYS = 30
FAILS_PER_ACCOUNT = 5
FAILS_TOTAL = 30

# Synthetic demo people. Phone numbers are fake (90000 00xxx).
DEMO_USERS = [
    {"id": "anm-1", "name": "Jayanthi", "role": "anm", "phone": "9000000100", "anm_id": None, "area": "Kilnallur PHC"},
    {"id": "asha-1", "name": "Selvi", "role": "asha", "phone": "9000000001", "anm_id": "anm-1", "area": "Kilnallur Pudur"},
    {"id": "asha-2", "name": "Valli", "role": "asha", "phone": "9000000002", "anm_id": "anm-1", "area": "Melnallur"},
    {"id": "anm-2", "name": "Sumathi", "role": "anm", "phone": "9000000200", "anm_id": None, "area": "Periyur PHC"},
    {"id": "asha-3", "name": "Malar", "role": "asha", "phone": "9000000003", "anm_id": "anm-2", "area": "Periyur"},
]


class AuthError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def hash_pin(pin: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", pin.encode(), salt.encode(), 100_000).hex()


def _pin_for(role: str) -> str:
    s = get_settings()
    return s.demo_anm_pin if role == "anm" else s.demo_asha_pin


def seed_users() -> None:
    """Create or refresh the demo accounts (a changed PIN in the environment takes effect)."""
    with connect() as conn:
        for u in DEMO_USERS:
            pin = _pin_for(u["role"])
            row = conn.execute("SELECT salt, pin_hash FROM users WHERE id = ?", (u["id"],)).fetchone()
            salt = row["salt"] if row else secrets.token_hex(8)
            pin_hash = hash_pin(pin, salt) if pin else ""
            if row:
                conn.execute(
                    "UPDATE users SET name = ?, role = ?, phone = ?, anm_id = ?, area = ?, pin_hash = ? WHERE id = ?",
                    (u["name"], u["role"], u["phone"], u["anm_id"], u["area"], pin_hash, u["id"]),
                )
            else:
                conn.execute(
                    "INSERT INTO users (id, name, role, phone, anm_id, area, salt, pin_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (u["id"], u["name"], u["role"], u["phone"], u["anm_id"], u["area"], salt, pin_hash),
                )


def _secret() -> bytes:
    """AUTH_SECRET if set; else a random one kept in the database, so tokens survive restarts."""
    configured = get_settings().auth_secret
    if configured:
        return configured.encode()
    with connect() as conn:
        row = conn.execute("SELECT value FROM app_meta WHERE key = 'auth_secret'").fetchone()
        if row:
            return row["value"].encode()
        value = secrets.token_hex(32)
        conflict = "ON CONFLICT (key) DO NOTHING" if is_postgres() else "ON CONFLICT(key) DO NOTHING"
        conn.execute(f"INSERT INTO app_meta (key, value) VALUES (?, ?) {conflict}", ("auth_secret", value))
        return conn.execute("SELECT value FROM app_meta WHERE key = 'auth_secret'").fetchone()["value"].encode()


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def public_user(row) -> dict:
    return {k: row[k] for k in ("id", "name", "role", "phone", "anm_id", "area")}


def make_token(user: dict, now: float | None = None) -> str:
    payload = {"sub": user["id"], "role": user["role"], "name": user["name"], "anm": user["anm_id"], "exp": int((now or time.time()) + TOKEN_DAYS * 86400)}
    body = _b64(json.dumps(payload, separators=(",", ":")).encode())
    sig = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{sig}"


def read_token(token: str) -> dict:
    """The token's user ({sub, role, name, anm, exp}); AuthError 401 if missing, forged or old."""
    try:
        body, sig = token.split(".")
        good = _b64(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, good):
            raise ValueError
        payload = json.loads(_unb64(body))
    except (ValueError, TypeError):
        raise AuthError(401, "Please log in again") from None
    if payload.get("exp", 0) < time.time():
        raise AuthError(401, "Login expired: please log in again")
    return payload


_fails: dict[str, deque] = defaultdict(deque)


def _recent(q: deque, now: float) -> int:
    while q and now - q[0] > 60:
        q.popleft()
    return len(q)


def login(phone: str, pin: str) -> dict:
    """{token, user} for a right mobile number + PIN."""
    phone = "".join(ch for ch in str(phone) if ch.isdigit())[-10:]
    now = time.monotonic()
    if _recent(_fails["*"], now) >= FAILS_TOTAL or _recent(_fails[phone], now) >= FAILS_PER_ACCOUNT:
        raise AuthError(429, "Too many wrong PINs: wait a minute")
    with connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE phone = ?", (phone,)).fetchone()
    ok = bool(row and row["pin_hash"] and pin and hmac.compare_digest(hash_pin(str(pin), row["salt"]), row["pin_hash"]))
    if not ok:
        _fails["*"].append(now)
        _fails[phone].append(now)
        raise AuthError(401, "Wrong mobile number or PIN")
    user = public_user(row)
    return {"token": make_token(user), "user": user}


def ashas_of(anm_id: str) -> list[dict]:
    with connect() as conn:
        rows = conn.execute("SELECT * FROM users WHERE role = 'asha' AND anm_id = ? ORDER BY name", (anm_id,)).fetchall()
    return [public_user(r) for r in rows]


def demo_accounts() -> list[dict]:
    """Shown on the login screen (demo only): name, role, area, phone and the demo PIN, so judges
    and mentors can log in. Synthetic people only."""
    return [{**{k: u[k] for k in ("name", "role", "phone", "area")}, "pin": _pin_for(u["role"])} for u in DEMO_USERS if _pin_for(u["role"])]
