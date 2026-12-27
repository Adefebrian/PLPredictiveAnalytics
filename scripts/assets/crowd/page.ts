/** Photographs the footballers' own bodies as a crowd: nine people, two calm frames, six on their feet. */
import * as THREE from "three/webgpu";
import { createFigures, type Person } from "../../../assets/footballer/figures.ts";
import { readFootballer } from "../../../assets/footballer/rig.ts";
const CW = 128,
  CH = 160,
  W = 1.2,
  H = 1.5,
  LOW = 0.74,
  looks = ["s02", "a12", "a08", "s03", "a07", "a16", "a04", "a01", "a06"];
const raw = async (u: string) => (await fetch(u)).arrayBuffer();
const kit = (shirt: string) => ({ shirt, second: shirt, shorts: "#16181a", socks: "#16181a" });
const people = ["#000000", "#ffffff"].flatMap((c, t) =>
  looks.map((look): Person => ({ kit: kit(c), name: "", number: null, look, coat: true, team: t as 0 | 1 })),
);
const r = new THREE.WebGPURenderer({ antialias: true, alpha: true });
await r.init();
r.setPixelRatio(1);
r.setSize(CW * 2, CH * 2, false);
r.setClearColor(0, 0);
r.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene(),
  cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 20);
scene.add(new THREE.HemisphereLight(0xcfdcea, 0x20262b, 1.5));
const key = new THREE.DirectionalLight(0xf2f7ff, 2.3);
key.position.set(-2, 5, 6);
scene.add(key);
const fill = new THREE.DirectionalLight(0xeaf3ff, 0.9);
fill.position.set(4, 4, 3);
scene.add(fill);
const f = await createFigures(
  readFootballer(await raw("/figure/footballer.bin")),
  people,
  async (n) =>
    createImageBitmap(new Blob([await raw(`/figure/${n}.${n === "mask" ? "png" : "webp"}`)]), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    }),
  await (await fetch("/figure/skin.json")).json(),
  [null, null],
  "sans-serif",
);
scene.add(f.group);
const sheet = () => {
    const c = document.createElement("canvas");
    c.width = CW * 9;
    c.height = CH * 8;
    return c.getContext("2d")!;
  },
  sheets = [sheet(), sheet()];
const pose = (row: number) => {
  for (let i = 0; i < 18; i++)
    for (let k = 0; k < (row < 2 ? 1 + row * 70 : 1 + (row - 2) * 9); k++)
      f.move(i, {
        x: i * 4,
        z: 0,
        vx: 0,
        vz: 0,
        ball: { x: i * 4 + ((i % 9) - 4) * 0.6, y: 1.2, z: 14 },
        cheer: row < 2 ? 0 : 1,
        dt: k ? 1 / 30 : 0,
        snap: !k,
      });
  f.flush();
};
for (let row = 0; row < 8; row++) {
  pose(row);
  for (let i = 0; i < 18; i++) {
    cam.position.set(i * 4, LOW + H / 2, 8);
    cam.lookAt(i * 4, LOW + H / 2, 0);
    cam.updateMatrixWorld();
    await r.renderAsync(scene, cam);
    sheets[i < 9 ? 0 : 1]!.drawImage(r.domElement, (i % 9) * CW, row * CH, CW, CH);
  }
}
/* Dark coat and white coat give both the picture and how much of the coat's colour each point shows. */
const [a, b] = sheets.map((s) => s.getImageData(0, 0, CW * 9, CH * 8)) as [ImageData, ImageData];
for (let i = 0; i < a.data.length; i += 4) {
  const d = Math.max(
    0,
    (b.data[i]! + b.data[i + 1]! + b.data[i + 2]! - a.data[i]! - a.data[i + 1]! - a.data[i + 2]!) / 3,
  );
  b.data[i] = b.data[i + 1] = b.data[i + 2] = d;
  b.data[i + 3] = 255;
}
sheets[1]!.putImageData(b, 0, 0);
(globalThis as any).__crowd = sheets.map((s, i) => s.canvas.toDataURL("image/webp", i ? 0.85 : 0.88));
