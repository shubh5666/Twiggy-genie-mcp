import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Check, LoaderCircle, Mic, X } from 'lucide-react';
import { appendVoiceTranscript } from './voiceText.js';

type Props = {
  message: string;
  setMessage: (message: string) => void;
  disabled: boolean;
  token: string;
  api: string;
  onSend: (event: FormEvent) => void;
};
type VoiceState = 'idle' | 'requesting' | 'recording' | 'transcribing';
type AudioContextWithWebkit = Window & { webkitAudioContext?: typeof AudioContext };
const BAR_COUNT = 36;
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function recorderMimeType() {
  const options = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return options.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

export function VoiceComposer({ message, setMessage, disabled, token, api, onSend }: Props) {
  const [state, setState] = useState<VoiceState>('idle');
  const [voiceError, setVoiceError] = useState('');
  const [levels, setLevels] = useState<number[]>(() => Array(BAR_COUNT).fill(0.08));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const draftRef = useRef('');
  const sessionRef = useRef(0);
  const stateRef = useRef<VoiceState>('idle');
  const appendedTranscriptRef = useRef(false);

  function updateState(next: VoiceState) {
    stateRef.current = next;
    setState(next);
  }

  function stopWaveform() {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    analyserRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
  }

  function releaseMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function cleanupCapture(discard: boolean) {
    stopWaveform();
    releaseMicrophone();
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try { recorder.stop(); } catch { /* recorder already stopped */ }
    }
    if (discard) chunksRef.current = [];
  }

  function cancelVoice(restoreDraft = true, updateUi = true) {
    sessionRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    cleanupCapture(true);
    appendedTranscriptRef.current = false;
    if (restoreDraft && updateUi) setMessage(draftRef.current);
    if (updateUi) {
      setVoiceError('');
      updateState('idle');
    }
  }

  useEffect(() => {
    const cleanupOnPageHide = () => cancelVoice(false, false);
    window.addEventListener('pagehide', cleanupOnPageHide);
    return () => {
      window.removeEventListener('pagehide', cleanupOnPageHide);
      cancelVoice(false, false);
    };
  }, []);

  useEffect(() => {
    const input = inputRef.current;
    if (!input || state !== 'idle') return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 144)}px`;
    input.style.overflowY = input.scrollHeight > 144 ? 'auto' : 'hidden';
  }, [message, state]);

  function sampleMicrophone() {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const samples = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(samples);
    const next = Array.from({ length: BAR_COUNT }, (_, bar) => {
      const from = Math.floor((bar * samples.length) / BAR_COUNT);
      const to = Math.floor(((bar + 1) * samples.length) / BAR_COUNT);
      let squared = 0;
      for (let index = from; index < to; index += 1) {
        const sample = (samples[index] - 128) / 128;
        squared += sample * sample;
      }
      const rms = Math.sqrt(squared / Math.max(1, to - from));
      return Math.max(0.08, Math.min(1, 0.08 + rms * 3.8));
    });
    setLevels(next);
    animationRef.current = requestAnimationFrame(sampleMicrophone);
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setVoiceError('Audio recording is not supported in this browser. Try an updated Chrome, Edge or Safari.');
      return;
    }
    const mimeType = recorderMimeType();
    if (!mimeType) {
      setVoiceError('This browser has no supported WebM, MP4 or Ogg recording format. Try an updated browser.');
      return;
    }
    const BrowserAudioContext = window.AudioContext ?? (window as AudioContextWithWebkit).webkitAudioContext;
    if (!BrowserAudioContext) {
      setVoiceError('This browser cannot show live microphone levels. Try an updated browser.');
      return;
    }

    const session = ++sessionRef.current;
    draftRef.current = message;
    chunksRef.current = [];
    appendedTranscriptRef.current = false;
    setLevels(Array(BAR_COUNT).fill(0.08));
    setVoiceError('');
    updateState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const context = new BrowserAudioContext();
      audioContextRef.current = context;
      await context.resume();
      if (session !== sessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        if (context.state !== 'closed') void context.close().catch(() => undefined);
        audioContextRef.current = null;
        streamRef.current = null;
        return;
      }
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      analyserRef.current = analyser;
      sourceRef.current = source;

      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0 && session === sessionRef.current) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        if (session !== sessionRef.current) return;
        setVoiceError('The microphone recording failed. Your draft is safe; please retry.');
        cleanupCapture(true);
        updateState('idle');
      };
      recorder.onstop = () => {
        if (session !== sessionRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType });
        chunksRef.current = [];
        recorderRef.current = null;
        stopWaveform();
        releaseMicrophone();
        void transcribe(blob, session);
      };
      recorder.start(250);
      updateState('recording');
      animationRef.current = requestAnimationFrame(sampleMicrophone);
    } catch (cause) {
      if (session !== sessionRef.current) return;
      const name = cause instanceof DOMException ? cause.name : '';
      const reason = name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone permission was denied. Allow microphone access in browser settings and retry.'
        : name === 'NotFoundError' || name === 'DevicesNotFoundError'
          ? 'No microphone was found. Connect a microphone and retry.'
          : name === 'NotReadableError' || name === 'TrackStartError'
            ? 'The microphone is busy or unavailable. Close other apps using it and retry.'
            : 'Could not start microphone recording. Check the device and retry.';
      cleanupCapture(true);
      setVoiceError(reason);
      updateState('idle');
    }
  }

  function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder || stateRef.current !== 'recording') return;
    updateState('transcribing');
    stopWaveform();
    releaseMicrophone();
    try { recorder.stop(); }
    catch {
      recorderRef.current = null;
      chunksRef.current = [];
      setVoiceError('Could not finish the microphone recording. Your draft is safe; retry.');
      updateState('idle');
    }
  }

  async function transcribe(blob: Blob, session: number) {
    if (session !== sessionRef.current) return;
    if (blob.size === 0) {
      setVoiceError('No speech was captured. Check the microphone and try again.');
      updateState('idle');
      return;
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      setVoiceError('This recording is too large. Try a shorter recording.');
      updateState('idle');
      return;
    }
    updateState('transcribing');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const mimeType = blob.type.split(';')[0].toLowerCase();
      const response = await fetch(`${api}/api/voice/transcribe`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': mimeType },
        body: blob,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({})) as { transcript?: string; error?: string };
      if (!response.ok) throw new Error(result.error || `Transcription failed (${response.status})`);
      if (session !== sessionRef.current) return;
      const transcript = result.transcript?.trim() ?? '';
      if (!transcript) throw new Error('No speech was recognized. Try again in a quieter place.');
      if (!appendedTranscriptRef.current) {
        setMessage(appendVoiceTranscript(draftRef.current, transcript));
        appendedTranscriptRef.current = true;
      }
      setVoiceError('');
      updateState('idle');
      requestAnimationFrame(() => {
        const input = inputRef.current;
        input?.focus();
        const end = input?.value.length ?? 0;
        input?.setSelectionRange(end, end);
      });
    } catch (cause) {
      if (session !== sessionRef.current || (cause instanceof DOMException && cause.name === 'AbortError')) return;
      const isNetworkFailure = cause instanceof TypeError;
      setVoiceError(isNetworkFailure
        ? 'Network connection failed during transcription. Your draft is safe; retry.'
        : cause instanceof Error ? cause.message : 'Transcription failed. Your draft is safe; retry.');
      updateState('idle');
    } finally {
      if (session === sessionRef.current) abortRef.current = null;
      chunksRef.current = [];
    }
  }

  const active = state !== 'idle';
  return <div className="composer-wrap">
    <form className={`genie-composer${active ? ' recording-mode' : ''}${state === 'transcribing' ? ' processing-mode' : ''}`} onSubmit={onSend}>
      {state === 'idle' && <>
        <textarea ref={inputRef} aria-label="Message Genie" rows={1} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Message Genie" disabled={disabled} />
        <div className="composer-controls">
          <button type="button" className="composer-icon-button" aria-label="Record voice message" title="Record voice message" onClick={() => void startRecording()} disabled={disabled}>
            <Mic size={20} aria-hidden="true" />
          </button>
          <button type="submit" className="composer-send" aria-label="Send message" title="Send message" disabled={disabled || !message.trim()}>
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        </div>
      </>}
      {state !== 'idle' && <>
        <button type="button" className="composer-icon-button recording-cancel" aria-label="Cancel recording and restore draft" title="Cancel recording" onClick={() => cancelVoice(true)}>
          <X size={21} aria-hidden="true" />
        </button>
        <div className="recording-center" role="status" aria-live="polite" aria-label={state === 'requesting' ? 'Requesting microphone permission' : state === 'transcribing' ? 'Transcribing recording' : 'Recording voice message'}>
          {state === 'transcribing' ? <><LoaderCircle className="processing-spinner" size={20} aria-hidden="true" /><span className="processing-label">Transcribing</span></> : state === 'requesting' ? <span className="recording-label">Starting microphone…</span> : <div className="audio-waveform" aria-hidden="true">{levels.map((level, index) => <span key={index} style={{ transform: `scaleY(${level})` }} />)}</div>}
        </div>
        {state === 'transcribing'
          ? <span className="composer-end-spacer" aria-hidden="true" />
          : <button type="button" className="composer-icon-button recording-finish" aria-label="Finish recording and transcribe" title="Finish recording" onClick={finishRecording} disabled={state === 'requesting'}><Check size={21} aria-hidden="true" /></button>}
      </>}
    </form>
    {voiceError && <p className="composer-error" role="alert">{voiceError}</p>}
  </div>;
}
