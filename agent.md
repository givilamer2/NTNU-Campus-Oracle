# Agent instructions

Everything an agent needs before touching this repository. Read this first, then
[work.md](./work.md) for current state and the TODO list.

---

## Hard rules

These come from the repository owner and are not negotiable.

1. **Never modify `main`.** All work happens on `deploy`. `main` is a frozen
   reference point.
2. **Never ask for secrets in chat.** No API keys, tokens, private keys, or
   passwords pasted into a conversation. Configure them through the GitHub
   Actions secrets UI or the provider's own console.
3. **Never commit secrets.** No `.env`, no PEM files, no tokens in source.
4. **Never put firewall or volume setup in `cloud-init.yaml.tftpl`.** Changing
   `user_data` forces instance replacement, which `lifecycle.prevent_destroy`
   correctly blocks. This already caused a failed run (`46279389798`). Both live
   in the deploy step instead.
5. **Never destroy the data volume or the instance.** Both have
   `prevent_destroy`. If a plan wants to replace them, stop and report instead of
   working around it.
6. **Do not claim something works without verifying it.** Run the checks in
   "Verification" below. If you could not verify something, say so explicitly.

---

## What this project is

A 3D isometric campus-life game for NTNU Ålesund, built with React + Three.js,
deployed to a single Oracle Cloud Always Free ARM VM.

- **Live:** https://ntnucampus.duckdns.org
- **Branch:** `deploy`
- **VM:** OCI `VM.Standard.A1.Flex`, 2 OCPU / 12 GB, `158.101.204.31`,
  eu-amsterdam-1

---

## Architecture (as deployed)

```
Browser
  │  HTTPS + WSS
  ▼
Caddy (:443, automatic TLS)  ──►  Bun + Express container (:3000)
                                     │
                                     ├── /api/auth/*    scrypt + session tokens
                                     ├── /api/docs/*    document CRUD
                                     ├── /api/admin/*   admin-only
                                     ├── /ws            doc:change + player relay
                                     └── SQLite  /var/lib/ntnu-campus/db/campus.sqlite
                                                 (50 GB OCI block volume)
```

| Concern | File |
|---|---|
| Storage | `server/db.ts` — one `documents` table keyed by `(collection, id)`, JSON1 queries |
| Auth | `server/auth.ts` — scrypt passwords, opaque 30-day session tokens |
| REST | `server/api.ts` |
| Realtime | `server/realtime.ts` |
| Optional Google OAuth | `server/google-oauth.ts` |
| Client SDK | `src/services/localBackend.ts` |
| Sync hook | `src/hooks/useCampusFirebaseSync.ts` (name is historical; it is not Firebase) |

Runs on `node:sqlite` in dev and `bun:sqlite` in the production image.

### Things that are NOT true any more

Agents repeatedly get these wrong because old docs and file names are misleading:

- **Firebase is gone.** No Firestore, no RTDB, no Firebase Auth. The `firebase`
  package is uninstalled. `src/firebase.ts` is a 20-line compatibility shim that
  only exports `ADMIN_EMAIL` / `isAdminUser`.
- **Nakama is NOT deployed.** `infra/nakama/runtime.ts` and `compose.yaml` exist
  and are unit-tested, but nothing starts them and the browser never contacts
  them. Do not describe Nakama as the backend.
- **`useCampusFirebaseSync.ts` is not Firebase.** The filename is legacy. It
  talks to `localBackend`.
- **The app container is not stateless.** It mounts a persistent data volume.

---

## Deployment

Push-triggered workflow runs conclude `action_required` with no jobs. **Always
dispatch manually:**

```bash
gh workflow run deploy.yml --ref deploy
```

Read-only Always Free audit (does not deploy):

```bash
gh workflow run deploy.yml --ref deploy -f audit_only=true
```

The workflow builds an ARM64 image, pushes to GHCR, applies Terraform, updates
DuckDNS, deploys over SSH, and verifies public HTTPS. A failed health check rolls
back to the previous image automatically.

### Data safety

`infra/deploy-image.sh` formats the data volume **only** when `blkid` reports no
filesystem, then mounts it at `/var/lib/ntnu-campus` and passes it to the
container as `DATA_DIR=/data`. An existing database is never wiped. This was
verified by creating an account, redeploying, and confirming it still existed.

---

## Verification

Run these before claiming a change works:

```bash
bun run lint                              # tsc --noEmit
bunx tsx --test src/sim/sim.test.ts       # 28 tests
bun run build                             # vite build
cd infra/terraform && terraform validate
```

There is **no `test` script** in `package.json`; `bun test` will not work.

For backend changes, also smoke-test the API:

```bash
curl -s https://ntnucampus.duckdns.org/api/health
# expect {"ok":true,...,"backend":"local"}
```

---

## Code conventions

- **TypeScript strict.** `tsc --noEmit` must stay clean.
- **Surgical changes.** Fix the bug in front of you; do not refactor adjacent
  code or reformat files.
- **Comment only what needs explaining.** No narration of obvious code.
- **Server decides authorization.** Never trust a client-supplied `ownerUid`,
  `isAdmin`, or session identity. `server/api.ts` sets ownership itself.
- **Validate and clamp at the boundary.** Coordinates, string lengths, and
  numeric ranges are clamped server-side.
- **Keep the sync hook's public API stable.** `App.tsx` and the components depend
  on the exact shape returned by `useCampusFirebaseSync`. Changing it cascades
  into many files.

### Simulation timing (easy to break)

- `stepSimulation` (NPCs, world) runs on a **fixed 20 Hz step** for determinism.
- `stepHumanPlayers` (local control + remote interpolation) runs **every rendered
  frame** with `dt`. Moving it back inside the fixed loop reintroduces the
  movement jitter that was already fixed once.
- The Play Mode camera follows the avatar in exact 1:1 lockstep, so any stutter
  in player movement is immediately visible as camera stutter.

### Mobile input (easy to break)

- The virtual joystick must reset on modal open, on unmount, and on a global
  `pointerup`/`pointercancel`/`blur` filtered to the owning pointer. Otherwise it
  latches a direction and the avatar walks forever.
- Play Mode sets `enablePan = false`, so the touch mode must be
  `ONE: TOUCH.ROTATE`. `TOUCH.PAN` is a silent no-op when panning is disabled.
  The gesture mode is applied every frame for this reason.

---

## Known traps

| Trap | Why |
|---|---|
| Editing `cloud-init.yaml.tftpl` | Forces instance replacement; blocked by `prevent_destroy` |
| `bun install --frozen-lockfile` after changing deps | Fails; regenerate `bun.lock` with `bun install` |
| Adding a file under `server/` | Must also be copied in the Dockerfile runtime stage |
| Assuming push-to-deploy works | It does not; dispatch manually |
| Trusting `DEPLOYMENT.md` history | It described Firebase long after the migration; keep docs current |
| Running `bun test` | No such script; use `bunx tsx --test` |

---

## Current priorities

See [work.md](./work.md) for the full list. The top three:

1. **Back up the SQLite database.** Nothing snapshots the volume. Biggest live
   risk.
2. **Verify the game in a real browser.** The client is verified by type-check,
   build, and API contract only — never clicked through end to end.
3. **Decide the realtime backend.** Movement still uses the in-memory
   `livePlayers` map in `server.ts`. Nakama's authoritative-match model is
   written but unwired. Options and tradeoffs are in `work.md`.

---

## Environment notes

- Windows dev machine; use PowerShell syntax and backslash paths.
- `node:sqlite` emits an `ExperimentalWarning` on Node 22 — harmless.
- The local OCI CLI credentials on the dev machine are stale (expired session
  token, unregistered API key). Use the CI audit job for OCI queries instead of
  trying to authenticate locally.
- Browser automation tooling has been unavailable in past sessions; if it is
  unavailable, say the UI is unverified rather than implying it was tested.
