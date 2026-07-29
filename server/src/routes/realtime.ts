import { createEnvelope, type RealtimeEvent, type SessionEnvelope } from "@vaanibridge/shared";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";

import type { AppEnv } from "../config/env";
import {
  buildSpeechToTextProvider,
  buildTextToSpeechProvider,
  buildTranslationProvider
} from "../adapters/providerFactory";
import { verifyFirebaseTokenString } from "../services/firebaseAuth";
import { SessionCoordinator } from "../services/sessionCoordinator";

export interface RealtimeRouteDependencies {
  env: AppEnv;
}

interface AuthMessage {
  type: "auth";
  token?: string | null;
}

interface AuthAckMessage {
  type: "auth.ok" | "auth.error";
  detail?: string;
  guest?: boolean;
}

export async function registerRealtimeRoutes(
  app: FastifyInstance,
  deps: RealtimeRouteDependencies
): Promise<void> {
  await app.register(websocket);

  app.register(async (instance) => {
    instance.get(
      deps.env.WEBSOCKET_PATH,
      { websocket: true },
      (socket) => {
        let authenticatedUserId: string | null = null;
        let authResolved = false;
        const send = (event: RealtimeEvent) => {
          socket.send(JSON.stringify(createEnvelope(event, "server_event")));
        };
        const sendAuth = (event: AuthAckMessage) => {
          socket.send(JSON.stringify(event));
        };

        const coordinator = new SessionCoordinator({
          sttProvider: buildSpeechToTextProvider(deps.env),
          translationProvider: buildTranslationProvider(deps.env, app.log),
          ttsProvider: buildTextToSpeechProvider(deps.env),
          send,
          logger: app.log,
          translationBatchIntervalMs: deps.env.TRANSLATION_BATCH_INTERVAL_MS
        });

        const streamReady = coordinator.attachStream().catch((error) => {
          app.log.error({ err: error }, "failed to attach speech-to-text stream");
          send({
            session_id: "stream-setup",
            segment_id: "stream-setup-error",
            sequence_number: 0,
            event_type: "session.error",
            source_language: "en",
            target_language: "hi",
            created_at: new Date().toISOString(),
            message: "Speech recognition could not start.",
            code: "STT_STREAM_FAILED"
          });
          throw error;
        });

        socket.on("message", async (rawMessage: Buffer) => {
          const message = JSON.parse(rawMessage.toString()) as SessionEnvelope | AuthMessage;
          if ("type" in message && message.type === "auth") {
            if (message.token) {
              try {
                authenticatedUserId = await verifyFirebaseTokenString(message.token);
                authResolved = true;
                sendAuth({ type: "auth.ok" });
              } catch {
                sendAuth({ type: "auth.error", detail: "Google sign-in verification failed." });
                socket.close();
              }
              return;
            }

            if (deps.env.NODE_ENV !== "production" && deps.env.ALLOW_UNAUTHENTICATED_DEV) {
              authenticatedUserId = "dev-guest";
              authResolved = true;
              sendAuth({ type: "auth.ok", guest: true, detail: "Development guest mode enabled." });
              return;
            }

            sendAuth({ type: "auth.error", detail: "Sign in is required before starting translation." });
            socket.close();
            return;
          }

          if (!authResolved) {
            sendAuth({ type: "auth.error", detail: "Authentication did not finish before audio streaming began." });
            socket.close();
            return;
          }

          if (!authenticatedUserId) {
            send({
              session_id: "unauthenticated",
              segment_id: "auth-error",
              sequence_number: 0,
              event_type: "session.error",
              source_language: "en",
              target_language: "hi",
              created_at: new Date().toISOString(),
              message: "Sign in is required before starting translation.",
              code: "AUTH_REQUIRED"
            });
            socket.close();
            return;
          }

          if (message.payload.event_type === "audio.chunk") {
            await streamReady;
            await coordinator.start(message.payload.session_id);
            await coordinator.ingest(message.payload);
          }

          if (message.payload.event_type === "session.paused") {
            await coordinator.pause(message.payload.session_id);
          }

          if (message.payload.event_type === "session.ended") {
            await coordinator.stop(message.payload.session_id);
            socket.close();
          }
        });
      }
    );
  });
}
