import type { AligeoChatTurn } from '../types/geowarn';

const STORAGE_PREFIX = 'geowarn-aligeo-chat-v1:';
const MAX_CACHED_TURNS = 30;

export interface CachedChatSession {
  sessionId: string;
  turns: AligeoChatTurn[];
}

function generateSessionId(role: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${role}-${rand}`;
}

export function readAligeoCache(role: string): CachedChatSession {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${role}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedChatSession>;
      if (typeof parsed.sessionId === 'string' && Array.isArray(parsed.turns)) {
        return {
          sessionId: parsed.sessionId,
          turns: parsed.turns.slice(-MAX_CACHED_TURNS),
        };
      }
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }
  return { sessionId: generateSessionId(role), turns: [] };
}

export function saveAligeoCache(role: string, session: CachedChatSession): void {
  try {
    localStorage.setItem(
      `${STORAGE_PREFIX}${role}`,
      JSON.stringify({
        sessionId: session.sessionId,
        turns: session.turns.slice(-MAX_CACHED_TURNS),
      }),
    );
  } catch {
    // Ignore quota/private-mode storage errors.
  }
}

export function clearAligeoCache(role: string): CachedChatSession {
  const fresh: CachedChatSession = { sessionId: generateSessionId(role), turns: [] };
  saveAligeoCache(role, fresh);
  return fresh;
}
