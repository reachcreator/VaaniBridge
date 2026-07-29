import { createEnvelope, type RealtimeEvent, type SessionEnvelope } from "@vaanibridge/shared";
import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";

import type { AppEnv } from "../config/env";
import { verifyFirebaseTokenString } from "../services/firebaseAuth";
import { SessionCoordinator } from "../services/sessionCoordinator";
import type { SpeechToTextProvider, TextToSpeechProvider, TranslationProvider } from "../types/providers";

export interface RealtimeRouteDependencies {
  env: AppEnv;
  sttProvider: SpeechToTextProvider;
  translationProvider: TranslationProvider;
  ttsProvider: TextToSpeechProvider;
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
        const send = (event: RealtimeEvent) => {
          socket.send(JSON.stringify(createEnvelope(event, "server_event")));
        };

        const coordinator = new SessionCoordinator({
          sttProvider: deps.sttProvider,
          translationProvider: deps.translationProvider,
          ttsProvider: deps.ttsProvider,
          send,
          logger: app.log
        });

        void coordinator.attachStream();

        socket.on("message", async (rawMessage: Buffer) => {
          const message = JSON.parse(rawMessage.toString()) as SessionEnvelope | { type: "auth"; token: string };
          if ("type" in message && message.type === "auth") {
            authenticatedUserId = await verifyFirebaseTokenString(message.token);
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
