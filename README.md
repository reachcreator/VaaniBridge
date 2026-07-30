# VaaniBridge

Real-time English to Hindi meeting translation for Google Meet.

Chrome extension + Fastify backend that captures tab audio, transcribes it, translates to Hindi, and shows live captions with optional audio playback.

## Quick Start

### 1. Setup environment

```bash
# Copy env file and fill in your API keys
cp env.example .env
```

Required config in `.env`:
| Variable | What to set |
|---|---|
| `VITE_API_BASE_URL` | `http://localhost:8080` (must match server port) |
| `STT_PROVIDER_MODE` | `deepgram` (not `mock`) |
| `TRANSLATION_PROVIDER_MODE` | `gemini` or `google` (not `mock`) |
| `TTS_PROVIDER_MODE` | `elevenlabs`, `google`, or `browser` (not `mock`) |
| `DEEPGRAM_API_KEY` | Your Deepgram API key |
| `GEMINI_API_KEY` | Your Gemini API key when using `gemini` translation |
| `ELEVENLABS_API_KEY` | Your ElevenLabs API key when using `elevenlabs` TTS |
| `ELEVENLABS_VOICE_ID` | Your ElevenLabs voice ID when using `elevenlabs` TTS |
| `ALLOW_UNAUTHENTICATED_DEV` | `true` for local dev (no Firebase login) |

### 2. Start the server

```bash
cd server
npm install
npm run dev
# Server starts on http://localhost:8080
```

### 3. Build the extension

```bash
cd extension
npm install
npm run build
# Built files go to extension/dist/
```

### 4. Load the extension in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select **`extension/dist/`** folder (not `extension/`)

> ⚠️ Always load from `extension/dist/` after building. Loading from `extension/` directly won't work because the TypeScript source files need to be compiled first.

### 5. Use it

1. Open **Google Meet** (`https://meet.google.com/*`)
2. Click the VaaniBridge icon in the toolbar
3. Sign in (or skip if `ALLOW_UNAUTHENTICATED_DEV=true`)
4. Click **Start** — captions appear in the bottom-left

## Provider Options

| Component | Providers | API Key Needed |
|---|---|---|
| **Speech-to-Text** | `deepgram`, `mock` | Deepgram |
| **Translation** | `gemini`, `google`, `mock` | Gemini or Google |
| **Text-to-Speech** | `elevenlabs`, `google`, `browser`, `mock` | ElevenLabs or Google |

Recommended for Hindi: Use `deepgram` for STT, `gemini` for translation, and `elevenlabs` for TTS.

## Troubleshooting

**No captions appear:**
- Check the extension was loaded from `extension/dist/` (not `extension/`)
- Verify server is running on port 8080
- Check `VITE_API_BASE_URL` in `.env` matches the server port (8080)
- Rebuild after `.env` changes: `cd extension && npm run build`
- Check Chrome DevTools console for errors

**No audio detected / fake transcripts:**
- Verify `STT_PROVIDER_MODE` is NOT set to `mock` in `.env`
- Verify the API key is valid

**WebSocket connection fails:**
- Make sure server is running: `curl http://localhost:8080/health`
- Check port in `VITE_API_BASE_URL` matches server port
- Rebuild extension after changing `.env`

## Workspace

- `extension/` — Manifest V3 Chrome extension (React)
- `server/` — Fastify realtime backend
- `shared/` — Shared TypeScript contracts and helpers

## Commands

```bash
npm install          # Install all workspace deps
npm run build        # Build all packages
npm run test         # Run tests
npm run lint         # Lint all packages
npm run typecheck    # TypeScript checks
```
