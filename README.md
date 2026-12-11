# Entra Sample

Creative Studio auth POC (Microsoft Entra ID sign-in). Backend: Node + Express + TypeScript (BFF). Frontend: Vite + React + TypeScript.

| Folder | What it is | Port |
|---|---|---|
| `apps/web` | React frontend: login page (`/`) and dashboard (`/dashboard`) | 5173 |
| `apps/api` | Express backend: `GET /api/health`, `GET /api/session`, `GET /api/monday/clients`, `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout` | 3000 |
| Redis | Stores login transactions (`state`, `nonce`, PKCE verifier) and sessions | 6379 |

## What works today

1. FE-AUTH-01: login page with **Continue with Microsoft**. It navigates the browser to `GET {API}/auth/login`.
2. Backend login initiation: `GET /auth/login` creates `state`, `nonce` and a PKCE S256 pair, stores them server-side, sets a short-lived HttpOnly cookie, and 302-redirects to the Microsoft sign-in page.

3. `GET /auth/callback` runs these steps, in order:
   1. **Check state**: loads the login transaction from Redis (single use) and compares `state` in constant time.
   2. **Exchange code for tokens**: the API calls Microsoft's token endpoint with the code, PKCE verifier and client secret.
   3. **Validate ID token**: issuer, audience, expiry and nonce are checked in the same call.
   4. **Create a server-side session** in Redis (`cs:session:<id>`): the user's identity plus the Microsoft access token (with its expiry) and refresh token, both encrypted with AES-256-GCM. A new random session id is issued on every login, and any older session the browser held is deleted. Lifetime: `SESSION_TTL_HOURS` (default 8, absolute).
   5. **`Set-Cookie: cs_session=<id>`**: HttpOnly, SameSite=Lax, Path `/`, Secure in production. It holds only the random id.
   6. **Redirect**: `302` to `http://localhost:5173/dashboard` on success, or to `/?error=<code>` on failure (`login_expired`, `state_mismatch`, `access_denied`, `provider_error`, `token_exchange_failed`, `session_failed`).

   The ID token is dropped after validation. The access and refresh tokens are kept only server-side, encrypted, and never sent to the browser. The `code` and `state` are masked in the callback log; set `LOG_AUTH_CALLBACK_FULL=true` in `apps/api/.env.local` to see them locally.
4. `GET /api/session` reads the `cs_session` cookie and returns `{ "authenticated": true, "user": { "name", "username" } }` or `{ "authenticated": false }`. It never returns tokens. The frontend `/dashboard` calls it (with `credentials: "include"`) and shows the signed-in user's name and username.
5. `POST /auth/logout` (sent by the dashboard's **Sign out** button) deletes the session from Redis and clears the cookie. It only accepts requests whose `Origin` is the frontend (`WEB_ORIGIN`), as a CSRF guard. It does not sign you out of Microsoft itself.

6. **Token refresh.** `GET /api/monday/clients` is a protected route that returns dummy client data (a stand-in for a real Monday.com board). It requires a valid session cookie, then asks the token service for an access token. If the stored one has 60 seconds or less left, the service refreshes it with the stored refresh token (Entra rotates the refresh token, so the new one replaces the old). Parallel calls for the same session share one refresh. If Entra rejects the refresh token (`invalid_grant` and similar), the session is destroyed and the route returns `401 { "error": "reauth_required" }`; the dashboard then sends the user back to the login page. A temporary Entra or network failure returns `503` and keeps the session.

   To watch a refresh without waiting an hour, set `DEV_ACCESS_TOKEN_TTL_SECONDS=90` in `apps/api/.env.local` (ignored when `NODE_ENV=production`), sign in, and reload the dashboard after the token expires. The API log shows `token.access_valid`, `token.access_expired` and `token.refreshed` events (no tokens are logged).

Not built yet: calling the real Monday.com API, idle timeout, role checks, redirecting through Microsoft's logout endpoint.

```
Browser -> React (:5173) -> click -> GET /auth/login (Express :3000) -> 302 -> login.microsoftonline.com
```

## Prerequisites

- Node.js 24 or newer (`node -v`). The API uses `process.loadEnvFile`, which needs a recent Node.
- npm 10 or newer (`npm -v`).
- Network access to `login.microsoftonline.com` (the API runs OIDC discovery against it on the first login request).
- Redis running on port 6379 (`redis-cli -p 6379 ping` should print `PONG`).

Run all commands from the repository root (the folder that contains `apps/`) unless stated otherwise. If your path contains spaces, keep it in quotes:

```bash
cd "<path-to-your-clone>"
```

If you see `cd: no such file or directory: apps`, you are in the wrong folder.

## 0. One-time Entra setup

In the Microsoft Entra admin center, open the app registration used for sign-in:

1. Authentication > Add a platform > **Web** (not SPA).
2. Add the redirect URI exactly as in `ENTRA_REDIRECT_URI`: `http://localhost:3000/auth/callback`.
3. Leave the implicit grant checkboxes off.

Without this, Microsoft shows `AADSTS50011` (redirect URI mismatch) after the redirect.

## 1. Run the backend (`apps/api`)

1. Install dependencies (first time, and whenever `apps/api/package.json` changes):

   ```bash
   cd apps/api && npm install && cd ../..
   ```

2. Create its env file from the template:

   ```bash
   cp apps/api/.env.example apps/api/.env.local
   ```

3. Fill in `apps/api/.env.local`. The server validates these at startup and exits with a list of what is wrong.

   | Variable | Required | Meaning |
   |---|---|---|
   | `ENTRA_TENANT_ID` | yes | Directory (tenant) ID GUID from Entra ID > Overview. Never `common`. |
   | `ENTRA_CLIENT_ID` | yes | Application (client) ID of the app registration used for sign-in. |
   | `ENTRA_REDIRECT_URI` | no | Exact callback URL registered in Entra. Default `http://localhost:<PORT>/auth/callback`. |
   | `WEB_ORIGIN` | no | Frontend origin: used for CORS and for error redirects. Default `http://localhost:5173`, no trailing slash. |
   | `PORT` | no | Port the API listens on. Default `3000`. |
   | `ENTRA_CLIENT_SECRET` | yes | Client secret **value** of the app registration, used for the token exchange. Backend only; never put it in the frontend. |
   | `REDIS_URL` | no | Default `redis://localhost:6379`. |
   | `SESSION_ENCRYPTION_KEY` | yes | 32 random bytes, base64. Encrypts the access and refresh tokens in Redis. Generate with `openssl rand -base64 32`. Backend only; never commit it. |
   | `SESSION_TTL_HOURS` | no | Absolute session lifetime. Default `8`. |
   | `LOG_AUTH_CALLBACK_FULL` | no | Local debugging only: `true` logs the full `code` and `state` from `/auth/callback`. Ignored in production. |
   | `DEV_ACCESS_TOKEN_TTL_SECONDS` | no | Local testing only: caps the access token lifetime (seconds) so refresh can be observed quickly. Ignored in production. |

   Real environment variables override values in the file.

4. Start it (restarts automatically when you edit files):

   ```bash
   npm run api
   ```

5. Verify it is up:

   ```bash
   curl http://localhost:3000/api/health
   # {"ok":true}

   curl -i http://localhost:3000/auth/login
   # HTTP/1.1 302 Found
   # Location: https://login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize?...code_challenge_method=S256...
   # Set-Cookie: cs_login_tx=...; HttpOnly; SameSite=Lax
   ```

Stop it with `Ctrl+C`. If you see `EADDRINUSE`, something else is on port 3000: stop that process or change `PORT`.

## 2. Run the frontend (`apps/web`)

1. Install dependencies (first time, and whenever `apps/web/package.json` changes):

   ```bash
   cd apps/web && npm install && cd ../..
   ```

2. Create its env file from the template:

   ```bash
   cp apps/web/.env.example apps/web/.env.local
   ```

3. Set the one variable the login page needs in `apps/web/.env.local`:

   ```
   VITE_API_BASE_URL=http://localhost:3000
   ```

   This must be the backend's origin (no trailing slash needed; one is stripped). The app throws "Missing VITE_API_BASE_URL" at startup if it is unset. Variables with the `VITE_` prefix are bundled into the browser code, so never put secrets in them.

   The template also lists `VITE_ENTRA_TENANT_ID`, `VITE_ENTRA_SPA_CLIENT_ID` and `VITE_ENTRA_API_CLIENT_ID`. They are not used by the login page and do not fit the backend-for-frontend design, where Entra values live only in the backend. They can be ignored or removed.

4. Start the dev server:

   ```bash
   npm run web
   ```

5. Open <http://localhost:5173>. You should see the "Trulieve Studio" card with the **Continue with Microsoft** button. Vite reloads the page when you edit files. Restart it after changing `.env.local`.

## 3. Run both together

Use two terminals, both at the repository root:

```bash
# Terminal 1
npm run api

# Terminal 2
npm run web
```

Open <http://localhost:5173> and click **Continue with Microsoft**. You should land on the Microsoft sign-in page. The ports must match: the web app runs on `5173` (fixed, Vite fails instead of picking another port) and the API's `WEB_ORIGIN` must be `http://localhost:5173`. If you change the API `PORT`, update `VITE_API_BASE_URL` and `ENTRA_REDIRECT_URI` (and the Entra registration) to match, then restart both.

## Commands

Run these from the repository root.

| Command | What it does |
|---|---|
| `npm run api` | Starts the API in watch mode |
| `npm run api:test` | Runs the API tests (Vitest) once |
| `npm --prefix apps/api run typecheck` | TypeScript check for the API |
| `npm run web` | Starts the frontend dev server |
| `npm run web:test` | Runs the frontend tests (Vitest) once |
| `npm --prefix apps/web run typecheck` | TypeScript check for the frontend |
| `npm --prefix apps/web run build` | Typechecks, then builds a production bundle into `apps/web/dist` |
| `npm --prefix apps/web run preview` | Serves the production build locally |

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| API exits with `Invalid API configuration` | A required variable in `apps/api/.env.local` is missing or malformed. The message lists each one. |
| `tsx: not found` or missing module on `npm run api` | Run `npm install` inside `apps/api` (step 1.1). |
| Login page shows "Microsoft sign-in is temporarily unavailable" | The API could not reach Microsoft discovery or hit an error. Check network access and the API terminal log (`auth.login.failed`). |
| Login page shows "Too many sign-in attempts" | The login rate limit (20 per minute per IP) was hit. Wait a minute. |
| Microsoft page shows `AADSTS50011` | The redirect URI is not registered under the **Web** platform, or does not exactly match `ENTRA_REDIRECT_URI` (step 0). |
| Microsoft page shows `AADSTS700016` | `ENTRA_CLIENT_ID` is not an app registration in this tenant. |
| After signing in, the dashboard says "You are not signed in" | The `cs_session` cookie was not sent or the session is gone. Check that Redis is running and that `WEB_ORIGIN` / `VITE_API_BASE_URL` use the same `localhost` host you browse on (cookies are per host). |
| Dashboard bounces back to the login page after a while | Expected when the session expired (`SESSION_TTL_HOURS`) or Entra rejected the refresh token (`reauth_required`). Sign in again. |
| Dashboard shows "We couldn't load your clients" | `GET /api/monday/clients` returned `503`, usually a temporary Entra or network failure during token refresh. Check the API log for `monday.clients_failed`. |
| After signing in you land on `/?error=token_exchange_failed` | Check the API terminal for `auth.callback.failed` and its `detail`. Usually a wrong or expired `ENTRA_CLIENT_SECRET` (use the secret **value**, not the secret ID), or a redirect URI mismatch. |
| API exits with `ECONNREFUSED` for Redis | Start Redis (`redis-server`) or fix `REDIS_URL`. |
| Blank page, console error "Missing VITE_API_BASE_URL" | `apps/web/.env.local` is missing or the variable is empty. Set it and restart `npm run web`. |
| `Port 5173 is already in use` | Stop the other Vite process. The port is fixed on purpose. |
| `npm run web` says `vite: not found` | Run `npm install` inside `apps/web` (step 2.1). |
| Browser CORS error when calling `/api/*` | `WEB_ORIGIN` in `apps/api/.env.local` does not exactly match the web origin. |

## Security notes

- `.env.local` files are git-ignored. Never commit real values; only `.env.example` templates go in git.
- The frontend never handles Microsoft tokens or client secrets. The backend owns the OIDC flow.
- Access and refresh tokens are encrypted (AES-256-GCM, bound to the session id) before they go into Redis, and are never logged.
- `state`, `nonce` and the PKCE verifier stay on the server, keyed by a random id held in an HttpOnly cookie. They are never logged or put in the browser.
- Login transactions live in Redis with a 10 minute expiry and are deleted atomically on first use (`GETDEL`).
