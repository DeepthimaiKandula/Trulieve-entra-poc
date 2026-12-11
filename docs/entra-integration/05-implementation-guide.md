# Part 03 – Implementation Guide

**Chapter 5. End-to-end implementation walkthrough**
**Chapter 7. Token lifecycle and session management**

*Audience: backend and frontend developers; architects reviewing accuracy. Every step follows the same eight-part pattern so a developer, a tester, or a project manager can read any step independently.*

[← Part 02](02-creative-studio-integration.md) · [Index](README.md) · [Next: Part 04 →](04-authorization-and-security.md)

---

# 5. End-to-end implementation walkthrough

## 5.0 Orientation

### Fourteen steps at a glance

| Step | Area | Owner | Status |
|---|---|---|---|
| 1 | [Tenant setup](#step-1--tenant-setup) | Entra admin | `TO VERIFY` |
| 2 | [App registration](#step-2--app-registration) | Entra admin | `TO VERIFY` |
| 3 | [Authentication configuration](#step-3--authentication-configuration) | Entra admin + Backend | `IMPLEMENTED` (code) / `TO VERIFY` (portal) |
| 4 | [Credentials](#step-4--credentials) | Entra admin + DevOps | `IMPLEMENTED` (secret); certificate `PROPOSED` |
| 5 | [OIDC integration](#step-5--oidc-integration) | Backend | `IMPLEMENTED` |
| 6 | [PKCE](#step-6--pkce) | Backend | `IMPLEMENTED` |
| 7 | [Token exchange](#step-7--token-exchange) | Backend | `IMPLEMENTED` (fix F-01 logging) |
| 8 | [Session management](#step-8--session-management) | Backend | `IMPLEMENTED` |
| 9 | [Token renewal](#step-9--token-renewal) | Backend | `IMPLEMENTED` |
| 10 | [Logout](#step-10--logout) | Backend + Frontend | `PARTIAL` (local only) |
| 11 | [Authorization](#step-11--authorization) | Backend | `NOT IMPLEMENTED` |
| 12 | [API protection](#step-12--api-protection) | Backend | `PARTIAL` |
| 13 | [Frontend integration](#step-13--frontend-integration) | Frontend | `IMPLEMENTED` (authN) / `NOT IMPLEMENTED` (permissions) |
| 14 | [Environment setup](#step-14--environment-setup) | DevOps | `PARTIAL` (local only) |

### Repository layout (authentication-relevant)

```
entra-sample/
├── apps/
│   ├── api/                              Express 5 + TypeScript (the BFF)
│   │   └── src/
│   │       ├── server.ts                 Composition root: Redis, config, app
│   │       ├── app.ts                    Helmet, request ID, CORS, router wiring
│   │       ├── config/env.ts             Fail-fast config validation, ENTRA_SCOPE
│   │       ├── modules/auth/             oidc.ts, auth.service.ts, auth.routes.ts,
│   │       │                             token.service.ts, accessTokenExpiry.ts,
│   │       │                             transactionStore.ts, redisTransactionStore.ts,
│   │       │                             callbackLog.ts
│   │       ├── modules/session/          sessionStore.ts, sessionCookie.ts, tokenCipher.ts,
│   │       │                             requireSession.ts, session.routes.ts
│   │       ├── modules/monday/           demo protected route
│   │       └── shared/cookies.ts         readCookie
│   └── web/                              React 19 + Vite
│       └── src/
│           ├── pages/                    LoginPage.tsx, DashboardPage.tsx
│           ├── features/auth/            useMicrosoftLogin, useSession, session, authErrors
│           └── lib/config.ts             VITE_API_BASE_URL
└── docs/entra-integration/               this document
```

A file-by-file map with line numbers is in [Appendix C.2](07-appendices.md#c2-code-map).

### Runtime dependencies

| Component | Version in `package.json` | Why |
|---|---|---|
| Node.js | 24+ | Uses `process.loadEnvFile`. |
| Express | ^5.3 | Async handler errors propagate to the router. |
| `openid-client` | ^6.9 (resolves to 6.9.0) | OIDC discovery, PKCE, code and refresh grants, ID token claim validation. |
| `helmet` | ^8.3 | Security response headers. |
| `express-rate-limit` | ^8.7 | Throttle `/auth/login`. |
| `redis` | ^6.3 | Transactions and sessions. Needs Redis **6.2+** for `GETDEL`. |

### The eight-part pattern

Every step answers: **1.** What are we implementing? **2.** Why? **3.** How does it work? **4.** How is it configured in Entra? **5.** How is it implemented in our code? **6.** What are the inputs and outputs? **7.** What can go wrong? **8.** How do we test it?

---

## Step 1 — Tenant setup

`TO VERIFY` · Owner: Entra administrator

**1. What are we implementing?** The directory that authenticates employees. For development, a test tenant. For production, Trulieve's existing corporate tenant.

**2. Why?** Everything else (registrations, role assignments, policies, sign-in logs) lives inside a tenant. The tenant ID is part of the authority URL, so a wrong tenant means every login fails.

**3. How does it work?** See [3.1](01-entra-fundamentals.md#31-what-is-a-microsoft-entra-tenant) and [3.2](01-entra-fundamentals.md#32-tenant-creation). A tenant is created once; the team only needs its **Tenant ID**.

**4. Entra configuration.**
- Identify or create the tenant. Never use a personal or trial tenant for production (D-13).
- Record **Entra ID › Overview › Tenant ID**.
- Ensure two break-glass Global Administrators exist and that a small named group holds *Application Administrator* or *Cloud Application Administrator*.

**5. In our code.**
- `ENTRA_TENANT_ID` must match `GUID`; otherwise startup fails with *"ENTRA_TENANT_ID must be the tenant GUID (never 'common')"* (`config/env.ts`, `readConfig`).
- `createOidcConfigProvider` builds `https://login.microsoftonline.com/{tenantId}/v2.0` (`modules/auth/oidc.ts`).

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Tenant ID (GUID) | Authority URL, discovery document, expected issuer |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| API exits: `ENTRA_TENANT_ID must be the tenant GUID` | Value empty, `common`, or a domain name | Use the GUID from Overview. |
| `AADSTS90002` (tenant not found) | Typo in tenant ID | Re-copy from the portal. |
| `AADSTS700016` (application not found in directory) | Registration is in a *different* tenant than `ENTRA_TENANT_ID` | Register in, or point to, the right tenant. |

**8. How to test.**
```bash
curl -s https://login.microsoftonline.com/<TENANT_ID>/v2.0/.well-known/openid-configuration | head -c 400
```
Expect JSON whose `issuer` contains your tenant ID. Start the API with `ENTRA_TENANT_ID=common` and expect the startup error.

---

## Step 2 — App registration

`TO VERIFY` · Owner: Entra administrator

**1. What are we implementing?** Creative Studio's identity in the tenant: a **Web**, single-tenant app registration, one per environment.

**2. Why?** Entra will not issue tokens for an application it does not know. The registration supplies the `client_id`, the allowed redirect URIs, the credentials and the role definitions.

**3. How does it work?** See [3.3](01-entra-fundamentals.md#33-what-is-an-app-registration) and [3.4](01-entra-fundamentals.md#34-app-registration-versus-enterprise-application).

**4. Entra configuration.** The full procedure and as-built table are in [3.5](01-entra-fundamentals.md#35-creating-the-creative-studio-app-registration). In short: *App registrations › New registration › single tenant › Web › redirect URI*.

**5. In our code.** `ENTRA_CLIENT_ID` (GUID-validated) is the `client_id` sent in the authorize request and used as the expected ID-token `aud`.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Registration settings | Client ID, tenant ID, a place to hold credentials and roles |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `AADSTS700016` | Wrong `ENTRA_CLIENT_ID` or wrong tenant | Copy **Application (client) ID** from the registration's Overview. |
| `ENTRA_CLIENT_ID must be the app registration's Application (client) ID GUID` at startup | Empty or malformed | Fix `.env.local`. |
| Dev and prod share one registration | A leaked dev secret works against prod | One registration per environment (D-13). |

**8. How to test.** `curl -i http://localhost:3000/auth/login` returns `302`. The `Location` header contains `client_id=<your id>`. Covered by *"redirects (302) to Entra with PKCE S256, state, nonce and the exact redirect URI"* in `auth.routes.test.ts`.

---

## Step 3 — Authentication configuration

`IMPLEMENTED` (code) · `TO VERIFY` (portal) · Owner: Entra administrator + Backend

**1. What are we implementing?** The trust relationship between Entra and our callback: **redirect URI**, platform type, account types, implicit grant off, and (proposed) the post-logout URI.

**2. Why?** The redirect URI is the only place Entra will deliver the authorization code. If it does not match exactly, Entra refuses (`AADSTS50011`). The platform type decides whether Entra treats the client as confidential (secret allowed) or public (secret rejected).

**3. How does it work?** Concept in [2.2](01-entra-fundamentals.md#22-what-is-oauth-20) and [2.5](01-entra-fundamentals.md#25-authentication-flows-supported-by-entra-id). The `redirect_uri` sent at `/authorize` and again at `/token` must both equal a registered value.

**4. Entra configuration** (*Authentication* blade of the app registration).

| Setting | Value |
|---|---|
| Platform | **Web** (not SPA, not Mobile and desktop) |
| Redirect URI | Exactly `ENTRA_REDIRECT_URI`, for example `http://localhost:3000/auth/callback` |
| Front-channel logout URL | Not used today |
| Implicit grant and hybrid flows | **Both unchecked** |
| Allow public client flows | **No** |
| Supported account types | Single tenant |

> **Screenshots S-09 and S-10 (not yet captured).**

**5. In our code.**
- `ENTRA_REDIRECT_URI` defaults to `http://localhost:${PORT}/auth/callback`; in production it must be `https://` (`readConfig`, `config/env.ts`).
- The callback URL is rebuilt from the configured URI plus the raw query string, so the host header is never trusted (`AuthService.completeLogin`, lines 123–125).
- The post-login destination is a constant: `POST_LOGIN_PATH = "/dashboard"` (`auth.routes.ts`, line 11). There is no `returnTo` parameter, so there is no open-redirect surface.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| `ENTRA_REDIRECT_URI`, `WEB_ORIGIN` | A callback Entra accepts; a fixed post-login redirect |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `AADSTS50011` reply URL mismatch | URI not registered under **Web**, differs in case, trailing slash, scheme or host | Make the registered value identical to `ENTRA_REDIRECT_URI`. |
| `AADSTS700025` client is public | Redirect URI registered under *SPA* or *Mobile and desktop*, or *Allow public client flows = Yes*, while the server sends a secret | Move the URI to **Web**; set public client flows to **No**. |
| Works on `:3000`, then breaks on another port | For `localhost` Entra ignores the port when matching; two localhost URIs differing only by port are ambiguous | Register one localhost URI per registration. |
| Prod rejects `http://` | `readConfig` enforces https in production | Use an `https://` redirect URI. |

**8. How to test.** Run the login flow in a browser. Success is arrival on the Microsoft sign-in page with no `AADSTS50011`. Verify in the portal that no `spa` platform exists.

---

## Step 4 — Credentials

`IMPLEMENTED` (client secret) · `PROPOSED` (certificate for production) · Owner: Entra administrator + DevOps

**1. What are we implementing?** The proof that the server calling Entra's `/token` endpoint really is Creative Studio.

**2. Why?** A confidential client must authenticate. Without it anyone who obtained an authorization code could redeem it.

**3. How does it work?** The backend sends the credential in the token request. Options Entra supports: **client secret** (a shared string), **certificate** (asymmetric; the app signs an assertion), and **federated credential** (workload identity, no stored secret). Microsoft recommends certificates for production and states client secrets "should not be used in production environments."

**4. Entra configuration.** *Certificates & secrets*. Secrets: lifetime ≤ 24 months, Microsoft recommends < 12. Copy the **Value**, not the *Secret ID*; the value is shown once.

**5. In our code.**
- `ENTRA_CLIENT_SECRET` is required at startup and never leaves the backend (`config/env.ts`).
- `client.discovery(issuer, clientId, undefined, client.ClientSecretPost(secret))` sends it as `client_secret` in the POST body (`oidc.ts`, lines 14–18).
- `.env.local` is git-ignored; only `.env.example` is tracked (verified with `git ls-files`).
- Production move: swap `ClientSecretPost(...)` for a private-key-JWT method in `oidc.ts`. The rest of the code is unaffected.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Secret value (environment variable or secret store) | Authenticated token and refresh requests |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `/?error=token_exchange_failed`; log detail `…invalid_client:AADSTS7000215` | Wrong value (often the secret *ID*) | Create a new secret; use the **Value**. |
| `…AADSTS7000222` | Secret expired | Rotate (below). Put expiry on a calendar and in monitoring. |
| `…AADSTS7000218` | No secret in the request | `ENTRA_CLIENT_SECRET` empty. |
| Refresh calls return 503 while sign-in also fails | Expired secret also breaks refresh (`invalid_client` is not a re-login error, so sessions are kept) | Rotate the secret; sessions resume. |

**Secret rotation procedure.**
1. Add a **second** secret in the portal (both valid).
2. Update the secret store; redeploy or restart the backend.
3. Confirm sign-in and a protected call succeed.
4. Delete the old secret.

**8. How to test.** Set a wrong secret, sign in, and expect `/?error=token_exchange_failed` and a log line `auth.callback.failed` with an `invalid_client` detail. Automated: *"returns token_exchange_failed when Microsoft rejects the code, without leaking details."*

---

## Step 5 — OIDC integration

`IMPLEMENTED` · Owner: Backend

**1. What are we implementing?** Discovery, the authorization request, and the callback.

**2. Why?** Discovery avoids hard-coding endpoints. The authorization request starts the sign-in. The callback finishes it.

**3. How does it work?** See [4.4](02-creative-studio-integration.md#44-end-to-end-login-sequence).

**4. Entra configuration.** None beyond Steps 2–4. Discovery is public.

**5. In our code.**

Discovery, lazily and cached; a failed discovery is not cached (`modules/auth/oidc.ts`, lines 10–25):
```ts
const issuer = new URL(`https://login.microsoftonline.com/${config.tenantId}/v2.0`);
cached ??= client
  .discovery(issuer, config.clientId, undefined, client.ClientSecretPost(config.clientSecret))
  .catch((error) => { cached = undefined; throw error; });
```

The authorization request, built by the library from discovered metadata (`auth.service.ts`, lines 99–108):
```ts
client.buildAuthorizationUrl(oidcConfig, {
  redirect_uri, scope: "openid profile offline_access",
  response_type: "code", response_mode: "query",
  state, nonce, code_challenge, code_challenge_method: "S256",
});
```

Routes (`auth.routes.ts`): `GET /login` (line 54, rate-limited 20 per minute per IP, lines 34–42) and `GET /callback` (line 76).

> **Design decision D-05 – `openid-client` rather than MSAL Node.** Microsoft's documentation recommends using a Microsoft-built, supported library rather than crafting protocol calls by hand. `openid-client` is a certified generic OIDC library, so we are not hand-crafting requests, but it is not Microsoft-supported. Trade-off:
>
> | | `openid-client` (**current**) | MSAL Node `ConfidentialClientApplication` |
> |---|---|---|
> | Vendor neutral | Yes | Microsoft-specific |
> | Token cache | **None.** We own it (Redis session + `TokenService`). | Built in; pluggable distributed cache |
> | Refresh | We implement it | `acquireTokenSilent` |
> | Entra-specific features (claims challenges, Continuous Access Evaluation) | We would have to add them | Handled |
> | Surface area we maintain | Larger | Smaller |
>
> Status: accepted for the POC. **Architects should confirm before production.**

**6. Inputs and outputs.**

| Endpoint | In | Out |
|---|---|---|
| `GET /auth/login` | Nothing | `302` to Entra; cookie `cs_login_tx` |
| `GET /auth/callback` | `?code&state` (or `?error`) and the cookie | `302` to `{WEB_ORIGIN}/dashboard` or `/?error=<code>`; cookie `cs_session` on success |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `/?error=login_unavailable` | Discovery unreachable (proxy, DNS), Redis down | API log `auth.login.failed`; check outbound access to `login.microsoftonline.com` and Redis. |
| `/?error=too_many_attempts` | More than 20 logins per minute from one IP | Wait. Behind a load balancer all users may share an IP (F-10). |
| `/?error=login_expired` | The `cs_login_tx` cookie did not return (blocked, different browser, or > 10 minutes) | Start again. Check the cookie `path=/auth` and SameSite. |

**8. How to test.** `curl -i http://localhost:3000/auth/login` → `302`, `Location: https://login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize?...code_challenge_method=S256...`, `Set-Cookie: cs_login_tx=...; HttpOnly; SameSite=Lax; Path=/auth`. Automated tests in `auth.routes.test.ts` under *GET /auth/login*.

---

## Step 6 — PKCE

`IMPLEMENTED` · Owner: Backend

**1. What are we implementing?** A per-login secret (`code_verifier`) and its SHA-256 fingerprint (`code_challenge`).

**2. Why?** So a stolen authorization code cannot be redeemed by anyone who lacks the verifier. See [4.3](02-creative-studio-integration.md#43-why-authorization-code-flow-with-pkce).

**3. How does it work?** The challenge goes to Entra in the URL. The verifier stays in Redis and is sent only in the server-to-server token request.

**4. Entra configuration.** None. Entra accepts `plain` and `S256`; we use only `S256`.

**5. In our code** (`auth.service.ts`, lines 88–91 and 110):
```ts
const state = client.randomState();
const nonce = client.randomNonce();
const codeVerifier = client.randomPKCECodeVerifier();
const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
const transactionId = await this.transactions.create({ state, nonce, codeVerifier });
```
`RedisTransactionStore.create` writes `cs:login-tx:<id>` with `EX 600`; `consume` uses `GETDEL` so the record is read once and deleted atomically (`redisTransactionStore.ts`, lines 26–44).

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Nothing (randomness) | `state`, `nonce`, `code_challenge` in the URL; `{state, nonce, codeVerifier}` in Redis; `transactionId` in a cookie |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `invalid_grant` at the token endpoint | Verifier missing or different: transaction expired or consumed, or callback replayed | Restart sign-in. Do not reuse the callback URL. |
| Fresh transaction missing | Redis flushed or evicted between login and callback | Check Redis persistence and eviction policy (7.3). |
| **Verifier appears in logs** | `redisTransactionStore.ts` line 39 logs the raw transaction (**F-01**) | Remove the `console.log("raw", raw)`. |

**8. How to test.** Automated: *"stores a transaction with an expiry and returns it exactly once"* and *"generates fresh state, nonce and challenge on every request."* Manual: `redis-cli --scan --pattern 'cs:login-tx:*'` then `TTL <key>` immediately after a login start (should be about 600).

---

## Step 7 — Token exchange

`IMPLEMENTED` (fix F-01 logging before sharing) · Owner: Backend

**1. What are we implementing?** Converting the authorization code into tokens and validating the ID token.

**2. Why?** The code proves nothing by itself. The ID token proves the identity; the access and refresh tokens allow later calls.

**3. How does it work?** `completeLogin` runs three checks in order, then extracts identity.

| Check | Where | On failure |
|---|---|---|
| A login transaction exists for this browser (single use) | `transactions.consume` | `login_expired` |
| Entra did not return `error=` | callback query | `access_denied` or `provider_error` |
| Returned `state` equals the stored `state` (constant time) | `safeEqual` | `state_mismatch` |
| Code exchange succeeds with verifier and secret | `authorizationCodeGrant` | `token_exchange_failed` |
| ID token: `iss`, `aud`, `exp/nbf`, `nonce` | same call | `token_exchange_failed` |
| ID token has a `sub`; response has an `access_token` | explicit checks | `token_exchange_failed` |

**4. Entra configuration.** The registration must be single-tenant Web with a valid secret. With *Assignment required* = Yes, only assigned users reach this point.

**5. In our code** (`auth.service.ts`, lines 121–222):
```ts
tokens = await client.authorizationCodeGrant(oidcConfig, callbackUrl, {
  pkceCodeVerifier: transaction.codeVerifier,
  expectedState:   transaction.state,
  expectedNonce:   transaction.nonce,
  idTokenExpected: true,
});
const claims = tokens.claims();
```
What leaves the function: `identity { subject, name, username, objectId, tenantId }`, `refreshToken`, `accessToken`, and `accessTokenExpiresAt`. **The ID token is dropped**, and `roles` is **not read**.

Access-token expiry is taken from the ID token's `exp` (`accessTokenExpiry.ts`). That value is one hour, which Microsoft documents as never later than the access token's own 60–90 minutes, so refreshing by it can be a little early but never late. A non-production override, `DEV_ACCESS_TOKEN_TTL_SECONDS`, shortens the lifetime to test refresh.

> **F-01 (critical).** `auth.service.ts` currently logs, at lines 93–97 and 111–113, the `state`, `nonce`, `code_challenge`, transaction ID and the full authorization URL; at lines 162–172 the **access token, ID token and refresh token**; and at lines 189 and 195–201 the full claims. `redisTransactionStore.ts` line 39 logs the **PKCE verifier** record. These contradict the project's own rule ("Never log … tokens, codes, PKCE verifier") and the README. Remove them before any shared environment, and extend the existing *"never logs tokens"* test (currently only on the Monday route) to the auth routes.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Callback URL (`code`, `state`), `cs_login_tx` cookie | `CompletedLogin` object or `CallbackError(code)` |

**7. What can go wrong.**

| Log `detail` / symptom | Cause | Fix |
|---|---|---|
| `ResponseBodyError:invalid_grant:AADSTS54005` | Code already redeemed (page refreshed, callback replayed) | Start sign-in again. |
| `…invalid_grant` with `AADSTS70008` | Code expired (a code lives about a minute) | Retry; check for slow redirects. |
| `…invalid_client:AADSTS7000215` / `…7000222` | Wrong or expired secret | Step 4. |
| `AADSTS50011` | Redirect URI mismatch at token exchange | `redirect_uri` must be identical to the authorize request. |
| `ClientError` (nonce, issuer, audience, timestamp) | ID token failed validation. The library wraps these as `ClientError`; its `code` (for example `OAUTH_JWT_CLAIM_COMPARISON`) says which check failed, but **only the class name is logged today** | Wrong tenant or client ID; stale transaction; clock skew. Consider also logging `error.code`. |
| `/?error=state_mismatch` | Callback `state` differs from stored | Cookie belongs to a different login attempt, or tampering. |

**8. How to test.** Automated (in `auth.routes.test.ts`): state mismatch rejected without calling Microsoft; wrong nonce rejected; Microsoft rejection mapped to a safe code without leaking details; ID-token `exp` stored as access-token expiry; single-use transaction. Manual: sign in and confirm the dashboard shows your name.

---

## Step 8 — Session management

`IMPLEMENTED` · Owner: Backend

**1. What are we implementing?** An application session: server-side state plus a random ID in an `HttpOnly` cookie.

**2. Why?** After Entra proves who the user is, we need our own, revocable, short-lived session instead of re-running OIDC on every click. See D-06.

**3. How does it work?**
1. `newSessionId()` returns 32 CSPRNG bytes, base64url-encoded: **43 characters, 256 bits** (`sessionStore.ts`, line 73).
2. `RedisSessionStore.create` stores the record under `cs:session:<id>` with `EX = SESSION_TTL_HOURS × 3600` (lines 88–106). Tokens are encrypted with **AES-256-GCM**, with the session ID as additional authenticated data (AAD), so a ciphertext copied to another session fails to decrypt (`tokenCipher.ts`).
3. The callback destroys any session the browser already held, so a session ID is **never reused across logins** (session fixation defense).
4. `setSessionCookie` issues `cs_session` (`HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`, `Max-Age` equal to the session lifetime).

Detailed behavior (expiry, Redis outage, token expiry inside a live session) is in [7.3](#73-redis-session-management).

**4. Entra configuration.** None.

**5. In our code.**
```ts
// callback (auth.routes.ts 112–121): rotate, then create
const previousSessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
if (previousSessionId) await sessions.destroy(previousSessionId);
sessionId = await sessions.create({ user: identity, refreshToken, accessToken, accessTokenExpiresAt });
```

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Validated identity and tokens | Redis record; `Set-Cookie: cs_session` |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `/?error=session_failed` | Redis write failed | Check Redis; logs show `auth.callback.failed` with the error name. |
| Signed in, then `GET /api/session` says unauthenticated | Browser did not send `cs_session`: web and API are cross-site, `Secure` over `http`, or missing `credentials: "include"` | Same-site hosting; HTTPS in non-local environments. |
| Users logged out unexpectedly | Redis restarted without persistence, or the eviction policy removed keys | 7.3. |

**8. How to test.** Automated: `sessionStore.test.ts` (random IDs, TTL, encrypted tokens, tamper handling, no resurrection after destroy) and *"issues a new session id on every login and ends a previous session"*. Manual: after login, `redis-cli --scan --pattern 'cs:session:*'` and `TTL <key>` (about 28 800). **Do not `GET` a real session value in a shared environment**; it contains personal data.

---

## Step 9 — Token renewal

`IMPLEMENTED` · Owner: Backend

**1. What are we implementing?** Getting a fresh access token with the refresh token, without bothering the user.

**2. Why?** Access tokens expire in about an hour; the session lasts 8 hours. Refreshing also re-checks with Entra that the account is still valid (see [8.2](04-authorization-and-security.md#82-what-happens-when-an-employee-leaves-or-is-disabled)).

**3. How does it work?** On demand. `TokenService.getValidAccessToken(sessionId)` returns the stored token if more than 60 seconds remain; otherwise it redeems the refresh token, stores the new access token, replaces the refresh token with the rotated one, and **does not extend the session**. Details and the full strategy are in [7.2](#72-refreshing-access-tokens).

**4. Entra configuration.** Request the `offline_access` scope (done in `ENTRA_SCOPE`). Nothing else.

**5. In our code** (`token.service.ts`, lines 73–142):
```ts
if (msLeft > EXPIRY_SKEW_MS) return { accessToken, refreshed: false }; // 60 s skew
...
response = await client.refreshTokenGrant(oidcConfig, refreshToken, { scope: this.scope });
...
await this.sessions.updateTokens(sessionId, { accessToken, accessTokenExpiresAt,
                                              refreshToken: response.refresh_token });
```

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Session ID | `{ accessToken, refreshed }`, or `ReauthRequiredError` → `401 reauth_required` |

**7. What can go wrong.** See the classification table in 7.2.

**8. How to test.** Automated: `monday.routes.test.ts` covers valid token (no call to Entra), expired token refresh, 60-second margin, rotation kept or not, parallel requests making one call, `invalid_grant` ending the session, no refresh token, and a 503 on an Entra outage. Manual: set `DEV_ACCESS_TOKEN_TTL_SECONDS=60`, sign in, call `GET /api/monday/clients` repeatedly for a few minutes, and watch `token.access_valid` then `token.refreshed` in the log.

---

## Step 10 — Logout

`PARTIAL` · Owner: Backend + Frontend

**1. What are we implementing?** Ending the user's access: the **application** session and, ideally, the **Microsoft** sign-in session.

**2. Why?** On a shared device, destroying only our session leaves the employee signed in to Microsoft. Anyone who clicks "Continue with Microsoft" is signed back in **silently**.

**3. How does it work.** Two independent sessions exist: ours (Redis) and Entra's (cookies on `login.microsoftonline.com`). Full analysis and options are in [7.4](#74-logout).

**4. Entra configuration.** Not needed today. For Entra sign-out (D-12, proposed), register a **post-logout redirect URI**; Microsoft requires it to match a registered redirect URI.

**5. In our code** (`auth.routes.ts`, lines 151–175):
```ts
router.post("/logout", async (req, res) => {
  if (req.headers.origin !== webOrigin) { res.status(403).json({ error: "forbidden" }); return; }
  const sessionId = readCookie(req.headers.cookie, SESSION_COOKIE);
  clearSessionCookie(res, isProduction);          // cleared even if the delete below fails
  try { if (sessionId) await sessions.destroy(sessionId); res.status(204).end(); }
  catch { res.status(503).json({ error: "logout_unavailable" }); }
});
```
The frontend (`features/auth/session.ts`, `logout()`) sends `POST` with `credentials: "include"`, then navigates to `/`. There is **no redirect to Entra**.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| `POST /auth/logout` from the frontend origin, with the cookie | `204` (session gone, cookie cleared); `403` wrong Origin; `503` Redis failure |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `403 forbidden` | Request `Origin` header is not exactly `WEB_ORIGIN` | Align `WEB_ORIGIN` with the real web origin (no trailing slash). |
| User "signs out" and is instantly signed back in | Entra session still active; no Entra sign-out | Implement D-12 (7.4). |
| `503 logout_unavailable` | Redis outage | Cookie is cleared anyway; the orphaned session expires by TTL. |

**8. How to test.** Automated: *"rejects requests that do not come from the frontend origin (CSRF guard) and keeps the session"*, *"is safe to call without a session"*, *"answers CORS preflight for the frontend origin only"*, and the end-to-end login-then-logout test. Manual: sign out, then `curl -b "cs_session=<old>" http://localhost:3000/api/session` returns `{ "authenticated": false }`.

---

## Step 11 — Authorization

`NOT IMPLEMENTED` · Owner: Backend (design needs Architect and business input)

**1. What are we implementing?** Deciding what an authenticated user may do: role (Admin or Marketer), and for Marketers the allowed states and brands.

**2. Why?** Authentication only proves identity. Business rules ("Marketer sees only Florida") must be enforced by the backend on every protected request.

**3. How does it work?** Read the `roles` claim from the validated ID token at login, deny users with no recognized role, store roles in the session, look up state/brand permissions per request, and enforce with middleware that returns `403`. Full design: [Chapter 6](04-authorization-and-security.md#6-authorization-and-role-based-access-control-rbac).

**4. Entra configuration.** Define app roles; set *Assignment required* = Yes; assign users to named roles. See [6.2](04-authorization-and-security.md#62-creating-app-roles-in-entra-id) and [6.3](04-authorization-and-security.md#63-user-to-role-assignment).

**5. In our code.** Nothing yet. Today `AuthenticatedIdentity` has no `roles` field and `completeLogin` never reads `claims.roles`.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| ID token `roles`; permission data (state, brand) | Allow, `401`, or `403` per request |

**7. What can go wrong.** A user assigned *Default Access* gets **no** `roles` claim; an unassigned user is blocked at Entra only if *Assignment required* is Yes; role changes in Entra do not reach an existing session until it ends.

**8. How to test.** An authorization test matrix (6.5) once implemented.

---

## Step 12 — API protection

`PARTIAL` (authentication yes, authorization no) · Owner: Backend

**1. What are we implementing?** The controls every protected route inherits.

**2. Why?** So a new endpoint is safe by default, not by each developer's memory.

**3. How does it work?** Controls today:

| Control | Detail | Where |
|---|---|---|
| Session requirement | `requireSession` rejects a missing, malformed, unknown or expired session with `401 reauth_required` and clears the stale cookie. Redis errors give `503 session_unavailable`. | `requireSession.ts` |
| Security headers | `helmet()` defaults; `x-powered-by` disabled. | `app.ts`, lines 23–24 |
| CORS | Only `WEB_ORIGIN`, with credentials, for `/api` and `/auth/logout`. Methods `GET, POST, OPTIONS`; header `Content-Type`. | `app.ts`, lines 33–45 |
| Rate limiting | `/auth/login` only: 20 requests per minute per IP. | `auth.routes.ts`, lines 34–42 |
| No caching | `Cache-Control: no-store` on auth and session responses. | route handlers |
| Request IDs | `req.id` (UUID) in every structured log line. | `app.ts`, lines 26–29 |
| Safe errors | Browser gets short codes, never provider text or stack traces. | route handlers |
| Fail closed | No in-memory fallback in the running server; unavailable Redis yields 503. | `server.ts` |

**4. Entra configuration.** None.

**5. In our code.** The pattern for a new protected route:
```ts
router.get("/campaigns",
  requireSession(sessions, isProduction),   // authentication  (exists)
  // requireRole("Admin", "Marketer"),      // authorization   (PROPOSED, Chapter 6)
  // requireScope(...),                     // state/brand     (PROPOSED, Chapter 6)
  handler);
```

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Request with `cs_session` | `401`, `403` (once authorization exists), `503`, or the handler's response |

**7. What can go wrong.**

| Gap | Impact | Finding |
|---|---|---|
| CSRF protection exists only on logout | Future `POST`/`PUT`/`PATCH`/`DELETE` routes are exposed to cross-site requests from same-site origins | F-08 |
| `trust proxy` not set | Behind a load balancer, rate limiting keys on the proxy IP | F-10 |
| `requireSession` checks only that the session *exists* | A disabled employee keeps access until the session ends (up to 8 h), unless the route also calls `TokenService` | F-03 |

**8. How to test.** Automated: 401 without cookie, 401 with unknown session (cookie cleared), 503 when Redis is down (`auth.routes.test.ts`, `monday.routes.test.ts`).

---

## Step 13 — Frontend integration

`IMPLEMENTED` (authentication UI) · `NOT IMPLEMENTED` (permission-aware UI) · Owner: Frontend

**1. What are we implementing?** The login page, session awareness, error display, protected-call handling and sign-out in React.

**2. Why?** The employee needs a way in, clear feedback, and a UI that matches their access, while the browser never handles tokens.

**3. How does it work?**

| Concern | Behavior | Code |
|---|---|---|
| Start login | A **top-level navigation** to `{API}/auth/login`. Rapid double-clicks are ignored; a back-button (bfcache) restore re-enables the button. | `useMicrosoftLogin.ts` |
| Show errors | Reads `?error=<code>`, maps known codes to safe sentences, and uses a generic message for unknown codes. | `authErrors.ts`, `LoginPage.tsx` |
| Know who is signed in | `useSession` calls `GET /api/session` once. States: `loading`, `authenticated`, `unauthenticated`, `error`. | `useSession.ts`, `session.ts` |
| Call protected APIs | `fetch(..., { credentials: "include" })`. A `401` means *sign in again*; **no retry**. | `mondayApi.ts`, `DashboardPage.tsx` |
| Sign out | `POST /auth/logout` with credentials, then navigate to `/`. | `session.ts`, `DashboardPage.tsx` |

`session_failed` has no entry in `authErrors.ts`, so it shows the generic message.

**4. Entra configuration.** None. React needs no Entra client ID, tenant ID or secret. `VITE_API_BASE_URL` is the only required public variable.

**5. In our code (pattern to follow for permission-aware UI, `PROPOSED`).**
```ts
// GET /api/session should also return roles and an effective-permissions summary:
// { authenticated: true, user: { name, username, roles: ["Marketer"],
//   permissions: { states: ["FL"], brands: ["..."] } } }
// React uses it only to SHOW or HIDE UI. The backend still enforces every action.
```
Also add: a route guard for authenticated pages, a `403` handler that shows "You do not have access" without redirecting to login, and no logging of session fields.

**6. Inputs and outputs.**

| In | Out |
|---|---|
| `/api/session`, `/api/*` responses | Rendered UI; redirect to `/` on `401` |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| Blank page: "Missing VITE_API_BASE_URL" | `apps/web/.env.local` missing | Set `VITE_API_BASE_URL`; restart Vite. |
| CORS error on `/api/*` | `WEB_ORIGIN` ≠ the actual origin | Match exactly. |
| Always "not signed in" after a successful login | Cookie not sent: cross-site hosting or missing `credentials: "include"` | Same-site hosting; check network tab. |
| Stale `VITE_ENTRA_*` variables | Leftover from the MSAL design (F-12) | Delete them. |

**8. How to test.** Automated: `LoginPage.test.tsx` (button, navigation, safe error messages, double-click guard) and `DashboardPage.test.tsx` (session fetch with credentials, clients with credentials, 401 sends to login, sign-out POST, repeated-click guard). Manual: sign in, open the dashboard, sign out.

**S-22 – the login page** (`/`). The only action is *Continue with Microsoft*, which navigates the browser to the backend's `/auth/login`.

![S-22 Creative Studio login page with the Continue with Microsoft button](screenshots/S-22-login-page.png)

**S-23 – the error state** (`/?error=login_expired`). The backend sends only a short code; the page maps it to a safe message.

![S-23 Login page showing the message "Your sign-in attempt expired. Please start again."](screenshots/S-23-login-error-state.png)

> **Screenshot S-24 (not yet captured):** the signed-in dashboard. It needs a real sign-in against a tenant with a test account (see the [manifest](screenshots/README.md)).

---

## Step 14 — Environment setup

`PARTIAL` (local only) · Owner: DevOps + Backend

**1. What are we implementing?** A repeatable way to run Creative Studio in Local, QA, Staging and Production with the right registration and secrets per environment.

**2. Why?** Mixing environments is the fastest way to leak a credential or lock employees out.

**3. How does it work?** Configuration is environment variables validated at startup. See [Chapter 9](05-deployment-and-operations.md#9-environment-configuration-and-deployment) and [Appendix B](07-appendices.md#appendix-b--configuration-reference).

**4. Entra configuration.** One registration per environment (D-13).

**5. In our code.** `loadEnvFile()` reads `apps/api/.env.local` if present (real environment variables win), then `readConfig()` validates everything and throws **one error listing every problem** (`config/env.ts`).

**6. Inputs and outputs.**

| In | Out |
|---|---|
| Environment variables | A validated `AppConfig`, or a startup failure |

**7. What can go wrong.**

| Symptom | Cause | Fix |
|---|---|---|
| `Invalid API configuration:` list at startup | Missing or malformed variable | Fix each listed item. |
| `ENTRA_REDIRECT_URI must use https in production` | `NODE_ENV=production` with an `http://` URI | Use HTTPS. |
| `ECONNREFUSED` for Redis | Redis not running or wrong `REDIS_URL` | Start Redis; fix the URL. |
| Production uses dev credentials | No guard exists | Add the environment checks in Chapter 9. |

**8. How to test.** From the repo root: `npm run api:test`, `npm run web:test`, `npm --prefix apps/api run typecheck`, `npm --prefix apps/web run typecheck`. Then run both apps, sign in, and confirm `GET /api/health` returns `{"ok":true}`.

---

# 7. Token lifecycle and session management

*What happens after a successful login.*

## 7.1 Token lifecycle

For a session that starts at time **T0**:

| When | Event | Entra call? |
|---|---|---|
| T0 | **Authorization code exchange.** Tokens issued. ID token validated and dropped. Access token stored with expiry = ID token `exp` (about T0 + 1 h). Refresh token stored. Session expires at T0 + 8 h. | Yes (`/token`) |
| T0 → about T0 + 59 min | Protected calls reuse the stored access token (`token.access_valid`). | No |
| About T0 + 59 min | Access token has 60 s or less left: **refresh**. New access token; expiry recomputed; refresh token **replaced** by the rotated one if Entra sent one. **Session deadline unchanged.** | Yes (`/token`, `refresh_token`) |
| Each later hour | Same, if a protected call occurs. Up to about 8 refreshes in a full session. | Yes |
| T0 + 8 h | Redis expires `cs:session:<id>`. Next request: `401 reauth_required`. | No |
| Any time | `invalid_grant`, `interaction_required`, `consent_required` or `login_required` on refresh: session destroyed, `401`. | Yes (rejected) |

> **Reauthentication.** When the session ends, the employee goes through the login flow again. If the Entra session cookie is still valid this is usually **silent** (no password typed). Conditional Access sign-in frequency or a changed policy can force an interactive prompt.

**Important:** refresh is **lazy**. There is no timer or background job. A session that makes no protected call never refreshes; the 8-hour deadline still applies.

## 7.2 Refreshing access tokens

### The strategy

| Aspect | Current behavior |
|---|---|
| Trigger | On demand, inside `TokenService.getValidAccessToken` when a route needs a token. |
| Threshold | Refresh when **60 seconds or less** remain (`EXPIRY_SKEW_MS`), so a token cannot expire mid-request. |
| Expiry source | ID token `exp`; fallback `expires_in`; if neither exists the token is treated as already expired. |
| Rotation | If Entra returns a new refresh token it **replaces** the old one; if not, the old one is kept. |
| Session lifetime | **Not extended.** `updateTokens` rewrites the record with the *remaining* TTL (`sessionStore.ts`, lines 148–150) and uses `SET … XX` so a logged-out session is never resurrected. |
| Concurrency | One in-flight refresh per session ID, shared by parallel requests (`inFlight` map). **Single instance only.** |
| Scope on refresh | Same as sign-in: `openid profile offline_access`. |

### How does the authentication library handle the token cache?

**It does not.** `openid-client` is stateless: it performs the HTTP grant and validates claims, then hands the result back. There is **no token cache** in the library. Our cache is the Redis session record, and **`TokenService` is the cache logic**: expiry check, 60-second skew, refresh, rotation, and single-flight. (MSAL Node, by contrast, would own a token cache and `acquireTokenSilent`; see D-05.) This is a conscious trade-off: we own more code, and we own its correctness, especially across several API instances.

### How errors are classified

| Entra response | Meaning | Action | Browser sees |
|---|---|---|---|
| Success | New tokens | Store, continue | `200` |
| `invalid_grant` (for example `AADSTS50173` revoked, `AADSTS50057` account disabled, `AADSTS700082` inactivity, `AADSTS70008` expired) | Refresh token is unusable | **Destroy session** | `401 reauth_required` |
| `interaction_required`, `consent_required`, `login_required` | User action needed (MFA, Conditional Access, consent) | Destroy session | `401 reauth_required` |
| Network error, `temporarily_unavailable`, `invalid_client` (expired secret), or any other error | Transient or configuration | **Keep session**; do not log the user out | `503 service_unavailable` |

### Concurrency and rotation

Microsoft: refresh tokens "aren't revoked when used to acquire new access tokens"; the client should discard the old one. This makes a race between two instances **low risk** (both old and new tokens work for a time; last write wins) but it is not eliminated: the per-session `inFlight` guard lives in one process (F-09). With several API instances, a distributed lock (for example `SET key NX PX`) or accepting duplicate refreshes is a design choice to make before scaling out.

### What is the access token *for*? (F-06, Q-11)

The stored access token is a Microsoft Graph UserInfo token; nothing in Creative Studio sends it anywhere. So today refresh serves two purposes: (1) proving the mechanism works; (2) acting as a **session-liveness check** with Entra. Purpose (2) only works on routes that call `TokenService`. Decide deliberately whether to (a) keep refresh as a liveness check and call it in the session guard, (b) request a real Creative Studio or downstream scope, or (c) stop requesting `offline_access` and stop storing tokens, reducing what a Redis compromise exposes.

> **Do not re-read `roles` from the refresh response.** Microsoft documents the `id_token` returned by a refresh as unsigned and states it should not be relied on for authorization or security boundaries. Use it for `exp` only (as the code does). See 6.2 for role refresh options.

## 7.3 Redis session management

### Design versus implementation

| Configuration | Design to document | **Verified against the code** |
|---|---|---|
| Session storage | Redis | **Yes.** `RedisSessionStore`, key `cs:session:<id>` |
| Session lifetime | 8 hours | **Yes.** `SESSION_TTL_HOURS` default 8, valid range greater than 0 and at most 720; **absolute** |
| Access token lifetime | About 1 hour | **Yes.** Entra issues 60–90 min; we refresh at the ID-token `exp` (1 h) minus 60 s |
| Refresh token | Stored and managed server-side | **Yes.** Encrypted (AES-256-GCM, AAD = session ID). The **access token is also stored** (the repo README says otherwise) |
| Browser session | Secure session cookie | **Yes.** `cs_session`: `HttpOnly`, `Secure` in production, `SameSite=Lax`. It is a **persistent** cookie (`Max-Age` = session lifetime), so closing the browser does **not** end the session |
| Session expiration | Server-side | **Yes.** Redis `EX`; also re-checked in `updateTokens` |
| Idle timeout | Not stated | **None.** Absolute only (Q-12) |

### How a session is created

1. Callback succeeds (Steps 1–3 of `completeLogin`).
2. Any previous session in the browser's cookie is destroyed.
3. A new **session ID** is generated: 32 random bytes → 43 base64url characters.
4. The record is written once with `SET key value EX 28800`.
5. `Set-Cookie: cs_session=<id>` is sent, then `302` to React.

### What Redis stores (sanitized illustration)

```json
{
  "user": {
    "subject": "<sub>",
    "name": "Jordan Rivera",
    "username": "jordan.rivera@example.com",
    "objectId": "aaaaaaaa-0000-1111-2222-bbbbbbbbbbbb",
    "tenantId": "<tenant-id>"
  },
  "createdAt": 1764860000000,
  "encryptedRefreshToken": "v1.<iv>.<tag>.<ciphertext>",
  "encryptedAccessToken":  "v1.<iv>.<tag>.<ciphertext>",
  "accessTokenExpiresAt": 1764863600000
}
```

### What happens when…

| Situation | Behavior |
|---|---|
| **The session expires** (8 h) | Redis removes the key. The next request has a cookie but no record: `requireSession` clears the cookie and answers `401 reauth_required`; `GET /api/session` answers `{ authenticated: false }`. The user signs in again. |
| **The access token expires but the session is still valid** | Nothing visible: the next call to a route that uses `TokenService` refreshes it. Routes that only use `requireSession` never notice. |
| **The refresh token is rejected** | Session destroyed; `401`; user signs in again. |
| **Redis is unavailable** | **Fail closed**, never open: see below. |
| **Redis restarts without persistence** | All sessions and in-flight logins vanish. Users sign in again; with an active Entra session this is silent. |
| **The encryption key changes** | `getTokens` cannot decrypt, returns "no tokens"; routes using `TokenService` answer `401` and the user signs in again. The key has a `v1` version prefix but only one key is supported; rotation is a forced global re-login. |

### When Redis is unavailable

| Operation | Result |
|---|---|
| `GET /auth/login` | `302 /?error=login_unavailable` |
| `GET /auth/callback` (transaction lookup fails) | `/?error=token_exchange_failed` (generic; the label is misleading) |
| `GET /auth/callback` (session write fails) | `/?error=session_failed` |
| `GET /api/session` | `503 { error: "session_unavailable" }` |
| Protected route | `503 { error: "session_unavailable" }` |
| `POST /auth/logout` | Cookie cleared; `503 { error: "logout_unavailable" }`; the record expires by TTL |

> **Verify (`TO VERIFY`).** `node-redis` queues commands while it reconnects unless `disableOfflineQueue` is set. With no command timeout, requests could **hang** during an outage instead of failing fast with 503. Stop Redis in a test environment and confirm behavior; consider `disableOfflineQueue: true` and a request timeout.

### Redis operational requirements

| Requirement | Reason |
|---|---|
| Redis **6.2+** | `GETDEL` for single-use transactions. |
| Authentication and **TLS** in every shared environment | The session record contains personal data in clear text; tokens are encrypted. |
| Network isolation (private subnet) | Only the API should reach it. |
| Eviction policy that **never evicts sessions silently** (prefer `noeviction`, or size memory for sessions) | Eviction would log users out and break in-flight logins. |
| Persistence is optional | Losing sessions costs a re-login, which is usually acceptable. Decide with Q-12. |
| Monitor memory, connection errors, `redis.error` log events | See Chapter 10. |

## 7.4 Logout

### Two sessions, two sign-outs

```mermaid
flowchart LR
    subgraph APP["Application session (ours)"]
        S1["cs_session cookie"]
        S2["cs:session:<id> in Redis"]
    end
    subgraph IDP["Microsoft session (Entra's)"]
        E1["Entra SSO cookies on login.microsoftonline.com"]
    end
    LO["Employee clicks Sign out"] --> APP
    LO -.->|"NOT done today"| IDP
```

| | Application logout | Microsoft Entra logout |
|---|---|---|
| What it ends | Creative Studio's session | The employee's Microsoft sign-in session (for all apps in that browser) |
| Mechanism | `POST /auth/logout`: delete the Redis record; clear the cookie | Redirect the browser to Entra's `end_session_endpoint` |
| Status | `IMPLEMENTED` | `NOT IMPLEMENTED` |
| Effect if skipped | – | Clicking **Continue with Microsoft** signs the same person back in silently |

### Options

| Option | Behavior | When it fits |
|---|---|---|
| **A. Local only** (current) | Our session ends; Microsoft session remains. | Single-user corporate devices where SSO convenience wins. |
| **B. Local + Entra sign-out** (**D-12, proposed**) | Our session ends, then the browser is sent to Entra's logout, then back to Creative Studio. | Shared or kiosk devices; stricter security posture. |
| **C. B plus front-channel logout** | Also lets other Microsoft-signed-in apps and Creative Studio sign each other out. | Only if an enterprise single-sign-out requirement exists. |

### Proposed design for Option B

> `PROPOSED`. Not in the repository. `openid-client` already provides `buildEndSessionUrl`.

```mermaid
sequenceDiagram
    autonumber
    actor U as Employee
    participant R as React
    participant X as Express
    participant D as Redis
    participant E as Entra ID

    U->>R: Click "Sign out"
    R->>X: POST /auth/logout (cookie, Origin check)
    X->>D: DEL cs:session:<sid>
    X-->>R: 200 { redirectTo: Entra end_session URL } + clear cs_session
    R->>E: window.location.assign(redirectTo)
    Note over E: Ends the Entra session, may show an account picker
    E-->>U: 302 to post_logout_redirect_uri (BFF /auth/signed-out)
    U->>X: GET /auth/signed-out
    X-->>U: 302 to {WEB_ORIGIN}/ (login page)
```

- Entra endpoint (from discovery): `https://login.microsoftonline.com/{tenant}/oauth2/v2.0/logout?post_logout_redirect_uri=...`.
- `post_logout_redirect_uri` "must match one of the redirect URIs registered for your application", so register `/auth/signed-out` on the API host as a Web redirect URI.
- If the user is signed in to several Microsoft accounts, Entra may show an account picker. A `logout_hint` can avoid it; it requires the `login_hint` optional claim.
- Entra ends **this tenant's session for the browser**; the employee may be signed out of other Microsoft apps too. Confirm that is acceptable (Q-10).

### Cookie clearing

`clearSessionCookie` must use the **same** `path`, `secure` and `sameSite` as when the cookie was set, otherwise the browser keeps it (`sessionCookie.ts`). Both logout and the stale-session paths do this.

[← Part 02](02-creative-studio-integration.md) · [Index](README.md) · [Next: Part 04 →](04-authorization-and-security.md)
