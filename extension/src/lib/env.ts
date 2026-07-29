function readEnv(key: string, fallback = ""): string {
  const value = import.meta.env[key];
  return typeof value === "string" ? value : fallback;
}

export const extensionEnv = {
  apiBaseUrl: readEnv("VITE_API_BASE_URL", "http://localhost:8080"),
  websocketPath: "/v1/realtime",
  firebase: {
    apiKey: readEnv("VITE_FIREBASE_API_KEY"),
    authDomain: readEnv("VITE_FIREBASE_AUTH_DOMAIN"),
    projectId: readEnv("VITE_FIREBASE_PROJECT_ID"),
    appId: readEnv("VITE_FIREBASE_APP_ID")
  }
};
