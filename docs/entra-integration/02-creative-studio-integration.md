# Part 02 – Creative Studio Integration

**Chapter 4. Creative Studio – Proposed architecture**

*Audience: architects first; backend and frontend developers second. This is where the document becomes specific to Creative Studio.*

> The architecture below was **checked against the working tree on 4 December 2026** (token handling, session handling, cookies, Redis keys). Items that are intent rather than code are tagged.

[← Part 01](01-entra-fundamentals.md) · [Index](README.md) · [Next: Part 03 →](03-implementation-guide.md)

---

## 4.1 Application architecture

### Authentication architecture

```mermaid
flowchart TB
    EMP(["Employee<br/>browser"])

    subgraph UNTRUSTED["Untrusted: runs on the employee's device"]
        REACT["React frontend (Vite, :5173)<br/>Login initiation · UI · session-aware requests<br/>Holds NO tokens and NO secrets"]
    end

    subgraph TRUSTED["Trusted server side"]
        BFF["Express backend / BFF (:3000)<br/>OIDC callback · token exchange · session management · authorization<br/>Holds client secret, tokens, encryption key"]
        REDIS[("Redis<br/>cs:login-tx:* (10 min)<br/>cs:session:* (8 h)")]
        API["Protected Creative Studio APIs<br/>role + state/brand enforcement<br/>(today: one demo route)"]
    end

    ENTRA["Microsoft Entra ID<br/>tenant · app registration · identity · tokens"]

    EMP -->|"uses"| REACT
    REACT -->|"1. navigate to /auth/login<br/>2. fetch /api/* with HttpOnly cookie"| BFF
    BFF -->|"OIDC: authorize redirect,<br/>token + refresh requests"| ENTRA
    ENTRA -.->|"browser redirected back with code"| BFF
    BFF <-->|"login transactions, sessions"| REDIS
    BFF --> API
```

### Responsibility of each component

#### React frontend — `apps/web`

| Responsibility | Status | Where |
|---|---|---|
| Initiates login by **navigating the browser** to `GET {API}/auth/login` (not `fetch`). React never builds the Entra URL or touches PKCE. | `IMPLEMENTED` | `features/auth/useMicrosoftLogin.ts` (`window.location.assign`) |
| Handles authenticated UI state by asking `GET /api/session`. Receives only `{ name, username }`. | `IMPLEMENTED` | `features/auth/useSession.ts`, `session.ts` |
| Calls backend APIs with `credentials: "include"` so the HttpOnly cookie is sent. | `IMPLEMENTED` | `session.ts`, `monday/mondayApi.ts` |
| Handles unauthorized responses: `401 reauth_required` sends the user back to `/`. | `IMPLEMENTED` | `pages/DashboardPage.tsx` (effect on `clients.status === "reauth"`) |
| Translates `/?error=<code>` into a safe message (never raw Microsoft text). | `IMPLEMENTED` | `features/auth/authErrors.ts` |
| Handles `403 Forbidden` (authenticated but not permitted). | `NOT IMPLEMENTED` | – |
| Shows or hides features by role, state and brand. | `NOT IMPLEMENTED` | – |

#### Express backend (BFF) — `apps/api`

| Responsibility | Status | Where |
|---|---|---|
| Initiates OIDC: creates `state`, `nonce`, PKCE pair, stores them, redirects to Entra. | `IMPLEMENTED` | `AuthService.startLogin` (`auth.service.ts`), route `GET /auth/login` |
| Handles the callback. | `IMPLEMENTED` | `GET /auth/callback` (`auth.routes.ts`) |
| Exchanges the authorization code for tokens. | `IMPLEMENTED` | `AuthService.completeLogin` → `client.authorizationCodeGrant` |
| Validates the authentication response (`state`, `iss`, `aud`, `exp`, `nonce`). Signature: see F-05. | `IMPLEMENTED` (no JWS signature check) | same |
| Creates and manages the application session; rotates the session ID at login. | `IMPLEMENTED` | `RedisSessionStore`, callback route |
| Refreshes tokens on demand. | `IMPLEMENTED` | `TokenService` (`token.service.ts`) |
| Performs **authorization** checks (roles, state, brand). | `NOT IMPLEMENTED` | – |
| Protects API endpoints. | `PARTIAL`: authentication only | `requireSession` |
| Defends the edge: Helmet headers, CORS for one origin, login rate limit, request IDs. | `IMPLEMENTED` | `app.ts`, `auth.routes.ts` |

#### Redis

| Responsibility | Status |
|---|---|
| Stores **login transactions** (`state`, `nonce`, PKCE verifier) for 10 minutes, consumed once. | `IMPLEMENTED` |
| Stores **sessions** server-side with an absolute 8-hour expiry. | `IMPLEMENTED` |
| Supports session lookup across several backend instances (shared store). | `IMPLEMENTED` for sessions. *Caveat:* the refresh single-flight guard is per process (finding F-09). |

#### Microsoft Entra ID

| Responsibility | Status |
|---|---|
| Authenticates employees (password, MFA, Conditional Access). | Provided by Entra |
| Issues ID, access and refresh tokens. | Provided by Entra |
| Provides identity claims (`oid`, `tid`, `name`, `preferred_username`). | Provided by Entra, **consumed** by the BFF |
| Supplies **application role assignments** through the `roles` claim. | Provided by Entra *once app roles are created and assigned*. **Not yet configured or consumed.** |

#### Protected Creative Studio APIs

Today there is one: `GET /api/monday/clients` (dummy data, used to exercise the refresh path). The real campaign, AI and AEM APIs do not exist yet. Every one of them will sit behind the authorization layer in [Chapter 6](04-authorization-and-security.md).

### Trust boundaries

```mermaid
flowchart LR
    subgraph B["Browser (untrusted)"]
        direction TB
        b1["Holds: cs_session (random ID)<br/>Holds: display name and username"]
        b2["Never holds: tokens, client secret,<br/>PKCE verifier, encryption key"]
    end
    subgraph S["Server (trusted)"]
        direction TB
        s1["Holds: client secret, tokens (encrypted at rest),<br/>state, nonce, verifier, encryption key"]
    end
    subgraph I["Entra ID (external, trusted IdP)"]
        i1["Holds: credentials, MFA, directory, policies"]
    end
    B -->|"TLS: cookie + requests"| S
    S -->|"TLS: OIDC"| I
    B -.->|"top-level redirects only"| I
```

### Cookie inventory

| Cookie | Purpose | Value | Path | Lifetime | Attributes |
|---|---|---|---|---|---|
| `cs_login_tx` | Binds this browser to an in-flight login transaction. | 256-bit random ID | `/auth` | 10 minutes | `HttpOnly`, `SameSite=Lax`, `Secure` in production |
| `cs_session` | Identifies the application session. | 256-bit random ID | `/` | `SESSION_TTL_HOURS` (default 8 h) | `HttpOnly`, `SameSite=Lax`, `Secure` in production |

`SameSite=Lax` is *required* for `cs_login_tx`: Entra returns the browser to the callback by a top-level cross-site GET, and a `Strict` cookie would not be sent.

### Redis key inventory

| Key | Contents | Expiry |
|---|---|---|
| `cs:login-tx:<id>` | `{ state, nonce, codeVerifier, createdAt }`. Read with `GETDEL`, so single use. | 10 minutes |
| `cs:session:<id>` | `{ user: { subject, name, username, objectId, tenantId }, createdAt, encryptedRefreshToken, encryptedAccessToken, accessTokenExpiresAt }` | `SESSION_TTL_HOURS`, **absolute** (refresh never extends it) |

> Redis holds the user's name, username, `oid` and `tid` in **clear text** inside the session record; only the two tokens are encrypted. Protect Redis with network isolation, authentication, and TLS (finding F-19).

### Endpoint inventory (current)

| Method and path | Auth | Purpose | Responses |
|---|---|---|---|
| `GET /api/health` | none | Liveness. | `200 { ok: true }` |
| `GET /auth/login` | none, **rate-limited 20/min** | Start sign-in. | `302` to Entra + `cs_login_tx`; on failure `302 /?error=login_unavailable` |
| `GET /auth/callback` | `cs_login_tx` | Finish sign-in. | `302 {WEB_ORIGIN}/dashboard` or `302 /?error=<code>` |
| `GET /api/session` | `cs_session` (optional) | "Who am I?" | `200 { authenticated: false }` or `{ authenticated: true, user: { name, username } }`; `503 session_unavailable` |
| `POST /auth/logout` | `cs_session` + **`Origin` must equal `WEB_ORIGIN`** | End the local session. | `204`; `403 forbidden`; `503 logout_unavailable` |
| `GET /api/monday/clients` | `requireSession` + token refresh | Demo protected call. | `200 { clients }`; `401 reauth_required`; `503 service_unavailable` / `session_unavailable` |

---

## 4.2 Why are we using a Backend-for-Frontend (BFF)?

> **Design decision D-02** – The React frontend is **not** an OAuth client. The Express server is. The browser holds a session cookie and nothing else.

### The core reason

An OAuth *confidential* client must be able to keep a secret. Code that is delivered to a browser cannot: anyone can open developer tools and read it. If React held the client secret, anyone could impersonate Creative Studio to Entra. A server can keep the secret, so the server must be the client.

### What the BFF gives us

| Benefit | Explanation |
|---|---|
| **Client secret stays on the backend** | The secret is only ever in server configuration. It is never bundled into the React build. `VITE_*` variables are public by design. |
| **Server-side token management** | Tokens are obtained, stored, refreshed and discarded on the server. |
| **HttpOnly cookies** | `HttpOnly` means page JavaScript cannot read the cookie, so a cross-site scripting (XSS) bug cannot steal the session by reading it. |
| **Secure session management** | The session is a random ID mapped to server state we can expire or delete at any time. A bearer token in a browser cannot be recalled before it expires. |
| **Reduced token exposure** | No access, refresh or ID token ever reaches browser JavaScript, browser storage, or a URL. |
| **Centralized authorization** | One place decides who may do what. The browser cannot be trusted to enforce rules. |
| **No SPA refresh-token cliff** | SPA refresh tokens last a fixed 24 hours. A server-side client is not subject to that. |

### Comparison with the alternative we tried first

The repository history (commit `b85f7b9`) contains an earlier proof of concept: **React with MSAL.js acquiring tokens in the browser, calling a NestJS API with a bearer access token** that the API validated with `passport-jwt`.

| Aspect | Earlier: SPA + MSAL.js + bearer API | **Current: React + Express BFF** |
|---|---|---|
| OAuth client | The browser (public client) | The Express server (confidential client) |
| Entra platform | Single-page application | **Web** |
| Tokens in the browser | Access token (and refresh token, 24 h) in browser storage | **None** |
| Client secret | Not possible | Held server-side |
| Credential exposed to XSS | Yes: tokens readable by script | No: `HttpOnly` cookie |
| How the API trusts a request | Validates a JWT (signature, `iss`, `aud`, `scp`) on every call | Looks up a server-side session |
| Authorization in the earlier design | **Present:** `RolesGuard` read the `roles` claim, `@Roles("Admin")` returned `403` | **Absent today:** must be rebuilt (Chapter 6) |
| CSRF | Not applicable to bearer tokens | **Applicable** to cookie auth. Needs a guard (see 8.5) |
| Hosting | Web and API may be on different sites | Web and API **should be same-site** so the cookie is sent |
| Statefulness | Stateless API | Stateful: needs Redis |

> **What we lost and must rebuild.** The earlier design already had working role enforcement. The BFF rewrite removed it. Authorization is therefore not "new work" so much as "rebuild it for a session-based model", which is why Chapter 6 reads the roles from the *ID token at login* and stores them in the session instead of reading them from a bearer token on each request.

### Trade-offs we accept with a BFF

| Cost | Mitigation |
|---|---|
| Needs a session store (Redis) and its operations. | Managed Redis with authentication and TLS. |
| Cookie-based auth requires **CSRF** protection. | `SameSite=Lax`, `Origin` check on logout, and a global guard for future write endpoints (F-08). |
| Web and API should be **same-site** (for example `app.example.com` and `api.example.com`). A cross-site deployment would need `SameSite=None; Secure` and is vulnerable to third-party-cookie blocking. | Decide hostnames early (Q-06). |
| More server code to own (token refresh, session lifecycle). | Covered by tests; see Chapter 10. |

---

## 4.3 Why Authorization Code Flow with PKCE?

> **Design decision D-03** – OIDC Authorization Code Flow with PKCE (S256), plus `state` and `nonce`, even though the client is confidential.

Microsoft: PKCE (`code_challenge`) "is now recommended for all application types, both public and confidential clients." For us it is defense in depth: it adds a second proof, separate from the client secret, that the party redeeming the code is the party that started the login.

### The pieces

| Item | What it is | Who creates it | Where it lives | Checked by |
|---|---|---|---|---|
| **Authorization request** | Browser navigation to Entra's `/authorize` with `client_id`, `redirect_uri`, `scope`, `state`, `nonce`, `code_challenge`, `code_challenge_method`. | Express | Browser URL | Entra |
| **`state`** | Random value that ties the callback to the login we started. Defeats login CSRF. | Express (`client.randomState()`) | Redis transaction; echoed in the URL | Express, in constant time (`timingSafeEqual`), and again by the library |
| **`nonce`** | Random value placed inside the ID token. Defeats token replay. | Express (`client.randomNonce()`) | Redis transaction | The library, against the ID token's `nonce` claim |
| **`code_verifier`** | High-entropy random string. The PKCE secret. | Express (`client.randomPKCECodeVerifier()`) | **Server only** (Redis transaction) | Entra, at token exchange |
| **`code_challenge`** | `BASE64URL(SHA-256(code_verifier))`. A one-way fingerprint of the verifier. | Express (`client.calculatePKCECodeChallenge`) | Browser URL | Entra stores it with the code |
| **Authorization code** | One-time code, valid about one minute. | Entra | Callback URL | Redeemed by Express |
| **Token exchange** | `POST /token` with `code`, `code_verifier`, `redirect_uri`, client secret. | Express | Server-to-server, TLS | Entra |
| **ID token** | Who signed in. | Entra | Validated then dropped | Express |
| **Access token** | Token for the requested resource (Graph today). | Entra | Redis, encrypted | – |

### How PKCE protects the code exchange

```mermaid
sequenceDiagram
    autonumber
    participant S as Express (legitimate client)
    participant B as Browser
    participant E as Entra ID
    participant A as Attacker (intercepts the code)

    Note over S: Generate code_verifier (secret, stays on server)
    Note over S: code_challenge = SHA256(verifier)
    S->>B: 302 to /authorize?code_challenge=...&method=S256
    B->>E: /authorize (challenge only)
    Note over E: Remember code_challenge with this code
    E->>B: 302 to callback ?code=XYZ
    B-->>A: code leaks (malicious extension, log, referrer, injected link)
    A->>E: POST /token code=XYZ (no verifier)
    E-->>A: invalid_grant: verifier missing or wrong
    B->>S: GET /auth/callback ?code=XYZ
    S->>E: POST /token code=XYZ + code_verifier + client secret
    Note over E: SHA256(verifier) == stored challenge ✔
    E-->>S: ID token, access token, refresh token
```

The attacker can obtain the *challenge* and the *code* but cannot reverse the hash to get the *verifier*, so the stolen code is useless on its own.

### Who defends against what

| Threat | Defense | Component |
|---|---|---|
| Login CSRF (attacker makes the victim finish the attacker's login) | `state` bound to the browser by the `cs_login_tx` cookie | `AuthService.completeLogin` |
| Authorization code interception or injection | PKCE `code_verifier`; client secret | Entra + Express |
| ID token replay | `nonce` and short `exp` | `openid-client` |
| Delivering the code to a malicious URL | Exact registered redirect URI | Entra |
| Callback replay | Transaction read with `GETDEL` (single use); code is single use | `RedisTransactionStore.consume` |
| Session fixation | A brand-new session ID at every login; any prior session is destroyed | Callback route |
| Open redirect after login | Destination is fixed: `${WEB_ORIGIN}/dashboard` | `POST_LOGIN_PATH` |

---

## 4.4 End-to-end login sequence

`IMPLEMENTED` — every step below is in the code, in this order.

```mermaid
sequenceDiagram
    autonumber
    actor U as Employee
    participant R as React (:5173)
    participant X as Express BFF (:3000)
    participant D as Redis
    participant E as Microsoft Entra ID

    U->>R: Click "Continue with Microsoft"
    R->>X: window.location.assign(/auth/login)  [top-level navigation]
    Note over X: rate limit 20/min per IP
    X->>X: generate state, nonce, code_verifier,<br/>code_challenge = S256(verifier)
    X->>D: SET cs:login-tx:<txId> {state,nonce,verifier} EX 600
    X-->>U: 302 to Entra /authorize<br/>Set-Cookie cs_login_tx=<txId> (HttpOnly, Lax, path /auth)
    U->>E: GET /authorize?client_id&redirect_uri&scope=openid profile offline_access<br/>&state&nonce&code_challenge&code_challenge_method=S256
    E->>U: Sign-in page
    U->>E: Credentials, MFA, Conditional Access
    E-->>U: 302 to /auth/callback?code=...&state=...
    U->>X: GET /auth/callback (cookie cs_login_tx)
    X->>D: GETDEL cs:login-tx:<txId>
    D-->>X: {state, nonce, verifier}
    X->>X: compare returned state (constant time)
    X->>E: POST /token: code + code_verifier + redirect_uri + client secret
    E-->>X: id_token, access_token, refresh_token, expires_in
    X->>X: validate ID token: iss, aud, exp/nbf, nonce
    X->>D: SET cs:session:<sid> {user, AES-GCM(tokens)} EX 28800
    X-->>U: Set-Cookie cs_session=<sid> (HttpOnly, Lax, path /)<br/>302 to {WEB_ORIGIN}/dashboard<br/>(clears cs_login_tx)
    U->>R: Load /dashboard
    R->>X: GET /api/session (credentials: include)
    X->>D: GET cs:session:<sid>
    X-->>R: { authenticated: true, user: { name, username } }
    R-->>U: "Welcome, Jordan"
```

### Step reference

| # | What happens | Code |
|---|---|---|
| 1–2 | React navigates the browser to the backend. | `useMicrosoftLogin.ts`, `LOGIN_URL` |
| 3 | Backend creates `state`, `nonce`, verifier, challenge. | `AuthService.startLogin` |
| 4 | Transaction saved with a 10-minute expiry. | `RedisTransactionStore.create` |
| 5 | `302` to Entra and `cs_login_tx` cookie. | `GET /auth/login` |
| 6–9 | Entra authenticates the user and returns the browser to the callback. | Entra |
| 10–11 | Transaction consumed once; `state` compared. | `completeLogin` Step 1 |
| 12–13 | Code exchanged with verifier and secret. | `client.authorizationCodeGrant` |
| 14 | ID token checked. | same call (Step 3) |
| 15 | Session stored; tokens encrypted with AES-256-GCM. | `RedisSessionStore.create` |
| 16 | Cookie issued; redirect to React. | `setSessionCookie`, callback route |
| 17–19 | React learns who is signed in. | `GET /api/session` |

### What can go wrong at each stage

| Stage | Failure | What the user sees |
|---|---|---|
| Start | Entra discovery or Redis unreachable; rate limit exceeded | `/?error=login_unavailable` / `too_many_attempts` |
| At Entra | Wrong redirect URI; user not assigned; MFA failure; Conditional Access block | A Microsoft error page (for example `AADSTS50011`, `AADSTS50105`, `AADSTS53003`) |
| Callback | Cookie missing or expired transaction | `/?error=login_expired` |
| Callback | User declined or Entra returned `error=` | `/?error=access_denied` or `provider_error` |
| Callback | `state` differs | `/?error=state_mismatch` |
| Token exchange | Wrong secret, expired code, wrong verifier, bad ID token | `/?error=token_exchange_failed` |
| Session | Redis write failed | `/?error=session_failed` (shown as the generic message) |

> The Express server logs a diagnostic `detail` (for example `ResponseBodyError:invalid_client:AADSTS7000215`) for each failure and never forwards provider text to the browser. See [10.2](05-deployment-and-operations.md#102-common-entra-id-errors).

### An authenticated API request

```mermaid
sequenceDiagram
    autonumber
    participant R as React
    participant X as Express
    participant D as Redis
    participant E as Entra ID

    R->>X: GET /api/monday/clients (cookie cs_session)
    X->>D: GET cs:session:<sid>
    alt no cookie, unknown or expired session
        X-->>R: 401 { error: "reauth_required" } + clear cookie
        R->>R: navigate("/") (sign in again)
    else session valid
        X->>X: TokenService.getValidAccessToken(sid)
        alt access token valid (more than 60 s left)
            Note over X: no call to Entra
        else expired or within 60 s of expiry
            X->>E: POST /token grant_type=refresh_token
            E-->>X: new access token (+ rotated refresh token)
            X->>D: update tokens, keep original session deadline
        end
        X-->>R: 200 { clients }
    end
```

> Authorization (a `403` for a valid session without permission) is the missing step between "session valid" and "200". It is designed in [6.4](04-authorization-and-security.md#64-creative-studio-permission-model).

[← Part 01](01-entra-fundamentals.md) · [Index](README.md) · [Next: Part 03 →](03-implementation-guide.md)
