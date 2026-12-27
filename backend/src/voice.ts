import { GoogleGenAI } from '@google/genai';

export const supportedVoiceMimeTypes = new Set([
  'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/aac',
  'audio/mpeg', 'audio/mp3', 'audio/flac', 'audio/m4a', 'audio/opus',
]);

export class VoiceTranscriptionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'VoiceTranscriptionError';
  }
}

export function parseVoiceTranscript(output?: string) {
  if (!output?.trim()) return '';
  try {
    const parsed: unknown = JSON.parse(output);
    if (parsed && typeof parsed === 'object' && 'transcript' in parsed && typeof parsed.transcript === 'string') return parsed.transcript.trim();
  } catch { /* invalid structured output is treated as no transcript */ }
  return '';
}

export async function transcribeVoice(buffer: Buffer, mimeType: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY ?? process.env.Gemini_API_Key;
  if (!apiKey) throw new VoiceTranscriptionError('Gemini API key is not configured on the backend.', 503);
  if (!buffer.length) throw new VoiceTranscriptionError('No audio was received. Please record again.', 400);
  if (!supportedVoiceMimeTypes.has(mimeType)) throw new VoiceTranscriptionError('This audio format is not supported. Please retry using a supported browser.', 415);
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  try {
    const gemini = new GoogleGenAI({ apiKey });
    const response = await gemini.models.generateContent({
      model,
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: buffer.toString('base64') } },
          { text: 'Transcribe only the spoken words in the attached audio. The speech may be English, Hindi, or mixed Hinglish; detect the language automatically and preserve its original script and code-switching. Be verbatim. Preserve negations, quantities, prices, food names, and corrections exactly as spoken. For Indian food terms, use canonical spellings when the audio matches them, including paneer, dosa/dosas, idli, vada, uttapam, biryani, pulao, paratha, roti, naan, thali, chole bhature, samosa, tikka, curry, and raita. Never change a number or negation to make a sentence seem more plausible. Do not answer the request, interpret it, add commentary, or perform any action. If there is no intelligible speech, return an empty transcript.' },
        ],
      }],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: { transcript: { type: 'string' } },
          required: ['transcript'],
          additionalProperties: false,
        },
        temperature: 0,
      },
    });
    return parseVoiceTranscript(response.text);
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? error.status : 'network-or-unknown';
    console.error(`[voice] Gemini transcription failed (${status})`);
    throw new VoiceTranscriptionError('Gemini could not transcribe this recording. Your draft is safe; please retry.', 502);
  }
}
