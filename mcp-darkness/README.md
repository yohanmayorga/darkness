# Darkness MCP Server (Firestore · Siempre en vivo)

Servidor **MCP de solo lectura** para que tu agente en Gemini (Antigravity, Gemini CLI, etc.) consulte **siempre la data más actualizada de Darkness** directamente desde **Google Firebase Firestore** (`users/{uid}`).

- **Siempre actualizado:** cada cambio que guardas en Darkness se sincroniza con Firestore y el agente lo lee al instante (caché corta de 5 s; `refresh: true` para forzar lectura fresca).
- **Sin multimedia pesada:** ignora la subcolección `users/{uid}/media` y filtra cadenas `data:` base64 / referencias `__media__:`.
- **Dos modos:**
  - **Remoto HTTPS (`Cloud Run`, recomendado):** no necesitas instalar `npm` ni nada en tu laptop. Se despliega desde **Google Cloud Shell** en el navegador y se protege con un token secreto (`Authorization: Bearer ...`).
  - **Local (`stdio`):** para correrlo en tu equipo personal con Node.js 18+.

---

## Herramientas disponibles

| Herramienta | Descripción |
| :--- | :--- |
| `get_summary` | Resumen ejecutivo (perfil, hábitos hoy/7d/30d, último peso y delta, lectura actual y balance del mes). |
| `get_habits` | Hábitos con rachas actuales y porcentaje de cumplimiento en un rango de fechas. |
| `get_body_metrics` | Historial corporal (peso, % grasa, músculo, cintura, IMC, agua, etc.) con evolución. |
| `get_reading` | Biblioteca de lectura filtrable por estado o modalidad. |
| `get_journal` | Entradas del diario filtrables por fecha, ánimo, etiqueta o texto. Auto-transcribe hasta 3 audios nuevos pendientes si `GEMINI_API_KEY` está configurada (`autoTranscribe: true`). |
| `transcribe_journal_audio` | Descarga notas de voz del diario desde Firebase Storage, las transcribe y limpia con Gemini API (sin muletillas, con resumen y temas clave) y guarda el resultado en Firestore. |
| `get_finance` | Movimientos financieros, totales por categoría, cuentas, deudas, cuentas por cobrar y proyecciones. |

---

## Opción A — Despliegue en Google Cloud Run (SIN instalar `npm` en tu laptop)

Todo se hace desde el navegador usando **Google Cloud Shell** (ya trae `node`, `npm` y `gcloud` listos).

### Paso 1: Subir los cambios a GitHub (o subir la carpeta `mcp-darkness`)
Asegúrate de que la carpeta `mcp-darkness/` esté en tu repositorio de GitHub (no contiene credenciales).

### Paso 2: Abrir Google Cloud Shell
1. Entra a https://console.cloud.google.com/ y selecciona tu proyecto **`darknessweb`**.
2. Haz clic en el ícono de **Cloud Shell** (`>_`) arriba a la derecha.

### Paso 3: Desplegar en Cloud Run
Copia y pega estos comandos en Cloud Shell (cambia `TU_CORREO` por tu correo de Darkness y `TU_REPO` por la URL de tu repo de GitHub):

```bash
git clone https://github.com/TU_USUARIO/darkness.git
cd darkness/mcp-darkness

# Genera un token secreto aleatorio (guárdalo para configurar tu agente)
export MCP_TOKEN=$(openssl rand -hex 24)
echo "TU_TOKEN_SECRETO=$MCP_TOKEN"

# Despliega en Cloud Run usando las credenciales del propio proyecto (sin JSON)
# Reemplaza TU_GEMINI_API_KEY por tu clave de Google AI Studio (https://aistudio.google.com/apikey)
gcloud run deploy darkness-mcp \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "FIREBASE_PROJECT_ID=darknessweb,FIREBASE_STORAGE_BUCKET=darknessweb.firebasestorage.app,DARKNESS_EMAIL=TU_CORREO,MCP_AUTH_TOKEN=$MCP_TOKEN,GEMINI_API_KEY=TU_GEMINI_API_KEY,GEMINI_MODEL=gemini-3.8-flash"
```

> Aunque `--allow-unauthenticated` permite que el agente llegue por HTTPS al endpoint, **todas las solicitudes a `/mcp` exigen `Authorization: Bearer TU_TOKEN_SECRETO`**. Si no se envía el token exacto, el servidor responde `401 Unauthorized`.

Al terminar, Cloud Run te devolverá una URL parecida a:
```
https://darkness-mcp-xxxxxxxxxx-uc.a.run.app
```
Tu endpoint MCP será esa URL terminada en **`/mcp`**:
```
https://darkness-mcp-xxxxxxxxxx-uc.a.run.app/mcp
```

### Paso 4: Verificar que responde (en Cloud Shell)
```bash
curl https://darkness-mcp-xxxxxxxxxx-uc.a.run.app/health
```
Debe responder: `{"ok":true,"service":"darkness-mcp"}`.

### Paso 5: Conectar el agente
Agrega esto en tu configuración MCP (`mcp_config.json` en Antigravity o `settings.json` en Gemini CLI):

```json
{
  "mcpServers": {
    "darkness": {
      "url": "https://darkness-mcp-xxxxxxxxxx-uc.a.run.app/mcp",
      "headers": {
        "Authorization": "Bearer TU_TOKEN_SECRETO"
      }
    }
  }
}
```

---

## Opción B — Uso local (`stdio`, en un equipo personal con Node.js 18+)

```powershell
cd c:\Users\ymayorga\Documents\darkness\mcp-darkness
npm install
```

Configura tu cliente MCP con una clave de servicio de Firebase descargada fuera del repo:

```json
{
  "mcpServers": {
    "darkness": {
      "command": "node",
      "args": [
        "c:/Users/ymayorga/Documents/darkness/mcp-darkness/server.js"
      ],
      "env": {
        "FIREBASE_SERVICE_ACCOUNT_PATH": "C:/Users/TU_USUARIO/.secrets/darkness-firebase-adminsdk.json",
        "DARKNESS_EMAIL": "tu-correo@ejemplo.com"
      }
    }
  }
}
```

---

## Ejemplos de análisis que puedes pedirle al agente
- *"Dame mi resumen ejecutivo de Darkness de hoy."*
- *"Analiza mi constancia de hábitos de los últimos 30 días y dime cuál está fallando más."*
- *"Compara la evolución de mi peso y % de grasa con mi racha de Gimnasio y No azúcar."*
- *"Resume mis gastos por categoría de este mes y dime en qué se me va más el presupuesto."*
- *"Busca patrones en mis entradas del diario del último mes según mi estado de ánimo."*
- *"Transcribe mis audios pendientes del diario entre el 23 de noviembre y el 11 de diciembre y hazme un resumen."*

### Notas sobre `transcribe_journal_audio`
- El archivo de audio original en Firebase Storage **nunca se modifica ni se borra**.
- La transcripción se guarda en `entry.voiceNotes[i].transcript` dentro de Firestore (`summary`, `cleanTranscript`, `keyTopics`, `detectedMood`, `transcribedAt`, `model`), sin sobrescribir el texto manual `content`.
- Cada llamada procesa hasta `limit` audios (por defecto `5`, máximo `15`) para evitar timeouts HTTP; si quedan pendientes (`remainingPending > 0`), solo vuelve a pedirle a Gemini que continúe.
- Variables opcionales:
  - `FIREBASE_STORAGE_BUCKET` (default: `darknessweb.firebasestorage.app`)
  - `GEMINI_MODEL` (default: `gemini-3.8-flash`)
  - `DARKNESS_MAX_AUDIO_BYTES` (default: `15728640`, es decir 15 MB por audio)
