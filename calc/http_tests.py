import concurrent.futures, json, time, urllib.request, urllib.error, statistics, ssl, sys

sys.stdout.reconfigure(encoding="utf-8")


def call(
    q,
    origin="http://127.0.0.1:5000",
    host="http://127.0.0.1:5004",
    path="/v1/calculate",
):
    req = urllib.request.Request(
        host + path,
        json.dumps(q).encode(),
        headers={"Origin": origin, "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(
            req, timeout=11, context=ssl._create_unverified_context()
        ) as res:
            return res.status, json.load(res)
    except urllib.error.HTTPError as exc:
        return exc.code, json.load(exc)


q = {"op": "factor", "expr": "x^2-9"}
assert call(q, "https://example.invalid")[0] == 403
assert call(dict(q, extra=0))[0] == 422
assert call(dict(q, expr="x" * 9000))[0] == 413
assert call(dict(q, expr="x.__class__"))[1]["status"] == "invalid"
assert (
    call({"expr": "x=1\nx^2=1", "op": "steps"}, path="/v1/steps")[1]["steps"][0]["code"]
    == "extra"
)
assert call(q, "https://192.168.100.82:5443", "https://192.168.100.82:5446")[0] == 200
print("origin, payload, grammar, steps, LAN PASS")
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    results = list(pool.map(call, [q] * 5))
codes = sorted(r[0] for r in results)
print("concurrency", codes)
assert codes == [200, 200, 429, 429, 429]
ms = []
for expr in ["x^2-9", "x^2-1", "x^2+x", "x^2-1", "x^2-4"]:
    data = call(dict(q, expr=expr))[1]
    assert data["status"] == "ok"
    ms.append(data["ms"])
print("wall ms", ms, "median", statistics.median(ms))
