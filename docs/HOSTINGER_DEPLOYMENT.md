# Hostinger deployment

## Observed target and deployment boundary

Read-only checks during this deployment attempt found that `https://getjamly.com/`, `https://www.getjamly.com/` and `https://getjamly.com/api/health` returned HTTP 200 with the same HTML page titled **Default page**. The response identified `Hostinger AI Builder`, not JAMLY's JSON health response, and contained no Next.js assets. The domain was not serving this repository's application. Packaging fixes alone do not connect that domain to a Node.js application.

The hosting control panel led to its sign-in page; an authenticated deployment configuration, remote process, build logs and DNS/application binding were not available for inspection. Identify the existing hosting product and application before changing its domain binding. Do not replace an existing site, change DNS or provision another paid plan merely because the default page is visible.

This repository supports a full Next.js Node server. Select the appropriate path below after inspecting the actual hosting configuration. This document does not claim a successful remote deployment.

## Managed Node.js application

Use the existing Hostinger Node.js application if one is configured. Hostinger's [deployment guide](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) describes Git connection, framework detection, build settings and environment variables. Confirm the repository permissions and deployed branch/commit before redeploying.

| Setting | JAMLY value |
| --- | --- |
| Repository | This GitHub repository |
| Branch | `main`, or the explicitly selected release branch |
| Root directory | Repository root (`.`) |
| Framework preset | Next.js |
| Runtime | Node.js 24.x, matching `package.json` |
| Package manager | npm, using the committed `package-lock.json` |
| Install command, if configurable | `npm ci --include=dev` (build requires TypeScript/PostCSS/Tailwind) |
| Build command | `npm run build` |
| Build output directory, if requested | `.next` |
| Start command, if configurable | `npm run start` |
| Listening port | Use the platform-provided `PORT`; the normal local/container port is 3000 |

Do not select static HTML hosting, use `out`, or set the application entry to a TypeScript page. The repository uses API routes, auth cookies, Proxy and server rendering. Its current build is not a standalone export and does not produce `.next/standalone/server.js`. With the Next.js preset, let Hostinger manage its framework entry instead of inventing another server file.

The build script already runs `next build --webpack`. Preserve that flag. Hostinger [requires webpack for Next.js 16.3.3 and newer](https://www.hostinger.com/support/how-to-fix-next-js-16-turbopack-build-errors-on-hostinger/); selecting the default Turbopack command in the panel can bypass the repository's working build setting. Hostinger [supports selecting Node.js 24.x](https://www.hostinger.com/support/how-to-select-the-node-js-version-for-your-application/).

Configure the variables below through the deployment environment controls before building. Changing public build inputs requires a new build, not just a process restart. After a successful build, verify that the intended domain is attached to that Node.js application and that its deployment page identifies the intended Git commit.

## Environment contract

Only variable names and existing defaults are documented here. Set actual values privately in hosting controls or an ignored deployment environment file. Do not commit credentials, paste resolved Compose configuration into logs, or send secrets as Docker build arguments.

| Phase | Variables | Behavior |
| --- | --- | --- |
| Build and runtime | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public client configuration and Supabase CSP/image origin; empty values retain demo behavior |
| Build and runtime | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_PRE_REGISTER_SITE_URL` | Public origins; configure the actual HTTPS origins for production links and the pre-register CSP origin |
| Build and runtime | `GOOGLE_SITE_VERIFICATION` | Optional public metadata token |
| Build | `JAMLY_BUILD_ID` | Optional build identifier; set to the release commit when using revision comparison |
| Runtime | `JAMLY_SOURCE_REVISION`, `JAMLY_DEPLOYMENT` | Release identity and optional health label |
| Runtime | `JAMLY_MAIN_HOSTS`, `JAMLY_PRE_REGISTER_HOSTS`, `JAMLY_BETA_ALLOWED_HANDLES` | Existing host and beta gates; keep deliberate settings. Compose retains current application defaults when absent and preserves deliberately empty lists |
| Runtime | `PRE_REGISTER_SITE_URL` | Optional server fallback for pre-register links; public origin takes precedence |
| Runtime only | `SUPABASE_SERVICE_ROLE_KEY`, `RATE_LIMIT_SALT` | Trusted server operations and rate-limit identity salt; never use public prefixes |
| Runtime only | `PAYMENT_WEBHOOK_SECRET`, `PAYMENT_PROVIDER`, `SANDBOX_PAYMENTS_ENABLED` | Existing payment boundary; sandbox confirmation defaults to **false** and moves no real money |
| Runtime only | `EMAIL_FROM_NAME`, `EMAIL_FROM_ADDRESS`, `EMAIL_REPLY_TO_ADDRESS`, `EMAIL_SMTP_HOST`, `EMAIL_SMTP_PORT`, `EMAIL_SMTP_SECURE`, `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASSWORD`, `EMAIL_SUPPRESSED_RECIPIENT_DOMAINS` | Existing sender/SMTP/suppression configuration; absent SMTP leaves email queued |

Missing trusted server configuration intentionally makes privileged operations unavailable. In particular, paid-file storage verification, trusted waitlist writes, email enqueue and settlement require the service-role client. Never enable an anonymous fallback to make these paths appear healthy. Configure Supabase Auth's allowed site/redirect origins separately; application environment variables do not change Supabase project settings.

For a custom pre-register hostname, set `NEXT_PUBLIC_PRE_REGISTER_SITE_URL` before building as well as the runtime host list. The CSP is compiled from build inputs; a runtime host-list change alone does not extend it. Keep browser/public and server Supabase settings identical for a given image.

## VPS or Docker deployment

Use this path only if the existing Hostinger service actually runs Docker/a VPS. A managed Node deployment uses the preceding path and does not automatically consume this Compose file.

Compose reads `.env` or shell variables for interpolation. It does not automatically read Next.js's `.env.local`. The Docker context excludes secret `.env*` files; the Compose file explicitly injects the runtime variables above and does not forward database migration credentials.

Prepare the ignored `.env` privately from `.env.example`, configure the actual origins/keys and preserve the intended access gates. Then, on the deployment host:

```sh
export JAMLY_SOURCE_REVISION="$(git rev-parse HEAD)"
export JAMLY_BUILD_ID="$JAMLY_SOURCE_REVISION"
docker compose config --quiet
docker compose build jamly-web
docker compose up -d jamly-web
docker compose ps
```

Compose also defaults the build ID to `JAMLY_SOURCE_REVISION` if only that revision is supplied. A direct `docker build` must receive the public build arguments and `JAMLY_BUILD_ID`/`JAMLY_SOURCE_REVISION` explicitly. Avoid overriding the source revision on an old image: it should identify the code actually built.

The image now includes `public/`, including fonts, branding, favicons, the manifest and SMTP's inline wordmark. The non-root server starts directly with Node, giving it shutdown signals, and Compose allows 30 seconds to drain. The existing named Next cache remains; do not delete it or other volumes as part of routine deployment.

`APP_PORT` selects the host-side port, while the container remains on port 3000. `APP_BIND_HOST` defaults to `0.0.0.0` for compatibility. With a reverse proxy running on the same VPS host, set it to `127.0.0.1` to keep the Node port local. A proxy running in another container needs a reachable Docker network/service target instead; do not assume host loopback reaches that service.

Use the existing HTTPS reverse proxy and certificate configuration. Preserve the intended `Host`, correctly set `X-Forwarded-Host`/`X-Forwarded-Proto`, and sanitize client IP headers at the trusted proxy. The app uses Host for its existing gates and forwarded IP for rate limits. Do not cache authenticated responses; allow streaming responses. These requirements follow the installed Next.js self-hosting guidance in `node_modules/next/dist/docs/01-app/02-guides/self-hosting.md`. No proxy, certificate or DNS change has been made by this patch.

## Liveness, readiness and release checks

The container probe requests `/api/health`, expects HTTP 200 and validates the actual JAMLY JSON shape. It rejects redirects, HTML (including Hostinger's default page), unknown service payloads, oversized bodies, connection errors and requests lasting more than eight seconds. Compose inherits the image probe instead of maintaining a divergent command.

A valid report with `supabase.status` equal to `unreachable` or `schema_missing` still passes **liveness**: the application is responding and restarting it does not repair Supabase. Demo mode remains supported. Docker's `restart: unless-stopped` is a process restart policy; an unhealthy flag by itself does not restart a container.

Before treating a production release as ready, inspect the public HTTPS `/api/health` JSON and require `app: "jamly"`, `supabase.status: "ready"`, `ok: true`, the intended deployment label and a build ID matching the intended source revision. HTTP 200 alone is insufficient. Check `/brand/jamly-logo.png`, `/fonts/neue-montreal/NeueMontreal-Regular.otf`, `/site.webmanifest` and a returned `/_next/static/` asset. Verify sign-in/redirects, authenticated navigation and the existing pre-register/main host behavior using test accounts. Do not change the existing access gates merely to make the homepage publicly visible.

The health endpoint probes a basic anonymous profile read; it does not certify every RPC, bucket, RLS policy, payment or email flow. Review the [P0 authorization dependency notes](P0_AUTHORIZATION_REVIEW.md), [commerce migration review](MUSIC_COMMERCE_MIGRATION_REVIEW.md) and [marketplace verification limits](MARKETPLACE_PREVIEW_VERIFICATION.md). The prepared migrations remain unapplied. Build/start/redeploy must never run schema-apply or destructive maintenance scripts implicitly.

## Validation and remaining limits

The complete repository test command passed after adding the probe: **266 checks** (58 unit/source checks plus 208 Node test cases), with no failures or skips. The application code was unchanged by this packaging patch; the previous production-build and UI verification results remain documented separately.

The packaging patch is limited to `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `scripts/container-healthcheck.mjs`, `tests/container-healthcheck.test.ts` and this runbook. No application route, JAM Match source, database migration or remote hosting state is changed.

The probe passed **17 local real-HTTP regression tests**, persisted in `tests/container-healthcheck.test.ts`, representing ready/demo/degraded states, the observed default HTML, redirects/errors, malformed/oversized payloads, truncated responses, connection failure and timeout. An isolated clean lockfile install using Node 24.24.0 / npm 12.2.3 with `npm ci --ignore-scripts --no-audit --no-fund` installed 429 packages without changing the lockfile. Lifecycle scripts were deliberately disabled for that install check; it does not certify native module initialization. Compose YAML parsing, runtime-only credential/migration-key boundaries, inherited healthcheck and sandbox defaults passed focused checks; the new script passed ESLint and Node syntax validation, and `git diff --check` passed. These are separate from a Docker execution test. Docker is unavailable in this workspace, so an actual image build, Alpine native dependency loading, container startup, volume permissions, reverse proxy routing and production readiness remain unverified until the deployment environment is available.
