import { parseInlineMarkdown } from './markdown.js';

export function MarkdownText({ source }: { source: string }) {
  return <>
    {parseInlineMarkdown(source).map((part, index) => {
      if (part.type === 'strong') return <strong key={index}>{part.value}</strong>;
      if (part.type === 'emphasis') return <em key={index}>{part.value}</em>;
      if (part.type === 'code') return <code key={index}>{part.value}</code>;
      if (part.type === 'link') return <a key={index} href={part.href} target="_blank" rel="noopener noreferrer">{part.value}</a>;
      return <span key={index}>{part.value}</span>;
    })}
  </>;
}
