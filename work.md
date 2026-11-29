# Work log

Living record of what has been built, what is running, and what is left.
Update this file instead of keeping a separate handover document.

- **Repository:** `givilamer2/NTNU-Campus`
- **Active branch:** `deploy` (`main` is untouched and must stay that way)
- **Live site:** https://ntnucampus.duckdns.org
- **Last updated:** 2026-11-30

---

## Current architecture

```
Browser
  │  HTTPS + WSS
  ▼
Caddy (:443, automatic TLS)  ──►  Bun + Express container (:3000)
                                     │
                                     ├── /api/auth/*    scrypt passwords, session tokens
                                     ├── /api/docs/*    document CRUD
                                     ├── /api/admin/*   admin-only operations
                                     ├── /ws            doc:change events + player relay
                                     └── SQLite  /var/lib/ntnu-campus/db/campus.sqlite
                                                 (50 GB OCI block volume)
```

**Firebase is fully removed.** No Firestore, no RTDB, no Firebase Auth, no Google identity
dependency. The `firebase` package is uninstalled and all rules/config files are deleted.

**Nakama is NOT deployed.** `infra/nakama/runtime.ts` and `compose.yaml` exist and are unit-tested,
but nothing starts them and the browser never contacts them. See "Open decisions".

### Infrastructure

| Item | Value |
|---|---|
| VM | OCI `VM.Standard.A1.Flex`, 2 OCPU / 12 GB, eu-amsterdam-1 |
| Public IP | `158.101.204.31` |
| Boot volume | 50 GB |
| Data volume | 50 GB, `/dev/oracleoci/oraclevdb` → `/var/lib/ntnu-campus` |
| Terraform state | OCI bucket `ntnu-campus-tfstate` |
| Always Free usage | 2/4 OCPU, 50/200 GB storage — within limits |

Both the instance and the data volume have `prevent_destroy`.

---

## Work completed

### Deployment pipeline

- GitHub Actions workflow `.github/workflows/deploy.yml` builds an ARM64 image, pushes to GHCR,
  applies Terraform, updates DuckDNS, deploys over SSH, and verifies public HTTPS.
- **Push-triggered runs conclude `action_required` with no jobs.** Always dispatch manually:
  `gh workflow run deploy.yml --ref deploy`
- Read-only Always Free audit: `gh workflow run deploy.yml --ref deploy -f audit_only=true`

### Blockers found and fixed

1. **Public HTTPS unreachable.** Oracle's Ubuntu image ships an iptables `INPUT` chain that accepts
   only port 22 then `REJECT`s everything else, so Caddy's 80/443 never worked even though the OCI
   security list allowed them. The deploy step now enforces an idempotent
   `iptables -I INPUT 1 -p tcp -m multiport --dports 80,443 -j ACCEPT` and persists it.
   *Do not move this into `cloud-init.yaml.tftpl`* — changing `user_data` forces instance
   replacement, which `prevent_destroy` correctly blocks (failed run `46279389798`).

2. **Google sign-in failed.** `ntnucampus.duckdns.org` was missing from the Firebase authorized
   domains list. Moot now that Firebase is gone, but it explains the original symptom.

3. **Runtime image missing server code.** The Dockerfile copied `server.ts` but not `server/`.
   Fixed in `c3e3559`.

4. **Frozen lockfile mismatch.** Removing the `firebase` package required regenerating `bun.lock`.

### Gameplay fixes

- **Movement jitter.** `stepHumanPlayers` ran inside the fixed 20 Hz simulation loop, so the avatar
  and its 1:1 camera follow moved in visible 50 ms jumps. It now runs every rendered frame with
  `dt`; `stepSimulation` (NPCs/world) keeps its deterministic fixed step.
- **Remote avatar rubber-banding.** The Firestore listener re-ran on any player doc change and
  unconditionally adopted the (up to 3.5 s stale) checkpoint position. `mergeRemotePlayers` now
  takes `preferLiveNet` so a live RTDB/WebSocket pose wins while a live transport is connected.
- **Mobile joystick locked to one direction.** Opening a setup modal unmounted the pad mid-drag and
  nothing cleared the latched vector. The pad now resets on modal open, on unmount, and on a global
  `pointerup`/`pointercancel`/`blur` filtered to the owning pointer.
- **No one-finger pan in third person.** Play Mode sets `enablePan = false` while the touch mode was
  still `ONE: PAN`, which OrbitControls treats as a no-op. The gesture mode is now applied every
  frame so Play Mode always gets `ONE: ROTATE`.

### Backend migration (Firebase → local)

| Concern | Implementation |
|---|---|
| Storage | `server/db.ts` — one `documents` table keyed by `(collection, id)`, JSON1 queries |
| Auth | `server/auth.ts` — scrypt passwords, opaque 30-day session tokens, server-side ownership |
| REST | `server/api.ts` — `/api/docs/:collection[/:id]`, `/api/auth/*`, `/api/admin/*` |
| Realtime | `server/realtime.ts` — `doc:change` events over the existing `/ws` socket |
| Google (optional) | `server/google-oauth.ts` — plain OAuth 2.0/OIDC, off unless configured |
| Client | `src/services/localBackend.ts`; `useCampusFirebaseSync.ts` keeps its old public API |

Runs on `node:sqlite` in dev and `bun:sqlite` in the production image.

**Data safety verified:** the volume is only formatted when `blkid` reports no filesystem. An account
and player document created before a redeploy were still present afterwards.

### Greeting page

- Sign-in button for returning players, inline auth errors, and a "Play as Creator — no account
  needed" entry that skips character creation entirely.

---

## Verification status

| Check | Result |
|---|---|
| `bun run lint` (`tsc --noEmit`) | clean |
| `bunx tsx --test src/sim/sim.test.ts` | 28/28 pass |
| `bun run build` (`vite build`) | succeeds |
| `terraform validate` | succeeds |
| Production signup → write → query | works |
| Unauthenticated write rejected | works |
| Data survives redeploy | verified |
| Browser UI end-to-end | **not verified** — browser tooling was unavailable |

---

## TODO

### High priority

- [ ] **Back up the SQLite database.** Nothing snapshots the data volume. Add a cron
      `sqlite3 .backup` to OCI Object Storage before real players join. This is the single biggest
      risk right now — a lost volume means lost accounts.
- [ ] **Verify the game in a real browser.** The client is verified by type-check, build, and API
      contract only. Sign in, create a character, walk around, open the wardrobe, and confirm the
      mobile controls on a phone.
- [ ] **Decide the realtime backend** (see Open decisions).

### Medium priority

- [ ] Enable self-hosted Google sign-in: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as
      Actions secrets. Redirect URI is
      `https://ntnucampus.duckdns.org/api/auth/google/callback`. No Firebase console needed.
- [ ] Set `GEMINI_API_KEY` as an Actions secret to enable Gemma NPC dialogue
      (`/api/health` currently reports `gemmaConfigured:false`).
- [ ] Fix push-triggered workflow runs concluding `action_required`, so deploys do not need manual
      dispatch.
- [ ] Add rate limiting to `/api/auth/*` — currently unlimited password attempts.

### Low priority

- [ ] Migrate existing Firebase accounts. Password hashes cannot be exported, so players must
      re-register; profiles could be imported from the untouched Firebase data if wanted.
- [ ] Split the 3.5 s player checkpoint write into a cheap position-only update plus a
      low-frequency profile write, to cut write volume.
- [ ] Load-test to establish a real concurrency number instead of guessing.

---

## Open decisions

**Realtime backend.** Movement currently goes through the in-memory `livePlayers` map in
`server.ts` — the same single-process design as before the migration. The authoritative-match model
in `infra/nakama/runtime.ts` (server-side movement validation, area-of-interest filtering, tick-based
simulation) is what an MMO actually needs, but it is not wired up.

| Option | Effort | Ceiling |
|---|---|---|
| Stay on SQLite + in-memory relay | none | ~200 concurrent players |
| Deploy Nakama alongside, realtime only | medium | high |
| Full Nakama + Postgres | large | highest |

`compose.yaml` already runs Nakama + Postgres 16.6 locally, so option 2 is the cheapest path to the
MMO movement model.

---

## Conventions

- Commit and push to `deploy`; never touch `main`.
- Deploy with `gh workflow run deploy.yml --ref deploy`.
- Never put firewall or volume setup in `cloud-init.yaml.tftpl` (forces instance replacement).
- Never ask for secrets in chat; configure them through GitHub or provider UI.
