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
- Latest pushed commit: `dd94441` (`Fail deployment early when credentials are missing`).
- Prior relevant commits: `caca938` sets Terraform to 2 OCPUs / 12 GB; `7a386c5` contains earlier deployment workflow fixes/preflight.
- Worktree was clean after pushing `dd94441`.
- Push-triggered runs conclude `action_required` with no jobs, but manual dispatch works. Runs `46213535954` and `46214587449` passed checks and prerequisite validation and published ARM64 app images. Terraform initialized, but apply failed before provisioning because OCI reported `did not find a proper configuration for private key`. No VM has been provisioned. The current workflow hardcodes the user's requested `ntnucampus` domain label and validates the OCI key as RSA PEM without printing it.
- User requested the DuckDNS label `ntnucampus`; the resulting HTTPS URL is `https://ntnucampus.duckdns.org`.
- `main` must remain untouched. Commit and push coherent work to `deploy` when continuing, unless the user asks otherwise.

## Implemented so far

- Oracle Terraform, GH Actions, and Docker deployment skeleton exist, but still deploy the Firebase-era web app. The VM shape is 2 OCPUs / 12 GB. Terraform has `prevent_destroy` on the instance.
- GitHub currently has `OCI_PRIVATE_KEY` and `DEPLOY_SSH_PRIVATE_KEY` secrets plus OCI configuration variables. The `DUCKDNS_TOKEN` secret is absent. Do not retrieve, print, or copy secret values.
- A first Nakama TypeScript runtime exists under `infra/nakama/`. It registers `campus_join_world` and an authoritative `campus_world` match, uses a spatial cell index to filter nearby-player updates, validates movement speed, and stores the active match ID using Nakama storage.
- `compose.yaml` and `infra/nakama/Dockerfile` provide a local Nakama + PostgreSQL stack. The image and runtime were locally tested against Nakama 3.32.1; the RPC registers and rejects unauthenticated calls. This stack is not deployed or integrated with the browser.
- The production application image builds successfully. The deployment workflow defaults the DuckDNS label to `ntnucampus` when `DUCKDNS_DOMAIN` is unset.
- Deployment prerequisites now run before QEMU/ARM64 image publishing, so missing credentials fail early. The session's GitHub App cannot read or set Actions secrets/variables (settings API returns 403); do not try to bypass this or expose secret values. The workflow now validates and normalizes `OCI_PRIVATE_KEY` into a protected PKCS#1 temporary file and uses `private_key_path` for both Terraform backend and provider authentication.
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

1. Use workflow dispatch (not push-triggered runs, which currently conclude `action_required`) and confirm the private-key path resolves the OCI configuration error. If the key remains rejected, confirm the matching public key is uploaded for the OCI user and that its fingerprint exactly matches `OCI_FINGERPRINT`. The DuckDNS token has passed validation.
2. The first successful provisioning run may stop at SSH host-key verification. Verify the observed fingerprint through a trusted channel, save it as `SSH_HOST_KEY_FINGERPRINT` in GitHub Actions secrets, then dispatch again. Never auto-trust a `ssh-keyscan` result or ask the user to paste a key into chat.
2. Review and test `infra/nakama/runtime.ts` against the pinned/current Nakama runtime APIs. Fix functional issues before connecting the browser.
3. Build local Compose for Nakama + PostgreSQL with health checks, private DB credentials, a persistent PostgreSQL volume, and the compiled runtime module. Pin image versions and verify ARM64 images.
4. Design and implement a browser Nakama client/auth adapter plus the realtime match protocol. Keep Firebase untouched while running the new stack in local/dev mode; avoid a rushed all-at-once auth/data cutover.
5. Migrate one feature slice at a time (identity/profile, movement, then persistence/social/admin). Add explicit authorization and validation server-side; never trust client-supplied owner IDs/admin flags.
6. Extend Terraform/cloud-init and deployment scripts for a durable OCI data volume, backup/restore, Docker Compose lifecycle, secrets, firewall ports, TLS/WebSocket routing, and health/rollback. Ensure app/runtime deploys cannot destroy PostgreSQL data.
7. Update `DEPLOYMENT.md`, validate Terraform/workflow and ARM64 images, and run integration/load tests. Treat 250+ as a measured acceptance target, not a guarantee.
8. Once GitHub Actions is unblocked and required provider credentials are configured securely, deploy the current Firebase-backed browser game at `https://ntnucampus.duckdns.org`. Keep Firebase intact; Nakama remains development-only until its client integration, persistence, and backup plan are complete.
