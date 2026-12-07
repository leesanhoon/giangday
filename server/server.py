#!/usr/bin/env python3
"""API cho lop hoc giangday.tanninh.id.vn (giao vien dong bo du lieu, tao cau hoi bang AI, giao bai ve nha).

Chi dung thu vien chuan Python (khong can pip). Du lieu: SQLite o data/app.db, anh o data/uploads/.
Chay:  python3 server.py [--port 8098]
Bien moi truong:
  GD_DATA      thu muc du lieu (mac dinh ./data)
  GD_BASE_URL  dia chi cong khai cua API (mac dinh https://giangday-api.tanninh.id.vn)
  GD_SITE_URL  dia chi trang hoc (mac dinh https://giangday.tanninh.id.vn)
  GD_FAKE_LLM=1  tra ve cau hoi mau thay vi goi Hermes (dung cho kiem thu)
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.abspath(os.environ.get("GD_DATA") or os.path.join(ROOT, "data"))
UPLOADS = os.path.join(DATA, "uploads")
TMP = os.path.join(DATA, "tmp")
DB_PATH = os.path.join(DATA, "app.db")
BASE_URL = (os.environ.get("GD_BASE_URL") or "https://giangday-api.tanninh.id.vn").rstrip("/")
SITE_URL = (os.environ.get("GD_SITE_URL") or "https://giangday.tanninh.id.vn").rstrip("/")
FAKE_LLM = os.environ.get("GD_FAKE_LLM") == "1"
HERMES = "/home/leesanhoon/.local/bin/hermes"

ALLOWED_ORIGINS = {"https://giangday.tanninh.id.vn", "http://127.0.0.1:8188", "http://localhost:8188"}
TOKEN_TTL = 30 * 86400
LIMIT_JSON = 200_000
LIMIT_KV_BODY = 2_500_000
LIMIT_KV_VALUE = 2 * 1024 * 1024
LIMIT_AI_BODY = 8 * 1024 * 1024
LIMIT_ASSIGN_BODY = 450_000
LIMIT_PAYLOAD = 400 * 1024
LIMIT_UPLOAD = 1536 * 1024
KV_MAX_KEYS = 20
AI_PER_DAY = 30
AI_TIMEOUT = 150
AI_WAIT = 60
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
SUBJECTS = {"toan": "Toán", "tieng-viet": "Tiếng Việt", "tieng-anh": "Tiếng Anh", "khoa-hoc": "Khoa học",
            "lich-su-dia-ly": "Lịch sử và Địa lý", "dao-duc": "Đạo đức"}
KINDS = ("quiz", "sort", "pairs")
IMG_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
IMG_MIME = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}

_db_lock = threading.Lock()
_ai_lock = threading.Lock()
_rate_lock = threading.Lock()
RATE = {}
SECRET = b""


def now():
    return int(time.time())


def now_ms():
    return int(time.time() * 1000)


def log(*a):
    print(time.strftime("%Y-%m-%d %H:%M:%S"), *a, file=sys.stderr, flush=True)


def sniff_image(b):
    if b[:3] == b"\xff\xd8\xff":
        return "jpg"
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    return None


# ---------------------------------------------------------------- DB
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '',
  pw TEXT NOT NULL, created_at INTEGER);
CREATE TABLE IF NOT EXISTS kv(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL,
  value TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id, key));
CREATE TABLE IF NOT EXISTS assignments(
  code TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, mon TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
  n INTEGER, due INTEGER, closed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS results(
  id INTEGER PRIMARY KEY, code TEXT NOT NULL REFERENCES assignments(code) ON DELETE CASCADE,
  student TEXT NOT NULL, score INTEGER, correct INTEGER, total INTEGER, seconds INTEGER,
  wrong TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL, ip TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS ai_log(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, at INTEGER NOT NULL, kind TEXT, mon TEXT,
  n INTEGER, has_image INTEGER, ms INTEGER, ok INTEGER, items INTEGER, error TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_assign_user ON assignments(user_id, created_at);
CREATE INDEX IF NOT EXISTS ix_results_code ON results(code, at);
CREATE INDEX IF NOT EXISTS ix_ai_user ON ai_log(user_id, at);
"""


def db():
    con = sqlite3.connect(DB_PATH, timeout=10)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys=ON")
    return con


def init_db():
    with db() as con:
        con.execute("PRAGMA journal_mode=WAL")
        con.executescript(SCHEMA)


# ---------------------------------------------------------------- auth
def load_secret():
    p = os.path.join(DATA, "secret.key")
    if not os.path.exists(p):
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_hex(32))
    os.chmod(p, 0o600)
    return open(p).read().strip().encode()


def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + "$" + hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 200_000).hex()


def check_pw(stored, pw):
    try:
        salt, _ = stored.split("$")
    except ValueError:
        return False
    return hmac.compare_digest(hash_pw(pw, salt), stored)


def make_token(uid):
    exp = now() + TOKEN_TTL
    sig = hmac.new(SECRET, f"{uid}.{exp}".encode(), "sha256").hexdigest()
    return f"{uid}.{exp}.{sig}"


def read_token(tok):
    try:
        uid, exp, sig = tok.split(".")
        good = hmac.new(SECRET, f"{uid}.{exp}".encode(), "sha256").hexdigest()
        if hmac.compare_digest(sig, good) and int(exp) > now():
            return int(uid)
    except Exception:
        pass
    return None


def user_out(r):
    return {"id": r["id"], "username": r["username"], "name": r["name"]}


# ---------------------------------------------------------------- AI
PROMPT_HEAD = (
    "Bạn là giáo viên tiểu học lớp 4 (chương trình GDPT 2018), môn {subject}. "
    "Hãy dựa vào nội dung bài học {source} để {task}\n\n"
    "Yêu cầu:\n"
    "- Chỉ dùng kiến thức có trong bài học và đúng với chương trình lớp 4.\n"
    "- Viết tiếng Việt chuẩn, có đầy đủ dấu, câu ngắn gọn, dễ hiểu với học sinh 9–10 tuổi.\n"
    "- Mỗi câu chỉ có MỘT đáp án đúng, không mơ hồ, không gây tranh cãi, không lặp lại.\n"
    "{extra}"
    "- Chỉ trả về JSON hợp lệ theo đúng mẫu dưới đây, không giải thích, không thêm chữ nào khác.\n\n"
    "Mẫu JSON:\n{schema}\n"
)
TASKS = {
    "quiz": ("tạo đúng {n} câu hỏi trắc nghiệm.",
             "- Mỗi câu: \"q\" là câu hỏi (tối đa 90 ký tự), \"a\" là đáp án đúng (tối đa 22 ký tự), "
             "\"w\" là đúng 3 đáp án sai (mỗi đáp án tối đa 22 ký tự), hợp lý nhưng chắc chắn sai, khác nhau và khác đáp án đúng.\n",
             '[{"q": "Câu hỏi?", "a": "Đáp án đúng", "w": ["Sai 1", "Sai 2", "Sai 3"]}]'),
    "sort": ("tạo một trò chơi phân loại gồm đúng {n} thẻ.",
             "- \"name\" là tên trò chơi (tối đa 40 ký tự). \"bins\" là 2 hoặc 3 nhóm (mỗi tên nhóm tối đa 16 ký tự). "
             "\"cards\" gồm đúng {n} thẻ, mỗi thẻ là [nội dung thẻ tối đa 18 ký tự, tên nhóm đúng y hệt một phần tử trong bins]. "
             "Các thẻ không trùng nhau, các nhóm có số thẻ gần bằng nhau.\n"
             "- Trả về mảng JSON chỉ có 1 phần tử.\n",
             '[{"name": "Tên trò chơi", "bins": ["Nhóm A", "Nhóm B"], "cards": [["Thẻ 1", "Nhóm A"], ["Thẻ 2", "Nhóm B"]]}]'),
    "pairs": ("tạo một trò chơi nối cặp gồm đúng {n} cặp.",
              "- \"name\" là tên trò chơi (tối đa 40 ký tự). \"pairs\" gồm đúng {n} cặp [vế trái tối đa 22 ký tự, vế phải tối đa 22 ký tự]. "
              "Các vế trái khác nhau, các vế phải khác nhau, mỗi vế trái chỉ nối được đúng với một vế phải.\n"
              "- Trả về mảng JSON chỉ có 1 phần tử.\n",
              '[{"name": "Tên trò chơi", "pairs": [["Vế trái 1", "Vế phải 1"], ["Vế trái 2", "Vế phải 2"]]}]'),
}


def build_prompt(mon, kind, n, text, has_image):
    task, extra, schema = TASKS[kind]
    if has_image and text:
        source = "(ảnh trang sách đính kèm và văn bản bên dưới)"
    elif has_image:
        source = "(ảnh trang sách đính kèm)"
    else:
        source = "(văn bản bên dưới)"
    p = PROMPT_HEAD.format(subject=SUBJECTS[mon], source=source, task=task.format(n=n),
                           extra=extra.format(n=n), schema=schema)
    if text:
        p += "\nNội dung bài học:\n<<<\n" + text + "\n>>>\n"
    return p


def clean_text(s):
    s = str(s or "").replace("\r\n", "\n")
    s = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", "", s)
    return s.strip()


def extract_json_array(out):
    """Tim mang JSON dau tien hop le trong stdout (co the nam trong ```json ...```)."""
    i = out.find("[")
    while i != -1:
        depth, in_str, esc = 0, False, False
        for j in range(i, len(out)):
            c = out[j]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
            elif c == '"':
                in_str = True
            elif c == "[":
                depth += 1
            elif c == "]":
                depth -= 1
                if depth == 0:
                    try:
                        v = json.loads(out[i:j + 1])
                        if isinstance(v, list):
                            return v
                    except ValueError:
                        pass
                    break
        i = out.find("[", i + 1)
    return None


def s_(v):
    return re.sub(r"\s+", " ", str(v)).strip() if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def validate_quiz(arr, n):
    out, seen = [], set()
    for it in arr if isinstance(arr, list) else []:
        if not isinstance(it, dict):
            continue
        q, a = s_(it.get("q")), s_(it.get("a"))
        if not q or not a or len(q) > 90 or len(a) > 22 or q.lower() in seen:
            continue
        w, wl = [], {a.lower()}
        for x in it.get("w") if isinstance(it.get("w"), list) else []:
            x = s_(x)
            if x and len(x) <= 22 and x.lower() not in wl:
                w.append(x)
                wl.add(x.lower())
        if not w:
            continue
        seen.add(q.lower())
        out.append({"q": q, "a": a, "w": w[:3]})
    return out[:n]


def validate_sort(arr, n):
    for st in arr if isinstance(arr, list) else []:
        if not isinstance(st, dict):
            continue
        bins = []
        for b in st.get("bins") if isinstance(st.get("bins"), list) else []:
            b = s_(b)
            if b and len(b) <= 16 and b not in bins:
                bins.append(b)
        if not 2 <= len(bins) <= 3:
            continue
        cards, seen = [], set()
        for c in st.get("cards") if isinstance(st.get("cards"), list) else []:
            if not isinstance(c, list) or len(c) != 2:
                continue
            t, b = s_(c[0]), s_(c[1])
            if not t or len(t) > 18 or b not in bins or t.lower() in seen:
                continue
            seen.add(t.lower())
            cards.append([t, b])
        cards = cards[:max(n, 16)]
        used = {c[1] for c in cards}
        if len(cards) < 4 or len(used) < 2:
            continue
        bins = [b for b in bins if b in used]
        name = s_(st.get("name"))[:40] or "Phân loại"
        return [{"id": "ai-" + secrets.token_hex(4), "name": name, "bins": bins, "cards": cards}]
    return []


def validate_pairs(arr, n):
    for st in arr if isinstance(arr, list) else []:
        if not isinstance(st, dict):
            continue
        pairs, L, R = [], set(), set()
        for p in st.get("pairs") if isinstance(st.get("pairs"), list) else []:
            if not isinstance(p, list) or len(p) != 2:
                continue
            a, b = s_(p[0]), s_(p[1])
            if not a or not b or len(a) > 22 or len(b) > 22 or a.lower() in L or b.lower() in R:
                continue
            L.add(a.lower())
            R.add(b.lower())
            pairs.append([a, b])
        pairs = pairs[:n]
        if len(pairs) < 3:
            continue
        name = s_(st.get("name"))[:40] or "Nối cặp"
        return [{"id": "ai-" + secrets.token_hex(4), "name": name, "pairs": pairs}]
    return []


VALIDATORS = {"quiz": validate_quiz, "sort": validate_sort, "pairs": validate_pairs}


def fake_llm_output(kind, n):
    if kind == "quiz":
        arr = [{"q": f"Phân số nào bằng {i}/{i + 1}? (câu {i})", "a": f"{2 * i}/{2 * i + 2}",
                "w": [f"{i + 1}/{i}", f"{i}/{i + 2}", f"{2 * i}/{2 * i + 2}"]} for i in range(1, n + 1)]
        arr.append({"q": "", "a": "x", "w": ["y"]})  # muc loi -> phai bi loai
    elif kind == "sort":
        cards = [[str(10 + i), "Số chẵn" if i % 2 == 0 else "Số lẻ"] for i in range(n)]
        cards.append(["99", "Nhóm lạ"])  # bin khong ton tai -> loai
        cards.append(["10", "Số chẵn"])  # trung -> loai
        arr = [{"name": "Chẵn hay lẻ", "bins": ["Số chẵn", "Số lẻ"], "cards": cards}]
    else:
        pairs = [[f"{i} × 2", str(i * 2)] for i in range(1, n + 1)]
        pairs.append(["1 × 2", "99"])  # ve trai trung -> loai
        arr = [{"name": "Nhân với 2", "pairs": pairs}]
    return "Đây là kết quả:\n```json\n" + json.dumps(arr, ensure_ascii=False) + "\n```\n\nsession_id: fake\n"


def run_llm(prompt, image_path):
    if FAKE_LLM:
        m = re.search(r"__FAKE__ (\w+) (\d+)", prompt)
        return fake_llm_output(m.group(1), int(m.group(2)))
    cmd = [HERMES, "chat", "-Q", "-q", prompt, "--provider", "anthropic", "-m", "claude-sonnet-4-6",
           "-t", "todo", "--ignore-rules"]
    if image_path:
        cmd += ["--image", image_path]
    env = dict(os.environ)
    env["HOME"] = os.path.expanduser("~") if os.path.expanduser("~") != "~" else "/home/leesanhoon"
    env["PATH"] = "/home/leesanhoon/.local/bin:" + env.get("PATH", "/usr/local/bin:/usr/bin:/bin")
    r = subprocess.run(cmd, cwd=TMP, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                       timeout=AI_TIMEOUT)
    if r.returncode != 0:
        log("hermes exit", r.returncode, (r.stderr or "")[-500:])
    return r.stdout or ""


# ---------------------------------------------------------------- http
class ApiError(Exception):
    def __init__(self, code, msg):
        super().__init__(msg)
        self.code, self.msg = code, msg


class H(BaseHTTPRequestHandler):
    server_version = "giangday-api"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *a):
        sys.stderr.write("%s %s\n" % (self.client_ip(), fmt % a))

    def client_ip(self):
        return self.headers.get("CF-Connecting-IP") or self.client_address[0]

    # -- output
    def cors(self):
        o = self.headers.get("Origin")
        if o in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            return True
        return False

    def send_bytes(self, data, ctype, code=200, headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.cors()
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        if not self._body_done:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def send_json(self, obj, code=200):
        self.send_bytes(json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8", code,
                        {"Cache-Control": "no-store"})

    # -- input
    def length(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            raise ApiError(400, "Content-Length không hợp lệ")
        if n < 0:
            raise ApiError(400, "Content-Length không hợp lệ")
        return n

    def raw(self, limit):
        n = self.length()
        if n > limit:
            raise ApiError(413, "Dữ liệu quá lớn")
        data = self.rfile.read(n) if n else b""
        self._body_done = True
        if len(data) != n:
            raise ApiError(400, "Dữ liệu gửi lên bị gián đoạn")
        return data

    def body(self, limit=LIMIT_JSON):
        raw = self.raw(limit)
        try:
            v = json.loads(raw or b"{}")
        except Exception:
            raise ApiError(400, "JSON không hợp lệ")
        if not isinstance(v, dict):
            raise ApiError(400, "JSON không hợp lệ")
        return v

    def rate(self, name, limit, window, ident=None):
        t = time.time()
        k = (name, ident if ident is not None else self.client_ip())
        with _rate_lock:
            hits = [x for x in RATE.get(k, []) if t - x < window]
            if len(hits) >= limit:
                RATE[k] = hits
                raise ApiError(429, "Thao tác quá nhiều lần, vui lòng thử lại sau")
            hits.append(t)
            RATE[k] = hits
            if len(RATE) > 20000:
                for kk in [kk for kk, v in RATE.items() if not v or t - v[-1] > 86400]:
                    RATE.pop(kk, None)

    def need(self):
        h = self.headers.get("Authorization") or ""
        uid = read_token(h[7:].strip()) if h[:7].lower() == "bearer " else None
        if uid:
            with db() as con:
                r = con.execute("SELECT id,username,name FROM users WHERE id=?", (uid,)).fetchone()
            if r:
                return user_out(r)
        raise ApiError(401, "Cần đăng nhập")

    # -- dispatch
    def handle_any(self, method):
        self._body_done = self.headers.get("Content-Length") in (None, "0") and \
            not self.headers.get("Transfer-Encoding")
        path = unquote(urlparse(self.path).path)
        t0 = time.time()
        try:
            if method == "OPTIONS":
                return self.preflight()
            m = re.match(r"^/u/([0-9a-f]{16}\.(?:jpg|png|webp))$", path)
            if m and method in ("GET", "HEAD"):
                return self.serve_upload(m.group(1))
            if not path.startswith("/api/"):
                raise ApiError(404, "Không tìm thấy")
            res = self.route(method, path.rstrip("/") or "/")
            code = 200
            if isinstance(res, tuple):
                res, code = res
            self.send_json(res, code)
        except ApiError as e:
            self.send_json({"error": e.msg}, e.code)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            import traceback
            traceback.print_exc()
            try:
                self.send_json({"error": "Lỗi máy chủ"}, 500)
            except Exception:
                pass
        finally:
            dt = time.time() - t0
            if dt > 2:
                log(f"slow {method} {path} {dt:.1f}s")

    def do_GET(self):
        self.handle_any("GET")

    def do_HEAD(self):
        self.handle_any("HEAD")

    def do_POST(self):
        self.handle_any("POST")

    def do_PUT(self):
        self.handle_any("PUT")

    def do_DELETE(self):
        self.handle_any("DELETE")

    def do_OPTIONS(self):
        self.handle_any("OPTIONS")

    def preflight(self):
        self.send_response(204)
        if self.cors():
            self.send_header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization,Content-Type")
            self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        if not self._body_done:
            self.send_header("Connection", "close")
            self.close_connection = True
        self.end_headers()

    def serve_upload(self, name):
        fp = os.path.join(UPLOADS, name)
        if not os.path.isfile(fp):
            raise ApiError(404, "Không tìm thấy ảnh")
        with open(fp, "rb") as f:
            data = f.read()
        self.send_bytes(data, IMG_MIME[name.rsplit(".", 1)[1]], 200,
                        {"Cache-Control": "public, max-age=31536000, immutable"})

    # -- routes
    def route(self, m, p):
        if p == "/api/health" and m in ("GET", "HEAD"):
            return {"ok": True}
        if p == "/api/register" and m == "POST":
            return self.register()
        if p == "/api/login" and m == "POST":
            return self.login()
        if p == "/api/me" and m == "GET":
            return {"user": self.need()}
        if p == "/api/password" and m == "POST":
            return self.change_password()
        if p == "/api/kv" and m == "GET":
            return self.kv_get()
        mm = re.match(r"^/api/kv/([^/]+)$", p)
        if mm and m == "PUT":
            return self.kv_put(mm.group(1))
        if p == "/api/upload" and m == "POST":
            return self.upload()
        if p == "/api/ai/questions" and m == "POST":
            return self.ai_questions()
        if p == "/api/assignments":
            if m == "POST":
                return self.assign_create()
            if m == "GET":
                return self.assign_list()
        mm = re.match(r"^/api/assignments/([A-Za-z0-9]{6})(/results|/close)?$", p)
        if mm:
            code, sub = mm.group(1).upper(), mm.group(2)
            if sub == "/results" and m == "GET":
                return self.assign_results(code)
            if sub == "/close" and m == "POST":
                return self.assign_close(code)
            if sub is None and m == "DELETE":
                return self.assign_delete(code)
        mm = re.match(r"^/api/a/([A-Za-z0-9]{6})(/submit)?$", p)
        if mm:
            code = mm.group(1).upper()
            if mm.group(2) is None and m in ("GET", "HEAD"):
                return self.public_get(code)
            if mm.group(2) and m == "POST":
                return self.public_submit(code)
        raise ApiError(404, "Không có API này")

    # ---- auth
    def register(self):
        b = self.body()
        un = str(b.get("username") or "").strip().lower()
        pw = b.get("password") if isinstance(b.get("password"), str) else ""
        name = clean_text(b.get("name")) if isinstance(b.get("name"), str) else ""
        name = re.sub(r"\s+", " ", name)
        if not re.match(r"^[a-z0-9_.]{3,32}$", un):
            raise ApiError(400, "Tên đăng nhập 3–32 ký tự, chỉ gồm chữ thường không dấu, số, dấu chấm, gạch dưới")
        if len(pw) < 6:
            raise ApiError(400, "Mật khẩu cần ít nhất 6 ký tự")
        if len(pw) > 200:
            raise ApiError(400, "Mật khẩu quá dài")
        if len(name) > 60:
            raise ApiError(400, "Tên hiển thị tối đa 60 ký tự")
        self.rate("register", 5, 3600)
        hashed = hash_pw(pw)
        with _db_lock, db() as con:
            if con.execute("SELECT 1 FROM users WHERE username=?", (un,)).fetchone():
                raise ApiError(409, "Tên đăng nhập đã có người dùng")
            cur = con.execute("INSERT INTO users(username,name,pw,created_at) VALUES(?,?,?,?)",
                              (un, name or un, hashed, now()))
            uid = cur.lastrowid
        return {"token": make_token(uid), "user": {"id": uid, "username": un, "name": name or un}}

    def login(self):
        self.rate("login", 10, 600)
        b = self.body()
        un = str(b.get("username") or "").strip().lower()
        pw = b.get("password") if isinstance(b.get("password"), str) else ""
        with db() as con:
            r = con.execute("SELECT * FROM users WHERE username=?", (un,)).fetchone()
        if not r or not check_pw(r["pw"], pw):
            raise ApiError(401, "Sai tên đăng nhập hoặc mật khẩu")
        return {"token": make_token(r["id"]), "user": user_out(r)}

    def change_password(self):
        u = self.need()
        b = self.body()
        old = b.get("old") if isinstance(b.get("old"), str) else ""
        new = b.get("new") if isinstance(b.get("new"), str) else ""
        self.rate("password", 10, 600, ("u", u["id"]))
        if len(new) < 6:
            raise ApiError(400, "Mật khẩu mới cần ít nhất 6 ký tự")
        if len(new) > 200:
            raise ApiError(400, "Mật khẩu quá dài")
        with db() as con:
            r = con.execute("SELECT pw FROM users WHERE id=?", (u["id"],)).fetchone()
        if not check_pw(r["pw"], old):
            raise ApiError(403, "Mật khẩu cũ không đúng")
        with _db_lock, db() as con:
            con.execute("UPDATE users SET pw=? WHERE id=?", (hash_pw(new), u["id"]))
        return {"ok": True}

    # ---- kv
    def kv_get(self):
        u = self.need()
        with db() as con:
            items = {r["key"]: {"value": json.loads(r["value"]), "updated_at": r["updated_at"]}
                     for r in con.execute("SELECT key,value,updated_at FROM kv WHERE user_id=? ORDER BY key", (u["id"],))}
        return {"items": items}

    def kv_put(self, key):
        u = self.need()
        if not re.match(r"^[a-z0-9_-]{1,40}$", key):
            raise ApiError(400, "Khoá không hợp lệ (chỉ a-z, 0-9, _ và -, tối đa 40 ký tự)")
        b = self.body(LIMIT_KV_BODY)
        if "value" not in b:
            raise ApiError(400, "Thiếu trường value")
        val = json.dumps(b["value"], ensure_ascii=False, separators=(",", ":"))
        if len(val.encode()) > LIMIT_KV_VALUE:
            raise ApiError(413, "Dữ liệu quá lớn (tối đa 2 MB)")
        ts = now_ms()
        with _db_lock, db() as con:
            exists = con.execute("SELECT 1 FROM kv WHERE user_id=? AND key=?", (u["id"], key)).fetchone()
            if not exists and con.execute("SELECT COUNT(*) FROM kv WHERE user_id=?", (u["id"],)).fetchone()[0] >= KV_MAX_KEYS:
                raise ApiError(400, f"Đã đạt tối đa {KV_MAX_KEYS} mục dữ liệu")
            con.execute("INSERT INTO kv(user_id,key,value,updated_at) VALUES(?,?,?,?) "
                        "ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                        (u["id"], key, val, ts))
        return {"updated_at": ts}

    # ---- upload
    def upload(self):
        u = self.need()
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype not in IMG_TYPES:
            raise ApiError(415, "Chỉ nhận ảnh JPG, PNG hoặc WEBP")
        n = self.length()
        if n <= 0:
            raise ApiError(400, "Tệp rỗng")
        if n > LIMIT_UPLOAD:
            raise ApiError(413, "Ảnh quá lớn (tối đa 1,5 MB)")
        self.rate("upload", 60, 3600, ("u", u["id"]))
        data = self.raw(LIMIT_UPLOAD)
        ext = sniff_image(data[:16])
        if ext != IMG_TYPES[ctype]:
            raise ApiError(415, "Nội dung tệp không phải ảnh JPG/PNG/WEBP hợp lệ")
        name = f"{secrets.token_hex(8)}.{ext}"
        tmp = os.path.join(UPLOADS, name + ".part")
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, os.path.join(UPLOADS, name))
        return {"url": f"{BASE_URL}/u/{name}"}

    # ---- AI
    def ai_questions(self):
        u = self.need()
        b = self.body(LIMIT_AI_BODY)
        mon, kind = b.get("mon"), b.get("kind")
        if mon not in SUBJECTS:
            raise ApiError(400, "Môn học không hợp lệ")
        if kind not in KINDS:
            raise ApiError(400, "Loại câu hỏi không hợp lệ")
        try:
            n = int(b.get("n") or 10)
        except (TypeError, ValueError):
            raise ApiError(400, "Số câu không hợp lệ")
        n = min(20, max(5, n))
        text = clean_text(b.get("text")) if isinstance(b.get("text"), str) else ""
        text = text[:6000]
        img = None
        if b.get("image"):
            mm = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$", str(b["image"]))
            if not mm:
                raise ApiError(400, "Ảnh không hợp lệ (cần ảnh JPG/PNG/WEBP)")
            try:
                img = base64.b64decode(re.sub(r"\s", "", mm.group(2)), validate=True)
            except Exception:
                raise ApiError(400, "Ảnh không hợp lệ")
            if not sniff_image(img[:16]):
                raise ApiError(400, "Nội dung ảnh không hợp lệ")
        if not text and not img:
            raise ApiError(400, "Cần nhập nội dung bài học hoặc chụp ảnh trang sách")
        with db() as con:
            used = con.execute("SELECT COUNT(*) FROM ai_log WHERE user_id=? AND at>?",
                               (u["id"], now() - 86400)).fetchone()[0]
        if used >= AI_PER_DAY:
            raise ApiError(429, f"Mỗi ngày chỉ tạo được {AI_PER_DAY} lần, hãy thử lại ngày mai")
        prompt = build_prompt(mon, kind, n, text, bool(img))
        if FAKE_LLM:
            prompt += f"\n__FAKE__ {kind} {n}"
        if not _ai_lock.acquire(timeout=AI_WAIT):
            raise ApiError(503, "Máy đang bận, thử lại sau ít phút")
        t0 = time.time()
        img_path, items, err = None, [], ""
        try:
            if img:
                img_path = os.path.join(TMP, f"{secrets.token_hex(8)}.{sniff_image(img[:16])}")
                with open(img_path, "wb") as f:
                    f.write(img)
            try:
                out = run_llm(prompt, img_path)
                items = VALIDATORS[kind](extract_json_array(out) or [], n)
                if not items:
                    err = "invalid: " + out[-300:].replace("\n", " ")
            except subprocess.TimeoutExpired:
                err = "timeout"
        finally:
            _ai_lock.release()
            if img_path:
                try:
                    os.remove(img_path)
                except OSError:
                    pass
        ms = int((time.time() - t0) * 1000)
        with _db_lock, db() as con:
            con.execute("INSERT INTO ai_log(user_id,at,kind,mon,n,has_image,ms,ok,items,error) VALUES(?,?,?,?,?,?,?,?,?,?)",
                        (u["id"], now(), kind, mon, n, 1 if img else 0, ms, 1 if items else 0,
                         len(items[0].get("cards") or items[0].get("pairs") or []) if items and kind != "quiz" else len(items),
                         err[:400]))
        log(f"ai user={u['id']} kind={kind} mon={mon} n={n} image={bool(img)} ms={ms} ok={bool(items)} {err[:120]}")
        if err == "timeout":
            raise ApiError(504, "AI trả lời quá lâu, hãy thử lại")
        if not items:
            raise ApiError(502, "Không tạo được câu hỏi, hãy thử lại")
        return {"items": items, "ms": ms}

    # ---- assignments
    def get_owned(self, con, code, uid):
        a = con.execute("SELECT * FROM assignments WHERE code=?", (code,)).fetchone()
        if not a:
            raise ApiError(404, "Không tìm thấy bài tập")
        if a["user_id"] != uid:
            raise ApiError(403, "Bạn không có quyền với bài tập này")
        return a

    @staticmethod
    def assign_out(a, n_results=None):
        d = {"code": a["code"], "title": a["title"], "mon": a["mon"], "kind": a["kind"], "created_at": a["created_at"],
             "due": a["due"], "n": a["n"], "closed": bool(a["closed"])}
        if n_results is not None:
            d["n_results"] = n_results
        return d

    def assign_create(self):
        u = self.need()
        b = self.body(LIMIT_ASSIGN_BODY)
        title = re.sub(r"\s+", " ", clean_text(b.get("title")) if isinstance(b.get("title"), str) else "")
        if not title:
            raise ApiError(400, "Cần nhập tên bài tập")
        if len(title) > 80:
            raise ApiError(400, "Tên bài tập tối đa 80 ký tự")
        if b.get("mon") not in SUBJECTS:
            raise ApiError(400, "Môn học không hợp lệ")
        if b.get("kind") not in KINDS:
            raise ApiError(400, "Loại bài không hợp lệ")
        payload = b.get("payload")
        if not isinstance(payload, dict):
            raise ApiError(400, "Thiếu nội dung bài tập")
        if b["kind"] == "quiz" and not (isinstance(payload.get("items"), list) and payload["items"]):
            raise ApiError(400, "Bài trắc nghiệm cần có câu hỏi")
        if b["kind"] == "sort" and not (isinstance(payload.get("cards"), list) and isinstance(payload.get("bins"), list)):
            raise ApiError(400, "Bài phân loại thiếu nhóm hoặc thẻ")
        if b["kind"] == "pairs" and not isinstance(payload.get("pairs"), list):
            raise ApiError(400, "Bài nối cặp thiếu các cặp")
        pj = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if len(pj.encode()) > LIMIT_PAYLOAD:
            raise ApiError(413, "Nội dung bài tập quá lớn")
        due = b.get("due")
        if due is not None and (isinstance(due, bool) or not isinstance(due, (int, float))):
            raise ApiError(400, "Hạn nộp không hợp lệ")
        due = int(due) if due else None
        n = b.get("n")
        n = int(n) if isinstance(n, (int, float)) and not isinstance(n, bool) and 0 < n <= 1000 else None
        self.rate("assign", 100, 3600, ("u", u["id"]))
        with _db_lock, db() as con:
            for _ in range(50):
                code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
                if not con.execute("SELECT 1 FROM assignments WHERE code=?", (code,)).fetchone():
                    break
            else:
                raise ApiError(500, "Không tạo được mã bài")
            con.execute("INSERT INTO assignments(code,user_id,title,mon,kind,payload,n,due,closed,created_at) "
                        "VALUES(?,?,?,?,?,?,?,?,0,?)", (code, u["id"], title, b["mon"], b["kind"], pj, n, due, now_ms()))
        return {"code": code, "url": f"{SITE_URL}/bai.html?ma={code}"}

    def assign_list(self):
        u = self.need()
        with db() as con:
            items = [self.assign_out(a, a["nr"]) for a in con.execute(
                "SELECT a.*, (SELECT COUNT(*) FROM results r WHERE r.code=a.code) nr FROM assignments a "
                "WHERE a.user_id=? ORDER BY a.created_at DESC", (u["id"],))]
        return {"items": items}

    def assign_results(self, code):
        u = self.need()
        with db() as con:
            a = self.get_owned(con, code, u["id"])
            res = [{"student": r["student"], "score": r["score"], "correct": r["correct"], "total": r["total"],
                    "seconds": r["seconds"], "wrong": json.loads(r["wrong"]), "at": r["at"]}
                   for r in con.execute("SELECT * FROM results WHERE code=? ORDER BY at, id", (code,))]
        return {"assignment": self.assign_out(a, len(res)), "results": res}

    def assign_close(self, code):
        u = self.need()
        with _db_lock, db() as con:
            a = self.get_owned(con, code, u["id"])
            con.execute("UPDATE assignments SET closed=? WHERE code=?", (0 if a["closed"] else 1, code))
        return {"ok": True, "closed": not a["closed"]}

    def assign_delete(self, code):
        u = self.need()
        with _db_lock, db() as con:
            self.get_owned(con, code, u["id"])
            con.execute("DELETE FROM results WHERE code=?", (code,))
            con.execute("DELETE FROM assignments WHERE code=?", (code,))
        return {"ok": True}

    def public_get(self, code):
        with db() as con:
            a = con.execute("SELECT a.*, u.name tname FROM assignments a JOIN users u ON u.id=a.user_id WHERE a.code=?",
                            (code,)).fetchone()
        if not a:
            raise ApiError(404, "Không tìm thấy bài tập, hãy kiểm tra lại mã")
        return {"code": a["code"], "title": a["title"], "mon": a["mon"], "kind": a["kind"],
                "payload": json.loads(a["payload"]), "n": a["n"], "due": a["due"], "teacher": a["tname"],
                "closed": bool(a["closed"])}

    def public_submit(self, code):
        self.rate("submit", 30, 3600)
        b = self.body()
        student = re.sub(r"\s+", " ", clean_text(b.get("student")) if isinstance(b.get("student"), str) else "")
        if not student:
            raise ApiError(400, "Cần nhập tên học sinh")
        if len(student) > 40:
            raise ApiError(400, "Tên học sinh tối đa 40 ký tự")
        nums = {}
        for k in ("score", "correct", "total", "seconds"):
            v = b.get(k)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not (0 <= v <= 10_000_000):
                raise ApiError(400, f"Giá trị {k} không hợp lệ")
            nums[k] = int(v)
        wrong = b.get("wrong") or []
        if not isinstance(wrong, list) or len(wrong) > 50:
            raise ApiError(400, "Danh sách câu sai không hợp lệ")
        wl = []
        for w in wrong:
            if not isinstance(w, str) or len(w) > 120:
                raise ApiError(400, "Danh sách câu sai không hợp lệ")
            wl.append(clean_text(w))
        with _db_lock, db() as con:
            a = con.execute("SELECT closed,due FROM assignments WHERE code=?", (code,)).fetchone()
            if not a:
                raise ApiError(404, "Không tìm thấy bài tập, hãy kiểm tra lại mã")
            if a["closed"] or (a["due"] and now_ms() > a["due"]):
                raise ApiError(403, "Bài đã hết hạn nộp")
            con.execute("INSERT INTO results(code,student,score,correct,total,seconds,wrong,at,ip) VALUES(?,?,?,?,?,?,?,?,?)",
                        (code, student, nums["score"], nums["correct"], nums["total"], nums["seconds"],
                         json.dumps(wl, ensure_ascii=False), now_ms(), self.client_ip()[:64]))
        return {"ok": True}


def cleanup_tmp():
    for f in os.listdir(TMP):
        try:
            os.remove(os.path.join(TMP, f))
        except OSError:
            pass


def main():
    global SECRET
    for d in (DATA, UPLOADS, TMP):
        os.makedirs(d, exist_ok=True)
    os.chmod(DATA, 0o700)
    SECRET = load_secret()
    init_db()
    cleanup_tmp()
    port = 8098
    if "--port" in sys.argv:
        port = int(sys.argv[sys.argv.index("--port") + 1])
    ThreadingHTTPServer.daemon_threads = True
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    log(f"giangday-api chạy tại http://127.0.0.1:{port} (data={DATA}{', FAKE_LLM' if FAKE_LLM else ''})")
    srv.serve_forever()


if __name__ == "__main__":
    main()
