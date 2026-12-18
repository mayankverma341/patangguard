const env = import.meta.env;

export const config = {
  region: env.VITE_AWS_REGION ?? "ap-south-1",
  userPoolId: env.VITE_COGNITO_USER_POOL_ID ?? "",
  userPoolClientId: env.VITE_COGNITO_CLIENT_ID ?? "",
  cognitoDomain: env.VITE_COGNITO_DOMAIN ?? "",
  appUrl: (env.VITE_APP_URL ?? window.location.origin).replace(/\/$/, ""),
  locationApiKey: env.VITE_LOCATION_API_KEY ?? "",
  apiUrl: (env.VITE_API_URL ?? "http://localhost:8080").replace(/\/$/, ""),
  /**
   * Local development only: sign in as this user against `npm run dev:local` without Cognito.
   * `localStorage["pg.devUser"]` overrides it, so two browser windows can be two different users.
   */
  devAuthUser: env.DEV ? (localStorage.getItem("pg.devUser") ?? env.VITE_DEV_AUTH_USER ?? "") : "",
  /** Shows the "Demo mode: timers run 10× faster" banner. */
  demoMode: env.VITE_DEMO_MODE === "true",
  firebase: {
    apiKey: env.VITE_FIREBASE_API_KEY ?? "",
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: env.VITE_FIREBASE_PROJECT_ID ?? "",
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? "",
    appId: env.VITE_FIREBASE_APP_ID ?? "",
    vapidKey: env.VITE_FIREBASE_VAPID_KEY ?? "",
  },
};

/** Gujarat's rough centre and bounds, used for the first map view. */
export const GUJARAT_CENTER: [number, number] = [71.5, 22.4];
export const GUJARAT_BOUNDS: [[number, number], [number, number]] = [
  [68.0, 20.0],
  [74.6, 24.8],
];
