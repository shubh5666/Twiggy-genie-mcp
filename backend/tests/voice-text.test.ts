import { describe, expect, it } from 'vitest';
import { appendVoiceTranscript } from '../../frontend/src/voiceText.js';

describe('voice transcript composer text', () => {
  it('appends recognized text without replacing the existing draft', () => {
    expect(appendVoiceTranscript('Please make it mild', 'one paneer roll'))
      .toBe('Please make it mild one paneer roll');
  });

  it('preserves draft whitespace and exact recognized quantities for user review', () => {
    expect(appendVoiceTranscript('Add this: ', '2 dosas and ₹250 budget'))
      .toBe('Add this: 2 dosas and ₹250 budget');
  });

  it('does not change the draft when transcription is empty or only whitespace', () => {
    expect(appendVoiceTranscript('my current draft', '   ')).toBe('my current draft');
  });
});
