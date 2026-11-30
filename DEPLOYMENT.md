# Oracle Cloud GitOps deployment

After the one-time setup below, every push to `main` type-checks and builds the app, publishes a private ARM64 container image to GHCR, applies Terraform, and rolls out that exact image to the Oracle VM. Terraform provisions the VM and network, cloud-init installs Docker and Caddy, and GitHub Actions performs deployments. Ansible is unnecessary for this single-instance setup.

## What this provisions

- One Ubuntu 24.04 ARM VM (`VM.Standard.A1.Flex`, 2 OCPUs, 12 GB RAM, 50 GB boot volume).
- A VCN, public subnet, internet gateway, and ingress rules for SSH, HTTP, and HTTPS.
- Docker Engine, Caddy HTTPS reverse proxy, and the app container.
- Immutable container tags based on the commit SHA, with rollback to the previous image if the health check fails.
- A replaceable app container backed by a dedicated 50 GB data volume. Shared game state lives in SQLite on that volume (`/var/lib/ntnu-campus/db/campus.sqlite`), so it survives container replacement and redeploys.

The VM uses the 2 OCPU / 12 GB Always Free A1 allocation. Oracle capacity and free-tier eligibility vary by region and account; confirm the selected resources in the OCI console before applying. Always Free resources can be reclaimed if Oracle deems an instance idle.

## One-time setup

### 1. Create the OCI state bucket

GitHub Actions uses Terraform 1.12 or later and its native OCI backend to keep state in Object Storage, with state locking. This is separate from Terraform's infrastructure resources, so create the bucket before the first deployment. In the [OCI Console](https://cloud.oracle.com/), go to **Storage & Databases → Object Storage & Archive Storage → Buckets** and create a private Standard bucket named `ntnu-campus-tfstate` in `eu-amsterdam-1`. Enable bucket versioning for state recovery. In **Object Storage → Overview**, note the namespace; it is required by Terraform.

The OCI user used by GitHub Actions needs permission to read, create, inspect, and delete objects in this bucket, in addition to the compute, boot-volume, and network permissions needed for deployment. Prefer a dedicated group and compartment-scoped policy over using a tenancy-wide administrator. The bucket must remain available while the VM is managed.

### 2. Create OCI and SSH keys

In the OCI Console, open your Terraform user's **API Keys** and add an API signing key. Use an **unencrypted PEM key** for this non-interactive GitHub Actions workflow. Upload the public key to OCI, note its fingerprint, and store the private PEM in Google Secret Manager as `ntnu-oci-private-key` (see [docs/GCP_SECRET_MANAGER.md](./docs/GCP_SECRET_MANAGER.md)). Do not paste it into chat or commit it. The Terraform compartment defaults to your tenancy root; `OCI_COMPARTMENT_OCID` can be omitted unless using another compartment.

Create a separate SSH keypair for the VM. The public half is the `SSH_PUBLIC_KEY` repository variable and the private half is stored in Google Secret Manager as `ntnu-deploy-ssh-key`. GitHub-hosted runner IPs change, so `SSH_ALLOWED_CIDR` must be `0.0.0.0/0` unless using a fixed self-hosted runner. The VM disables SSH password and root login, and the workflow pins its host key.

The OCI region defaults to `eu-amsterdam-1`; Terraform selects an availability domain automatically.

### 3. Get a free hostname

Cloudflare provides DNS hosting for domains you already own; it does not provide free domain registration. For the requested free hostname, sign in to [DuckDNS](https://www.duckdns.org/) and register the label `ntnucampus`. The game URL will be `https://ntnucampus.duckdns.org`. The workflow defaults to the `ntnucampus` label; set the `DUCKDNS_DOMAIN` repository variable only if you later choose a different label. It updates the IPv4 record to the VM's current public IP after each Terraform apply.

### 4. Add GitHub Actions settings

In the repository's [Settings → Secrets and variables → Actions](https://github.com/givilamer2/NTNU-Campus-Oracle/settings/secrets/actions), add these **repository variables**:

| Variable | Value |
| --- | --- |
| `OCI_REGION` | `eu-amsterdam-1` |
| `OCI_STATE_BUCKET` | `ntnu-campus-tfstate` |
| `OCI_NAMESPACE` | Namespace from the OCI Object Storage overview |
| `OCI_TENANCY_OCID` | Your tenancy OCID |
| `OCI_USER_OCID` | OCID of the Terraform API user |
| `OCI_FINGERPRINT` | Fingerprint of the uploaded OCI API key |
| `SSH_PUBLIC_KEY` | Public half of the VM deployment SSH keypair |
| `SSH_ALLOWED_CIDR` | `0.0.0.0/0` for GitHub-hosted runners |
| `OCI_COMPARTMENT_OCID` | Optional; omit to use the tenancy root |

Add these **Google Cloud variables** (used by Workload Identity Federation and Secret Manager):

| Variable | Value |
| --- | --- |
| `GCP_PROJECT_ID` | Google Cloud project ID |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | Full provider resource name from the bootstrap script |
| `GCP_SERVICE_ACCOUNT` | `ntnu-campus-deployer@<project>.iam.gserviceaccount.com` |

Create the three deployment values in Google Secret Manager:

- `ntnu-oci-private-key` — unencrypted RSA PEM private half of the OCI API signing key
- `ntnu-deploy-ssh-key` — private half of the VM deployment SSH keypair
- `ntnu-duckdns-token` — DuckDNS update token

See [docs/GCP_SECRET_MANAGER.md](./docs/GCP_SECRET_MANAGER.md) for the one-command
Cloud Shell bootstrap and the console links.

Add these **repository secrets**:

- `SSH_HOST_KEY_FINGERPRINT`: add this after the first run creates the VM.
- `GEMINI_API_KEY` (optional): enables Gemma 4 NPC dialogue. Without it the
  built-in bilingual local campus brain is used.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (optional): Google sign-in.
- `APPLE_CLIENT_ID` plus either `APPLE_CLIENT_SECRET` or
  `APPLE_TEAM_ID` + `APPLE_KEY_ID` + `APPLE_PRIVATE_KEY` (optional): Apple sign-in.
- `RESEND_API_KEY` or `SMTP_URL` / `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` /
  `SMTP_PASS`, plus `MAIL_FROM` (optional): verification and password-reset email.

The deployment workflow is configured for the requested `ntnucampus` label. The repository is private, so the image is pushed to GHCR privately too. This repository was migrated from `givilamer2/NTNU-Campus`. Deployment credentials now live in Google Secret Manager; the workflow uses GitHub OIDC, so no long-lived Google service-account key is stored in GitHub. The workflow uses its short-lived `GITHUB_TOKEN` to publish and pull the image; after the first image is published, make sure the package grants this repository's Actions workflow access if prompted.

Set the `ntnu-duckdns-token` Secret Manager value before the first run. After Terraform creates the VM, the workflow reports its ED25519 host-key fingerprint and stops rather than connecting if `SSH_HOST_KEY_FINGERPRINT` is unset or does not match. Verify the fingerprint, save it as that repository secret, then rerun the workflow. From a trusted machine, you can inspect the host key with:

```bash
ssh-keyscan -t ed25519 <public-ip> 2>/dev/null > known_hosts
ssh-keygen -lf known_hosts -E sha256
```

Verify the fingerprint belongs to your new instance before saving it.

## Backups

Two layers protect the SQLite database:

1. The server writes a consistent `VACUUM INTO` snapshot to
   `/var/lib/ntnu-campus/db/backups/` every 24 hours and keeps 7 days by default
   (`BACKUP_INTERVAL_HOURS`, `BACKUP_RETENTION_DAYS`).
2. The `backup` job in `.github/workflows/deploy.yml` runs daily at 02:17 UTC
   and on demand, copies a snapshot off the VM with SSH/SCP, and uploads it to
   OCI Object Storage. It uses `OCI_BACKUP_BUCKET` when set, otherwise the
   existing `OCI_STATE_BUCKET`, under the `ntnu-campus-backups/` prefix.

```bash
gh workflow run deploy.yml --ref main -f backup_only=true
```

Admins can also create a snapshot from the Admin Control Center's
**World & Traffic** tab, or call `POST /api/admin/backup`.

## Optional sign-in and email

Google and Apple OAuth are self-hosted OIDC flows; no Firebase console is
involved. Register these redirect URIs with the providers:

- Google: `https://ntnucampus.duckdns.org/api/auth/google/callback`
- Apple: `https://ntnucampus.duckdns.org/api/auth/apple/callback`

Email delivery uses Resend when `RESEND_API_KEY` is set, otherwise SMTP. During
local development without either, the API returns a `devLink` so verification
and password reset are still testable. Production never returns the token to the
browser; links are logged server-side instead.

## Deploy and operate

Push a change to `main`, or run **Deploy to Oracle Cloud** from the Actions tab. The workflow type-checks and builds, publishes a `linux/arm64` image tagged with the commit SHA, applies Terraform, pulls the image on the VM, replaces the running container, and checks `/api/health`. On health-check failure it restores the prior image when available.

Useful VM commands:

```bash
docker ps
docker logs -f ntnu-campus
sudo journalctl -u caddy -f
```

The game container is bound only to localhost port 3000; Caddy handles public HTTPS and WebSocket proxying on ports 80/443. Deployments replace the container, so don't store durable application data inside it — the SQLite database lives on the mounted data volume instead. Authentication, storage, and realtime sync are all served by the app itself; there is no external backend dependency. Gemini quotas or charges are separate from Oracle compute.

The deployed browser game uses the native `server/player-relay.ts`, not Nakama.
The local Nakama/PostgreSQL stack in `compose.yaml` remains an optional
development prototype and is not part of the production deployment.

To run that backend locally, copy `infra/nakama/.env.example` to the repository root as `.env`, replace the example database password, then run `docker compose up --build postgres nakama`. The database and Nakama HTTP/console ports are bound to loopback only. This does not start the browser app or connect it to Nakama.

## Important

Terraform stores state and lock files in the OCI Object Storage bucket. Do not delete the bucket or its state while the infrastructure is in use. Confirm your Object Storage usage stays within OCI's free allowance; excess storage may incur charges. The VM has `prevent_destroy` enabled to avoid accidental replacement from an ordinary deploy; changing or destroying it requires an intentional Terraform configuration change.
