import { ENV_FIREBASE_CONFIG, ENV_FARM_ID } from './firebase-env.js';

/**
 * CONFIGURACIÓN DE FIREBASE FIRESTORE (PLAN GRATUITO SPARK)
 * ---------------------------------------------------------
 * En producción (Vercel), puedes configurar las variables de entorno:
 *   FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID,
 *   FIREBASE_STORAGE_BUCKET, FIREBASE_MESSAGING_SENDER_ID, FIREBASE_APP_ID, FARM_ID
 * y el build las inyectará automáticamente sin exponerlas en el código fuente.
 *
 * Para pruebas locales directas sin build, también puedes pegarlas aquí abajo.
 */

const LOCAL_FIREBASE_CONFIG = {
  apiKey: "PEGA_AQUI_TU_API_KEY",
  authDomain: "PEGA_AQUI_TU_PROYECTO.firebaseapp.com",
  projectId: "PEGA_AQUI_TU_PROJECT_ID",
  storageBucket: "PEGA_AQUI_TU_PROYECTO.appspot.com",
  messagingSenderId: "PEGA_AQUI_TU_SENDER_ID",
  appId: "PEGA_AQUI_TU_APP_ID"
};

export const FIREBASE_CONFIG = ENV_FIREBASE_CONFIG || LOCAL_FIREBASE_CONFIG;

/**
 * Identificador compartido de tu granja en Firestore.
 * Ambos teléfonos (el de tu hijo y el tuyo) deben usar exactamente el mismo FARM_ID.
 */
export const FARM_ID = ENV_FARM_ID || "avicola-leo";

/**
 * Verifica si el usuario ya pegó sus credenciales reales de Firebase.
 */
export function isFirebaseConfigured() {
  return (
    Boolean(FIREBASE_CONFIG.apiKey) &&
    Boolean(FIREBASE_CONFIG.projectId) &&
    !FIREBASE_CONFIG.apiKey.startsWith("PEGA_AQUI") &&
    !FIREBASE_CONFIG.projectId.startsWith("PEGA_AQUI")
  );
}
