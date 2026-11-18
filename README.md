# Entra Sample: React + NestJS sign-in with Microsoft Entra ID

A small working sample in one Turborepo:

| Folder | What it is | Port |
|---|---|---|
| `apps/web` | React 19 + Vite SPA. Signs users in with MSAL (redirect flow), shows user details, keeps the access token fresh. | 5173 |
| `apps/api` | NestJS 12 API. Verifies the Entra access token on every request (passport-jwt + jwks-rsa). Never shows a login page, never stores passwords. | 3000 |
| `packages/shared` | TypeScript types used by both apps (`MeResponse`, ...). | - |

## How it works

```mermaid
sequenceDiagram
    participant U as Browser (React + MSAL)
    participant E as Microsoft Entra ID
    participant A as NestJS API
    U->>E: Sign in (redirect, auth code + PKCE)
    E->>U: Back to /redirect.html with a code
    U->>E: MSAL swaps code for ID, access and refresh tokens
    U->>A: GET /api/me  Authorization: Bearer <access token>
    A->>A: Check signature (Microsoft keys), iss, aud, exp, scp
    A->>U: 200 user details (or 401 / 403)
    Note over U: ~5 min before the access token expires
    U->>E: Refresh token -> new access token + new refresh token (rotation)
```

### Endpoints

| Route | Access | Result |
|---|---|---|
| `GET /api/health` | Public (`@Public()`) | `{ "ok": true }` |
| `GET /api/me` | Valid token with scope `access_as_user` | The user, built only from the verified token |
| `GET /api/admin` | Valid token + app role `Admin` (`@Roles("Admin")`) | `{ "message": ... }`, or **403** |

Every route is protected by default (global `EntraAuthGuard`), unless it has `@Public()`.

### Token lifetimes and rotation

| Token | Lifetime | Who handles it |
|---|---|---|
| Access token | ~60-90 min | Sent to the API. Renewed automatically 5 min before expiry (`useTokenRefresh`). If the API still answers 401, `useApi` forces a new token and retries **once**. |
| Refresh token | 24 h max for SPAs (fixed, not sliding) | Kept inside MSAL's cache. Each renewal returns a **new** refresh token (rotation); MSAL replaces the old one. |
| After 24 h | - | Silent renewal fails with `InteractionRequiredAuthError`, and the app redirects to Microsoft once (usually no password prompt if the Microsoft session is alive). |

The backend never refreshes tokens. It only verifies them. A SPA is a "public client" and gets its own tokens from Entra.

## Prerequisites

- Node.js **24.9+** (`node -v`). Jest needs 24.9+ to load the ESM-only NestJS 12 packages.
- pnpm through corepack: `corepack enable` (run once; uses the version pinned in `package.json`).
- Access to the Azure portal for the workforce tenant, with rights to create App registrations.

## 1. Azure portal setup

Create **two** app registrations (details: `../04-build-brief-turborepo-react-nextjs.md`, Step 2).

**A. "EntraSample API"** (single tenant, no redirect URI)

1. Copy the **Application (client) ID** -> `API client ID`.
2. *Expose an API*: set Application ID URI `api://<API client ID>`, add scope `access_as_user` (Admins and users, Enabled).
3. *Manifest*: set `"requestedAccessTokenVersion": 2` (newer portals: `api.requestedAccessTokenVersion`). Without it you get 401 `invalid issuer`.
4. *App roles*: create role `Admin` (Users/Groups, value `Admin`).
5. *Enterprise applications > EntraSample API > Users and groups*: assign yourself to `Admin`. Keep a second user without it to test 403.

**B. "EntraSample Web"** (single tenant)

1. *Authentication* > platform **Single-page application** with these redirect URIs (exact, no trailing slash):
   - `http://localhost:5173/redirect.html` (sign-in; MSAL v5 redirect bridge page)
   - `http://localhost:5173` (where you land after sign-out)
2. Implicit grant checkboxes: **off**.
3. *API permissions* > Add > My APIs > EntraSample API > Delegated > `access_as_user` > **Grant admin consent**.
4. Copy the **Application (client) ID** -> `SPA client ID`, and the **Directory (tenant) ID** from Entra ID > Overview.

> Note: the brief says the redirect URI is `http://localhost:5173`. MSAL Browser v5 needs a dedicated bridge page instead, so register `/redirect.html` as shown above.

## 2. Environment files

```bash
cp apps/api/.env.example apps/api/.env.local
cp apps/web/.env.example apps/web/.env.local
```

`apps/api/.env.local`

```bash
ENTRA_TENANT_ID=<tenant id>
ENTRA_API_CLIENT_ID=<API client id>
WEB_ORIGIN=http://localhost:5173
PORT=3000
```

`apps/web/.env.local`

```bash
VITE_ENTRA_TENANT_ID=<tenant id>
VITE_ENTRA_SPA_CLIENT_ID=<SPA client id>
VITE_ENTRA_API_CLIENT_ID=<API client id>
VITE_API_BASE_URL=http://localhost:3000
```

`.env.local` files are git-ignored. Never commit them. The API refuses to start and lists what is wrong if a value is missing or malformed.

## 3. Run

```bash
pnpm install
pnpm dev        # starts web (5173) and api (3000) together
```

Open http://localhost:5173.

Other scripts (all run through Turborepo): `pnpm build`, `pnpm typecheck`, `pnpm test`.

On a corporate proxy (e.g. Zscaler), if the API logs `signing key not found` or a TLS error, start it with `NODE_EXTRA_CA_CERTS=/path/to/corp-ca.pem pnpm dev`.

## 4. Check it works

API first (no browser needed):

```bash
curl -i http://localhost:3000/api/health                                   # 200
curl -i http://localhost:3000/api/me                                       # 401 missing bearer token
curl -i -H "Authorization: Bearer abc" http://localhost:3000/api/me        # 401 malformed token
curl -i -X OPTIONS -H "Origin: http://localhost:5173" \
  -H "Access-Control-Request-Method: GET" \
  -H "Access-Control-Request-Headers: authorization" \
  http://localhost:3000/api/me                                             # 204 + Access-Control-Allow-Origin
```

In the browser:

- [ ] A fresh tab shows only **Sign in**.
- [ ] Sign in goes to Microsoft and back; the header shows your name; Home shows your ID token details.
- [ ] **My profile (API)** shows `oid`, `name`, `roles` and the token expiry, as verified by the API.
- [ ] **Admin** works for the Admin user and shows "You do not have access" for the second user.
- [ ] Home > **Renew token now** increases "New tokens from Entra" and moves "Expires at" forward (rotation).
- [ ] Dev tools > Network > `/api/me` > copy the Bearer token into https://jwt.ms: `aud` = API client ID, `ver` = `2.0`, `scp` contains `access_as_user`.
- [ ] **Sign out** returns to the signed-out page; sessionStorage has no `msal.` keys.
- [ ] Double-clicking **Sign in** does not throw `interaction_in_progress`.

Automated tests (`pnpm test`) cover the API: missing/garbage/expired/forged tokens -> 401, wrong audience/issuer/scope -> 401, missing role -> 403, CORS preflight, env validation.

## Common errors

| What you see | Fix |
|---|---|
| `AADSTS50011` redirect URI mismatch | Register `http://localhost:5173/redirect.html` under **Single-page application** (not "Web"). |
| 401 `invalid issuer` | Set `requestedAccessTokenVersion` to `2` in the API registration manifest. |
| 401 `invalid audience` | `VITE_ENTRA_API_CLIENT_ID` and `ENTRA_API_CLIENT_ID` must both be the API registration's client ID. |
| 401 `missing scope access_as_user` | Grant admin consent for `access_as_user` on the SPA registration. |
| Browser shows a CORS error | `WEB_ORIGIN` must be exactly `http://localhost:5173` (no trailing slash). |
| Admin page always 403 | Assign the user to the `Admin` role on the API's Enterprise application, then sign out and in again (roles are in the token). |

## Project layout

```text
apps/
  web/
    redirect.html            MSAL v5 redirect bridge (registered redirect URI)
    src/main.tsx             create + initialize MSAL, MsalProvider
    src/App.tsx              header, Sign in / Sign out, routes
    src/auth/authConfig.ts   msalConfig, scopes, refresh timing
    src/auth/tokens.ts       acquireTokenSilent + interactive fallback
    src/auth/useApi.ts       call the API, 401 -> refresh + retry once, 403 -> no retry
    src/auth/useTokenRefresh.ts  proactive renewal timer + token status
    src/pages/               Home, Me, Admin
  api/
    src/main.ts              bootstrap
    src/configure-app.ts     /api prefix, CORS, no-store
    src/config/env.validation.ts  validate .env.local at startup
    src/auth/entra-jwt.strategy.ts  token checks (passport-jwt)
    src/auth/signing-key.provider.ts  Microsoft signing keys (jwks-rsa)
    src/auth/entra-auth.guard.ts  global 401 guard
    src/auth/roles.guard.ts  global 403 guard
    src/auth/decorators.ts   @Public(), @Roles(), @CurrentUser()
    src/*.controller.ts      health, me, admin
    test/auth.e2e-spec.ts    end-to-end auth tests
packages/shared/src/index.d.ts  shared types
```

Track B (SAML) from the brief is not implemented yet.
