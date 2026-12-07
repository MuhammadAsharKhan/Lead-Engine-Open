export const EXCERPT_LIMIT = 1500;

/** Pages whose text belongs in the excerpt: the home page and About. */
export function isExcerptPage(url) {
  let path;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return false;
  }
  return path === '/' || path === '' || /^\/(about|about-us|company|who-we-are)\/?/.test(path);
}

/**
 * Up to 1,500 characters of readable text, home page first, then About.
 * Text is already stripped of scripts and styles by the extractor.
 */
export function buildExcerpt(pages) {
  const parts = [];
  for (const page of pages ?? []) {
    if (!isExcerptPage(page.url)) continue;
    const text = String(page.text ?? '')
      .replace(/\s*\n\s*/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (text && !parts.includes(text)) parts.push(text);
  }

  const joined = parts.join('\n\n').trim();
  if (joined.length <= EXCERPT_LIMIT) return joined;

  const cut = joined.slice(0, EXCERPT_LIMIT);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > EXCERPT_LIMIT * 0.8 ? cut.slice(0, lastSpace) : cut).trim();
}
