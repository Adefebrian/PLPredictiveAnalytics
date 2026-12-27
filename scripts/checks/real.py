import pathlib

ROOT = str(pathlib.Path(__file__).resolve().parents[2]) + "/"
# First half of one real match (Bassek et al. 2025, CC BY 4.0): positions, 25 a second, as a compact file.
import re, json, array

P = ROOT + "data/raw/tracking/dfl/"
info = open(P + "J03WN1_info.xml", encoding="utf-8").read()
pos = {m[1]: (m[2],) for m in re.finditer(r'PersonId="([^"]+)"[^>]*PlayingPosition="([^"]+)"', info)}
fs = re.compile(r'<FrameSet GameSection="(\w+)"[^>]*TeamId="([^"]+)" PersonId="([^"]+)"')
fr = re.compile(r'N="(\d+)".*? X="([-\d.]+)" Y="([-\d.]+)"')
bs = re.compile(r'BallPossession="(\d)" BallStatus="(\d)"')
out = {}
cur = None
ball = {}
for line in open(P + "J03WN1_positions.xml", encoding="utf-8"):
    if line.startswith("<FrameSet"):
        m = fs.search(line)
        cur = (m[2], m[3]) if m and m[1] == "firstHalf" and m[2] != "referee" else None
        if cur:
            out[cur] = {}
    elif cur and line.startswith("<Frame"):
        m = fr.search(line)
        n = int(m[1])
        out[cur][n] = (float(m[2]), float(m[3]))
        if cur[0] == "BALL":
            b = bs.search(line)
            ball[n] = (int(b[1]), int(b[2])) if b else (0, 0)
N0 = min(ball)
N1 = max(ball)
men = [k for k in out if k[0] != "BALL" and len(out[k]) > 0.98 * (N1 - N0)]
men.sort()
B = [k for k in out if k[0] == "BALL"][0]
data = array.array("f")
last = [(0, 0)] * (len(men) + 1)
for n in range(N0, N1 + 1):
    for i, k in enumerate(men + [B]):
        last[i] = out[k].get(n, last[i])
        data.extend(last[i])
    p, s = ball.get(n, (0, 0))
    data.extend((float(p), float(s)))
S = ROOT + "scripts/checks/"
data.tofile(open(S + "real.bin", "wb"))
json.dump({"men": [[k[0], pos.get(k[1], ("?",))[0]] for k in men], "frames": N1 - N0 + 1}, open(S + "real.json", "w"))
print(len(men), N1 - N0 + 1, [(k[0][-1], pos.get(k[1], ("?",))[0]) for k in men])
