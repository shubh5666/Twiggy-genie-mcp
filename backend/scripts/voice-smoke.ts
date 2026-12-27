import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { transcribeVoice } from '../src/voice.js';

const filePath = process.argv[2];
const mimeType = process.argv[3] ?? 'audio/wav';
if (!filePath) throw new Error('Usage: npm run voice:smoke -- <audio-file> [mime-type]');
const transcript = await transcribeVoice(await readFile(filePath), mimeType);
if (!transcript) throw new Error('Gemini returned an empty transcription.');
console.log(`Gemini transcription: ${transcript}`);
