'use client';
import { useEffect, useRef, useState } from 'react';
import { IconChat, IconMic } from '../icons';
import { heardText, pickVoice, speakable, speechLang } from '../../lib/voice';
import type { Dictionary } from '../../lib/i18n/index';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

// The browser's speech recognition, as far as this file uses it.
interface Recognizer {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function recognizerCtor(): (new () => Recognizer) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => Recognizer;
    webkitSpeechRecognition?: new () => Recognizer;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const canSpeak = (): boolean =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  'SpeechSynthesisUtterance' in window;

// Floating AI customer-service assistant. Stateless on the server — the whole
// transcript is sent each turn to /api/assistant/chat (BFF → NestJS → Claude).
//
// Voice (AI-07): the microphone button turns speech into text with the
// browser's own recognition and sends it as a normal question; Nhonga never
// receives the audio. A question asked by voice is answered aloud as well,
// with the browser's own voice, and "Ouvir respostas" turns that on or off.
export function ChatWidget({ t, locale = 'pt' }: { t: Dictionary['assistant']; locale?: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([{ role: 'assistant', content: t.greeting }]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [micOk, setMicOk] = useState(false);
  const [speakOk, setSpeakOk] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<Recognizer | null>(null);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  // Feature checks run after mount so the server and the browser render the same.
  useEffect(() => {
    setMicOk(recognizerCtor() !== null);
    setSpeakOk(canSpeak());
  }, []);

  useEffect(() => {
    if (open) {
      listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      inputRef.current?.focus();
    }
  }, [open, messages, busy]);

  function stopVoice() {
    recRef.current?.abort();
    recRef.current = null;
    setListening(false);
    if (canSpeak()) window.speechSynthesis.cancel();
  }

  // Closing the panel or leaving the page silences the assistant.
  useEffect(() => {
    if (!open) stopVoice();
    return stopVoice;
  }, [open]);

  function say(text: string) {
    if (!canSpeak()) return;
    const words = speakable(text);
    if (!words) return;
    const lang = speechLang(locale);
    const u = new SpeechSynthesisUtterance(words);
    u.lang = lang;
    const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
    if (voice) u.voice = voice;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  async function ask(text: string, aloud: boolean) {
    if (text === '' || busy) return;
    const next = [...messagesRef.current, { role: 'user' as const, content: text }];
    setMessages(next);
    setInput('');
    setBusy(true);
    let reply = t.error;
    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Only the model-visible turns (skip the local greeting) go upstream.
        body: JSON.stringify({ messages: next.filter((_, i) => i > 0) }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string };
      if (res.ok && data.reply) reply = data.reply;
    } catch {
      /* the error text is shown */
    } finally {
      setBusy(false);
    }
    setMessages((m) => [...m, { role: 'assistant', content: reply }]);
    if (aloud) say(reply);
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    void ask(input.trim(), readAloud);
  }

  function toggleMic() {
    if (listening) {
      stopVoice();
      return;
    }
    const Ctor = recognizerCtor();
    if (!Ctor || busy) return;
    if (canSpeak()) window.speechSynthesis.cancel();
    const rec = new Ctor();
    rec.lang = speechLang(locale);
    rec.interimResults = false;
    rec.continuous = false;
    let heard = false;
    rec.onresult = (e) => {
      const text = heardText(e.results);
      if (!text) return;
      heard = true;
      setVoiceNote('');
      // A spoken question gets a spoken answer.
      setReadAloud(true);
      void ask(text, true);
    };
    rec.onerror = () => {
      heard = true;
      setVoiceNote(t.voice_error);
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      if (!heard) setVoiceNote(t.voice_nothing);
    };
    recRef.current = rec;
    setVoiceNote('');
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      setVoiceNote(t.voice_error);
    }
  }

  function toggleReadAloud() {
    setReadAloud((on) => {
      if (on && canSpeak()) window.speechSynthesis.cancel();
      return !on;
    });
  }

  return (
    <>
      <button
        type="button"
        className={`chatfab ${open ? 'is-open' : ''}`}
        aria-label={open ? t.close : t.open}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <span aria-hidden="true">×</span> : <IconChat width={24} height={24} />}
      </button>

      {open ? (
        <section className="chatpanel" role="dialog" aria-label={t.title}>
          <header className="chatpanel__head">
            <span className="chatpanel__avatar" aria-hidden="true">
              <IconChat width={18} height={18} />
            </span>
            <span className="chatpanel__titles">
              <strong>{t.title}</strong>
              <small>{t.subtitle}</small>
            </span>
            {speakOk ? (
              <button
                type="button"
                className={`chatpanel__speak ${readAloud ? 'is-on' : ''}`}
                aria-pressed={readAloud}
                onClick={toggleReadAloud}
              >
                {t.read_aloud}
              </button>
            ) : null}
            <button
              type="button"
              className="chatpanel__close"
              aria-label={t.close}
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </header>

          <div className="chatpanel__body" ref={listRef}>
            {messages.map((m, i) => (
              <div key={i} className={`chatmsg chatmsg--${m.role}`}>
                {m.content}
              </div>
            ))}
            {busy ? (
              <div className="chatmsg chatmsg--assistant chatmsg--typing" aria-live="polite">
                <span className="chatdot" />
                <span className="chatdot" />
                <span className="chatdot" />
                <span className="sr-only">{t.thinking}</span>
              </div>
            ) : null}
          </div>

          <p className="chatpanel__voice" role="status" aria-live="polite">
            {listening ? t.listening : voiceNote}
          </p>
          <form className="chatpanel__input" onSubmit={send}>
            {micOk ? (
              <button
                type="button"
                className={`chatpanel__mic ${listening ? 'is-listening' : ''}`}
                aria-label={listening ? t.mic_stop : t.mic}
                title={listening ? t.mic_stop : t.mic}
                aria-pressed={listening}
                disabled={busy}
                onClick={toggleMic}
              >
                <IconMic width={18} height={18} />
              </button>
            ) : null}
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              maxLength={2000}
            />
            <button
              type="submit"
              className="chatpanel__send"
              disabled={busy || input.trim() === ''}
            >
              {t.send}
            </button>
          </form>
          <p className="chatpanel__disclaimer">{t.disclaimer}</p>
        </section>
      ) : null}
    </>
  );
}
