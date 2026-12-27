"""A square metre and a half of cut football turf, drawn blade by blade.  uv run --with pillow,numpy python -I scripts/assets/grass.py
Colour is stored as a ratio around the middle grey, so the page decides the green. Tiles without a seam."""

from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "assets/pitch"
OUT.mkdir(parents=True, exist_ok=True)
S, rng = 1024, np.random.default_rng(11)
height = np.zeros((S, S), np.float32)
tone = np.full((S, S), 0.30, np.float32)
warm = np.zeros((S, S), np.float32)
nx = np.zeros((S, S), np.float32)
ny = np.zeros((S, S), np.float32)
COUNT = 62000
for start in range(0, COUNT, 2000):  # a layer at a time, later layers lie on top
    n, lift = 2000, start / COUNT
    a = rng.uniform(0, 2 * np.pi, n) * 0.55 + rng.normal(0, 0.55, n)
    L = rng.uniform(11, 26, n)
    W = rng.uniform(1.0, 1.9, n)
    x0, y0 = rng.uniform(0, S, n), rng.uniform(0, S, n)
    shade = np.clip(rng.normal(0.50 + 0.10 * lift, 0.10, n), 0.2, 0.95)
    dry = (rng.random(n) < 0.05) * rng.uniform(0.4, 1, n)
    bend = rng.normal(0, 0.35, n)
    for t in np.linspace(0, 1, 26):
        ang = a + bend * t
        w = W * (1 - t * 0.75)
        cx, cy = x0 + np.cos(ang) * L * t, y0 + np.sin(ang) * L * t
        for o in np.linspace(-1, 1, 4):
            px, py = (
                np.round(cx - np.sin(ang) * w * o).astype(int) % S,
                np.round(cy + np.cos(ang) * w * o).astype(int) % S,
            )
            z = lift * 0.5 + 0.5 * t * (1 - 0.3 * t)
            up = z >= height[py, px] - 0.06
            q = (py[up], px[up])
            height[q] = z[up] if np.ndim(z) else z
            tone[q] = (shade * (0.62 + 0.5 * t) * (1 - 0.12 * abs(o)))[up]
            warm[q] = dry[up]
            nx[q] = (-np.sin(ang) * o * 0.75 + np.cos(ang) * 0.25)[up]
            ny[q] = (np.cos(ang) * o * 0.75 + np.sin(ang) * 0.25)[up]


def soft(a):
    return (a * 4 + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 8


tone, warm, nx, ny = map(soft, (tone, warm, nx, ny))
tone *= 0.5 / tone.mean()
png = lambda a, n: Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8)).save(OUT / n, quality=86)
png(np.dstack([tone, warm, height / height.max()]), "turf.webp")
png(np.dstack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, np.ones_like(nx)]), "turf-normal.webp")
print(tone.mean(), tone.std(), [f"{f.name} {f.stat().st_size // 1024} KB" for f in OUT.iterdir()])
