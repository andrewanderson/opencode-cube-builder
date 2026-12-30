// Playtest-capture helpers.

// The playtestdata endpoint takes exactly one body key. Keep it that way so no
// stray parameter ever leaks into the request.
export const playtestRequestBody = (
  lastKey?: string | null
): { lastKey?: string | null } => {
  if (lastKey === undefined) return {};
  return { lastKey };
};

// P1P1 pack pages are browser-rendered. Detect HTML so the tool can refuse
// to scrape instead of dumping markup.
export const looksLikeHtml = (text: string): boolean => {
  const head = text.slice(0, 512).trimStart().toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html");
};
