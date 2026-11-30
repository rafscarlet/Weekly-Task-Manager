export type TextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'link'; text: string; href: string };

// "http(s)://…" or "www.…", up to the next whitespace, quote or angle bracket.
// Bare domains like "example.com" are not matched on purpose: too many false
// positives ("file.txt", "v2.1.3").
const URL_REGEX = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

// Punctuation that usually ends the sentence rather than the URL:
// "see https://x.com." / "(https://x.com)".
const TRAILING_PUNCT = /[.,;:!?'")\]}]+$/;

/**
 * Splits free text into plain-text and link segments, in order.
 * Concatenating every segment's `text` gives back the original input.
 * Hrefs are always http(s), so a description can never produce a
 * `javascript:` or `file:` link.
 */
export function linkify(input: string | null | undefined): TextSegment[] {
  if (!input) return [];

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const match of input.matchAll(URL_REGEX)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const trailing = raw.match(TRAILING_PUNCT)?.[0] ?? '';
    const url = raw.slice(0, raw.length - trailing.length);

    // e.g. "www." on its own: nothing left after trimming, leave it as text.
    if (!url || url.toLowerCase() === 'www.') continue;

    if (start > cursor) {
      segments.push({ kind: 'text', text: input.slice(cursor, start) });
    }
    segments.push({
      kind: 'link',
      text: url,
      href: /^www\./i.test(url) ? `https://${url}` : url,
    });
    // Trimmed punctuation is not consumed, so it lands in the next text segment.
    cursor = start + url.length;
  }

  if (cursor < input.length) {
    segments.push({ kind: 'text', text: input.slice(cursor) });
  }
  return segments;
}
