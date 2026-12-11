# Part 07 – Appendices

**A. Glossary · B. Configuration reference · C. API and code reference · D. Implementation status and findings register · E. Microsoft and standards references**

*Audience: everyone. These are lookup pages; read the main parts first. Line numbers refer to the working tree on 4 December 2026 and drift as code changes. **Function and type names are the stable anchor.***

[← Part 06](06-roadmap-and-future-enhancements.md) · [Index](README.md)

---

## Appendix A – Glossary

| Term | Meaning |
|---|---|
| **AADSTS** | Prefix of Microsoft Entra error codes (for example `AADSTS50105`). A diagnostic code, not a secret. See [10.2](05-deployment-and-operations.md#102-common-entra-id-errors). |
| **AAD (additional authenticated data)** | Extra, non-secret text bound to an AES-GCM ciphertext. We use the **session ID**, so a token copied from one session record cannot be decrypted under another. *(Not to be confused with Azure AD, the former name of Entra ID.)* |
| **Absolute lifetime** | A session ends at a fixed time after creation, no matter how active the user is. Ours is 8 hours. |
| **Access token** | A short-lived credential that lets a client call a resource. Lifetime 60–90 minutes by default. Ours is stored encrypted server-side and is a Microsoft Graph token because we request no API scope. |
| **App registration** | The application's identity and configuration in Entra (client ID, redirect URIs, credentials, roles). Global to the home tenant. |
| **App role** | A named role defined by the application (for us `Admin`, `Marketer`) and assigned to users or groups; emitted in the `roles` claim. |
| **Application (client) ID** | The GUID that identifies the app registration. An identifier, not a secret. |
| **Assignment required?** | Enterprise application property. When *Yes*, only assigned users and groups can sign in; others receive `AADSTS50105`. |
| **Authentication (AuthN)** | Proving who someone is. |
| **Authority** | The base URL of the identity provider for a tenant: `https://login.microsoftonline.com/<tenant-GUID>/v2.0`. |
| **Authorization (AuthZ)** | Deciding what an authenticated person may do. |
| **Authorization code** | A one-time code returned to the redirect URI after sign-in. Valid about one minute, single use, exchanged for tokens by the backend. |
| **Authorization Code Flow** | The OAuth 2.0 flow in which the browser carries only a short-lived code and the server exchanges it for tokens. |
| **BFF (Backend-for-Frontend)** | A server component that signs users in and keeps tokens, so the browser holds none. Our Express API. |
| **Claim** | A statement about the user inside a token (`sub`, `name`, `oid`, `tid`, `roles`). |
| **Client secret** | A password that proves the *application* (not the user) to Entra. Backend only. |
| **Conditional Access** | Entra policy engine (require MFA, block risky sign-ins, require compliant devices). Applied at sign-in and token refresh. |
| **Confidential client** | An application that can keep a secret (a server). Our Express API. Contrast **public client** (browser or mobile app). |
| **CORS** | Browser rule that decides which origins may read responses from an API. We allow exactly one origin, with credentials. |
| **CSRF** | An attack in which another site makes the victim's browser send a cookie-authenticated request. |
| **Directory (tenant) ID** | The GUID of the Entra tenant. An identifier, not a secret. |
| **Discovery document** | `/.well-known/openid-configuration`: the endpoints and keys of an identity provider. Fetched by `openid-client`. |
| **Enterprise application** | The tenant-local instance (service principal) of an app registration. Where users are assigned and sign-in policy applies. |
| **GETDEL** | Redis command that reads and deletes a key atomically. Makes a login transaction single-use. Needs Redis 6.2+. |
| **Guest user** | An external person invited into the tenant (B2B). A single-tenant app is open to guests unless *Assignment required?* is *Yes*. |
| **HttpOnly** | Cookie attribute that hides the cookie from page JavaScript. |
| **ID token** | A signed token that tells the app who signed in. For the client, not for calling APIs. Valid one hour. Dropped after validation in our code. |
| **Issuer (`iss`)** | Who issued the token: `https://login.microsoftonline.com/<tenant>/v2.0`. Validated. |
| **JWKS** | The public keys used to verify token signatures, published at the `jwks_uri` in discovery. |
| **JWT / JWS** | JSON Web Token / JSON Web Signature: the format of ID tokens, signed. |
| **Kill-switch** | An application-side flag (such as `is_active`) that blocks a user immediately, independent of Entra. |
| **MFA** | Multi-factor authentication. Enforced by Entra, never by our code. |
| **Nonce** | Random value in the sign-in request, echoed in the ID token, to stop token replay. |
| **`oid`** | The user's object ID in the tenant. Stable and unique within the tenant. Used with `tid` as our user key. |
| **`offline_access`** | Scope that makes Entra return a refresh token. |
| **OIDC** | OpenID Connect: an identity layer on OAuth 2.0 that adds the ID token. |
| **OBO (On-Behalf-Of)** | Flow in which a web API calls another API as the signed-in user. Not used. |
| **Opaque session** | A session identified by a random ID with data held server-side, as opposed to a self-contained signed token. |
| **PKCE** | Proof Key for Code Exchange. The app proves it started the flow with a one-time verifier (S256 hash sent first). |
| **RBAC** | Role-based access control. |
| **Redirect URI** | The exact URL Entra sends the browser back to. Must match a registered value; case-sensitive. |
| **Refresh token** | A long-lived credential used to obtain new access tokens. Valid up to 90 days of inactivity unless revoked. For a web app, redeeming it also needs the client secret. |
| **SameSite** | Cookie attribute limiting cross-site sending. `Lax` allows top-level navigations (needed for the Entra redirect). |
| **SCIM** | System for Cross-domain Identity Management: a standard API used to provision users automatically. Future, see [11.7.5](06-roadmap-and-future-enhancements.md#1175-automated-provisioning-and-deprovisioning-scim). |
| **Scope** | A permission an app requests (`openid`, `profile`, `offline_access`). |
| **Service principal** | The tenant-local identity of an application. Shown as an *enterprise application*. |
| **Session fixation** | Attack in which the attacker plants a known session ID. Prevented by issuing a new ID at every login. |
| **Single-flight** | Letting parallel callers share one in-progress operation. Used so parallel requests trigger one token refresh. |
| **Single tenant** | An app registration usable only by accounts of its home tenant (plus its guests). |
| **Skew** | A safety margin. We refresh when 60 seconds or less remain on the access token. |
| **SPA** | Single-page application running entirely in the browser. **Not** our configuration. |
| **`state`** | Random value echoed by Entra to bind the response to the request; protects against login CSRF. |
| **`sub`** | Subject: an identifier unique to the user *for this application*. |
| **`tid`** | Tenant ID claim. Validated against the expected tenant. |
| **Token endpoint** | Entra endpoint where the backend exchanges a code or refresh token for tokens. |
| **TTL** | Time to live: how long a Redis key survives. |
| **UserInfo** | Microsoft Graph endpoint that returns claims for a token with only OIDC scopes. |
| **XSS** | Cross-site scripting: attacker script running in our page. |

---

## Appendix B – Configuration reference

### B.1 API variables (`apps/api`)

Loaded from the process environment; in development also from `apps/api/.env.local` (git-ignored; real environment variables win). Validated at startup by `readConfig` (`config/env.ts`, L52); **one error lists every problem**. Never printed.

| Variable | Required | Default | Validation (from `readConfig`) | Secret | Notes |
|---|---|---|---|---|---|
| `NODE_ENV` | No | `development` | Exactly `production` switches production behavior | No | Production: `Secure` cookies; https redirect URI required; the two dev-only variables below are ignored |
| `PORT` | No | `3000` | Integer 1–65535 | No | |
| `ENTRA_TENANT_ID` | **Yes** | – | Must be a GUID; "never `common`" | No (identifier) | Builds the authority |
| `ENTRA_CLIENT_ID` | **Yes** | – | Must be a GUID | No (identifier) | Application (client) ID of the **Web** registration |
| `ENTRA_CLIENT_SECRET` | **Yes** | – | Non-empty | **Yes** | Client secret **value**. Used with `client_secret_post` |
| `ENTRA_REDIRECT_URI` | No | `http://localhost:<PORT>/auth/callback` | Absolute URL; must start with `https://` when `NODE_ENV=production` | No | Must equal a registered Web redirect URI **exactly** |
| `WEB_ORIGIN` | No | `http://localhost:5173` | Trailing slashes removed. **Not validated as a URL** | No | The only CORS origin; post-login redirect base; logout `Origin` check. A typo silently breaks CORS and logout |
| `REDIS_URL` | No | `redis://localhost:6379` | Absolute URL | **Yes if it contains a password** | Login transactions and sessions |
| `SESSION_ENCRYPTION_KEY` | **Yes** | – | base64 that decodes to exactly 32 bytes (`openssl rand -base64 32`) | **Yes** | AES-256-GCM key for stored tokens |
| `SESSION_TTL_HOURS` | No | `8` | Number > 0 and ≤ 720 (fractions allowed) | No | Absolute session lifetime |
| `DEV_ACCESS_TOKEN_TTL_SECONDS` | No | unset | Number > 0; **ignored with a warning in production** | No | Caps the access-token lifetime so refresh can be watched in a minute |
| `LOG_AUTH_CALLBACK_FULL` | No | unset | Only the literal `true` enables it; **false in production** | No | Logs unmasked callback values. **Never use in a shared environment** |
| `ENTRA_API_CLIENT_ID` | – | – | **Not read by any code** | – | Legacy value in a local file (F-12). Delete it |

### B.2 Web variables (`apps/web`)

Compiled into the browser bundle. **Public. Never put a secret in a `VITE_*` variable.**

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | **Yes** | API origin, for example `http://localhost:3000`. `lib/config.ts` throws at startup if missing; trailing slashes removed |
| `VITE_ENTRA_TENANT_ID`, `VITE_ENTRA_SPA_CLIENT_ID`, `VITE_ENTRA_API_CLIENT_ID` | – | **Not read by any code** in `apps/web/src`. Leftovers from the MSAL design, still present in `.env.example` and local files (F-12). Delete them |

### B.3 Entra as-built record (fill-in)

> Complete this once per environment, with someone who has portal access, and attach the matching screenshots from the [manifest](screenshots/README.md). **Never write a secret value here.** The Expected column comes from [3.5](01-entra-fundamentals.md#35-creating-the-creative-studio-app-registration).

| # | Item (where to find it) | Expected | Actual (fill in) | Verified by / date |
|---|---|---|---|---|
| 1 | Tenant name and primary domain (*Entra ID › Overview*) | Trulieve tenant for Production; documented tenant for others | | |
| 2 | Directory (tenant) ID | Equals `ENTRA_TENANT_ID` | | |
| 3 | Tenant is production or non-production | Documented (Q-01, Q-02) | | |
| 4 | Registration display name (*App registrations*) | `Creative Studio – <environment>` | | |
| 5 | Application (client) ID | Equals `ENTRA_CLIENT_ID` | | |
| 6 | Supported account types | *This organizational directory only* (single tenant) | | |
| 7 | Platform configurations (*Authentication*) | **Web** only; **no** `spa`, **Mobile and desktop** or other entry | | |
| 8 | Web redirect URIs | Exactly `ENTRA_REDIRECT_URI`; https except `localhost` | | |
| 9 | Front-channel logout URL | Empty today (see D-12) | | |
| 10 | Implicit grant: Access tokens / ID tokens | Both **unchecked** | | |
| 11 | Allow public client flows | **No** | | |
| 12 | Credential type, description, **expiry date** (*Certificates & secrets*) | Secret (local) or certificate (shared environments); expiry recorded; **value not recorded** | | |
| 13 | API permissions and consent status | OIDC sign-in only (Graph `User.Read` by default); admin consent granted if *Assignment required = Yes* | | |
| 14 | *Expose an API* | **Nothing** exposed (no `access_as_user`) | | |
| 15 | App roles (name, value, ID, allowed member types, enabled) | `Admin`, `Marketer` (see [6.2](04-authorization-and-security.md#62-creating-app-roles-in-entra-id)) | | |
| 16 | Owners (registration and enterprise application) | Named people | | |
| 17 | Enterprise application object ID | Recorded | | |
| 18 | *Assignment required?* | **Yes** (D-11) | | |
| 19 | Users and groups assigned, with role | Documented list | | |
| 20 | Conditional Access policies that target the app | Documented (Q-08) | | |
| 21 | Guest users present in the tenant | Documented (Q-14) | | |
| 22 | Manifest: `signInAudience`, `web.implicitGrantSettings`, `isFallbackPublicClient` | `AzureADMyOrg`, both false, false | | |

### B.4 Fixed values in code

Not configurable; changing one means changing code and this document.

| Value | Setting | Where |
|---|---|---|
| Requested scopes | `openid profile offline_access` | `ENTRA_SCOPE`, `config/env.ts` L34 |
| Authority | `https://login.microsoftonline.com/<tenant>/v2.0` | `createOidcConfigProvider`, `oidc.ts` L10 |
| Client authentication | `client_secret_post` | `oidc.ts` |
| Response mode / PKCE | `query` / `S256` | `startLogin`, `auth.service.ts` |
| Post-login destination | `<WEB_ORIGIN>/dashboard` (constant, no `returnTo`) | `POST_LOGIN_PATH`, `auth.routes.ts` L11 |
| Login transaction TTL | 10 minutes | `TRANSACTION_TTL_MS`, `transactionStore.ts` L18 |
| Login cookie `cs_login_tx` | HttpOnly, `Lax`, `Secure` in production, `Path=/auth`, 10 minutes | `auth.routes.ts` L45 |
| Session cookie `cs_session` | HttpOnly, `Lax`, `Secure` in production, `Path=/`, `Max-Age` = session TTL, host-only | `sessionCookie.ts` L9–L17 |
| Session ID | 32 random bytes, base64url, 43 characters, format-checked before any Redis key is built | `newSessionId` L73; `ID_FORMAT` in `sessionStore.ts` |
| Redis keys | `cs:login-tx:<id>`, `cs:session:<id>` | `redisTransactionStore.ts` L14; `sessionStore.ts` |
| Token encryption | AES-256-GCM, 12-byte IV, session ID as AAD, format `v1.<iv>.<tag>.<ciphertext>` | `tokenCipher.ts` |
| Refresh skew | 60 seconds | `EXPIRY_SKEW_MS`, `token.service.ts` L7 |
| Re-authentication errors | `invalid_grant`, `interaction_required`, `consent_required`, `login_required` | `REAUTH_ERRORS`, `token.service.ts` L27 |
| Login rate limit | 20 requests per minute per IP (in-memory) | `loginLimiter`, `auth.routes.ts` L34 |
| CORS | One origin, credentials, `GET, POST, OPTIONS`, header `Content-Type`; applies to `/api` and `/auth/logout` | `app.ts` L33–L45 |
| Callback log value limit | 500 characters; secrets masked | `callbackLog.ts` |
| Ports | API 3000, web 5173 (strict), Redis 6379 | `env.ts`; `vite.config.ts` |

---

## Appendix C – API and code reference

### C.1 HTTP API

`/auth/callback`, `/auth/logout`, `/api/session` and protected routes send `Cache-Control: no-store`; `/auth/login` sets it on the redirect to Entra. Every request gets a random `req.id` that appears in logs (it is **not** returned to the client today, F-18). Helmet's default security headers apply to all responses. Unknown paths return `404 {"error":"not found"}`.

#### `GET /api/health`

| | |
|---|---|
| Auth | None |
| Success | `200 {"ok":true}` |
| Notes | Liveness only. Does not check Redis or Entra (F-13) |

#### `GET /auth/login` (browser navigation, not `fetch`)

| | |
|---|---|
| Auth | None. Rate limited: 20 per minute per IP |
| Success | `302` to the Entra authorization URL (`client_id`, `redirect_uri`, `scope`, `response_type=code`, `response_mode=query`, `state`, `nonce`, `code_challenge`, `code_challenge_method=S256`). `Set-Cookie: cs_login_tx` |
| Failure | `302 <WEB_ORIGIN>/?error=login_unavailable` (discovery or Redis failure) or `…/?error=too_many_attempts` (rate limit) |
| Code | `auth.routes.ts` L54; `AuthService.startLogin` |

#### `GET /auth/callback` (Entra redirects the browser here)

| | |
|---|---|
| Auth | The `cs_login_tx` cookie plus Entra's query string (`code`, `state`, or `error`) |
| Success | `302 <WEB_ORIGIN>/dashboard` with `Set-Cookie: cs_session`; the login cookie is cleared |
| Failure | `302 <WEB_ORIGIN>/?error=<code>` where code is one of `login_expired`, `state_mismatch`, `access_denied`, `provider_error`, `token_exchange_failed`, `session_failed`. The login cookie is cleared in every case |
| Notes | Always a redirect, never a JSON body. Details go to the server log only. Code: `auth.routes.ts` L76; `AuthService.completeLogin` |

#### `GET /api/session`

| | |
|---|---|
| Auth | Session cookie (optional) |
| Success | `200 {"authenticated":false}` or `200 {"authenticated":true,"user":{"name":"…","username":"…"}}`. Never tokens, `oid`, `tid` or the session ID |
| Failure | `503 {"error":"session_unavailable"}` (Redis problem). An unknown or expired session clears the stale cookie and answers `authenticated:false` |
| Code | `session.routes.ts` L20 |

#### `POST /auth/logout` (browser `fetch` with credentials)

| | |
|---|---|
| Auth | Session cookie (optional). **`Origin` must equal `WEB_ORIGIN`** |
| Success | `204` no body; Redis record deleted; `cs_session` cleared. Safe to call without a session |
| Failure | `403 {"error":"forbidden"}` for a wrong or missing `Origin` (session kept); `503 {"error":"logout_unavailable"}` if the delete failed (the cookie is cleared anyway) |
| Notes | Local sign-out only. Entra's session remains (F-16). Code: `auth.routes.ts` L151 |

#### `GET /api/monday/clients` (demo protected route)

| | |
|---|---|
| Auth | `requireSession` |
| Success | `200 {"clients":[{"id","name","taskStatus"}]}` (five dummy rows). Calls `TokenService.getValidAccessToken`, refreshing the token if needed |
| Failure | `401 {"error":"reauth_required"}` (no or unknown session, no refresh token, or Entra rejected the refresh token; the cookie is cleared); `503 {"error":"session_unavailable"}` (session lookup failed); `503 {"error":"service_unavailable"}` (temporary Entra or network problem; the session is **kept**) |
| Code | `monday.routes.ts` L37 |

#### Planned (not implemented)

| Route or behavior | Part |
|---|---|
| `403 {"error":"forbidden"}` for an authenticated but unauthorized caller; `requireRole`, `requireScope` | [6.5](04-authorization-and-security.md#65-frontend-vs-backend-authorization), E-10, E-12 |
| Role and permissions in the `/api/session` response | E-13 |
| Global CSRF guard for write routes | F-08, E-16 |
| Entra sign-out redirect | F-16, E-19 |

### C.2 Code map

#### API (`apps/api/src`)

| File | Responsibility | Key symbols (line) |
|---|---|---|
| `server.ts` | Composition root: load env, validate config, connect Redis, build the app | `main` L9; `createClient` L13; `redis.connect` L24; `listen` L38 |
| `app.ts` | Middleware order and router wiring | `createApp` L21; `helmet` L24; request ID L26; CORS L33; `/api/health` L47; `TokenService` L53; `AuthService` L61; 404 L79 |
| `config/env.ts` | Fail-fast configuration; scope constant | `AppConfig` L1; `ENTRA_SCOPE` L34; `loadEnvFile` L39; `readConfig` L52 |
| `modules/auth/oidc.ts` | Lazy OIDC discovery and client authentication | `createOidcConfigProvider` L10 |
| `modules/auth/auth.service.ts` | Sign-in logic: start (state, nonce, PKCE) and complete (state check, code exchange, ID token validation) | `CallbackError` L24; `AuthenticatedIdentity` L36; `CompletedLogin` L45; `safeEqual` L62; `AuthService` L72; `startLogin` L85; `completeLogin` L121 |
| `modules/auth/auth.routes.ts` | `/auth/login`, `/auth/callback`, `/auth/logout`; login cookie; rate limit | Constants L9–L12; `createAuthRouter` L24; `loginLimiter` L34; `cookieOptions` L45; `/login` L54; `/callback` L76; session rotation L115–L116; `setSessionCookie` L130; `/logout` L151 |
| `modules/auth/token.service.ts` | Valid access token on demand; refresh and rotation; single-flight | `EXPIRY_SKEW_MS` L7; `ReauthRequiredError` L10; `REAUTH_ERRORS` L27; `TokenService` L52; `getValidAccessToken` L73; `resolve` L84; `refresh` L105 |
| `modules/auth/accessTokenExpiry.ts` | When to treat the access token as expired | `resolveAccessTokenExpiry` L11 |
| `modules/auth/transactionStore.ts` | Login transaction interface; in-memory variant | `TRANSACTION_TTL_MS` L18; `newTransactionId` L21; `InMemoryTransactionStore` L29 |
| `modules/auth/redisTransactionStore.ts` | Redis login transactions, single use | `KEY_PREFIX` L14; `RedisTransactionStore` L20; `create` L26; `consume` L35 |
| `modules/auth/callbackLog.ts` | Masked view of callback parameters for logs | `describeCallbackParams` L32 |
| `modules/session/sessionStore.ts` | Redis sessions; encrypted tokens; absolute TTL | `SessionStore` L36; `DEFAULT_SESSION_TTL_MS` L71; `newSessionId` L73; `RedisSessionStore` L81; `create` L88; `load` L108; `get` L120; `getTokens` L125; `updateTokens` L144; `destroy` L168 |
| `modules/session/tokenCipher.ts` | AES-256-GCM with AAD | `createTokenCipher` L19 |
| `modules/session/sessionCookie.ts` | Session cookie set and clear | `SESSION_COOKIE` L3; `sessionCookieOptions` L9; `setSessionCookie` L13; `clearSessionCookie` L21 |
| `modules/session/requireSession.ts` | Route guard: valid session or `401` | `SessionLocals` L7; `requireSession` L15 |
| `modules/session/session.routes.ts` | `GET /api/session` | `createSessionRouter` L17; route L20 |
| `modules/monday/monday.routes.ts` | Demo protected route that exercises refresh | `DUMMY_CLIENTS` L16; `createMondayRouter` L34; route L37 |
| `shared/cookies.ts` | Read one cookie from a header | `readCookie` L2 |
| `types/express.d.ts` | Adds `req.id` | – |
| `test/fakeRedis.ts` | In-memory Redis for tests | – |

#### Web (`apps/web/src`)

| File | Responsibility | Key symbols (line) |
|---|---|---|
| `lib/config.ts` | Public configuration; fails fast without `VITE_API_BASE_URL` | `API_BASE_URL` L15 |
| `App.tsx` | Routes: `/` login, `/dashboard`, everything else back to `/` | `App` L5 |
| `features/auth/useMicrosoftLogin.ts` | Starts login by **navigating** the browser to `/auth/login` | `LOGIN_URL` L4; `useMicrosoftLogin` L10; `window.location.assign` L19 |
| `features/auth/session.ts` | `fetch` wrappers with `credentials: "include"` | `SESSION_URL` L13; `LOGOUT_URL` L14; `logout` L20; `fetchSession` L29 |
| `features/auth/useSession.ts` | Loads the session once | `useSession` L11 |
| `features/auth/authErrors.ts` | Maps `?error=<code>` to safe messages | `getAuthErrorMessage` L18 |
| `features/monday/mondayApi.ts` | Calls the demo route; maps `401` to re-authentication | `MONDAY_CLIENTS_URL` L11; `ReauthRequiredError` L14; `fetchMondayClients` L26 |
| `features/monday/useMondayClients.ts` | Loading, error and data states | `useMondayClients` L12 |
| `pages/LoginPage.tsx` | "Continue with Microsoft" and error message | `LoginPage` L5; reads `?error` L7 |
| `pages/DashboardPage.tsx` | Signed-in shell, sign-out, Monday list | `DashboardPage` L16 |

> **Note.** `session_failed` has no entry in `authErrors.ts`; the page shows the generic message *"We couldn't sign you in. Please try again."*

### C.3 Test map

`npm run api:test` (61 tests) and `npm run web:test` (15 tests) pass on 4 December 2026. External calls to Microsoft are faked; **no test talks to a real Entra tenant**.

| Test file | Tests | What it proves |
|---|---|---|
| `auth/auth.routes.test.ts` | 24 | Login redirect with PKCE S256, `state`, `nonce`, exact redirect URI; login cookie flags; fresh values per request; discovery failure leaks nothing; callback creates a session with an encrypted refresh token and the ID-token expiry; session ID rotation and previous-session destruction; `state` mismatch and no-login-cookie rejection; single use of the transaction; user-declined login mapped to a safe code; wrong-`nonce` ID token rejected; token-exchange failure leaks nothing; callback logging masks `code` and `state`; `/api/session` states and `503`; logout CSRF guard, idempotence and CORS preflight |
| `monday/monday.routes.test.ts` | 12 | `401` without or with unknown session; no Entra call when the token is valid; refresh of an expired token and of one within the 60 s margin; refresh-token rotation and keeping the old one; single refresh for parallel requests; `invalid_grant` ends the session; no refresh token ends the session; temporary Entra failure answers `503` and keeps the session; **"never logs tokens"** (this route only) |
| `session/sessionStore.test.ts` | 14 | Random IDs; TTL; tokens encrypted at rest; malformed IDs never reach Redis; destroy is idempotent; `updateTokens` rotates tokens, keeps the original deadline, never resurrects a destroyed session |
| `session/tokenCipher.test.ts` | 5 | Round trip; random IV; AAD binding; tamper and wrong-key detection; key length |
| `auth/accessTokenExpiry.test.ts` | 4 | ID-token `exp` is used; `expires_in` fallback; expired when nothing is known; dev cap never extends |
| `auth/redisTransactionStore.test.ts` | 2 | Single-use `GETDEL` with expiry; corrupt values |
| `web/pages/LoginPage.test.tsx` | 4 | Button; navigation to `/auth/login`; safe error messages; no double clicks |
| `web/pages/DashboardPage.test.tsx` | 11 | Session and Monday calls use credentials; no Monday call when signed out; loading and error states; `401` returns to login; sign-out by credentialed `POST` |

---

## Appendix D – Implementation status and findings register

### D.1 Status of the fourteen steps

From [5.0](03-implementation-guide.md#50-orientation). Status as of 4 December 2026.

| Step | Area | Status | Open findings and backlog |
|---|---|---|---|
| 1 | Tenant setup | `TO VERIFY` | Q-01, Q-02; E-03, E-24 |
| 2 | App registration | `TO VERIFY` | F-12; E-03, E-24 |
| 3 | Authentication configuration | `IMPLEMENTED` (code) / `TO VERIFY` (portal) | E-03 |
| 4 | Credentials | `IMPLEMENTED` (secret); certificate `PROPOSED` | F-17; E-25 |
| 5 | OIDC integration | `IMPLEMENTED` | F-05, F-18; E-20, E-21 |
| 6 | PKCE | `IMPLEMENTED` | – |
| 7 | Token exchange | `IMPLEMENTED` | **F-01**; E-01 |
| 8 | Session management | `IMPLEMENTED` | F-04, F-07, F-14, F-19; E-18, E-22 |
| 9 | Token renewal | `IMPLEMENTED` | F-06, F-09; E-20 |
| 10 | Logout | `PARTIAL` (local only) | F-16; E-19 |
| 11 | Authorization | `NOT IMPLEMENTED` | F-02, F-03; E-07 to E-15 |
| 12 | API protection | `PARTIAL` | F-02, F-08; E-10, E-12, E-16 |
| 13 | Frontend integration | `IMPLEMENTED` (authN) / `NOT IMPLEMENTED` (permissions) | E-13 |
| 14 | Environment setup | `PARTIAL` (local only) | F-07, F-10, F-13, F-17; E-17, E-18, E-24, E-25 |

### D.2 Findings summary

**Severity scale**

| Severity | Meaning |
|---|---|
| **Critical** | A stated security rule is broken or credentials are exposed. Fix before any shared environment. |
| **High** | Fix before production, or before any business data is served. |
| **Medium** | Fix or consciously accept before production. |
| **Low** | Hygiene, clarity or a decision to record. Track. |

All findings are **Open** as of 4 December 2026. A finding is closed only with evidence (a test, a log excerpt or a portal screenshot), see [11.8](06-roadmap-and-future-enhancements.md#118-keeping-this-roadmap-current).

| ID | Severity | Finding | Backlog |
|---|---|---|---|
| **F-01** | **Critical** | Tokens, codes, PKCE verifier and claims are written to logs | E-01 |
| **F-02** | High | No authorization: any signed-in user passes every guard | E-07 to E-13 |
| **F-03** | High | A disabled or removed employee keeps access for up to 8 hours | E-14, E-15 |
| **F-04** | Low | Persistent session cookie and no idle timeout | E-22 |
| **F-05** | Low | ID-token JWS signature not verified; contradicts a project rule | E-20 |
| **F-06** | Low | Stored access token and refresh cycle have no consumer | E-20 |
| **F-07** | Medium | Redis outage behavior unverified; requests may hang | E-18 |
| **F-08** | Medium | No global CSRF guard for future write routes | E-16 |
| **F-09** | Low | Refresh single-flight is per process | – (scale-out decision) |
| **F-10** | Medium | `trust proxy` not set; rate limit is per instance and in memory | E-17 |
| **F-11** | Low | Project rules and documents describe the earlier design | E-04 |
| **F-12** | Low | Stale configuration variables from the earlier design | E-03, E-04 |
| **F-13** | Low | Health check is liveness only | E-21 |
| **F-14** | Low | Single encryption key; rotation forces global re-login | E-25 |
| **F-15** | Medium | The BFF implementation is not committed | E-02 |
| **F-16** | Medium | Sign-out is local; the Entra session remains | E-19 |
| **F-17** | Medium | Client secret is the only credential type; no secret store defined | E-25 |
| **F-18** | Low | Thin diagnostics: library error codes not logged; request ID not returned | E-21 |
| **F-19** | Medium | Redis holds personal data in clear text; needs isolation, authentication and TLS | E-18 |

### D.3 Finding details

#### F-01 · Critical · Sensitive values in logs

- **Evidence.** `auth.service.ts` L93–L97 (`state`, `nonce`, `code_challenge`), L111–L113 (transaction ID, full authorization URL twice), L162–L172 (**access token, ID token, refresh token** and response fields), L189 (full claims), L195–L201 (identity); `redisTransactionStore.ts` L39 (the stored record, including the **PKCE verifier**); `oidc.ts` L22; `callbackLog.ts` L43 (duplicate of the masked dump). Running `npm run api:test` prints fixture tokens, `state`, `nonce` and URLs to the console, which shows the statements execute. Full table in [8.7](04-authorization-and-security.md#87-logging-and-token-restrictions).
- **Impact.** Violates the project rules ("never log tokens, codes, PKCE verifier") and the README. Access and ID tokens in a shared log are usable bearer artefacts for about an hour and carry personal data. The refresh token alone is of limited use because redeeming it needs the client secret, but treat both as compromised if logs are shared.
- **Recommendation.** Delete the statements, keep the structured JSON events, add a test that fails if token-shaped strings reach `console` in login, callback and refresh (the existing "never logs tokens" test covers only the Monday route). If any shared log store received these lines, purge it and rotate the client secret ([incident response](05-deployment-and-operations.md#103-operations-and-maintenance)).

#### F-02 · High · No authorization

- **Evidence.** `requireSession` (`requireSession.ts` L15) checks only that the Redis record exists. `completeLogin` reads no `roles` claim; `AuthenticatedIdentity` has no role; `/api/session` returns name and username only. Chapter 6 is a *proposed* design.
- **Impact.** Any user who can complete sign-in can call every protected route. Harmless today (the only route returns dummy data), but every future business route would inherit it.
- **Recommendation.** Implement Phase 1 (E-07 to E-13). Until then, do not expose real data.

#### F-03 · High · Offboarding window

- **Evidence.** Analysis and table in [8.2](04-authorization-and-security.md#82-what-happens-when-an-employee-leaves-or-is-disabled). `requireSession` never contacts Entra; only routes calling `TokenService` do.
- **Impact.** A disabled employee can keep using routes that do not exercise refresh for the rest of the session (up to 8 hours).
- **Recommendation.** M1 + M2 now (E-14, E-15), M4 when administration tooling exists. Verify the assumption behind M2 with test T-12 first. The acceptable window is a business decision (Q-09).

#### F-04 · Low · Persistent cookie, no idle timeout

- **Evidence.** `sessionCookie.ts` L13–L17 sets `Max-Age` to the session TTL; the TTL is absolute and never extended.
- **Impact.** On a shared device the session survives a browser restart for up to 8 hours.
- **Recommendation.** Decide Q-12; consider a session cookie and an idle timeout (E-22).

#### F-05 · Low · ID-token signature versus project rule

- **Evidence.** `completeLogin` calls `authorizationCodeGrant` with `idTokenExpected: true`. The library validates `iss`, `aud`, `exp`, `nbf`, `nonce` and `alg`, but not the JWS signature of an ID token received directly from the token endpoint (permitted by OIDC Core §3.1.3.7). `.cursor/rules/auth.mdc` says to validate the signature using the discovered JWKS.
- **Impact.** Policy conflict rather than a known weakness: the token arrives over TLS from the token endpoint in response to our authenticated request.
- **Recommendation.** Either amend the rule to say so, or add explicit signature verification as defense in depth (E-20). See [2.3](01-entra-fundamentals.md#23-what-is-openid-connect-oidc).

#### F-06 · Low · Purpose of stored tokens

- **Evidence.** No code uses the access token; `/api/monday/clients` calls `getValidAccessToken` only to exercise refresh. Without a resource scope the access token is a Graph UserInfo token.
- **Impact.** Stored tokens enlarge what a Redis compromise exposes without delivering a feature.
- **Recommendation.** Decide: keep refresh as a liveness check (E-14), request a real downstream scope (Q-11), or stop requesting `offline_access` and storing tokens (E-20).

#### F-07 · Medium · Redis outage behavior `TO VERIFY`

- **Evidence.** `server.ts` L13 creates the client with default options. `node-redis` queues commands while reconnecting unless `disableOfflineQueue` is set, and no command timeout is configured. The unit test for a down store uses a fake that throws, which does not model this.
- **Impact.** During an outage requests may hang instead of returning `503`.
- **Recommendation.** Stop Redis in a test environment and observe; consider `disableOfflineQueue: true` and a timeout (E-18).

#### F-08 · Medium · No global CSRF guard

- **Evidence.** Only `POST /auth/logout` checks `Origin` (`auth.routes.ts` L153). CORS preflight for `/api` already allows `POST` (`app.ts` L39).
- **Impact.** The first write route added under `/api` is exposed to same-site cross-origin requests unless its author adds a guard by hand.
- **Recommendation.** One middleware for all non-safe methods (E-16) before any write route exists.

#### F-09 · Low · Per-process refresh single-flight

- **Evidence.** `inFlight` map in `TokenService` (`token.service.ts` L58).
- **Impact.** Several API instances can refresh the same session concurrently. Microsoft states old refresh tokens are not revoked when used, so impact is low.
- **Recommendation.** Accept, or use a distributed lock before scaling out.

#### F-10 · Medium · Proxy and rate limit

- **Evidence.** No `trust proxy` in `app.ts`; `loginLimiter` uses the default in-memory store (`auth.routes.ts` L34).
- **Impact.** Behind a load balancer, all users share one counter and the limit can lock everyone out; with several instances the limit is per instance.
- **Recommendation.** Configure `trust proxy` for the platform; use a shared store if needed (E-17).

#### F-11 · Low · Documentation and rule drift

- **Evidence.** Table in the [index](README.md#known-drift-in-other-project-documents).
- **Impact.** New team members follow guidance that no longer matches the code.
- **Recommendation.** Update the root README and the rules (E-04).

#### F-12 · Low · Stale configuration

- **Evidence.** `VITE_ENTRA_*` in `apps/web/.env.example`; `ENTRA_API_CLIENT_ID` in a local API env file; "exposes `access_as_user`" notes. None is read by code.
- **Impact.** Suggests an SPA and an API registration that the design deliberately does not use; risk of leaving an unneeded exposed API scope in Entra.
- **Recommendation.** Delete the variables; confirm in the portal that no stray SPA platform or exposed scope remains ([3.5.4](01-entra-fundamentals.md#354-legacy-settings-to-clean-up-from-the-earlier-msalnestjs-design)).

#### F-13 · Low · Liveness-only health check

- **Evidence.** `app.ts` L47 returns `{ ok: true }` unconditionally.
- **Impact.** A platform cannot tell that Redis is down.
- **Recommendation.** Add a readiness check (E-21).

#### F-14 · Low · Single encryption key

- **Evidence.** One `SESSION_ENCRYPTION_KEY`; the token format has a `v1` marker but no key ID (`tokenCipher.ts`).
- **Impact.** Rotating the key makes every stored token undecryptable and forces a global re-login.
- **Recommendation.** Add a key ID and dual-key decrypt if rotation without disruption is required (E-25).

#### F-15 · Medium · BFF not committed

- **Evidence.** `HEAD` is `b85f7b9` (the earlier MSAL/NestJS design); the BFF exists as staged and unstaged changes.
- **Impact.** The only copy of the implementation described here is a working tree.
- **Recommendation.** Commit it on a branch and open a pull request (E-02).

#### F-16 · Medium · Local sign-out only

- **Evidence.** `POST /auth/logout` deletes the Redis record and clears the cookie (`auth.routes.ts` L151); `end_session_endpoint` is unused.
- **Impact.** The Microsoft session persists, so the next "Sign in" is silent. On a shared device, the next person may be signed in as the previous user without a prompt (when that is the only Microsoft session in the browser).
- **Recommendation.** Decide Q-10; implement D-12 (E-19).

#### F-17 · Medium · Client secret only

- **Evidence.** `ClientSecretPost(config.clientSecret)` in `oidc.ts`; no certificate path; no secret store defined (Q-07). Microsoft states client secrets "should not be used in production environments".
- **Impact.** Weaker credential posture for shared environments; manual rotation.
- **Recommendation.** Certificate or federated credential and a secret store (E-25, D-09).

#### F-18 · Low · Thin diagnostics

- **Evidence.** `completeLogin` logs only the error **name** for non-response errors (`auth.service.ts` L173–L183), so ID-token claim failures appear as a generic class name; `req.id` (`app.ts` L26) is not returned in a header or on the error redirect.
- **Impact.** Failed sign-ins are slow to diagnose.
- **Recommendation.** Log the library's error code; surface a request ID to the user (E-21).

#### F-19 · Medium · Redis exposure

- **Evidence.** Session records hold `subject`, `name`, `username`, `objectId`, `tenantId` in clear text (`PersistedSession`, `sessionStore.ts` L60–L66). The default URL is `redis://localhost:6379` without authentication or TLS.
- **Impact.** Anyone with Redis access can read personal data and, with a session ID, replay a session; encrypted tokens remain protected unless the key is also exposed.
- **Recommendation.** Network isolation, authentication and TLS for every shared environment; consider encrypting the identity block too (E-18).

### D.4 Test coverage gaps

| Gap | Related |
|---|---|
| No test fails if tokens or secrets reach `console` during login, callback or refresh | F-01 |
| No test of roles, `403` or per-route authorization | F-02 |
| No test of a write route without `Origin` | F-08 |
| No test against a real `node-redis` client during an outage | F-07 |
| No test of ID-token signature handling | F-05 |
| Route tests build their own config with `scope: "openid profile"`; **no test asserts that the production `ENTRA_SCOPE` (with `offline_access`) reaches `/authorize`** | Step 5 |
| No end-to-end test against a real Entra tenant (the token endpoint is faked) | E-05, E-26 |
| No test that `Secure` and `https` rules hold when `NODE_ENV=production` for the full app | Step 14 |

### D.5 Verification record

| Check | Result | Date |
|---|---|---|
| `npm run api:test` | 61 / 61 pass (6 files) | 2026-12-04 |
| `npm run web:test` | 15 / 15 pass (2 files) | 2026-12-04 |
| `npm --prefix apps/api run typecheck`, `npm --prefix apps/web run typecheck` | Both exit code 0 | 2026-12-04 |
| Microsoft behavior statements | Checked against Microsoft Learn pages listed in Appendix E | 2026-12-04 |
| Entra portal state | **Not inspected** (see [B.3](#b3-entra-as-built-record-fill-in)) | – |
| Real sign-in against a tenant | **Not performed in this review** | – |

---

## Appendix E – Microsoft and standards references

### E.1 Core references (named in the brief)

| Topic | Link |
|---|---|
| MSAL authentication flows | [msal-authentication-flows](https://learn.microsoft.com/en-us/entra/identity-platform/msal-authentication-flows) |
| OAuth 2.0 authorization code flow (PKCE, refresh) | [v2-oauth2-auth-code-flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) |
| OpenID Connect on the Microsoft identity platform | [v2-protocols-oidc](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc) |
| Application types (web apps) | [v2-app-types](https://learn.microsoft.com/en-us/entra/identity-platform/v2-app-types) |

> **Do not copy** the SPA-specific parts of these pages (24-hour refresh-token lifetime for `spa` redirect URIs; SPA redirect URI guidance). Creative Studio is a **Web** confidential client behind a BFF.

### E.2 Registration, roles and assignment

| Topic | Link |
|---|---|
| Register an application | [quickstart-register-app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) |
| App objects and service principals | [app-objects-and-service-principals](https://learn.microsoft.com/en-us/entra/identity-platform/app-objects-and-service-principals) |
| Redirect URI restrictions | [reply-url](https://learn.microsoft.com/en-us/entra/identity-platform/reply-url) |
| Add credentials (secrets, certificates, federated) | [how-to-add-credentials](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-credentials) |
| Certificate credentials | [certificate-credentials](https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials) |
| Application manifest reference | [reference-app-manifest](https://learn.microsoft.com/en-us/entra/identity-platform/reference-app-manifest) |
| Add app roles and read them from tokens | [howto-add-app-roles-in-apps](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps) |
| Assign users and groups (portal) | [assign-user-or-group-access-portal](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/assign-user-or-group-access-portal) |
| Restrict an app to a set of users | [howto-restrict-your-app-to-a-set-of-users](https://learn.microsoft.com/en-us/entra/identity-platform/howto-restrict-your-app-to-a-set-of-users) |
| Groups, app roles and claims (Zero Trust guidance) | [configure-tokens-group-claims-app-roles](https://learn.microsoft.com/en-us/security/zero-trust/develop/configure-tokens-group-claims-app-roles) |
| Create a new tenant | [create-new-tenant](https://learn.microsoft.com/en-us/entra/fundamentals/create-new-tenant) |
| Single-tenant and multitenant apps | [single-and-multi-tenant-apps](https://learn.microsoft.com/en-us/entra/identity-platform/single-and-multi-tenant-apps) |

### E.3 Tokens, scopes and claims

| Topic | Link |
|---|---|
| Access tokens | [access-tokens](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens) |
| ID tokens | [id-tokens](https://learn.microsoft.com/en-us/entra/identity-platform/id-tokens) |
| ID token claims reference | [id-token-claims-reference](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference) |
| Configurable token lifetimes | [configurable-token-lifetimes](https://learn.microsoft.com/en-us/entra/identity-platform/configurable-token-lifetimes) |
| OIDC scopes (`openid`, `profile`, `offline_access`) | [scopes-oidc](https://learn.microsoft.com/en-us/entra/identity-platform/scopes-oidc) |
| UserInfo endpoint | [userinfo](https://learn.microsoft.com/en-us/entra/identity-platform/userinfo) |
| MSAL client applications (public and confidential) | [msal-client-applications](https://learn.microsoft.com/en-us/entra/identity-platform/msal-client-applications) |

### E.4 Errors and troubleshooting

| Topic | Link |
|---|---|
| Authentication and authorization error codes (`AADSTS`) | [reference-error-codes](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes) |
| `AADSTS50105`: user not assigned a role | [error-code-aadsts50105-user-not-assigned-role](https://learn.microsoft.com/en-us/troubleshoot/entra/entra-id/app-integration/error-code-aadsts50105-user-not-assigned-role) |

### E.5 Future enhancements (Chapter 11)

| Topic | Link |
|---|---|
| On-Behalf-Of flow | [v2-oauth2-on-behalf-of-flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-on-behalf-of-flow) |
| Client credentials flow | [v2-oauth2-client-creds-grant-flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow) |
| Device code flow | [v2-oauth2-device-code](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code) |
| Conditional Access developer guidance | [v2-conditional-access-dev-guide](https://learn.microsoft.com/en-us/entra/identity-platform/v2-conditional-access-dev-guide) |
| Continuous access evaluation | [concept-continuous-access-evaluation](https://learn.microsoft.com/en-us/entra/identity/conditional-access/concept-continuous-access-evaluation) |
| SCIM provisioning | [use-scim-to-provision-users-and-groups](https://learn.microsoft.com/en-us/entra/identity/app-provisioning/use-scim-to-provision-users-and-groups) |

### E.6 Standards and libraries

| Topic | Link |
|---|---|
| OpenID Connect Core 1.0 (see §3.1.3.7 on ID token validation) | [openid-connect-core-1_0](https://openid.net/specs/openid-connect-core-1_0.html) |
| OAuth 2.0 (RFC 6749) | [rfc6749](https://datatracker.ietf.org/doc/html/rfc6749) |
| PKCE (RFC 7636) | [rfc7636](https://datatracker.ietf.org/doc/html/rfc7636) |
| OAuth 2.0 for browser-based apps (BFF pattern) | [draft-ietf-oauth-browser-based-apps](https://datatracker.ietf.org/doc/draft-ietf-oauth-browser-based-apps/) |
| `openid-client` (the library we use) | [github.com/panva/openid-client](https://github.com/panva/openid-client) |

> All links above were checked on 4 December 2026 and resolved. Microsoft revises these pages; where this document quotes a number (token lifetimes, role limits, redirect URI rules), re-check the source before relying on it for a decision.

[← Part 06](06-roadmap-and-future-enhancements.md) · [Index](README.md)
