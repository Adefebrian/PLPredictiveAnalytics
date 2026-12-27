/** What the live forecast looks like in Cloudflare's store. Written by tools/live-pack.ts, read by worker.ts and by the pages. */

/** live/now.json: which pack is shown. */
export type Now = {
  /** Name of the pack: the folder the live run wrote, and a mark made from everything in it. */
  stamp: string;
  /** The base it started from. A page that shows another base does not offer it. */
  base: string;
  /** The match code the stored movements were made with. */
  code: string;
  generated_at: string;
  learned_at: string | null;
  learned_from: number;
  matches_left: number;
};
/** live/<stamp>.json: offset and length of every answer in live/<stamp>.pack. */
export type Places = Record<string, [offset: number, length: number]>;
/** What a stamp may look like, so nothing else in the store can be asked for. */
export const STAMP = /^\d{8}T\d{6}Z-[0-9a-f]{10}$/;
