# Legacy Firebase game snapshot

This directory is a buildable snapshot of the pre-SQLite Firebase game from
`givilamer2/NTNU-Campus` at commit `5b931b036d34e8b61e36940894a8d3b5cfec3b08`.

It is selected by `config/game-backend.json` with `"backend": "firebase"`.
The normal custom game in `src/` remains the default and is not affected by this
snapshot.

- Firebase project: `total-ridge-n0z9n`
- Firestore database: `ai-studio-435287b3-724d-4b1e-bb2f-61200152eda6`
- Build: `bun install --frozen-lockfile && bun run build`
- Image: `Dockerfile.game.firebase`
