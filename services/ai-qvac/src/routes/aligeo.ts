import { Router } from 'express';
import type { ChatCache } from '../cache/chatCache.js';
import type { AppConfig } from '../config.js';
import {
  AligeoChatRequestSchema,
  AligeoRoleSchema,
  AligeoTranscribeRequestSchema,
  AligeoTranslateRequestSchema,
  type AligeoChatMessage,
  type QvacPsyProvider,
} from '../types/qvac.js';

export function createAligeoRouter(
  provider: QvacPsyProvider,
  chatCache: ChatCache,
  config: AppConfig,
): Router {
  const router = Router();

  router.post('/api/v1/aligeo/chat', async (req, res, next) => {
    try {
      const input = AligeoChatRequestSchema.parse(req.body);
      const cached = await chatCache.getHistory(input.role, input.session_id);
      const effectiveHistory = cached.length > 0 ? cached : input.history;

      const response = await provider.chatWithAligeo({
        ...input,
        history: effectiveHistory,
      });

      const now = new Date().toISOString();
      const newTurns: AligeoChatMessage[] = [
        {
          role: 'user',
          content: input.message,
          tool_mode: response.tool_mode,
          timestamp: now,
        },
        {
          role: 'assistant',
          content: response.reply,
          tool_mode: response.tool_mode,
          timestamp: response.provider_metadata.generated_at,
        },
      ];

      const stored = await chatCache.appendTurns(
        input.role,
        input.session_id,
        newTurns,
        config.chatCacheTtlSeconds,
      );

      res.status(200).json({
        ...response,
        cached_turns: stored.length,
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/v1/aligeo/history/:role/:sessionId', async (req, res, next) => {
    try {
      const role = AligeoRoleSchema.parse(req.params.role);
      const sessionId = req.params.sessionId.trim();
      const messages = await chatCache.getHistory(role, sessionId);
      res.status(200).json({ role, session_id: sessionId, messages });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/api/v1/aligeo/history/:role/:sessionId', async (req, res, next) => {
    try {
      const role = AligeoRoleSchema.parse(req.params.role);
      const sessionId = req.params.sessionId.trim();
      await chatCache.clearHistory(role, sessionId);
      res.status(200).json({ role, session_id: sessionId, cleared: true });
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/v1/aligeo/translate', async (req, res, next) => {
    try {
      if (req.body?.role === 'funcionario') {
        res.status(403).json({
          error: 'forbidden_for_role',
          message: 'TranslatePsy está habilitado únicamente para usuarios públicos y equipo de campo.',
        });
        return;
      }
      const input = AligeoTranslateRequestSchema.parse(req.body);
      const translated = await provider.translateWithPsy(input);
      res.status(200).json(translated);
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/v1/aligeo/transcribe', async (req, res, next) => {
    try {
      const input = AligeoTranscribeRequestSchema.parse(req.body);
      const sttEndpoint = process.env.QVAC_TRANSCRIBE_URL?.trim();

      if (sttEndpoint && input.audio_base64) {
        const audioBuffer = Buffer.from(input.audio_base64, 'base64');
        const form = new FormData();
        form.append(
          'file',
          new Blob([audioBuffer], { type: input.mime_type || 'audio/webm' }),
          'voice.webm',
        );
        form.append('model', 'qvac-transcribepsy');
        form.append('language', input.language);

        const headers: Record<string, string> = {};
        if (config.qvac.apiKey) {
          headers.Authorization = `Bearer ${config.qvac.apiKey}`;
        }

        const sttRes = await fetch(sttEndpoint, {
          method: 'POST',
          headers,
          body: form,
        });
        if (sttRes.ok) {
          const sttPayload = (await sttRes.json()) as { text?: string };
          res.status(200).json({
            tool: 'TranscribePsy',
            model_id: 'qvac-transcribepsy',
            runtime_mode: provider.mode,
            language: input.language,
            transcript: sttPayload.text ?? '',
            source: 'qvac-transcribepsy',
          });
          return;
        }
      }

      res.status(200).json({
        tool: 'TranscribePsy',
        model_id: 'qvac-transcribepsy',
        runtime_mode: provider.mode,
        language: input.language,
        transcript: input.transcript_hint ?? '',
        source: 'client-speech-fallback',
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
