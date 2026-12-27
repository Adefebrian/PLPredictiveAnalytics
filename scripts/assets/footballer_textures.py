"""Textures for the footballer.  uv run --with pillow,numpy python -I scripts/assets/footballer_textures.py

The library's kit carries an invented sponsor, crest and numbers. None of that is
kept: only skin, boots and the shape of the cloth are, and a mask says which part
is shirt, shorts or socks so the page can dye it in any club's colours.
"""

import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
RAW, OUT = ROOT / "data/raw/players3d/rocketbox", ROOT / "assets/footballer"
load = lambda n: np.asarray(Image.open(RAW / f"{n}.tga").convert("RGB")).astype(np.float32) / 255
save = lambda a, n, size, **k: (
    Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8))
    .resize((size, size), Image.LANCZOS)
    .save(OUT / n, **k)
)


def blur(a, r):
    """Gaussian in floating point; eight-bit blurring leaves rings in the cloth."""
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 3 * r, mode="edge"), k, "valid"), axis, a)
    return a.astype(np.float32)


MEAN = {}
MORE = ("a01", "a04", "a06", "a07", "a08", "a10", "a11", "a12", "a16", "a20", "b04", "b05", "m01", "p07", "s01")
colour, normal = load("m301_body_color"), load("m301_body_normal")
S = colour.shape[0]
y, x = np.mgrid[0:S, 0:S] / S * 498  # sheet units used for the boxes below
box = lambda x0, y0, x1, y1: (
    ((x >= x0) & (x < x1) & (y >= y0) & (y < y1)) | ((x >= 498 - x1) & (x < 498 - x0) & (y >= y0) & (y < y1))
)
r, g, b = colour[..., 0], colour[..., 1], colour[..., 2]
leg = box(0, 0, 142, 153)
skin_leg = leg & (y > 103.5)
shorts = (leg & ~skin_leg) | box(142, 0, 176, 152)
socks = box(0, 153, 134, 293) & (y < 284)
shirt = ((x >= 163) & (x <= 335) & (y >= 38)) | box(130, 148, 210, 316)
boots = box(100, 340, 196, 498) & ~((x > 163) & (x < 335) & (y < 418))
shirt &= ~boots
socks &= ~shirt
mask = np.zeros((S, S, 3), np.float32)
mask[..., 0], mask[..., 1], mask[..., 2] = shirt, shorts, socks

# Folds: how the cloth dips, read from its normal map at three sizes.
nx, ny = normal[..., 0] * 2 - 1, normal[..., 1] * 2 - 1
fold = np.zeros((S, S), np.float32)
for radius, weight in ((3, 0.5), (9, 0.8), (24, 0.9)):
    ax, ay = blur(nx, radius), blur(ny, radius)
    fold += weight * (np.gradient(ax, axis=1) - np.gradient(ay, axis=0)) * radius
fold = np.clip(1 + fold * 0.55, 0.84, 1.05)  # only a hint of shade in the deepest folds; the light does the rest

lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 1e-6, None) ** (1 / 2.4) - 0.055)
UNIT = 0.42


def neutral(a, skin, usual, even, r):
    """Skin with its own colour taken out: UNIT everywhere, plus the lips, freckles, veins and hairs that make it skin.
    Light and shade painted into the picture is evened out, so every head and body can wear any one tone."""
    w = skin.astype(np.float32)[..., None]
    ratio = lin(a) / usual
    soft = blur(ratio * w, r) / np.maximum(blur(np.repeat(w, 3, 2), r), 0.02)
    return srgb(np.clip(ratio / np.clip(soft, 0.25, 2.2) ** even * UNIT, 0, 1))


cloth = (shirt | shorts | socks)[..., None]
flesh = (colour[..., 0] > 0.3) & (
    colour[..., 0] > colour[..., 2] * 1.25
)  # one strip of the arm shares its place on the sheet with the boots
bare = ~cloth[..., 0] & (~boots | flesh) & (colour.max(-1) > 0.16) & (colour[..., 0] > colour[..., 2] * 1.12)
arm = np.median(lin(colour[int(0.70 * S) : int(0.80 * S), int(0.08 * S) : int(0.18 * S)]).reshape(-1, 3), 0)
k = S // 512
small = (
    np.asarray(Image.fromarray((colour * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)).astype(np.float32)
    / 255
)
bare1 = np.asarray(Image.fromarray(bare).resize((1024, 1024)))
cloth1 = np.asarray(Image.fromarray(cloth[..., 0]).resize((1024, 1024)))
body = np.where(bare1[..., None], neutral(small, bare1, arm, 0.85, 26), small)
spare = ~cloth1 & (small[..., 0] > 0.45) & (small[..., 2] < 0.2) & (small[..., 1] < 0.45)
body[spare] = srgb(np.float32(UNIT))  # orange filler between the pieces
grey = np.repeat((fold[..., None] * 0.8), 3, 2)
grey1 = (
    np.asarray(Image.fromarray((grey * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)).astype(np.float32)
    / 255
)
save(np.where(cloth1[..., None], grey1, body), "body.webp", 1024, quality=88)
save(mask, "mask.png", 1024, optimize=True)
save(normal, "body-normal.webp", 1024, quality=92)
for name, code in (("s03", "m300"), *((n, n) for n in MORE)):
    f = RAW / f"{code}_opacity_color.tga"
    if f.exists():
        Image.open(f).convert("RGBA").resize((512, 512), Image.LANCZOS).save(OUT / f"{name}-hair.webp", quality=82)
# Where hair, brows and beard are (red) and where neither they nor skin are, the eyes and mouth (green).
# All heads share one layout, so the page can give any of them another hair or skin colour.
HEAD, TONE = 1024, {}
v, u = np.mgrid[0:512, 0:512] / 512
for name, code in (("s02", "m301_head"), ("s03", "m300_head"), *((n, f"{n}_head") for n in MORE)):
    h = (
        np.asarray(
            Image.fromarray((load(f"{code}_color") * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS)
        ).astype(np.float32)
        / 255
    )
    face = h[int(0.22 * 512) : int(0.42 * 512), int(0.40 * 512) : int(0.60 * 512)].reshape(-1, 3)
    skin = np.median(face, 0)
    light = lambda a: a @ np.array([0.3, 0.59, 0.11], np.float32)
    L = light(h) / light(skin)
    side = np.abs(u - 0.5)
    part = ((v > 0.60 + u * 0.56) & (u < 0.40)) | (
        (v > 0.84) & ((name != "s01") | (u < 0.36))
    )  # mouth, teeth, eyes, spare corners
    if name == "a16":  # fair hair is as light as the skin, so its place is drawn instead of measured
        hair = np.clip((0.20 + 0.10 * np.clip((side - 0.10) / 0.06, 0, 1) - v) / 0.03, 0, 1) * (side < 0.5)
        hair = np.maximum(hair, ((side > 0.20) & (v < 0.36)).astype(np.float32))
    elif name == "b04":
        hair = np.zeros_like(L)
    else:
        hair = (
            np.clip((0.66 - L) / 0.22, 0, 1)
            if name not in ("a12", "a04", "b05", "s03")
            else np.clip((0.50 - L) / 0.18, 0, 1)
        )
        lips = (side < 0.06) & (v > 0.33) & (v < 0.38)
        lids = (np.abs(side - 0.055) < 0.035) & (v > 0.262) & (v < 0.30)
        hair = np.where(lips | lids, 0, hair) * (v < 0.56)
    hair = np.where(part & (name != "s03"), 0, hair)
    m = np.zeros((512, 512, 3), np.float32)
    m[..., 0], m[..., 1] = blur(hair.astype(np.float32), 1), part
    save(m, f"{name}-mask.webp", 256, quality=80)
    big = (
        np.asarray(
            Image.fromarray((load(f"{code}_color") * 255).astype(np.uint8)).resize((HEAD, HEAD), Image.LANCZOS)
        ).astype(np.float32)
        / 255
    )
    wide = lambda q: (
        np.asarray(
            Image.fromarray((np.clip(q, 0, 1) * 255).astype(np.uint8)).resize((HEAD, HEAD), Image.BICUBIC)
        ).astype(np.float32)
        / 255
    )
    hr, pt = wide(hair)[..., None], wide(part.astype(np.float32))[..., None]
    usual = np.median(lin(h[int(0.30 * 512) : int(0.40 * 512), int(0.40 * 512) : int(0.46 * 512)]).reshape(-1, 3), 0)
    TONE[name] = [round(float(v), 4) for v in usual]
    beard = name in ("p07", "a04", "b05", "s01", "s03", "m01")
    clean = neutral(
        big, (hr[..., 0] < 0.15) & (pt[..., 0] < 0.5) & (big.max(-1) > 0.1), usual, 0.35 if beard else 0.6, 40
    )
    save(clean * (1 - np.maximum(hr, pt)) + big * np.maximum(hr, pt), f"{name}.webp", HEAD, quality=88)
    save(load(f"{code}_normal"), f"{name}-normal.webp", HEAD, quality=88)
    MEAN[name] = (
        [round(float(x), 4) for x in (h[(hair > 0.8) & (v < 0.3)] ** 2.2).mean(0)]
        if (hair > 0.8).any()
        else [0.02, 0.015, 0.012]
    )
# Skin is drawn as this much of the tone it is given. The library's own tones only help choose a head.
import json

(OUT / "skin.json").write_text(json.dumps({"unit": UNIT, "tone": TONE, "hair": MEAN}))
print(arm, TONE)
for f in sorted(OUT.iterdir()):
    print(f"{f.stat().st_size / 1024:7.0f} KB  {f.name}")
if len(sys.argv) > 1:
    sheet = Image.new("RGB", (1800, 600), "grey")
    for i, n in enumerate(("body.webp", "mask.png", "body-normal.webp")):
        sheet.paste(Image.open(OUT / n).convert("RGB").resize((600, 600)), (i * 600, 0))
    sheet.save(sys.argv[1])
