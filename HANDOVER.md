# Handover for the next Copilot session

## User's goal and constraints

- Deploy the game to an Oracle Cloud Always Free ARM VM, with pushes to `deploy` driving CI/CD. Do not change `main`.
- Target the 2 OCPU / 12 GB A1 allocation. The user wants an MMO-oriented backend on the same VM and chose Nakama with PostgreSQL, starting with an empty backend. Keep Firebase data untouched as an archive until the replacement is ready.
- Preserve email/password, Google, and Apple sign-in. Existing Firebase accounts will need a safe re-registration/relink/reset path; do not imply Firebase password hashes can be ported.
- 250+ concurrent players is a load-test goal, not a capacity promise for one 2-core machine.
- User asked to wait before entering DuckDNS or new auth credentials, and asked to stop this session because they want to run the next one in the cloud. Do not provision infrastructure or ask them to add secrets until the replacement is ready and the user agrees.
- Never ask the user to paste keys or tokens into chat. Configure them through GitHub/provider UI or a secure local flow only.

## Repository state

- Repository: `givilamer2/NTNU-Campus`; active branch: `deploy`. `main` has not been changed.
- Latest pushed commit: `312733b` (`Add spatial Nakama world runtime`).
- Prior relevant commits: `caca938` sets Terraform to 2 OCPUs / 12 GB; `7a386c5` contains earlier deployment workflow fixes/preflight.
- Worktree was clean after pushing `312733b`.
- Latest GitHub Actions run `46208573509` failed intentionally at **Validate deployment prerequisites** because `DUCKDNS_TOKEN` is not set. Its earlier build, type-check, ARM64 image, and Nakama runtime test steps completed before that guard. No Terraform apply ran and no VM has been provisioned.
- `main` must remain untouched. Commit and push coherent work to `deploy` when continuing, unless the user asks otherwise.

## Implemented so far

- Oracle Terraform, GH Actions, and Docker deployment skeleton exist, but still deploy the Firebase-era web app. The VM shape is 2 OCPUs / 12 GB. Terraform has `prevent_destroy` on the instance.
- GitHub currently has `OCI_PRIVATE_KEY` and `DEPLOY_SSH_PRIVATE_KEY` secrets plus OCI configuration variables. The `DUCKDNS_TOKEN` secret is absent. Do not retrieve, print, or copy secret values.
- A first Nakama TypeScript runtime exists under `infra/nakama/`. It registers `campus_join_world` and an authoritative `campus_world` match, uses a spatial cell index to filter nearby-player updates, validates movement speed, and stores the active match ID using Nakama storage.
- Workflow now installs and tests the Nakama module. `bun run --cwd infra/nakama test`, app `bun run lint`, and `bun run build` passed locally before the latest push.
- The runtime tests cover authenticated join, match creation/reuse, AOI delivery, AOI enter/exit, and implausible movement rejection.

## Important incomplete work

This is a foundation, not a deployed or fully integrated migration:

1. `src/hooks/useCampusFirebaseSync.ts` and `src/firebase.ts` still use Firebase Auth, Firestore, and Realtime Database for sign-in and essentially all shared game data. Firebase has not been removed or modified.
2. The browser does not yet authenticate to Nakama, call `campus_join_world`, join/send match state, or consume Nakama realtime events. The existing `/ws` relay in `server.ts` remains active and still relays client-provided player state.
3. The Nakama runtime is not packaged into or started by the deployment image. Docker Compose/Nakama/PostgreSQL are not implemented. No persistent OCI data volume, backup policy, TLS/proxy routing to Nakama, or DB secret management has been configured.
4. Google/Apple provider auth flows and exact provider configuration/callback URLs are not implemented. Do not request provider credentials until those flows are wired and the correct redirect details are known.
5. Account onboarding, username/email mapping, moderation/admin protections, social/chat/content persistence, and fresh-account migration/cutover are unfinished.
6. There is no 250+ player load test. One authoritative match with a 500-player join cap does not establish capacity; profile it and load-test before making claims. Consider whether one world instance or sharding/zone matches is appropriate after measuring.
7. Review the Nakama match lifecycle and reconnection behavior before shipping; confirm snapshot/leave behavior, persistent active-match ID recovery, concurrency around first-match creation, rate limiting, and protocol handling with real Nakama.
8. `DEPLOYMENT.md` still documents the Firebase-era single-container deployment and needs updating after the stack is implemented.

## Suggested next-session sequence

1. Confirm branch/worktree and inspect current workflow run `46208573509`; do not rerun deployment or add `DUCKDNS_TOKEN`.
2. Review and test `infra/nakama/runtime.ts` against the pinned/current Nakama runtime APIs. Fix functional issues before connecting the browser.
3. Build local Compose for Nakama + PostgreSQL with health checks, private DB credentials, a persistent PostgreSQL volume, and the compiled runtime module. Pin image versions and verify ARM64 images.
4. Design and implement a browser Nakama client/auth adapter plus the realtime match protocol. Keep Firebase untouched while running the new stack in local/dev mode; avoid a rushed all-at-once auth/data cutover.
5. Migrate one feature slice at a time (identity/profile, movement, then persistence/social/admin). Add explicit authorization and validation server-side; never trust client-supplied owner IDs/admin flags.
6. Extend Terraform/cloud-init and deployment scripts for a durable OCI data volume, backup/restore, Docker Compose lifecycle, secrets, firewall ports, TLS/WebSocket routing, and health/rollback. Ensure app/runtime deploys cannot destroy PostgreSQL data.
7. Update `DEPLOYMENT.md`, validate Terraform/workflow and ARM64 images, and run integration/load tests. Treat 250+ as a measured acceptance target, not a guarantee.
8. Only after the new stack and cutover are ready, explain the exact DuckDNS/provider setup. Ask the user before enabling infrastructure deployment. Keep Firebase as archive unless they explicitly approve any later removal.
