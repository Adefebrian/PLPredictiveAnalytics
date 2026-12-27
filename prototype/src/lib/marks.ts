/** StatsBomb asks for its logo wherever analysis made from its data is shown. The server says in the page whether the file is there; the credit in words always stands. */
export const sourceLogo = (): string => {
  const src = document.querySelector<HTMLMetaElement>('meta[name="statsbomb"]')?.content;
  return src
    ? `<a class="sb" href="https://statsbomb.com" target="_blank" rel="noreferrer"><img src="${src}" alt="StatsBomb" width="92" height="14"></a>`
    : "";
};
/** True while the site shows plain badges of its own instead of the club crests. */
export const plainBadges = () => !!document.querySelector('meta[name="crests"][content="plain"]');
