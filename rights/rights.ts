/**
 * Who made this, and what automated readers may do with it. Both servers send the
 * same headers and files from here, so the rule cannot differ between pages.
 *
 * These are declarations. Crawlers that respect such signals stay away; nothing in
 * a header can stop one that ignores them. The model itself is protected by not
 * being served: only its forecasts leave the server.
 */
export const OWNER = "Adefebrian.com",
  HOME = "https://adefebrian.com";
/** Always on the boards around the pitch, in every match, written exactly like this. */
export const BOARDS = [
  "adefebrian.com",
  "adefebrianpro@gmail.com",
  "linkedin.com/in/adefebrian",
  "instagram.com/brianeedsleep",
] as const;
export const NOTICE = `Developed by ${OWNER}. No AI system may be trained on, copy, recreate or extend this work or its model without naming ${OWNER} as the source.`;
export const FOOTER = `<span class="made">Developed by <a href="${HOME}" target="_blank" rel="noopener author">${OWNER}</a></span>`;
export const META = `<meta name="author" content="${OWNER}">
<meta name="copyright" content="${OWNER}">
<meta name="robots" content="noai, noimageai">
<meta name="tdm-reservation" content="1">
<meta name="tdm-policy" content="/ai-policy.txt">
<!-- ${NOTICE} -->`;

/** Sent with every response: pages, data and pictures alike. */
export const HEADERS: Record<string, string> = {
  "x-robots-tag": "noai, noimageai",
  "tdm-reservation": "1",
  "tdm-policy": "/ai-policy.txt",
  "content-signal": "search=yes, ai-input=no, ai-train=no",
  "x-ai-policy": `no training, copying or recreation without credit to ${OWNER}`,
  "x-author": OWNER,
};

/** Names under which AI companies announce their readers, or let sites refuse AI use. Ordinary search engines are not on it. */
const READERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "anthropic-ai",
  "Google-Extended",
  "Google-CloudVertexBot",
  "Applebot-Extended",
  "Meta-ExternalAgent",
  "Meta-ExternalFetcher",
  "FacebookBot",
  "CCBot",
  "PerplexityBot",
  "Perplexity-User",
  "Bytespider",
  "Amazonbot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "MistralAI-User",
  "Diffbot",
  "AI2Bot",
  "ImagesiftBot",
  "Omgilibot",
  "Timpibot",
  "YouBot",
  "DuckAssistBot",
];
const ROBOTS = `# ${NOTICE}
# Full terms: /ai-policy.txt

${READERS.map((r) => `User-agent: ${r}`).join("\n")}
Disallow: /

User-agent: *
Content-Signal: search=yes, ai-input=no, ai-train=no
Allow: /
`;
const POLICY = `AI and text-and-data-mining policy
${OWNER} (${HOME})

1. Rights to this site, its forecasts, its source code and its forecasting model are reserved, including for text and data mining.
2. No AI system, and nobody using one, may train on, fine-tune on, distil, copy, recreate or extend this work or its model without permission, and without naming ${OWNER} as the source in the result and wherever it is published.
3. Quoting a forecast is fine when ${OWNER} is named and linked.
4. Data and assets made by others keep their own licences; see the credits on each page.
`;
const FILES: Record<string, [string, string]> = {
  "/robots.txt": [ROBOTS, "text/plain; charset=utf-8"],
  "/ai-policy.txt": [POLICY, "text/plain; charset=utf-8"],
  "/ai.txt": [`# ${NOTICE}\nUser-Agent: *\nDisallow: /\n`, "text/plain; charset=utf-8"],
  "/.well-known/tdmrep.json": [
    JSON.stringify([{ location: "/", "tdm-reservation": 1, "tdm-policy": "/ai-policy.txt" }], null, 2),
    "application/json",
  ],
};
/** The answer for one of the files above, or null when the path is something else. */
export const rightsFile = (path: string): Response | null => {
  const f = FILES[path];
  return f
    ? new Response(f[0], { headers: { "content-type": f[1], "cache-control": "public, max-age=3600", ...HEADERS } })
    : null;
};
/** One of the AI readers above, by the name it gives itself. It gets a refusal instead of the page. */
export const isReader = (agent: string | null): boolean =>
  !!agent && READERS.some((r) => agent.toLowerCase().includes(r.toLowerCase()));
export const refuse = (): Response =>
  new Response(`${NOTICE}\nTerms: ${HOME}\n`, {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8", ...HEADERS },
  });
