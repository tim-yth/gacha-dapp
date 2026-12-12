// Firebase project used for Google sign-in (players and the operator dashboard).
// These values are public by design (they identify the project, they grant nothing);
// the server checks every ID token's signature, audience and issuer (server/google.ts).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAijW83fOjHKgltnsai1c-79nSU4zHn2do',
  authDomain: 'cccbettt.firebaseapp.com',
  projectId: 'cccbettt',
  appId: '1:233026624258:web:78e227a7a61c91f0a4801b',
  messagingSenderId: '233026624258',
} as const;

export const FIREBASE_PROJECT_ID = FIREBASE_CONFIG.projectId;
