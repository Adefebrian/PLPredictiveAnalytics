"""Does a new forecast reach every published number? python3 -I audit/agreement/moved.py <old folder> <new folder>
Every number is matched by what it is about (match, club, player, score), then counted by field: how many moved.
A field in which nothing moved at all still comes from an older path, unless it is a fact (a date, a result already played)."""

import json, sys, os, re
from collections import defaultdict

A, B = sys.argv[1].rstrip("/"), sys.argv[2].rstrip("/")
NAMES = (
    "fixture_id",
    "id",
    "slug",
    "club",
    "player",
    "name",
    "shape",
    "formation",
    "event",
    "minute",
    "position",
    "origin",
    "kind",
    "season",
    "score",
)


def name(x, i):
    if isinstance(x, dict):
        for k in NAMES:
            if isinstance(x.get(k), (str, int)) and not isinstance(x.get(k), bool):
                return f"{k}={x[k]}"
    return str(i)


def leaves(x, path, field, out):
    if isinstance(x, dict):
        for k, v in x.items():
            key = k if re.fullmatch(r"[a-z][a-z0-9_]*", k) and len(x) < 60 else "*"
            leaves(v, path + (k,), field + "." + key if key != "*" or not field.endswith("*") else field, out)
    elif isinstance(x, list):
        seen = defaultdict(int)
        for i, v in enumerate(x):
            n = name(v, i)
            seen[n] += 1
            leaves(v, path + (n, seen[n]), field + "[]", out)
    elif isinstance(x, (int, float)) and not isinstance(x, bool):
        out[path] = (field, x)


files = sorted(set(os.listdir(A)) & set(os.listdir(B)))
only = sorted(set(os.listdir(A)) ^ set(os.listdir(B)))
print("files in one folder only:", only or "none")
still = 0
for f in files:
    if not f.endswith(".json"):
        continue
    a, b = {}, {}
    leaves(json.load(open(f"{A}/{f}")), (), "", a)
    leaves(json.load(open(f"{B}/{f}")), (), "", b)
    n, m, gone = defaultdict(int), defaultdict(int), defaultdict(int)
    places, moved = defaultdict(int), defaultdict(int)
    for p, (q, v) in a.items():
        if p not in b:
            gone[q] += 1
            continue
        n[q] += 1
        places[p[0:2]] += 1
        if b[p][1] != v:
            m[q] += 1
            moved[p[0:2]] += 1
    t = sum(n.values())
    print(
        f"\n{f}: {t} numbers in both, {100 * sum(m.values()) / max(1, t):.1f}% moved; {len(b) - len(set(a) & set(b))} new, {sum(gone.values())} gone"
    )
    quiet = [k for k in places if moved[k] == 0 and places[k] > 3]
    print(
        f"   entries (a match, a club, a player): {len(places)}, without any change: {len(quiet)}",
        [" ".join(map(str, k)) for k in quiet[:4]],
    )
    for q in sorted(n, key=lambda q: -n[q]):
        if m[q] == 0 and n[q] >= 10:
            still += 1
            print(f"   NOTHING MOVED  {q[:110]}  ({n[q]})")
print("\nfields where nothing moved:", still)
