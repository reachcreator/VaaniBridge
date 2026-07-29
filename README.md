# VaaniBridge

Phase 0 technical spike for a Chrome extension and Fastify backend that can
capture Google Meet tab audio, stream it securely, and render live captions
without storing raw meeting audio by default.

## Workspace

- `extension/` Manifest V3 React extension
- `server/` Fastify realtime backend
- `shared/` shared contracts and helpers

## Commands

```bash
npm install
npm run lint
npm run typecheck
npm run test
npm run build
```

## Notes

- This implementation starts with Phase 0 as required.
- Voice cloning, outgoing virtual microphone audio, and persistent transcript
  storage are intentionally excluded.
- Google account login is scoped to Firebase-compatible identity only and must
  not request Gmail mailbox permissions.
