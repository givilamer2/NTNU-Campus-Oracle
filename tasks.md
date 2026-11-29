# Tasks

Status of everything requested or present in the repo. Verified against the code,
not from memory. Last checked: 2026-11-30.

Legend: `[x]` done and working · `[ ]` not done or not working

---

## Done and working

### Deployment

- [x] Game live at https://ntnucampus.duckdns.org — HTTP 200, valid TLS
- [x] Oracle VM provisioned (2 OCPU / 12 GB A1, eu-amsterdam-1, `158.101.204.31`)
- [x] CI/CD: ARM64 build → GHCR → Terraform → DuckDNS → SSH deploy → HTTPS verify
- [x] Public HTTPS unblocked (VM iptables was rejecting 80/443)
- [x] Always Free audit job — within limits (2/4 OCPU, 50/200 GB storage)
- [x] Persistent 50 GB data volume, verified to survive redeploys
- [x] Automatic rollback to the previous image on failed health check

### Backend

- [x] Firebase fully removed — 0 imports, package uninstalled, rules/config deleted
- [x] SQLite storage with JSON1 queries (`server/db.ts`)
- [x] Own auth: scrypt passwords, 30-day session tokens, server-side ownership
- [x] REST API for all 12 collections (`server/api.ts`)
- [x] Realtime `doc:change` feed over WebSocket (`server/realtime.ts`)
- [x] Optional self-hosted Google OAuth (`server/google-oauth.ts`, code complete)
- [x] Client SDK replacing the Firebase SDK (`src/services/localBackend.ts`)

### Gameplay

- [x] Movement jitter fixed — human players step per frame, not on the 20 Hz tick
- [x] Remote avatar rubber-banding fixed — live pose outranks stale checkpoints
- [x] Mobile joystick lock fixed — resets on modal open, unmount, and lost pointer
- [x] Third-person one-finger pan fixed — Play Mode uses `TOUCH.ROTATE`
- [x] Greeting page: sign-in button, inline auth errors, Creator Mode entry

### Features present in repo

- [x] Admin panel, wardrobe, friends/inbox, stories drawer, people search, entity inspector
- [x] PWA install prompt and offline indicator
- [x] Gemma NPC dialogue service, live Ålesund weather
- [x] 28/28 simulation tests, clean type-check, successful production build

### Documentation

- [x] `HANDOVER.md` deleted, replaced by `work.md`
- [x] `agent.md` added with standing rules and architecture
- [x] `DEPLOYMENT.md` corrected (it still claimed Firebase and no data volume)

---

## Not done or not working

### Blocking

- [ ] **No database backups.** Nothing snapshots the SQLite volume. A lost volume
      means lost accounts. Add a cron `sqlite3 .backup` to OCI Object Storage.
- [ ] **Browser UI never verified end-to-end.** The client is verified only by
      type-check, build, and API contract. Nobody has signed in, created a
      character, or walked around since the backend migration.

### Not working

- [ ] **Apple sign-in** — explicitly stubbed: *"Apple sign-in is not available on
      this server yet."*
- [ ] **Gemma NPC dialogue** — `/api/health` reports `gemmaConfigured:false`;
      `GEMINI_API_KEY` is not set in production.
- [ ] **Google sign-in** — code exists but `GOOGLE_CLIENT_ID` /
      `GOOGLE_CLIENT_SECRET` are unset, so `/api/auth/providers` returns
      `google:false`.
- [ ] **Push-to-deploy** — push-triggered runs conclude `action_required` with no
      jobs. Deploys must be dispatched manually.
- [ ] **No rate limiting** on `/api/auth/*` — unlimited password attempts.

### Not built

- [ ] **Nakama is not deployed.** 0 references in the deploy workflow, 0 in the
      client. `infra/nakama/runtime.ts` and `compose.yaml` exist and are
      unit-tested, but nothing starts them.
- [ ] **MMO movement model.** Movement still uses the in-memory `livePlayers` map
      in `server.ts` — the same single-process design as before the migration.
- [ ] **Firebase account migration.** Password hashes cannot be exported, so
      existing players must re-register. Profiles could be imported from the
      untouched Firebase data if wanted.
- [ ] **Load testing.** No measured concurrency number; 250+ remains a guess.

---

## Suggested order

1. **Verify the game in a browser.** If the client has a bug in the new auth
   flow, everything else is moot.
2. **Add database backups.** Cheapest insurance against total data loss.
3. **Decide the realtime backend** — stay on SQLite, deploy Nakama alongside, or
   full Nakama + Postgres. Tradeoffs are in `work.md`.
4. Enable Google sign-in and `GEMINI_API_KEY` (both are just secrets).
5. Fix push-to-deploy and add auth rate limiting.
