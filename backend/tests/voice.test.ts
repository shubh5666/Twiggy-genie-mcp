import { describe, expect, it } from 'vitest';
import { parseVoiceTranscript, supportedVoiceMimeTypes } from '../src/voice.js';

describe('voice transcription', () => {
  it('accepts browser audio formats sent to Gemini', () => {
    expect(supportedVoiceMimeTypes.has('audio/webm')).toBe(true);
    expect(supportedVoiceMimeTypes.has('audio/mp4')).toBe(true);
    expect(supportedVoiceMimeTypes.has('text/plain')).toBe(false);
  });

  it('extracts only the transcript field and preserves spoken food and constraint text', () => {
    expect(parseVoiceTranscript('{"transcript":"Two paneer dosas, no peanuts, budget 350 rupees."}'))
      .toBe('Two paneer dosas, no peanuts, budget 350 rupees.');
  });

  it('returns an empty transcript when the model has no speech or invalid output', () => {
    expect(parseVoiceTranscript('{"transcript":""}')).toBe('');
    expect(parseVoiceTranscript('{"answer":"do this order"}')).toBe('');
    expect(parseVoiceTranscript('not json')).toBe('');
  });
});
