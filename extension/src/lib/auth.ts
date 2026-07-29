import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithCredential, signOut, type User } from "firebase/auth";

import { extensionEnv } from "./env";

function hasFirebaseConfig(): boolean {
  return Object.values(extensionEnv.firebase).every((value) => value.length > 0);
}

function getFirebaseAuth() {
  if (!hasFirebaseConfig()) {
    return null;
  }

  const app = initializeApp(extensionEnv.firebase);
  return getAuth(app);
}

async function getChromeIdentityToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: true }, (token) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      if (!token?.token) {
        reject(new Error("Google sign-in did not return an access token."));
        return;
      }

      resolve(token.token);
    });
  });
}

export async function signInWithGoogleAccount(): Promise<User> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error("Firebase web configuration is missing.");
  }

  const token = await getChromeIdentityToken();
  const credential = GoogleAuthProvider.credential(null, token);
  const result = await signInWithCredential(auth, credential);
  return result.user;
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const auth = getFirebaseAuth();
  if (!auth) {
    return null;
  }

  const currentUser = auth.currentUser;
  return currentUser ? currentUser.getIdToken() : null;
}

export async function signOutAccount(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) {
    return;
  }

  await signOut(auth);
}
