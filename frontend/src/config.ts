const env = import.meta.env;

export const config = {
  region: env.VITE_AWS_REGION ?? "ap-south-1",
  userPoolId: env.VITE_COGNITO_USER_POOL_ID ?? "",
  userPoolClientId: env.VITE_COGNITO_CLIENT_ID ?? "",
  cognitoDomain: env.VITE_COGNITO_DOMAIN ?? "",
  appUrl: (env.VITE_APP_URL ?? window.location.origin).replace(/\/$/, ""),
  locationApiKey: env.VITE_LOCATION_API_KEY ?? "",
};

/** Gujarat's rough centre and bounds, used for the first map view. */
export const GUJARAT_CENTER: [number, number] = [71.5, 22.4];
export const GUJARAT_BOUNDS: [[number, number], [number, number]] = [
  [68.0, 20.0],
  [74.6, 24.8],
];
