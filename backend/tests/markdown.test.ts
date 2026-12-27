import { describe, expect, it } from 'vitest';
import { parseInlineMarkdown } from '../../frontend/src/markdown.js';

describe('streaming-safe chat markdown', () => {
  it('parses bold text while keeping surrounding text and punctuation', () => {
    expect(parseInlineMarkdown('Try **Chole Bhature** today.')).toEqual([
      { type: 'text', value: 'Try ' },
      { type: 'strong', value: 'Chole Bhature' },
      { type: 'text', value: ' today.' },
    ]);
  });

  it('leaves incomplete streaming delimiters as plain text until they close', () => {
    expect(parseInlineMarkdown('Try **Chole')).toEqual([{ type: 'text', value: 'Try **Chole' }]);
  });

  it('does not interpret raw HTML or unsafe link protocols', () => {
    expect(parseInlineMarkdown('<img src=x onerror=alert(1)>')).toEqual([{ type: 'text', value: '<img src=x onerror=alert(1)>' }]);
    expect(parseInlineMarkdown('[click](javascript:alert(1))')).toEqual([{ type: 'text', value: '[click](javascript:alert(1))' }]);
  });
});
