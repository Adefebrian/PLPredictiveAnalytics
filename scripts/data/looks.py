"""How light or dark each player's skin and hair is, measured in his own photo.

    uv run --with opencv-python-headless,numpy,pillow python -I scripts/data/looks.py [contact-sheet.jpg club ...]

Writes data/looks.json. Nothing is guessed from a name, a country or a club: a
player without a usable photo has no entry, and the page gives him a neutral
figure and says so. Only tone, hair colour and the kind of haircut are kept;
no face is copied and none is recognised. The detector finds where a face is
(YuNet, MIT, fetched into data/raw/models).
"""

import json, sys
from pathlib import Path
import cv2, numpy as np

ROOT = Path(__file__).resolve().parents[2]
photos = [
    p for p in json.loads((ROOT / "data/photos.json").read_text()) if p.get("file") and (ROOT / p["file"]).exists()
]
review = json.loads((ROOT / "scripts/data/looks-review.json").read_text())["players"]
net = cv2.FaceDetectorYN.create(str(ROOT / "data/raw/models/yunet.onnx"), "", (320, 320), 0.6, 0.3, 50)


def disc(img, x, y, r):
    """Pixels of a small patch, brightest and darkest left out."""
    h, w = img.shape[:2]
    x0, x1, y0, y1 = int(max(0, x - r)), int(min(w, x + r + 1)), int(max(0, y - r)), int(min(h, y + r + 1))
    return img[y0:y1, x0:x1].reshape(-1, 3)


def middle(px, lo=35, hi=85):
    l = px @ np.array([0.114, 0.587, 0.299])
    a, b = np.percentile(l, [lo, hi])
    return px[(l >= a) & (l <= b)].mean(0) if len(px) else None


def lab(bgr):
    return cv2.cvtColor(np.float32([[np.clip(bgr, 0, 255) / 255]]), cv2.COLOR_BGR2LAB)[0, 0]


hexa = lambda c: "#" + "".join(f"{int(round(float(np.clip(v, 0, 255)))):02x}" for v in c[::-1])

out, thumbs = {}, []
for p in photos:
    img = cv2.imread(str(ROOT / p["file"]))
    if img is None:
        continue
    k = 900 / max(img.shape[:2])
    img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
    net.setInputSize((img.shape[1], img.shape[0]))
    _, faces = net.detect(img)
    if faces is None:
        thumbs.append((p, img, None, None))
        continue
    # The player is the biggest face; a second one nearly as big means we cannot tell who is who.
    faces = sorted(faces, key=lambda f: -f[2] * f[3])
    f = faces[0]
    x, y, w, h = f[:4]
    if w < 34 or (len(faces) > 1 and faces[1][2] * faces[1][3] > 0.6 * w * h):
        thumbs.append((p, img, f, None))
        continue
    er, el, nose, mr, ml = f[4:14].reshape(5, 2)
    up = (er + el) / 2 - (mr + ml) / 2
    eye = np.linalg.norm(er - el)
    r = max(2, w * 0.055)
    cheek = [(er + mr) / 2 + (er - el) * 0.10, (el + ml) / 2 + (el - er) * 0.10]
    brow = (er + el) / 2 + up * 0.42
    patches = [middle(disc(img, *c, r)) for c in (*cheek, brow)]
    patches = [c for c in patches if c is not None]
    if eye < w * 0.22 or len(patches) < 2:
        thumbs.append((p, img, f, None))
        continue  # turned too far away
    L = [lab(c)[0] for c in patches]
    lit = [c for c, l in zip(patches, L) if l > max(L) - 14]
    skin = np.mean(lit, 0)
    # In hard sunlight the brightest patch is glare: with uneven light the middle patch is the honest one.
    if max(L) - min(L) > 14 and len(patches) == 3:
        skin = patches[int(np.argsort(L)[1])]
        low = max(L) - 16 - lab(skin)[0]
        q = lab(skin) + np.float32([max(0, low), 0, 0])
        skin = (
            cv2.cvtColor(np.float32([[q]]), cv2.COLOR_LAB2BGR)[0, 0] * 255
        )  # a patch far darker still is hair or deep shade
    # Skin is warm. A patch that reads blue or green is a wall, a shirt or a colour cast: keep how light it is, not its colour.
    sl = lab(skin)
    turn = float(np.degrees(np.arctan2(sl[2], sl[1])))
    cast = not 18 < turn < 88
    if cast:
        sl = np.float32([np.median(L), 14, 17])
        skin = cv2.cvtColor(np.float32([[sl]]), cv2.COLOR_LAB2BGR)[0, 0] * 255
    # Hair: what is above the forehead, compared with the skin just below it.
    tops = [
        middle(disc(img, *((er + el) / 2 + up * t + (el - er) * s), r * 0.8), 15, 70)
        for t in (1.0, 1.18)
        for s in (-0.28, 0, 0.28)
    ]
    tops = [c for c in tops if c is not None]
    # A crowd, sky or cap behind the head is not hair: hair is never blue, green or purple.
    real = [
        c for c in tops if np.linalg.norm(lab(c)[1:]) < 9 or 15 < np.degrees(np.arctan2(lab(c)[2], lab(c)[1])) < 100
    ]
    hair = np.median(real, 0) if len(real) > 1 else None
    out[f"{p['club']}/{p['player']}"] = e = {
        "skin": hexa(skin),
        "light": round(float(sl[0]), 1),
        "warm": round(float(np.degrees(np.arctan2(sl[2], sl[1]))), 0),
        "hair": None if hair is None else hexa(hair),
        "spread": round(float(max(L) - min(L)), 1),
        "face": int(w),
    }
    # What a person can see in the same photo and a sampled patch cannot: light that is
    # plainly too dim or too bright, a cap or headband, and the kind of haircut.
    e.update(review.get(p["player"], {}))
    thumbs.append((p, img, f, e))
(ROOT / "data/looks.json").write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n")
print(
    len(photos),
    "photos,",
    len(out),
    "measured,",
    sum(1 for t in thumbs if t[2] is None),
    "without a face,",
    sum(1 for t in thumbs if t[2] is not None and t[3] is None),
    "too small, turned or shared",
)
if len(sys.argv) > 1:
    want = [t for t in thumbs if not sys.argv[2:] or t[0]["club"] in sys.argv[2:]]
    C, S = 12, 150
    sheet = np.full(((len(want) + C - 1) // C * (S + 34), C * S, 3), 30, np.uint8)
    for i, (p, img, f, e) in enumerate(want):
        X, Y = i % C * S, i // C * (S + 34)
        if f is not None:
            cx, cy, s = f[0] + f[2] / 2, f[1] + f[3] * 0.42, max(f[2], f[3]) * 1.0
            a = img[int(max(0, cy - s)) : int(cy + s), int(max(0, cx - s)) : int(cx + s)]
        else:
            a = img
        k = S / max(a.shape[:2])
        a = cv2.resize(a, None, fx=k, fy=k)
        sheet[Y : Y + a.shape[0], X : X + a.shape[1]] = a[:S, :S]
        if e:
            for j, c in enumerate((e["skin"], e["hair"])):
                if c:
                    sheet[Y + S - 26 : Y + S, X + j * 30 : X + j * 30 + 28] = [int(c[k : k + 2], 16) for k in (5, 3, 1)]
        cv2.putText(
            sheet,
            p["player"].encode("ascii", "ignore").decode()[:20],
            (X + 2, Y + S + 13),
            0,
            0.38,
            (255, 255, 255),
            1,
            cv2.LINE_AA,
        )
        cv2.putText(
            sheet,
            f"L{e['light']:.0f} {e.get('style', '')}" if e else "not used",
            (X + 2, Y + S + 28),
            0,
            0.36,
            (0, 220, 255),
            1,
            cv2.LINE_AA,
        )
    cv2.imwrite(sys.argv[1], sheet)
