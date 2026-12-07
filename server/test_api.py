#!/usr/bin/env python3
"""Kiem thu dau-cuoi cho server.py (chi dung thu vien chuan).

Chay: python3 test_api.py
Tu khoi dong server tren cong tam voi thu muc du lieu tam, GD_FAKE_LLM=1.
"""
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ORIGIN = "https://giangday.tanninh.id.vn"
PASSED = []


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def tiny_png():
    raw = b"\x00\xff\x00\x00"  # 1x1 do
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


class R:
    def __init__(self, status, headers, body):
        self.status, self.headers, self.raw = status, headers, body
        try:
            self.json = json.loads(body.decode()) if body else None
        except ValueError:
            self.json = None


def call(base, method, path, data=None, token=None, headers=None, raw=None, origin=ORIGIN, ip=None):
    h = dict(headers or {})
    if origin:
        h["Origin"] = origin
    if token:
        h["Authorization"] = "Bearer " + token
    if ip:
        h["CF-Connecting-IP"] = ip
    body = raw
    if data is not None:
        body = json.dumps(data).encode()
        h.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(base + path, data=body, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return R(r.status, r.headers, r.read())
    except urllib.error.HTTPError as e:
        return R(e.code, e.headers, e.read())


def check(name, cond, info=""):
    if not cond:
        raise AssertionError(f"FAIL: {name} {info}")
    PASSED.append(name)
    print("  ok ", name)


def main():
    tmp = tempfile.mkdtemp(prefix="gdtest-", dir=os.environ.get("TMPDIR"))
    port = free_port()
    base = f"http://127.0.0.1:{port}"
    env = dict(os.environ, GD_DATA=tmp, GD_FAKE_LLM="1", GD_BASE_URL="https://api.example.test",
               GD_SITE_URL="https://site.example.test")
    proc = subprocess.Popen([sys.executable, os.path.join(HERE, "server.py"), "--port", str(port)], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for _ in range(50):
            try:
                if call(base, "GET", "/api/health").status == 200:
                    break
            except OSError:
                time.sleep(0.1)
        run(base, tmp)
        print(f"\nTẤT CẢ {len(PASSED)} KIỂM TRA ĐỀU ĐẠT")
    except AssertionError as e:
        print(e)
        proc.terminate()
        print("---- server log ----")
        print(proc.communicate(timeout=5)[0].decode(errors="replace")[-3000:])
        sys.exit(1)
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)


def run(base, tmp):
    print("health + CORS")
    r = call(base, "GET", "/api/health")
    check("health", r.status == 200 and r.json == {"ok": True})
    check("ACAO on allowed origin", r.headers.get("Access-Control-Allow-Origin") == ORIGIN and r.headers.get("Vary") == "Origin")
    r = call(base, "GET", "/api/health", origin="https://evil.example")
    check("no ACAO for other origin", r.headers.get("Access-Control-Allow-Origin") is None)
    r = call(base, "OPTIONS", "/api/kv/x", origin="http://localhost:8188",
             headers={"Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type"})
    check("preflight 204", r.status == 204)
    check("preflight headers", r.headers.get("Access-Control-Allow-Origin") == "http://localhost:8188"
          and "PUT" in r.headers.get("Access-Control-Allow-Methods", "")
          and "Authorization" in r.headers.get("Access-Control-Allow-Headers", "")
          and r.headers.get("Access-Control-Max-Age") == "86400")
    check("no credentials header", r.headers.get("Access-Control-Allow-Credentials") is None)
    r = call(base, "GET", "/api/nope")
    check("404 json", r.status == 404 and "error" in r.json and r.headers.get("Access-Control-Allow-Origin") == ORIGIN)
    st = os.stat(os.path.join(tmp, "secret.key")).st_mode & 0o777
    check("secret.key 0600", st == 0o600, oct(st))

    print("register / login / me / password")
    r = call(base, "POST", "/api/register", {"username": "Co.Lan", "password": "secret1", "name": "Cô Lan"}, ip="10.0.0.1")
    check("register", r.status == 200 and r.json["user"]["username"] == "co.lan" and r.json["token"].count(".") == 2, r.raw)
    t1 = r.json["token"]
    r = call(base, "POST", "/api/register", {"username": "co.lan", "password": "secret1", "name": "X"}, ip="10.0.0.1")
    check("register dup 409", r.status == 409)
    r = call(base, "POST", "/api/register", {"username": "a!", "password": "secret1"}, ip="10.0.0.1")
    check("register bad username 400", r.status == 400)
    r = call(base, "POST", "/api/register", {"username": "abc", "password": "123"}, ip="10.0.0.1")
    check("register short pw 400", r.status == 400)
    r = call(base, "POST", "/api/register", {"username": "thay_minh", "password": "matkhau9", "name": "Thầy Minh"}, ip="10.0.0.2")
    check("register 2nd teacher", r.status == 200)
    t2 = r.json["token"]
    for i in range(4):
        call(base, "POST", "/api/register", {"username": f"spam{i}", "password": "secret1"}, ip="10.9.9.9")
    r = call(base, "POST", "/api/register", {"username": "spam9", "password": "secret1"}, ip="10.9.9.9")
    check("register 5th ok", r.status == 200)
    r = call(base, "POST", "/api/register", {"username": "spam10", "password": "secret1"}, ip="10.9.9.9")
    check("register rate limit 429", r.status == 429)

    r = call(base, "POST", "/api/login", {"username": "CO.LAN", "password": "secret1"}, ip="10.0.1.1")
    check("login", r.status == 200 and r.json["user"]["name"] == "Cô Lan")
    r = call(base, "POST", "/api/login", {"username": "co.lan", "password": "wrong"}, ip="10.0.1.1")
    check("bad login 401", r.status == 401 and r.json["error"] == "Sai tên đăng nhập hoặc mật khẩu")
    for _ in range(8):
        call(base, "POST", "/api/login", {"username": "co.lan", "password": "wrong"}, ip="10.0.1.1")
    r = call(base, "POST", "/api/login", {"username": "co.lan", "password": "secret1"}, ip="10.0.1.1")
    check("login rate limit 429", r.status == 429)

    r = call(base, "GET", "/api/me", token=t1)
    check("me", r.status == 200 and r.json["user"]["username"] == "co.lan")
    check("me no auth 401", call(base, "GET", "/api/me").status == 401)
    check("me bad token 401", call(base, "GET", "/api/me", token=t1[:-2] + "00").status == 401)
    r = call(base, "POST", "/api/password", {"old": "nope", "new": "newpass1"}, token=t1)
    check("password wrong old 403", r.status == 403)
    r = call(base, "POST", "/api/password", {"old": "secret1", "new": "newpass1"}, token=t1)
    check("password changed", r.status == 200)
    r = call(base, "POST", "/api/login", {"username": "co.lan", "password": "newpass1"}, ip="10.0.1.2")
    check("login with new password", r.status == 200)

    print("kv")
    r = call(base, "PUT", "/api/kv/settings", {"value": {"a": [1, 2, "ă"]}}, token=t1)
    check("kv put", r.status == 200 and isinstance(r.json["updated_at"], int) and r.json["updated_at"] > 1e12)
    r = call(base, "GET", "/api/kv", token=t1)
    check("kv get", r.json["items"]["settings"]["value"] == {"a": [1, 2, "ă"]})
    check("kv isolated per teacher", call(base, "GET", "/api/kv", token=t2).json["items"] == {})
    check("kv bad key 400", call(base, "PUT", "/api/kv/Bad%20Key", {"value": 1}, token=t1).status == 400)
    check("kv no auth 401", call(base, "PUT", "/api/kv/x", {"value": 1}).status == 401)
    big = "x" * (2 * 1024 * 1024 + 10)
    check("kv value > 2MB 413", call(base, "PUT", "/api/kv/big", {"value": big}, token=t1).status == 413)
    ok_big = "y" * (1024 * 1024 + 500_000)
    check("kv 1.5MB value ok", call(base, "PUT", "/api/kv/big", {"value": ok_big}, token=t1).status == 200)
    for i in range(18):
        call(base, "PUT", f"/api/kv/k{i}", {"value": i}, token=t1)
    check("20 keys", len(call(base, "GET", "/api/kv", token=t1).json["items"]) == 20)
    check("21st key 400", call(base, "PUT", "/api/kv/k99", {"value": 1}, token=t1).status == 400)
    check("update existing at limit ok", call(base, "PUT", "/api/kv/k0", {"value": "new"}, token=t1).status == 200)

    print("upload")
    png = tiny_png()
    r = call(base, "POST", "/api/upload", raw=png, headers={"Content-Type": "image/png"}, token=t1)
    check("upload png", r.status == 200 and r.json["url"].startswith("https://api.example.test/u/"), r.raw)
    name = r.json["url"].rsplit("/", 1)[1]
    r = call(base, "GET", "/u/" + name)
    check("fetch /u/", r.status == 200 and r.raw == png and r.headers["Content-Type"] == "image/png")
    check("/u/ headers", "immutable" in r.headers.get("Cache-Control", "") and r.headers.get("X-Content-Type-Options") == "nosniff"
          and r.headers.get("Access-Control-Allow-Origin") == ORIGIN)
    check("/u/ missing 404", call(base, "GET", "/u/0123456789abcdef.png").status == 404)
    check("/u/ traversal 404", call(base, "GET", "/u/..%2fapp.db").status == 404)
    r = call(base, "POST", "/api/upload", raw=b"GIF89a" + b"0" * 30, headers={"Content-Type": "image/png"}, token=t1)
    check("upload bad magic 415", r.status == 415)
    check("upload bad type 415", call(base, "POST", "/api/upload", raw=png, headers={"Content-Type": "image/gif"}, token=t1).status == 415)
    r = call(base, "POST", "/api/upload", raw=png + b"\0" * (1600 * 1024), headers={"Content-Type": "image/png"}, token=t1)
    check("upload too big 413", r.status == 413)
    check("upload no auth 401", call(base, "POST", "/api/upload", raw=png, headers={"Content-Type": "image/png"}).status == 401)

    print("ai/questions (fake LLM)")
    r = call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "quiz", "n": 5, "text": "Phân số bằng nhau"}, token=t1)
    items = r.json and r.json.get("items")
    check("ai quiz", r.status == 200 and len(items) == 5, r.raw[:300])
    check("ai quiz cleaned", all(it["q"] and it["a"] and 1 <= len(it["w"]) <= 3 and it["a"] not in it["w"] for it in items))
    import base64
    img = "data:image/png;base64," + base64.b64encode(png).decode()
    r = call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "sort", "n": 12, "image": img}, token=t1)
    check("ai sort (image)", r.status == 200 and len(r.json["items"]) == 1, r.raw[:300])
    s = r.json["items"][0]
    check("ai sort cleaned", len(s["cards"]) == 12 and all(c[1] in s["bins"] for c in s["cards"])
          and len({c[0] for c in s["cards"]}) == 12)
    check("ai tmp cleaned", os.listdir(os.path.join(tmp, "tmp")) == [])
    r = call(base, "POST", "/api/ai/questions", {"mon": "tieng-viet", "kind": "pairs", "n": 8, "text": "x"}, token=t1)
    p = r.json["items"][0]["pairs"] if r.status == 200 else []
    check("ai pairs cleaned", len(p) == 8 and len({a for a, _ in p}) == 8 and len({b for _, b in p}) == 8, r.raw[:300])
    check("ai needs text/image 400", call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "quiz", "n": 5}, token=t1).status == 400)
    check("ai bad mon 400", call(base, "POST", "/api/ai/questions", {"mon": "x", "kind": "quiz", "text": "a"}, token=t1).status == 400)
    check("ai bad kind 400", call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "x", "text": "a"}, token=t1).status == 400)
    check("ai bad image 400", call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "quiz", "image": "data:image/png;base64,QUJD"}, token=t1).status == 400)
    check("ai no auth 401", call(base, "POST", "/api/ai/questions", {"mon": "toan", "kind": "quiz", "text": "a"}).status == 401)
    big_img = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"0" * (3 * 1024 * 1024)).decode()
    r = call(base, "POST", "/api/ai/questions", {"mon": "khoa-hoc", "kind": "quiz", "n": 20, "image": big_img}, token=t1)
    check("ai 4MB body accepted", r.status == 200, r.raw[:200])

    print("assignments")
    quiz_payload = {"items": items}
    r = call(base, "POST", "/api/assignments", {"title": "Ôn phân số", "mon": "toan", "kind": "quiz",
                                                 "payload": quiz_payload, "due": None, "n": 5}, token=t1)
    check("create assignment", r.status == 200 and len(r.json["code"]) == 6
          and r.json["url"] == "https://site.example.test/bai.html?ma=" + r.json["code"], r.raw)
    code = r.json["code"]
    check("code alphabet", all(c in "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" for c in code))
    r = call(base, "POST", "/api/assignments", {"title": "Phân loại", "mon": "toan", "kind": "sort", "payload": s,
                                                 "due": int(time.time() * 1000) - 1000}, token=t1)
    check("create past-due assignment", r.status == 200)
    code_late = r.json["code"]
    check("create bad kind 400", call(base, "POST", "/api/assignments", {"title": "x", "mon": "toan", "kind": "z", "payload": {}}, token=t1).status == 400)
    check("create long title 400", call(base, "POST", "/api/assignments", {"title": "x" * 81, "mon": "toan", "kind": "quiz", "payload": quiz_payload}, token=t1).status == 400)
    check("create payload > 400KB 413", call(base, "POST", "/api/assignments", {"title": "x", "mon": "toan", "kind": "quiz",
                                                                              "payload": {"items": ["z" * 420_000]}}, token=t1).status == 413)
    r = call(base, "GET", "/api/assignments", token=t1)
    check("list assignments", r.status == 200 and {a["code"] for a in r.json["items"]} == {code, code_late}
          and all("n_results" in a and "closed" in a for a in r.json["items"]))
    check("other teacher list empty", call(base, "GET", "/api/assignments", token=t2).json["items"] == [])
    r = call(base, "GET", f"/api/a/{code.lower()}", token=None)
    check("public get", r.status == 200 and r.json["teacher"] == "Cô Lan" and r.json["payload"] == quiz_payload
          and r.json["closed"] is False and r.json["kind"] == "quiz", r.raw[:200])
    check("public get 404", call(base, "GET", "/api/a/ZZZZZZ").status == 404)
    sub = {"student": "Nguyễn Văn An", "score": 80, "correct": 4, "total": 5, "seconds": 75, "wrong": ["Câu 3"]}
    check("submit", call(base, "POST", f"/api/a/{code}/submit", sub, ip="10.1.1.1").json == {"ok": True})
    sub2 = dict(sub, score=100, correct=5, wrong=[])
    check("submit retry", call(base, "POST", f"/api/a/{code}/submit", sub2, ip="10.1.1.1").status == 200)
    check("submit empty name 400", call(base, "POST", f"/api/a/{code}/submit", dict(sub, student="  "), ip="10.1.1.1").status == 400)
    check("submit bad wrong 400", call(base, "POST", f"/api/a/{code}/submit", dict(sub, wrong=["x"] * 51), ip="10.1.1.1").status == 400)
    check("submit bad score 400", call(base, "POST", f"/api/a/{code}/submit", dict(sub, score="a"), ip="10.1.1.1").status == 400)
    r = call(base, "POST", f"/api/a/{code_late}/submit", sub, ip="10.1.1.1")
    check("submit past due 403", r.status == 403 and r.json["error"] == "Bài đã hết hạn nộp")
    r = call(base, "GET", f"/api/assignments/{code}/results", token=t1)
    check("results", r.status == 200 and [x["score"] for x in r.json["results"]] == [80, 100]
          and r.json["results"][0]["wrong"] == ["Câu 3"] and r.json["assignment"]["code"] == code, r.raw[:300])
    check("results forbidden other teacher 403", call(base, "GET", f"/api/assignments/{code}/results", token=t2).status == 403)
    check("close forbidden other teacher 403", call(base, "POST", f"/api/assignments/{code}/close", token=t2).status == 403)
    check("delete forbidden other teacher 403", call(base, "DELETE", f"/api/assignments/{code}", token=t2).status == 403)
    r = call(base, "POST", f"/api/assignments/{code}/close", token=t1)
    check("close", r.status == 200 and r.json["closed"] is True)
    check("public shows closed", call(base, "GET", f"/api/a/{code}").json["closed"] is True)
    check("submit closed 403", call(base, "POST", f"/api/a/{code}/submit", sub, ip="10.1.1.1").status == 403)
    check("reopen", call(base, "POST", f"/api/assignments/{code}/close", token=t1).json["closed"] is False)
    r = call(base, "GET", "/api/assignments", token=t1)
    check("list n_results", next(a for a in r.json["items"] if a["code"] == code)["n_results"] == 2)
    for i in range(25):
        call(base, "POST", f"/api/a/{code}/submit", sub, ip="10.2.2.2")
    check("submit rate limit 429", call(base, "POST", f"/api/a/{code}/submit", sub, ip="10.2.2.2").status in (200, 429)
          and [call(base, "POST", f"/api/a/{code}/submit", sub, ip="10.2.2.2").status for _ in range(5)][-1] == 429)
    check("delete", call(base, "DELETE", f"/api/assignments/{code}", token=t1).status == 200)
    check("deleted public 404", call(base, "GET", f"/api/a/{code}").status == 404)
    import sqlite3
    con = sqlite3.connect(os.path.join(tmp, "app.db"))
    check("results deleted too", con.execute("SELECT COUNT(*) FROM results WHERE code=?", (code,)).fetchone()[0] == 0)
    con.close()


if __name__ == "__main__":
    main()
