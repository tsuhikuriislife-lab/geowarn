import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Languages,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  clearAligeoServerHistory,
  sendAligeoChat,
  transcribeWithPsy,
  translateWithPsy,
} from '../services/api';
import type { AligeoChatTurn } from '../types/geowarn';
import type { Role } from '../types/plan';
import {
  clearAligeoCache,
  readAligeoCache,
  saveAligeoCache,
  type CachedChatSession,
} from '../utils/aligeoCache';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

interface AligeoChatProps {
  role: Role;
  context: Record<string, unknown>;
}

const ROLE_SUBTITLE: Record<'publico' | 'campo' | 'funcionario', string> = {
  publico: 'Tu inmueble, zona y emergencias',
  campo: 'Revisiones, discapacidades, MedPsy y traducción',
  funcionario: 'Navegación, historial y apoyo a decisiones',
};

const QUICK_PROMPTS: Record<'publico' | 'campo' | 'funcionario', string[]> = {
  publico: [
    '¿Qué información hay sobre mi inmueble y zona?',
    'Consejos en caso de emergencia',
    '¿Qué hacer ante lluvia fuerte o inundación?',
  ],
  campo: [
    'Recuérdame el checklist de revisión técnica',
    '¿Cómo atender a una persona con discapacidad?',
    'Resumen de la casa o zona seleccionada',
  ],
  funcionario: [
    '¿Cómo navego por las pestañas del sistema?',
    'Consulta el historial de catástrofes de esta zona',
    'Dame variables de alerta para apoyar una decisión',
  ],
};

const TRANSLATE_TARGETS = [
  { code: 'en', label: 'Inglés (EN)' },
  { code: 'fr', label: 'Francés (FR)' },
  { code: 'pt', label: 'Portugués (PT)' },
  { code: 'lectura_facil', label: 'Lectura fácil (ES)' },
  { code: 'es', label: 'Español (ES)' },
];

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstanceLike) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getWelcomeMessage(role: 'publico' | 'campo' | 'funcionario'): string {
  if (role === 'funcionario') {
    return '¡Hola! Soy Aligeo. Te ayudo a navegar por GeoWarn, consultar inmuebles, zonas e historial de catástrofes, y analizar variables de alerta para apoyar tus decisiones (la decisión final siempre es tuya).';
  }
  if (role === 'campo') {
    return '¡Hola! Soy Aligeo para equipo de campo. Puedo recordarte pasos de revisión técnica, resolver dudas sobre discapacidades y consultar tu zona/visita actual. También tienes STT, TranslatePsy y MedPsy.';
  }
  return '¡Hola! Soy Aligeo. Puedo ayudarte con información de tu propio inmueble (consultado en «Mi casa»), tu zona afectada y consejos en caso de emergencia, además de dictado por voz (STT), TranslatePsy y MedPsy.';
}

function toAiRole(role: Role): 'publico' | 'campo' | 'funcionario' {
  if (role === 'equipo') return 'funcionario';
  if (role === 'campo') return 'campo';
  return 'publico';
}

export function AligeoChat({ role: appRole, context }: AligeoChatProps) {
  const role = toAiRole(appRole);
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<CachedChatSession>(() => readAligeoCache(role));
  const [targetLanguage, setTargetLanguage] = useState('en');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [sttStatus, setSttStatus] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const supportsPsyTools = role === 'publico' || role === 'campo';

  // Reload cached conversation when the active role changes.
  useEffect(() => {
    const loaded = readAligeoCache(role);
    setSession(loaded);
    setSttStatus('');
  }, [role]);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [open, session.turns.length, busy]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const appendTurnAndSave = (nextTurns: AligeoChatTurn[]) => {
    const updated: CachedChatSession = {
      sessionId: session.sessionId,
      turns: [...session.turns, ...nextTurns].slice(-30),
    };
    setSession(updated);
    saveAligeoCache(role, updated);
  };

  const handleSend = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || busy) return;
    const now = new Date().toISOString();

    const userTurn: AligeoChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      tool_mode: 'auto',
      timestamp: now,
    };

    const nextTurns = [...session.turns, userTurn].slice(-30);
    const optimistic: CachedChatSession = {
      sessionId: session.sessionId,
      turns: nextTurns,
    };
    setSession(optimistic);
    saveAligeoCache(role, optimistic);
    if (!rawText) setInput('');
    setBusy(true);
    setSttStatus('');

    try {
      const res = await sendAligeoChat({
        session_id: session.sessionId,
        role,
        message: text,
        tool_mode: 'auto',
        history: session.turns,
        context,
      });

      const botTurn: AligeoChatTurn = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        tool_mode: res.tool_mode,
        tool_model: res.provider_metadata.tool_model,
        routed_by: res.routed_by,
        routing_reason: res.routing_reason,
        guardrail_notice: res.guardrail_notice,
        suggested_actions: res.suggested_actions,
        timestamp: res.provider_metadata.generated_at,
      };
      const withBot: CachedChatSession = {
        sessionId: session.sessionId,
        turns: [...nextTurns, botTurn].slice(-30),
      };
      setSession(withBot);
      saveAligeoCache(role, withBot);
    } catch {
      appendTurnAndSave([
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content:
            'No pude conectarme con el servicio de IA (QVAC Psy). Verifica que el microservicio ai-qvac esté activo.',
          tool_mode: 'general',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleTranslateLastReply = async (textToTranslate: string) => {
    if (!supportsPsyTools || busy) return;
    setBusy(true);
    try {
      const res = await translateWithPsy({
        role,
        text: textToTranslate,
        target_language: targetLanguage,
      });
      appendTurnAndSave([
        {
          id: `tr-${Date.now()}`,
          role: 'assistant',
          content: `🌐 TranslatePsy (${res.target_language}):\n${res.translated_text}\n\n${res.plain_language_note}`,
          tool_mode: 'translatepsy',
          tool_model: 'TranslatePsy',
          timestamp: new Date().toISOString(),
        },
      ]);
    } catch {
      setSttStatus('No se pudo traducir con TranslatePsy.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearChat = async () => {
    const oldId = session.sessionId;
    const fresh = clearAligeoCache(role);
    setSession(fresh);
    setSttStatus('Conversación reiniciada.');
    await clearAligeoServerHistory(role, oldId);
  };

  const toggleStt = async () => {
    if (listening) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setListening(false);
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (SpeechCtor) {
      try {
        const recognition = new SpeechCtor();
        recognition.lang = 'es-CO';
        recognition.interimResults = true;
        recognition.continuous = false;
        const baseText = input.trim();

        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i += 1) {
            transcript += event.results[i][0]?.transcript ?? '';
          }
          const combined = baseText ? `${baseText} ${transcript.trim()}` : transcript.trim();
          setInput(combined);
        };
        recognition.onerror = () => {
          setListening(false);
          setSttStatus('No se pudo capturar voz. Revisa el permiso del micrófono.');
        };
        recognition.onend = () => {
          setListening(false);
          setSttStatus('Transcripción STT lista.');
        };

        recognitionRef.current = recognition;
        setListening(true);
        setSttStatus('Escuchando con STT… habla ahora.');
        recognition.start();
        return;
      } catch {
        setListening(false);
      }
    }

    // Fallback via MediaRecorder + TranscribePsy endpoint
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          setListening(false);
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64 = String(reader.result ?? '').split(',')[1] ?? '';
            try {
              const res = await transcribeWithPsy({
                role,
                language: 'es-CO',
                audio_base64: base64,
                mime_type: blob.type,
              });
              if (res.transcript) {
                setInput((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
                setSttStatus('Audio transcrito con TranscribePsy.');
              } else {
                setSttStatus('Tu navegador no soporta dictado directo; escribe o usa Chrome/Edge para STT.');
              }
            } catch {
              setSttStatus('No se pudo transcribir el audio.');
            }
          };
          reader.readAsDataURL(blob);
        };

        mediaRecorderRef.current = recorder;
        setListening(true);
        setSttStatus('Grabando audio para TranscribePsy… pulsa de nuevo para detener.');
        recorder.start();
        return;
      } catch {
        setListening(false);
      }
    }

    setSttStatus('El micrófono / STT no está disponible en este navegador.');
  };

  return (
    <div className="aligeo-root">
      {!open && (
        <button
          type="button"
          className="aligeo-launcher"
          onClick={() => setOpen(true)}
          aria-label="Abrir asistente Aligeo"
        >
          <Bot size={18} />
          <span>Aligeo</span>
          {session.turns.length > 0 && (
            <span className="aligeo-count">{session.turns.length}</span>
          )}
        </button>
      )}

      {open && (
        <section className="aligeo-drawer" aria-label="Chatbot Aligeo">
          <header className="aligeo-head">
            <div className="aligeo-title">
              <Bot size={18} />
              <div>
                <strong>Aligeo</strong>
                <small>{ROLE_SUBTITLE[role]}</small>
              </div>
            </div>
            <div className="aligeo-head-actions">
              <button
                type="button"
                className="btn-icon"
                title="Nueva conversación (limpiar caché)"
                aria-label="Limpiar conversación"
                onClick={() => void handleClearChat()}
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="btn-icon"
                title="Cerrar Aligeo"
                aria-label="Cerrar Aligeo"
                onClick={() => setOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
          </header>

          <div className="aligeo-auto-bar">
            <Sparkles size={13} aria-hidden="true" />
            <span>
              {supportsPsyTools
                ? 'Enrutamiento automático: BotPsy · MedPsy · TranslatePsy'
                : 'Enrutamiento automático: BotPsy · Apoyo a decisiones'}
            </span>
          </div>

          <div className="aligeo-messages" ref={listRef}>
            <div className="aligeo-msg aligeo-msg-assistant">
              <div className="aligeo-msg-meta">Aligeo · Contexto guardado en caché local</div>
              <div className="aligeo-msg-body">{getWelcomeMessage(role)}</div>
              <div className="aligeo-quick">
                {QUICK_PROMPTS[role].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="aligeo-chip"
                    onClick={() => void handleSend(prompt)}
                    disabled={busy}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {session.turns.map((turn) => (
              <div
                key={turn.id}
                className={`aligeo-msg ${
                  turn.role === 'user' ? 'aligeo-msg-user' : 'aligeo-msg-assistant'
                }`}
              >
                <div className="aligeo-msg-meta">
                  {turn.role === 'user'
                    ? 'Tú'
                    : `Aligeo · ${
                        turn.tool_mode === 'decision_support'
                          ? 'Apoyo decisión'
                          : (turn.tool_model ?? 'BotPsy')
                      }${turn.routed_by && turn.routed_by !== 'explicit-tool' ? ' (auto)' : ''}`}
                </div>
                {turn.guardrail_notice && (
                  <div className="aligeo-guardrail">{turn.guardrail_notice}</div>
                )}
                <div className="aligeo-msg-body">{turn.content}</div>
                {turn.role === 'assistant' && supportsPsyTools && (
                  <div className="aligeo-msg-actions">
                    <select
                      aria-label="Idioma para traducir"
                      className="aligeo-inline-select"
                      value={targetLanguage}
                      onChange={(e) => setTargetLanguage(e.target.value)}
                    >
                      {TRANSLATE_TARGETS.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-xs"
                      onClick={() => void handleTranslateLastReply(turn.content)}
                      disabled={busy}
                    >
                      <Languages size={11} />
                      <span>Traducir</span>
                    </button>
                  </div>
                )}
                {turn.suggested_actions && turn.suggested_actions.length > 0 && (
                  <div className="aligeo-quick">
                    {turn.suggested_actions.map((act) => (
                      <button
                        key={act}
                        type="button"
                        className="aligeo-chip"
                        onClick={() => void handleSend(act)}
                        disabled={busy}
                      >
                        {act}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {busy && (
              <div className="aligeo-msg aligeo-msg-assistant">
                <div className="aligeo-msg-body">Aligeo está pensando…</div>
              </div>
            )}
          </div>

          {sttStatus && (
            <div className="aligeo-stt-status" role="status">
              {sttStatus}
            </div>
          )}

          <form
            className="aligeo-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
          >
            <button
              type="button"
              className={`btn-icon aligeo-mic ${listening ? 'listening' : ''}`}
              onClick={() => void toggleStt()}
              title={listening ? 'Detener dictado STT' : 'Hablar con STT (voz a texto)'}
              aria-label={listening ? 'Detener dictado STT' : 'Dictar por voz (STT)'}
            >
              {listening ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Escribe o dicta con STT lo que necesitas…"
              aria-label="Mensaje para Aligeo"
              disabled={busy}
            />
            <button
              type="submit"
              className="btn-sm btn-primary"
              disabled={busy || !input.trim()}
              aria-label="Enviar mensaje a Aligeo"
            >
              <Send size={14} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
