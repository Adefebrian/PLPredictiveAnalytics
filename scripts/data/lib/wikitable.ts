/** Tables from a rendered Wikipedia article, with row and column spans unfolded. */
export type Cell = { text: string; article?: string; id: number };
export type Table = { section: string; rows: (Cell | undefined)[][] };

type Raw = Cell & { down: number; across: number };

export function readTables(html: string): Table[] {
  const out: Table[] = [];
  let section = "";
  let heading: string | undefined;
  let rows: Raw[][] | undefined;
  let row: Raw[] | undefined;
  let cell: Raw | undefined;
  let depth = 0;
  let hidden = 0;
  let next = 0;
  const clean = (s: string) =>
    s
      .replace(/&#160;|&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&#39;/g, "'")
      .replace(/&#91;.*?&#93;/g, "")
      .replace(/\s+/g, " ")
      .trim();

  new HTMLRewriter()
    .on("h2,h3,h4", {
      element(e) {
        heading = "";
        e.onEndTag(() => {
          section = clean(heading ?? "");
          heading = undefined;
        });
      },
      text(t) {
        if (heading !== undefined) heading += t.text;
      },
    })
    .on("style,script,sup.reference,.mw-editsection", {
      element(e) {
        hidden++;
        e.onEndTag(() => {
          hidden--;
        });
      },
    })
    .on("table", {
      element(e) {
        if (++depth === 1) rows = [];
        const title = section;
        e.onEndTag(() => {
          if (--depth > 0 || !rows) return;
          const grid: (Cell | undefined)[][] = [];
          rows.forEach((cells, y) => {
            let x = 0;
            for (const c of cells) {
              while (grid[y]?.[x]) x++;
              for (let i = 0; i < c.down; i++) for (let k = 0; k < c.across; k++) (grid[y + i] ??= [])[x + k] = c;
              x += c.across;
            }
          });
          out.push({ section: title, rows: grid });
          rows = undefined;
        });
      },
    })
    .on("tr", {
      element() {
        if (depth === 1 && rows) rows.push((row = []));
      },
    })
    .on("td,th", {
      element(e) {
        if (depth !== 1 || !row) return;
        const span = (k: string, most: number) => Math.min(most, Math.max(1, Number(e.getAttribute(k)) || 1));
        const c: Raw = { text: "", id: next++, down: span("rowspan", 90), across: span("colspan", 60) };
        row.push((cell = c));
        e.onEndTag(() => {
          c.text = clean(c.text);
        });
      },
      text(t) {
        if (cell && depth === 1 && !hidden) cell.text += t.text;
      },
    })
    .on("a", {
      element(e) {
        if (!cell || depth !== 1) return;
        const to = e.getAttribute("href") ?? "";
        if (to.startsWith("/wiki/") && !to.includes(":"))
          cell.article ??= decodeURIComponent(to.slice(6)).replace(/_/g, " ").replace(/#.*/, "");
      },
    })
    .transform(html);
  return out;
}
