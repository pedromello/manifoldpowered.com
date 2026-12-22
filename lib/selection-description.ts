export type SelectionDescriptionPart = string | { text: string; href: string };

const URL_IN_DESCRIPTION = /(?<![^\s(\[{"'“‘<])https?:\/\/[^\s<>"'“”‘’]+/giu;
const CLOSING_MARKS: Readonly<Record<string, string>> = {
  ")": "(",
  "]": "[",
  "}": "{",
};

function trimUrlPunctuation(candidate: string): string {
  const excess = new Map(
    Object.entries(CLOSING_MARKS).map(([closer, opener]) => [
      closer,
      candidate.split(closer).length - candidate.split(opener).length,
    ]),
  );
  let end = candidate.length;
  while (end > 0) {
    const last = candidate[end - 1];
    const unmatched = excess.get(last) ?? 0;
    if (unmatched > 0) {
      excess.set(last, unmatched - 1);
    } else if (!/[.,!?;:…]/u.test(last)) {
      break;
    }
    end--;
  }
  return candidate.slice(0, end);
}

function allowedUrl(text: string, domains: ReadonlySet<string>): string | null {
  if (text.includes("\\")) return null;
  try {
    const url = new URL(text);
    if (url.username || url.password || url.port || !domains.has(url.hostname))
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function selectionDescriptionParts(
  description: string,
  allowedDomains: readonly string[],
): SelectionDescriptionPart[] {
  if (allowedDomains.length === 0) return [description];
  const domains = new Set(allowedDomains);
  const parts: SelectionDescriptionPart[] = [];
  let offset = 0;
  for (const match of description.matchAll(URL_IN_DESCRIPTION)) {
    const text = trimUrlPunctuation(match[0]);
    const href = allowedUrl(text, domains);
    if (!href) continue;
    const leading = description.slice(offset, match.index);
    if (leading) parts.push(leading);
    parts.push({ text, href });
    offset = match.index + text.length;
  }
  if (offset < description.length) parts.push(description.slice(offset));
  return parts;
}
