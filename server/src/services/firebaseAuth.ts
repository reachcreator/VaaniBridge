import admin from "firebase-admin";
import type { FastifyRequest } from "fastify";

import type { AppEnv } from "../config/env";

let initialized = false;

export function initializeFirebaseAdmin(env: AppEnv): void {
  if (initialized) {
    return;
  }

  admin.initializeApp({
    projectId: env.FIREBASE_PROJECT_ID
  });
  initialized = true;
}

export async function verifyFirebaseIdToken(request: FastifyRequest): Promise<string> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Missing Firebase ID token");
  }

  const token = authHeader.replace("Bearer ", "").trim();
  const decoded = await admin.auth().verifyIdToken(token);
  return decoded.uid;
}

export async function verifyFirebaseTokenString(token: string): Promise<string> {
  const decoded = await admin.auth().verifyIdToken(token);
  return decoded.uid;
}
