/** One more pair of hands for tools/export.ts: answers the questions it is given, with the same app. */
import { app } from "../app.ts";
declare const self: Worker;
self.onmessage = async ({ data: path }: MessageEvent<string>) => {
  const r = await app.fetch(new Request(`http://site${path}`)),
    body = await r.arrayBuffer();
  self.postMessage({ status: r.status, body }, [body]);
};
