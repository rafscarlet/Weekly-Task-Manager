export type TextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'link'; text: string; href: string };

const URL_REGEX = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

const TRAILING_PUNCT = /[.,;:!?'")\]}]+$/;

export function linkify(input: string | null | undefined): TextSegment[] {
  if (!input) return [];

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const match of input.matchAll(URL_REGEX)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const trailing = raw.match(TRAILING_PUNCT)?.[0] ?? '';
    const url = raw.slice(0, raw.length - trailing.length);

    if (!url || url.toLowerCase() === 'www.') continue;

    if (start > cursor) {
      segments.push({ kind: 'text', text: input.slice(cursor, start) });
    }
    segments.push({
      kind: 'link',
      text: url,
      href: /^www\./i.test(url) ? `https://${url}` : url,
    });
    cursor = start + url.length;
  }

  if (cursor < input.length) {
    segments.push({ kind: 'text', text: input.slice(cursor) });
  }
  return segments;
}
