/**
 * Listens for the site in app.ts and keeps the next matches ready.
 *   PORT=3417 bun run server.ts                          serves what ../data/forecast/published points at
 *   FORECAST=../data/forecast/v0 bun run server.ts       serves another folder, or follows another pointer
 *   CRESTS=0 bun run server.ts                           shows plain badges of our own instead of the club crests
 */
import { app, prepare } from "./app.ts";

const PORT = Number(process.env.PORT ?? 3417);
Bun.serve({
  port: PORT,
  fetch: app.fetch,
  /* setting up a match nobody has opened yet can take the worker a while */ idleTimeout: 180,
});
void prepare();
setInterval(() => void prepare(), 5000);
console.log(`http://localhost:${PORT}`);
