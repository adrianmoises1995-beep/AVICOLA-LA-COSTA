import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'dist');

const STATIC_FILES = ['index.html', 'pedir.html', 'tablero.html', 'manifest.json', 'service-worker.js'];
const STATIC_DIRS = ['assets', 'css', 'js'];

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of STATIC_FILES) {
  const src = path.join(rootDir, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(outDir, file));
  }
}

for (const dir of STATIC_DIRS) {
  const src = path.join(rootDir, dir);
  if (fs.existsSync(src)) {
    copyRecursive(src, path.join(outDir, dir));
  }
}

const apiKey = process.env.FIREBASE_API_KEY || '';
const projectId = process.env.FIREBASE_PROJECT_ID || '';
const farmId = process.env.FARM_ID || '';

let envConfig = null;
if (apiKey && projectId && !apiKey.startsWith('PEGA_AQUI')) {
  envConfig = {
    apiKey,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${projectId}.appspot.com`,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
    appId: process.env.FIREBASE_APP_ID || ''
  };
}

const envOutPath = path.join(outDir, 'js', 'firebase-env.js');
const envContent = `// Generado automáticamente durante el build de Vercel
export const ENV_FIREBASE_CONFIG = ${JSON.stringify(envConfig, null, 2)};
export const ENV_FARM_ID = ${farmId ? JSON.stringify(farmId) : 'null'};
`;
fs.writeFileSync(envOutPath, envContent, 'utf8');

console.log(
  `[build] dist/ generado. Firebase desde env: ${envConfig ? `ACTIVO (${projectId})` : 'NO CONFIGURADO (usará firebase-config.js o Modo Local)'}`
);
