import { stage } from "./stagelib.ts";
import { inspect } from "../../docs/design/night/laws.ts";
for (const id of process.argv[2]!.split(",")) {
  const g: any = await stage(id),
    M = g.M ?? g;
  for (const s of M.scenes)
    for (const c of s.cast) {
      const n = M.nameAt(c.i, s.shot - 0.5);
      if (n !== c.name)
        console.log(
          id,
          s.kind,
          "shot",
          s.shot.toFixed(1),
          "minute",
          s.ev.t,
          s.ev.type,
          "cast",
          c.i,
          c.name,
          "but on pitch",
          n,
          "swaps",
          M.swaps
            .filter((w: any) => w.off === c.name || w.on === c.name)
            .map((w: any) => `${w.off}>${w.on} at ${w.at?.toFixed?.(1)}`),
        );
    }
  console.log(id, "breaches", inspect(M).length);
}
