/** Entry. Three.js is never in this file's bundle; it arrives with the ground. */
import { broken } from "./lib/broken.ts";
void import("./ground/index.ts")
  .then((m) => m.start(document.getElementById("app")!, document.getElementById("stage")!))
  .catch(broken);
