export type MarkdownPart =
  | { type: 'text'; value: string }
  | { type: 'strong' | 'emphasis' | 'code'; value: string }
  | { type: 'link'; value: string; href: string };

const inlinePattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;

export function parseInlineMarkdown(source: string): MarkdownPart[] {
  const parts: MarkdownPart[] = [];
  let cursor = 0;
  for (const match of source.matchAll(inlinePattern)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ type: 'text', value: source.slice(cursor, index) });
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) parts.push({ type: 'strong', value: token.slice(2, -2) });
    else if (token.startsWith('__') && token.endsWith('__')) parts.push({ type: 'strong', value: token.slice(2, -2) });
    else if (token.startsWith('`')) parts.push({ type: 'code', value: token.slice(1, -1) });
    else if (token.startsWith('*') || token.startsWith('_')) parts.push({ type: 'emphasis', value: token.slice(1, -1) });
    else {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) parts.push({ type: 'link', value: link[1], href: link[2] });
      else parts.push({ type: 'text', value: token });
    }
    cursor = index + token.length;
  }
  if (cursor < source.length) parts.push({ type: 'text', value: source.slice(cursor) });
  return parts.length ? parts : [{ type: 'text', value: source }];
}
