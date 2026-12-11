# Part 04 – Authorization & Security

**Chapter 6. Authorization and Role-Based Access Control (RBAC)**
**Chapter 8. Security considerations**

*Audience: architects and security reviewers first; backend and frontend developers second. Authentication and authorization are deliberately **not** mixed: Part 03 covered who the user is; this part covers what they may do.*

> **Status warning for Chapter 6.** Authorization is **`NOT IMPLEMENTED`**. Everything in Chapter 6 marked `PROPOSED` is a design for review, not a description of code. The business decisions it depends on (Q-04, Q-05) are open.

[← Part 03](03-implementation-guide.md) · [Index](README.md) · [Next: Part 05 →](05-deployment-and-operations.md)

---

# 6. Authorization and Role-Based Access Control (RBAC)

## 6.1 What is RBAC?

> **Concept** – **Role-Based Access Control** grants permissions to **roles**, not to individual people. Administrators then assign people to roles. When someone changes jobs or leaves, you change one assignment instead of editing many permissions.

Why Creative Studio needs it: not every employee should do everything. An Admin manages all states and brands; a Marketer works only on their own. Without RBAC, every rule would be scattered through the code, and "who can do what" would be unanswerable.

Creative Studio has **two dimensions** of access, and they are solved in different places:

| Dimension | Question | Examples | Natural home |
|---|---|---|---|
| **Functional role** | *What kind of user are you?* | Admin, Marketer | **Entra app roles** (stable, few, identity-centric) |
| **Data scope** | *Which states and brands may you touch?* | FL only; FL and TX; brand X | **Application data** (granular, changes often, business-owned) |

> **Concept** – Microsoft's own guidance supports this split: use app roles for *stable authorization categories* "rather than defining a role for every resource, customer, or individual action. Keep finer-grained resource permissions in your application's authorization data and enforce them in the application."

## 6.2 Creating app roles in Entra ID

`PROPOSED` for Creative Studio (the roles are **not yet created**) · procedure is **Concept** verified against Microsoft Learn

### What an app role is

> **Concept** – An **app role** is a named permission group that the *application* defines on its app registration. When an assigned user signs in, Entra writes the role's **value** into the token's `roles` claim. App roles belong to the application and travel with it; groups belong to the tenant and do not.

| Field | Meaning | Creative Studio value |
|---|---|---|
| **Display name** | Shown to administrators when assigning. May contain spaces. | `Admin`, `Marketer` |
| **Allowed member types** | Who can hold the role: *Users/Groups*, *Applications*, or both. | **Users/Groups** (`["User"]` in the manifest) |
| **Value** | The exact string placed in the `roles` claim. **No spaces.** Your code must match it exactly. | `Admin`, `Marketer` |
| **Description** | Explanation shown during assignment and consent. | See manifest below |
| **Enabled** | Whether the role can be assigned. To delete, disable first. | Yes |

### Procedure

1. Entra ID › **App registrations** › *Creative Studio – env* › **App roles** › **Create app role**.
2. Enter the fields above. Select **Apply**. Repeat for the second role.
3. Alternatively paste into the **Manifest**. Generate each role `id` with `uuidgen` (a role ID is a GUID that is unique to that role definition and must not change once users are assigned).

> **Screenshots S-13 and S-14 (not yet captured):** the App roles list and the *Create app role* pane.

```json
"appRoles": [
  {
    "allowedMemberTypes": ["User"],
    "description": "Full access to all supported states and brands, and to administration.",
    "displayName": "Admin",
    "id": "<new GUID from uuidgen>",
    "isEnabled": true,
    "origin": "Application",
    "value": "Admin"
  },
  {
    "allowedMemberTypes": ["User"],
    "description": "Manages campaign content for the states and brands assigned to the user.",
    "displayName": "Marketer",
    "id": "<new GUID from uuidgen>",
    "isEnabled": true,
    "origin": "Application",
    "value": "Marketer"
  }
]
```

> **Concept – a baseline role is mandatory.** When *Assignment required?* is Yes and the app defines roles, every assignment must include a role. If you define only an elevated role (Admin), everyone assigned would get it. Microsoft's guidance: "always define a baseline user role with no elevated authorization roles." For Creative Studio, **Marketer is the baseline** and Admin is the elevated role.

### How assignments appear in tokens

For an app that **signs users in**, the roles appear in the **ID token** (for an API called by an app, they appear in the access token).

```json
{ "...": "...", "roles": ["Marketer"] }
```

Your code must handle all three situations Microsoft calls out:

| Situation | `roles` claim |
|---|---|
| User holds one role | `["Marketer"]` |
| User holds several roles | `["Marketer", "Admin"]` (an array) |
| User has no role assignment, or only *Default Access* | **The claim is absent** |

### How the backend should read and validate roles

`PROPOSED` · to be added in `AuthService.completeLogin` right after the ID token is validated.

```ts
// PROPOSED — not in the repository.
const KNOWN_ROLES = ["Admin", "Marketer"] as const;          // one shared constant, never string literals
export type Role = (typeof KNOWN_ROLES)[number];

function readRoles(claims: Record<string, unknown>): Role[] {
  const raw = Array.isArray(claims.roles) ? claims.roles : [];  // tolerate absent claim
  return raw.filter((r): r is Role => typeof r === "string" && (KNOWN_ROLES as readonly string[]).includes(r));
}

const roles = readRoles(claims);
if (roles.length === 0) throw new CallbackError("access_denied", "no recognized app role"); // deny by default
// identity.roles = roles  → persisted in the session record with the rest of `user`
```

Rules:
- **Only trust `roles` from the validated ID token** received from the token endpoint at login. Never from the browser, a query string, or a request body.
- **Do not take `roles` from the refresh response.** Microsoft documents that id_token as unsigned and not to be relied on for authorization.
- **Unknown role values are ignored**, not trusted.
- **No recognized role means no session.** `CallbackError("access_denied")` already maps to the user-facing message "Sign-in was cancelled or not permitted for this account."

### Role changes are a snapshot

Roles are read **once, at login**. If an administrator removes a role, an existing session keeps it until the session ends (up to 8 hours). Options to shorten that window, in order of preference:

| Option | Effect | Cost |
|---|---|---|
| **A. Application kill-switch**: an `is_active` / role check against application data on each request | Immediate | Needs the application permission store (6.4) |
| **B. Shorter absolute session** | Bounded by the TTL | Users sign in (usually silently) more often |
| **C. Periodic silent re-authentication** (`prompt=none` top-level redirect; re-read `roles` from the new ID token) | Bounded by the interval | New flow to build; failure handling for `interaction_required` |
| **D. Microsoft Graph lookup** of the user's app role assignments (needs an application permission and admin consent) | Near-immediate | Extra permission, extra dependency; avoid unless needed |

Recommendation (D-14): **A now**; B or C if Q-09 demands.

## 6.3 User-to-role assignment

`PROCEDURE` · **Concept**, verified against Microsoft Learn

Assignments happen on the **enterprise application**, not the app registration (see [3.4](01-entra-fundamentals.md#34-app-registration-versus-enterprise-application)).

### Steps

1. Sign in to the Entra admin center as at least **Cloud Application Administrator** (or Application Administrator, User Administrator, or an *owner* of the enterprise application).
2. If you have several tenants, switch to the right one (Settings › Directories + subscriptions).
3. **Entra ID › Enterprise apps › All applications** › *Creative Studio – env*.
   > **Screenshot S-17 (not yet captured)** – Enterprise application Overview.
4. **Manage › Properties** › set **Assignment required?** to **Yes** › **Save** (once, D-11).
   > **Screenshot S-18 (not yet captured)** – Properties with Assignment required = Yes.
5. **Manage › Users and groups** › **Add user/group**.
   > **Screenshot S-19 (not yet captured)** – Users and groups list.
6. Under *Users and groups* select **None Selected**, pick one or more users, and select **Select**.
7. Under **Select a role** choose **Admin** or **Marketer**, then **Select**.
8. Select **Assign**. The user appears in the list with their role.
   > **Screenshot S-20 (not yet captured)** – *Add Assignment* pane with a user and role chosen.

#
## 6.4 Creative Studio permission model

`PROPOSED` · **Design decision D-10** · decision **open** (Q-04, Q-05)

### Roles and access

| Role | Access | Source of the role |
|---|---|---|
| **Admin** | All supported states and all configured brands (examples supplied: FL, GA, AZ, TX). Administration functions. | Entra app role `Admin` |
| **Marketer** | **Only** the states and brands assigned to that user. | Entra app role `Marketer` **plus** application-held grants |

> **Important architectural distinction.** An Entra app role named `Marketer` does **not** restrict a user to Florida or Texas. It only says *"this person is a Marketer."* Something else must say *which* states and brands. Without that something, every Marketer would see everything (or, with deny-by-default, nothing).

### Where can state and brand permissions come from?

| Option | How it works | Strengths | Weaknesses |
|---|---|---|---|
| **A. App roles only** | `Admin`, `Marketer` | Simple | Cannot express states or brands. **Insufficient.** |
| **B. One app role per state/brand** (`Marketer.FL.BrandX`) | Role value encodes scope | Everything in Entra | Role explosion (limit of 700 permission definitions per app, shared with scopes); changes need app-registration edits; not Microsoft's recommended use of roles |
| **C. Entra security group per state/brand** + `groups` claim | Group membership = scope | IT already manages groups | Needs P1/P2 for group assignment; **group overage**: above 200 groups the claim is replaced by a Graph lookup; group IDs differ per tenant, so you need an ID→scope mapping anyway; coarse audit trail in the app |
| **D. App roles for the role + application database for state/brand grants** (**recommended**) | Entra says *Admin or Marketer*; the application stores *which states and brands* per `tid`+`oid` | Matches Microsoft guidance; granular; changes are immediate; auditable; works on a free tenant | Needs a data store, admin screens, and a bootstrap process |
| **E. D plus Entra groups feeding the grants** | Group membership maps to grants through a mapping table | IT manages membership; app keeps the model | Most complex; needs P1/P2 and Graph for overage |

**Recommendation (D-10): Option D now; consider E later** if Trulieve IT wants to manage entitlements through Entra groups. This is confirmed by neither the code nor the business yet.

### What the application must store (logical model, `PROPOSED`)

```mermaid
erDiagram
    USER_ACCESS ||--o{ USER_GRANT : "has"
    USER_ACCESS {
        string tenant_id PK "tid claim"
        string object_id PK "oid claim"
        string display_name "for admin screens only"
        boolean is_active "kill switch"
        datetime created_at
        string created_by
    }
    USER_GRANT {
        string tenant_id FK
        string object_id FK
        string state_code "FL, GA, AZ, TX ..."
        string brand_id "or * for all brands in the state"
        datetime granted_at
        string granted_by
    }
```

- **Key by `tid` + `oid`**, never email or UPN (see 2.3).
- **Deny by default:** a Marketer with no grants can access nothing.
- **Admin is implicit:** Admin does not need rows; the role is enough.
- Whether a brand belongs to one state or spans several (Q-05) decides if the grant is a pair or two independent lists.
- No database exists in the repository today. The technology is undecided.

### How an authorization decision is evaluated

```mermaid
flowchart TD
    REQ["Incoming request"] --> SESS{"Valid session?"}
    SESS -->|"No"| R401["401 reauth_required<br/>(React: go to login)"]
    SESS -->|"Yes"| ACT{"User still active?<br/>(app store kill switch)"}
    ACT -->|"No"| R403A["403 forbidden<br/>(and destroy session)"]
    ACT -->|"Yes"| ROLE{"Session roles include<br/>a role the route allows?"}
    ROLE -->|"No"| R403B["403 forbidden"]
    ROLE -->|"Yes"| ADM{"Role = Admin?"}
    ADM -->|"Yes"| ALLOW["Allow<br/>all states and brands"]
    ADM -->|"No (Marketer)"| TGT{"Does the route act on a<br/>state / brand target?"}
    TGT -->|"No (for example 'my profile')"| ALLOW2["Allow"]
    TGT -->|"Yes"| GR{"Target in the user's grants?"}
    GR -->|"Yes"| ALLOW3["Allow"]
    GR -->|"No"| R403C["403 forbidden<br/>(list endpoints: filter to granted scope instead)"]
```

### Worked examples

| User | Entra role | Grants (app store) | Request | Result |
|---|---|---|---|---|
| Sam | Admin | – | Publish Texas content | **Allow** (Admin) |
| Jordan | Marketer | FL / all brands | Edit Florida, brand A | **Allow** |
| Jordan | Marketer | FL / all brands | Edit Texas | **403** |
| Pat | Marketer | none | List campaigns | **Empty list** (deny by default) |
| Lee | none | – | Sign in | Blocked at Entra (`AADSTS50105`) or `access_denied` from our `roles` check |
| Alex (just left) | Marketer | FL | Any request | **403** once `is_active = false` (immediate); otherwise bounded by 8.2 |

### Proposed enforcement code

`PROPOSED` · not in the repository · Express 5 forwards rejected promises from async handlers.

```ts
// apps/api/src/modules/authz/authorize.ts  (PROPOSED)
export function requireRole(...allowed: Role[]): RequestHandler {
  return (_req, res, next) => {
    const auth = res.locals.auth as AuthContext | undefined;       // set by an extended requireSession
    if (!auth) { res.status(401).json({ error: "reauth_required" }); return; }
    if (!auth.user.roles.some((r) => allowed.includes(r))) {
      res.status(403).json({ error: "forbidden" });                 // no reason leaked to the client
      return;
    }
    next();
  };
}

export function requireScope(target: (req: Request) => { state: string; brand: string }, grants: GrantStore): RequestHandler {
  return async (req, res, next) => {
    const { user } = res.locals.auth as AuthContext;
    if (user.roles.includes("Admin")) return next();
    const { state, brand } = target(req);
    if (!(await grants.isAllowed(user.tenantId!, user.objectId!, state, brand))) {
      res.status(403).json({ error: "forbidden" });
      return;
    }
    next();
  };
}
```

Changes this implies in the existing code:

| File | Change |
|---|---|
| `auth.service.ts` | Read `claims.roles`; reject no-role users; add `roles` to `AuthenticatedIdentity`. |
| `sessionStore.ts` | Persist `roles` inside `user` (already stored as plain JSON with the identity). |
| `requireSession.ts` | Set `res.locals.auth = { sessionId, user }` (today it sets only `sessionId`). |
| `session.routes.ts` | Return `roles` and an effective-permissions summary for the UI. |
| New `modules/authz/` | `requireRole`, `requireScope`, `GrantStore`. |
| Every business route | Apply `requireRole` and, where there is a target, `requireScope`. |

---

# 8. Security considerations

## 8.2 What happens when an employee leaves or is disabled

This is the question security reviewers ask first, so it gets its own analysis.

### Facts from Microsoft's documentation

- An access token already issued stays valid until it expires (60–90 minutes by default). Microsoft frames the lifetime as "increasing the amount of time that the client retains access after the user's account is disabled."
- A **disabled** account fails new sign-ins (`AADSTS50057`). A revoked grant fails refresh (`AADSTS50173`: the user changed or reset a password, or sign-in sessions were revoked).
- A **refresh token** otherwise lives until 90 days of inactivity.

> `TO VERIFY` – Microsoft's pages above do not state in one place that redeeming a refresh token for a *disabled* user fails. That is the expected behavior, but any offboarding approach that relies on it (D-14) should **test it** first with a throwaway account (scenario T-12 in [10.1](05-deployment-and-operations.md#101-functional-test-scenarios)).

## 8.3 Secrets and credentials

| Secret | Where it lives | Rotation | If leaked |
|---|---|---|---|
| `ENTRA_CLIENT_SECRET` | Backend environment / secret store | At least every 12 months (Microsoft); max lifetime 24 months | An attacker with an authorization code could redeem it; anyone with the secret can request tokens as the app. |
| `SESSION_ENCRYPTION_KEY` (32 bytes, base64) | Backend environment / secret store | On suspicion; rotation today forces global re-login | With Redis access, stored tokens become decryptable. |
| Redis credentials | Secret store | Per policy | Session record read/write; personal data exposure; session hijack by ID. |
| `cs_session` value | Browser cookie | Per login | Account takeover for the remaining session. |
| Refresh token | Redis (encrypted) | Rotated on each refresh | Valid up to 90 days of inactivity unless revoked. For a web app, redeeming it **also requires the client secret** (Microsoft: `client_secret` is "required for web apps"), so a leaked refresh token alone is of limited use. A leaked refresh token **together with** the secret is the worst case: treat both as compromised. |

Rules: never in Git (only `.env.example` is tracked), never in `VITE_*` variables, never in logs, never in tickets or chat. If one is exposed, rotate it immediately.

### Local environment variables

`IMPLEMENTED` · Source of truth: the two committed templates, [`apps/api/.env.example`](../../apps/api/.env.example) and [`apps/web/.env.example`](../../apps/web/.env.example). Requirements below were checked against `readConfig` (`apps/api/src/config/env.ts`) and `apps/web/src/lib/config.ts`.

**Setup.** Copy each template to `.env.local` in the same folder and fill in the values:

```bash
cp apps/api/.env.example apps/api/.env.local
cp apps/web/.env.example apps/web/.env.local
```

- `.env.local` files are git-ignored (`.gitignore`: `.env`, `.env.local`, `.env.*.local`). Only the `.env.example` templates are committed, and they hold names and safe placeholders only.
- The API loads `apps/api/.env.local` at startup. **Real environment variables override the file.** The API validates everything at startup and exits with one list of every problem (`Invalid API configuration`).
- Vite reads `apps/web/.env.local`. Restart `npm run web` after changing it.

#### Backend: `apps/api/.env.local`

Nothing here ever reaches the browser.

| Variable | Required | Secret? | Default | What it is |
|---|---|---|---|---|
| `ENTRA_TENANT_ID` | **Yes** | No (identifier) | – | Directory (tenant) ID from *Entra ID › Overview*. Must be a GUID, **never** `common`. |
| `ENTRA_CLIENT_ID` | **Yes** | No (identifier) | – | Application (client) ID of the Entra app registration used for sign-in. That registration needs a **Web** redirect URI equal to `ENTRA_REDIRECT_URI`. Must be a GUID. |
| `ENTRA_CLIENT_SECRET` | **Yes** | **Yes** | – | Client secret **value** (not the secret ID) from *Certificates & secrets* of the registration above. Used only for the server-side token exchange. Backend only; never expose it to the frontend. |
| `SESSION_ENCRYPTION_KEY` | **Yes** | **Yes** | – | 32 random bytes, base64. AES key that encrypts the tokens stored in the Redis session. Generate with `openssl rand -base64 32`. Never commit a real value. Changing it invalidates every stored session, because the key supports one version only. |
| `ENTRA_REDIRECT_URI` | No | No | `http://localhost:<PORT>/auth/callback` | Exact callback URL registered in Entra (*Authentication › Web › Redirect URIs*). Must be `https://` when `NODE_ENV=production`. |
| `WEB_ORIGIN` | No | No | `http://localhost:5173` | Origin of the React app. The **only** origin CORS allows; also the base of post-login and error redirects and the expected `Origin` on logout. Exact match, no trailing slash. |
| `PORT` | No | No | `3000` | Port the API listens on (integer 1–65535). |
| `REDIS_URL` | No | **If it contains a password** | `redis://localhost:6379` | Redis connection URL. Redis stores login transactions and sessions. Must be an absolute URL. |
| `SESSION_TTL_HOURS` | No | No | `8` | Absolute session lifetime in hours (greater than 0, at most 720). |
| `LOG_AUTH_CALLBACK_FULL` | No (commented out) | No | unset (masked) | **Local debugging only.** Set to `true` to print the **full** `code` and `state` Microsoft sends to `/auth/callback`. Ignored when `NODE_ENV=production`. Leave unset on any shared machine. |
| `DEV_ACCESS_TOKEN_TTL_SECONDS` | No (commented out) | No | unset (real lifetime) | **Local testing only.** Caps the access token lifetime, in seconds (for example `90`), so you can watch the refresh happen on `GET /api/monday/clients` without waiting an hour. Ignored, with a warning, when `NODE_ENV=production`. |

`NODE_ENV` is also read (default `development`; `production` turns on `Secure` cookies and the HTTPS redirect-URI check) but is **not** in the template. Set it in the deployment environment, not in `.env.local`.

#### Frontend: `apps/web/.env.local`

Every `VITE_*` value is compiled into the browser bundle. **None of these may be a secret.**

| Variable | Required | Secret? | Default | What it is |
|---|---|---|---|---|
| `VITE_API_BASE_URL` | **Yes** | No (public) | – (template suggests `http://localhost:3000`) | Where the Express API runs. The app throws `Missing VITE_API_BASE_URL` at startup if it is unset. A trailing slash is stripped. |
| `VITE_ENTRA_TENANT_ID` | No | No (public) | – | In the template, but **not read by any code** in `apps/web/src`. Template comment: Directory (tenant) ID. |
| `VITE_ENTRA_SPA_CLIENT_ID` | No | No (public) | – | In the template, but **not read by any code**. Template comment: Application (client) ID of the SPA app registration. |
| `VITE_ENTRA_API_CLIENT_ID` | No | No (public) | – | In the template, but **not read by any code**. Template comment: Application (client) ID of the registration that exposes `access_as_user`. |

> **Note.** The three `VITE_ENTRA_*` variables belong to an earlier browser-side (SPA) design. In the backend-for-frontend design used here, all Entra values live only in the backend, so they can be left empty or removed from the template.

## 8.8 Threat model (summary)

| Threat | Attack | Mitigation | Residual risk |
|---|---|---|---|
| Authorization code interception | Malicious extension, proxy or log captures the code | PKCE; client secret; code lives about 1 minute; single use | Low |
| Login CSRF | Attacker forces the victim into the attacker's login | `state` bound by `cs_login_tx`; constant-time compare | Low |
| ID token replay | Replayed token accepted | `nonce`, `exp` | Low |
| Session fixation | Attacker plants a known session ID | New ID at every login; old destroyed; IDs are 256-bit random | Low |
| Session theft by XSS | Script steals the session | `HttpOnly` (cannot read); no tokens in browser; CSP needed (not yet set) | Medium until CSP is in place |
| CSRF on cookie-authenticated routes | Cross-site form posts to the API | `SameSite=Lax`; logout `Origin` check; **global guard missing** | Medium until F-08 |
| Open redirect after login | Attacker sets the post-login destination | Fixed `POST_LOGIN_PATH`; no `returnTo` | Low |
| Redis compromise | Read sessions and tokens | Tokens AES-256-GCM encrypted with the session ID as AAD; PII in clear text; needs network isolation, auth, TLS | Medium (depends on deployment) |
| Secret or token leakage in logs | Logs shipped to a shared system | **F-01: tokens are logged today** | **High until fixed** |
| Offboarded employee keeps access | Disabled account, live session | See 8.2 | **High until D-14 is decided and implemented** |
| Brute-force login | Hammer `/auth/login` | Rate limit 20/min per IP (see F-10); Entra smart lockout and MFA | Low |
| Clickjacking | Embed in an iframe | Helmet default `X-Frame-Options: SAMEORIGIN` on API; set `frame-ancestors` at the web host | Low |
| CORS misconfiguration | Another origin reads responses | Single exact origin; never `*` with credentials | Low |
| Unauthorized business action | Marketer edits another state | Backend authorization (**not built**) | **High until Chapter 6** |

## 8.10 Least privilege

| Area | Least-privilege position |
|---|---|
| OIDC scopes | `openid profile offline_access` only. Add `email` only if needed (it is not guaranteed). |
| API permissions | None beyond sign-in. No Microsoft Graph permissions. |
| App roles | Two roles; Marketer is the non-elevated baseline. |
| Entra administration | Use *Application Administrator* or *Cloud Application Administrator*, not Global Administrator, for registrations and assignments. |
| Ownership | Named owners on the registration and the enterprise application. |
| Claims stored | `sub`, `name`, `preferred_username`, `oid`, `tid`, and (proposed) roles. Nothing else is persisted. |
| Tokens | The access token is stored but used for nothing yet; decide if it should be (F-06). |

[← Part 03](03-implementation-guide.md) · [Index](README.md) · [Next: Part 05 →](05-deployment-and-operations.md)
