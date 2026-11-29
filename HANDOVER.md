# Handover for the next Copilot session

## User's goal and constraints

- Deploy the game to an Oracle Cloud Always Free ARM VM, with pushes to `deploy` driving CI/CD. Do not change `main`.
- Target the 2 OCPU / 12 GB A1 allocation. The user wants an MMO-oriented backend on the same VM and chose Nakama with PostgreSQL, starting with an empty backend. Keep Firebase data untouched as an archive until the replacement is ready.
- Preserve email/password, Google, and Apple sign-in. Existing Firebase accounts will need a safe re-registration/relink/reset path; do not imply Firebase password hashes can be ported.
- 250+ concurrent players is a load-test goal, not a capacity promise for one 2-core machine.
- User now explicitly authorized continuing toward a playable deployment at `https://ntnucampus.duckdns.org`. This authorizes deployment work, but never bypass safety checks or expose credentials. Do not ask them to paste secrets into chat; ask them to configure missing values through GitHub/provider UI only when necessary.
- Never ask the user to paste keys or tokens into chat. Configure them through GitHub/provider UI or a secure local flow only.

## Repository state

- Repository: `givilamer2/NTNU-Campus`; active branch: `deploy`. `main` has not been changed.
- **The game is live at `https://ntnucampus.duckdns.org`** (HTTP 200, valid TLS, `/api/health` returns `{"ok":true,"backend":"local"}`).
- **Firebase is gone.** Storage, auth, and realtime all run on the VM. See "Local backend" below.
- Latest pushed commit: `6d8146b` (`Detect the data volume robustly and log where the database lives`).
- The VM is at `158.101.204.31` (OCI A1, 2 OCPU / 12 GB, eu-amsterdam-1). Terraform state lives in the `ntnu-campus-tfstate` bucket.
- Push-triggered runs still conclude `action_required` with no jobs; **use `gh workflow run deploy.yml --ref deploy`**.
- `main` must remain untouched. Commit and push coherent work to `deploy` when continuing, unless the user asks otherwise.

## Local backend (replaces Firebase)

| Concern | Implementation |
|---|---|
| Storage | SQLite at `/var/lib/ntnu-campus/db/campus.sqlite` on a dedicated 50 GB block volume |
| Documents | `server/db.ts` — one `documents` table keyed by `(collection, id)`, JSON1 queries |
| Auth | `server/auth.ts` — scrypt passwords, opaque 30-day session tokens, server-side ownership |
| REST | `server/api.ts` — `/api/docs/:collection[/:id]`, `/api/auth/*`, `/api/admin/*` |
| Realtime | `server/realtime.ts` — `doc:change` events over the existing `/ws` socket |
| Google (optional) | `server/google-oauth.ts` — plain OAuth 2.0/OIDC, enabled only when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` are set |
| Client | `src/services/localBackend.ts`; `useCampusFirebaseSync.ts` keeps its old public API |

The `firebase` package and all Firestore rules/config files were deleted. `src/firebase.ts` is now a
thin shim exporting `ADMIN_EMAIL` / `isAdminUser` so existing imports still work.

**Data safety:** the volume is only formatted when `blkid` reports no filesystem, and both the volume
and the instance have `prevent_destroy`. Verified: an account and player document created before a
redeploy were still present afterwards.

**Do not** put the firewall or volume setup in `cloud-init.yaml.tftpl`: changing `user_data` forces
instance replacement, which `prevent_destroy` correctly blocks (this failed run `46279389798`).
Both live in the deploy step instead.

## Resolved blocker: public HTTPS was unreachable

Oracle's Ubuntu image ships an iptables `INPUT` chain that accepts only port 22 and then
`REJECT`s everything else. The OCI security list already allowed 80/443, so the cloud side
was fine — the VM itself was dropping the traffic. The deploy step enforces an idempotent
`iptables -I INPUT 1 -p tcp -m multiport --dports 80,443 -j ACCEPT` on every run and persists
it with `netfilter-persistent`.



## Implemented so far

- Oracle Terraform, GH Actions, and Docker deployment skeleton exist, but still deploy the Firebase-era web app. The VM shape is 2 OCPUs / 12 GB. Terraform has `prevent_destroy` on the instance.
- GitHub currently has `OCI_PRIVATE_KEY` and `DEPLOY_SSH_PRIVATE_KEY` secrets plus OCI configuration variables. The `DUCKDNS_TOKEN` secret is absent. Do not retrieve, print, or copy secret values.
- A first Nakama TypeScript runtime exists under `infra/nakama/`. It registers `campus_join_world` and an authoritative `campus_world` match, uses a spatial cell index to filter nearby-player updates, validates movement speed, and stores the active match ID using Nakama storage.
- `compose.yaml` and `infra/nakama/Dockerfile` provide a local Nakama + PostgreSQL stack. The image and runtime were locally tested against Nakama 3.32.1; the RPC registers and rejects unauthenticated calls. This stack is not deployed or integrated with the browser.
- The production application image builds successfully. The deployment workflow defaults the DuckDNS label to `ntnucampus` when `DUCKDNS_DOMAIN` is unset.
- Deployment prerequisites now run before QEMU/ARM64 image publishing, so missing credentials fail early. The session's GitHub App cannot read or set Actions secrets/variables (settings API returns 403); do not try to bypass this or expose secret values. The workflow validates and normalizes `OCI_PRIVATE_KEY` into a protected PKCS#1 temporary file and uses `private_key_path` for both Terraform backend and provider authentication.
- Workflow now installs and tests the Nakama module. `bun run --cwd infra/nakama test`, app `bun run lint`, and `bun run build` passed locally before the latest push.
- The runtime tests cover authenticated join, match creation/reuse, AOI delivery, AOI enter/exit, and implausible movement rejection.

## Important incomplete work

This is a foundation, not a deployed or fully integrated migration:

1. `src/hooks/useCampusFirebaseSync.ts` and `src/firebase.ts` still use Firebase Auth, Firestore, and Realtime Database for sign-in and essentially all shared game data. Firebase has not been removed or modified.
2. The browser does not yet authenticate to Nakama, call `campus_join_world`, join/send match state, or consume Nakama realtime events. The existing `/ws` relay in `server.ts` remains active and still relays client-provided player state.
3. The local Compose stack is not included in production deployment. No persistent OCI data volume, backup policy, TLS/proxy routing to Nakama, or production DB secret management has been configured.
4. Google/Apple provider auth flows and exact provider configuration/callback URLs are not implemented. Do not request provider credentials until those flows are wired and the correct redirect details are known.
5. Account onboarding, username/email mapping, moderation/admin protections, social/chat/content persistence, and fresh-account migration/cutover are unfinished.
6. There is no 250+ player load test. One authoritative match with a 500-player join cap does not establish capacity; profile it and load-test before making claims. Consider whether one world instance or sharding/zone matches is appropriate after measuring.
7. Review the Nakama match lifecycle and reconnection behavior before shipping; confirm snapshot/leave behavior, persistent active-match ID recovery, concurrency around first-match creation, rate limiting, and protocol handling with real Nakama.
8. `DEPLOYMENT.md` documents the current Firebase-based production app and requested hostname; it now clearly marks Nakama as local/development-only.

## Suggested next-session sequence

1. Deployment is working. To ship a change: commit to `deploy`, push, then
   `gh workflow run deploy.yml --ref deploy`. Push-triggered runs still conclude
   `action_required`, so always dispatch manually.
2. Review and test `infra/nakama/runtime.ts` against the pinned/current Nakama runtime APIs. Fix functional issues before connecting the browser.
3. Build local Compose for Nakama + PostgreSQL with health checks, private DB credentials, a persistent PostgreSQL volume, and the compiled runtime module. Pin image versions and verify ARM64 images.
4. Design and implement a browser Nakama client/auth adapter plus the realtime match protocol. Keep Firebase untouched while running the new stack in local/dev mode; avoid a rushed all-at-once auth/data cutover.
5. Migrate one feature slice at a time (identity/profile, movement, then persistence/social/admin). Add explicit authorization and validation server-side; never trust client-supplied owner IDs/admin flags.
6. Extend Terraform/cloud-init and deployment scripts for a durable OCI data volume, backup/restore, Docker Compose lifecycle, secrets, and health/rollback. Ensure app/runtime deploys cannot destroy PostgreSQL data. Remember that editing `user_data` forces instance replacement and is blocked by `prevent_destroy`.
7. Update `DEPLOYMENT.md`, validate Terraform/workflow and ARM64 images, and run integration/load tests. Treat 250+ as a measured acceptance target, not a guarantee.
8. `GEMINI_API_KEY` is currently empty on the VM (`gemmaConfigured:false` in `/api/health`), so Gemma NPC dialogue is disabled in production. Set the `GEMINI_API_KEY` Actions secret to enable it.

