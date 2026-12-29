# Guía Paso a Paso: Sincronización en Firebase (Gratis) y Despliegue PWA

Esta aplicación web progresiva (PWA) está lista para funcionar de inmediato en **Modo Local** y sincronizarse en tiempo real entre el teléfono de tu hijo y el tuyo usando **Firebase Firestore (Plan Spark 100% gratuito)** con soporte offline (`enableIndexedDbPersistence`).

---

## Paso 1: Crear el proyecto gratuito en Firebase

1. Entra a [https://console.firebase.google.com/](https://console.firebase.google.com/) e inicia sesión con una cuenta de Google.
2. Haz clic en **"Agregar proyecto"** (o *Create a project*).
3. Escribe un nombre, por ejemplo `avicola-la-costa`, desactiva Google Analytics si no lo necesitas y haz clic en **Crear proyecto**.

---

## Paso 2: Activar Cloud Firestore

1. En el menú lateral izquierdo de Firebase, entra en **Compilación → Firestore Database**.
2. Haz clic en **"Crear base de datos"**.
3. Selecciona la ubicación más cercana (por ejemplo `us-east1` o `southamerica-east1`) y haz clic en **Siguiente**.
4. Elige **"Comenzar en modo de prueba"** (para poder guardar y sincronizar de inmediato) y haz clic en **Crear**.

> **Nota sobre Reglas de Seguridad (importante después de 30 días):**
> El modo de prueba caduca a los 30 días. Para que la app siga sincronizando sin interrupciones entre ambos teléfonos, ve a la pestaña **Reglas** dentro de *Firestore Database*, pega lo siguiente y haz clic en **Publicar**:
>
> ```javascript
> rules_version = '2';
> service cloud.firestore {
>   match /databases/{database}/documents {
>     // Usa el mismo valor de FARM_ID configurado en js/firebase-config.js (o en Vercel)
>     match /farms/avicola-la-costa/{document=**} {
>       allow read, write: if true;
>     }
>   }
> }
> ```
> **Consejo de privacidad:** En `js/firebase-config.js` (o con la variable de entorno `FARM_ID`), puedes usar un código privado conocido solo por ti y tu hijo (por ejemplo `"avicola-la-costa-9482"`), y usar ese mismo código en la regla anterior. *(Si ya tenías datos previos en producción usando `avicola-leo`, conserva ese `FARM_ID` para no desconectar tus datos ni enlaces existentes).*

---

## Paso 3: Copiar tus credenciales a `js/firebase-config.js`

1. En Firebase Console, haz clic en el ícono de **engranaje (⚙️) → Configuración del proyecto**.
2. Baja hasta **"Tus apps"** y haz clic en el ícono **Web (`</>`)**.
3. Ponle un apodo (ej. `avicola-pwa`) y haz clic en **Registrar app**.
4. Verás un bloque llamado `firebaseConfig`. Copia los 6 valores y pégalos en el archivo [`js/firebase-config.js`](js/firebase-config.js):

```javascript
export const FIREBASE_CONFIG = {
  apiKey: "TU_API_KEY_REAL",
  authDomain: "tu-proyecto.firebaseapp.com",
  projectId: "tu-proyecto",
  storageBucket: "tu-proyecto.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};

export const FARM_ID = "avicola-la-costa";
```

5. Guarda el archivo `js/firebase-config.js`.

---

## Paso 4: Subir la app a Internet gratis (Netlify o Vercel)

Como la app está construida en **HTML/CSS/JS limpio sin compilación previa**, no necesitas instalar Node.js ni programas adicionales para publicarla.

### Opción A: Netlify Drop (La más rápida, 30 segundos)
1. Crea una cuenta gratuita en [https://app.netlify.com/](https://app.netlify.com/).
2. Entra a [https://app.netlify.com/drop](https://app.netlify.com/drop).
3. Arrastra la carpeta completa **`AVICOLA-LA-COSTA`** dentro del recuadro en el navegador.
4. En segundos te dará un enlace HTTPS (ej: `https://avicola-la-costa.netlify.app`). ¡Listo!
   *(Si luego editas `js/firebase-config.js`, puedes volver a arrastrar la carpeta en la pestaña "Deploys" de tu sitio en Netlify para actualizarlo).*

### Opción B: Vercel (Gratis, conectando con GitHub)
1. Sube esta carpeta a un repositorio privado o público en GitHub.
2. Entra a [https://vercel.com/](https://vercel.com/), haz clic en **Add New → Project** y selecciona tu repositorio.
3. En **Framework Preset** deja **Other** y haz clic en **Deploy**.
4. Cada vez que actualices algo en GitHub, Vercel actualizará ambos teléfonos automáticamente.

---

## Paso 5: Instalar en ambos teléfonos como App (PWA)

1. Abre el enlace HTTPS de Netlify/Vercel en **ambos teléfonos**:
   - **Android (Google Chrome):** Toca el menú `⋮` → **"Agregar a pantalla de inicio"** / **"Instalar aplicación"** (o toca el botón `📲 Instalar` arriba en la app).
   - **iPhone (Safari):** Toca el botón **Compartir** (`⬆️`) → **"Agregar a pantalla de inicio"**.
2. Configura la vista rápida en cada celular (se guarda automáticamente en cada dispositivo):
   - En el **teléfono de tu hijo**: selecciona **`🌾 Campo (Hijo)`** arriba. Tendrá acceso directo a *Producción/Stock* e *Insumos/Trazabilidad*.
   - En **tu teléfono**: selecciona **`💼 Admin (Papá)`** arriba. Tendrás acceso directo a *Ventas/Cobros/Clientes* y *Finanzas/Flujo de Caja/Equilibrio*.

---

## ¿Cómo funciona sin señal en el galpón?

1. Abre la app al menos una vez con internet para que el teléfono guarde la aplicación y la base local.
2. Cuando tu hijo esté en el galpón sin internet, verá el indicador **`⏳ Offline (Pendiente)`**, podrá registrar la recolección diaria normalmente y el inventario local se actualizará al instante.
3. Apenas el teléfono recupere señal Wi-Fi o datos móviles, Firebase subirá los registros automáticamente y aparecerán en tiempo real en tu teléfono (`☁️ Sincronizado`).
