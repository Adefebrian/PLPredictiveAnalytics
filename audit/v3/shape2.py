import json

r = json.load(open("data/forecast/v3/reports.json"))
x = r[0]


def cut(o, n=2):
    if isinstance(o, dict):
        return {k: cut(v, n) for k, v in o.items()}
    if isinstance(o, list):
        return [cut(v, n) for v in o[:n]] + (["..%d" % len(o)] if len(o) > n else [])
    return o


print(json.dumps(cut(x, 1))[:5000])
t = json.load(open("data/forecast/v3/timelines.json"))
print(len(t))
print(json.dumps(cut(t[0], 3))[:3500])
f = [m for m in json.load(open("data/forecast/v3/fixtures.json")) if m["status"] != "played"][5]
print(json.dumps(cut(f, 1))[:3500])
