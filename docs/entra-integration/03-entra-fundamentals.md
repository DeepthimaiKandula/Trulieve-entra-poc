# Part 01 – Entra ID Fundamentals

**Chapter 2. Understanding the authentication fundamentals**
**Chapter 3. Understanding the Microsoft Entra ID architecture**

*Audience: everyone who needs the "why" behind the settings. Chapter 2 is mostly **Concept**. Chapter 3 mixes **Concept** with **Our implementation** (sections 3.2 and 3.5 are procedures).*

[← Part 00](00-architecture-overview.md) · [Index](README.md) · [Next: Part 02 →](02-creative-studio-integration.md)

---

# 2. Understanding the authentication fundamentals

## 2.1 Authentication versus authorization

> **Concept** – **Authentication** answers *"Who are you?"* **Authorization** answers *"What are you allowed to do?"* They are separate checks, performed at different times, by different parts of the system.

| | Authentication | Authorization |
|---|---|---|
| Question | Are you actually a Trulieve employee? | Are you allowed to manage content for Florida? |
| Performed by | Microsoft Entra ID | Creative Studio backend |
| Happens | Once, at sign-in (and at refresh) | On **every** protected request |
| Evidence | A validated ID token | The user's role and permission data |
| Failure response | `401 Unauthorized`: "I don't know who you are." | `403 Forbidden`: "I know who you are, and you may not do this." |
| Fix for the user | Sign in again | Ask an administrator for access |

Worked example: a marketer, Jordan, signs in. Entra proves Jordan is a real, enabled employee (authentication). Jordan then tries to publish Texas content. Jordan is only assigned Florida, so the backend rejects the request with `403`, even though Jordan is authenticated (authorization).

> **Our implementation** – `IMPLEMENTED` for authentication, **`NOT IMPLEMENTED`** for authorization. Today `requireSession` (`apps/api/src/modules/session/requireSession.ts`) answers only "is there a valid session?" and returns `401 { "error": "reauth_required" }`. No code returns `403`.

## 2.2 What is OAuth 2.0?

> **Concept** – **OAuth 2.0** is an **authorization framework**. It lets an application obtain limited access to a protected resource **without ever receiving the user's password**.

### The problem it solves

Before OAuth, a third-party application that wanted to read your calendar asked for your password. It then held the password forever, could do anything with it, and you could not revoke its access without changing your password. OAuth replaced this with **short-lived, narrowly scoped tokens** that the user (or an administrator) consents to and that can be revoked.

### The four roles

| OAuth role | Meaning | Creative Studio |
|---|---|---|
| **Resource owner** | The person who owns the data and grants access. | The employee. |
| **Client application** | The application that wants access. | The Express backend (acting for React). |
| **Authorization server** | Authenticates the user, obtains consent, issues tokens. | Microsoft Entra ID (`login.microsoftonline.com`). |
| **Resource server** | The API that holds the protected data and accepts access tokens. | Microsoft Graph's UserInfo endpoint today. Monday.com, AEM and AI providers use their own credentials, not Entra tokens. |

### Supporting terms

| Term | Meaning | Example |
|---|---|---|
| **Resource** | The thing being protected. | A user's profile; a Creative Studio API. |
| **Scope** | A named permission the client requests. | `openid`, `profile`, `offline_access`. |
| **Consent** | The user's (or an admin's) approval for the client to receive the requested scopes. | "Creative Studio wants to sign you in and read your basic profile." |
| **Authorization code** | A short-lived, single-use code returned to the client after the user signs in, to be exchanged for tokens. | `?code=AwABAAAA…` |
| **Redirect URI** | The pre-registered URL where the authorization server returns the user. | `http://localhost:3000/auth/callback` |

> **Concept** – Why a *redirect URI* must be pre-registered: the authorization server will only send the browser, the code, and tokens to a URL that has been registered on the application. A request naming any other URL is refused (`AADSTS50011`). This prevents an attacker from tricking the server into delivering a code to a URL they control.

## 2.3 What is OpenID Connect (OIDC)?

> **Concept** – **OpenID Connect** is an **authentication layer built on top of OAuth 2.0**. It standardizes *how an application learns who the user is*.

### Why OAuth alone is not a sign-in solution

OAuth 2.0 tells an application what it **may access**. It does not define how the application learns **who the user is**. An access token is a key meant for an API; the application holding it is not supposed to read it, and it says nothing standard about identity. Using "I have an access token" as "the user is logged in" is a well-known mistake.

### What OIDC adds

| Addition | Purpose |
|---|---|
| The `openid` scope | Tells the server "I am signing a user in, give me an identity." |
| **ID token** | A signed JWT that asserts the user's identity **to the client application**. |
| Standard **claims** | Agreed names for facts: `sub`, `name`, `preferred_username`, `iss`, `aud`, `exp`. |
| **`nonce`** | Binds the ID token to the specific sign-in request, defeating token replay. |
| **Discovery document** | A well-known URL that publishes endpoints, issuer and signing-key location. |
| **UserInfo endpoint** | Optional API that returns profile claims. |

### OAuth 2.0 versus OpenID Connect

| OAuth 2.0 | OpenID Connect |
|---|---|
| Authorization framework | Authentication protocol built on OAuth 2.0 |
| Grants access to protected resources | Establishes the user's identity |
| Primarily uses **access tokens** | Introduces **ID tokens** |
| Answers *what an application can access* | Answers *who the user is* |
| Audience of the token: an **API** | Audience of the ID token: the **client application** |

### Anatomy of an ID token

A decoded ID token payload (illustrative, sanitized values):

```json
{
  "aud": "<Creative Studio application (client) ID>",
  "iss": "https://login.microsoftonline.com/<tenant-id>/v2.0",
  "iat": 1764860000,
  "nbf": 1764860000,
  "exp": 1764863600,
  "name": "Jordan Rivera",
  "preferred_username": "jordan.rivera@example.com",
  "oid": "aaaaaaaa-0000-1111-2222-bbbbbbbbbbbb",
  "tid": "<tenant-id>",
  "sub": "<pairwise subject, unique per application>",
  "nonce": "<value Creative Studio generated for this sign-in>",
  "roles": ["Marketer"],
  "ver": "2.0"
}
```

| Claim | Meaning | Creative Studio use today |
|---|---|---|
| `aud` | **Audience**: who the token is for. For an ID token, the app's client ID. | Validated by the library. |
| `iss` | **Issuer**: who issued it and for which tenant. v2.0 ends in `/v2.0`. | Validated by the library against the discovered issuer. |
| `exp`, `nbf`, `iat` | Expiry, not-before, issued-at (Unix seconds). | `exp`/`nbf` validated. `exp` also sets the access-token expiry used for refresh decisions. |
| `nonce` | Echo of the value we sent. | Validated against the stored login transaction. |
| `oid` | Immutable ID of the user object. **The same across applications** in the tenant. | Stored as `objectId`. Recommended key for permission data. |
| `tid` | Tenant the user signed in to. | Stored as `tenantId`. |
| `sub` | Pairwise subject: **different for each application** for the same user. | Stored as `subject`. Do not use it to correlate across apps. |
| `name`, `preferred_username` | Display name; sign-in name. **Mutable**. | Stored for display only. Microsoft states `preferred_username` "can't be used to make authorization decisions." |
| `roles` | App roles assigned to the user for this application. | **Not read today.** Chapter 6 depends on it. |

> **Screenshot S-21 (optional, not yet captured)** – *A real decoded ID token from a non-production tenant, with every personal or unique value replaced. The JSON above already illustrates it; capture only if reviewers want a real example. Never capture an access or refresh token. See the [manifest](screenshots/README.md).*

> **Concept** – **Identify users by `oid` + `tid`, never by email or UPN.** Names and addresses change and can be reused by a different employee later. `oid` is immutable and never reused.

### Issuer and audience

> **Concept** – Validating a token means checking *who issued it* (`iss`), *who it is for* (`aud`), *whether it is still valid* (`exp`, `nbf`), and that it answers *this* request (`nonce`). A perfectly signed token for a different application, or from a different tenant, must still be rejected.

> **Our implementation** – `IMPLEMENTED`. The authority is `https://login.microsoftonline.com/{ENTRA_TENANT_ID}/v2.0`, built with the tenant GUID (`apps/api/src/modules/auth/oidc.ts`). `readConfig` rejects anything that is not a GUID, so `common` or `organizations` cannot be used by accident (`apps/api/src/config/env.ts`). The library checks `iss` against the discovered issuer and `aud` against our client ID.

### The discovery endpoint

> **Concept** – Every OIDC provider publishes a JSON **discovery document** at `<authority>/.well-known/openid-configuration`. Clients read it instead of hard-coding endpoints.

For our tenant: `https://login.microsoftonline.com/<tenant-id>/v2.0/.well-known/openid-configuration`

| Field | Meaning |
|---|---|
| `issuer` | Exact value expected in `iss`. |
| `authorization_endpoint` | Where the browser is sent to sign in. |
| `token_endpoint` | Where the server redeems a code or refresh token. |
| `jwks_uri` | Where Microsoft publishes its public signing keys. |
| `end_session_endpoint` | Where to send the browser to sign out of Microsoft. |
| `userinfo_endpoint` | Microsoft Graph's `/oidc/userinfo`. |
| `token_endpoint_auth_methods_supported` | Includes `client_secret_post` and `private_key_jwt` (certificate-based). |

> **Our implementation** – `createOidcConfigProvider` calls `client.discovery(...)` lazily on the first login and caches the result. A failed discovery is **not** cached, so the next request retries. Authentication to the token endpoint uses `ClientSecretPost` (the secret goes in the POST body over TLS).

### JWKS and signature validation

> **Concept** – ID tokens are **JWTs signed with RS256**. Microsoft signs with a private key and publishes the matching public keys (a **JWKS**, JSON Web Key Set) at `jwks_uri`. A token's header carries a `kid` (key ID) that tells the verifier which key to use. Keys rotate, so clients must cache the set and re-fetch when they see an unknown `kid`. Never accept a token merely because it Base64-decodes.

> **Our implementation** – `IMPLEMENTED`, with a nuance every architect should know. We call `client.authorizationCodeGrant(...)` from `openid-client` 6.9 (built on `oauth4webapi` 3.8). For the ID token that comes back **directly from Microsoft's token endpoint over TLS**, the library validates:
>
> - the `alg` header against the expected algorithm (RS256 for Entra);
> - presence of `iss`, `aud`, `exp`, `iat`, `sub`;
> - `iss` equals the discovered issuer, and `aud` equals our client ID;
> - `exp`/`nbf` with clock tolerance;
> - `nonce` equals the value we stored.
>
> It does **not** verify the JWS signature against the JWKS in this code path (verified in `node_modules/oauth4webapi/build/index.js`: `validateIdTokenClaims` calls `validateJwt`, which parses and checks claims; JWKS signature checks exist only for JARM, JWT-secured responses, and `validateJwtAccessToken`).
>
> This is permitted: **OpenID Connect Core §3.1.3.7, step 6** says that if the ID token is received by direct communication with the token endpoint, TLS server validation *may* be used in place of checking the signature. It is **not** acceptable for an ID token that arrives via the browser, or for any bearer token an API receives.
>
> The project rule `.cursor/rules/auth.mdc` says "Validate signature using keys from discovered JWKS". The code and the rule therefore disagree. **Finding F-05.** Architects should either (a) accept TLS-based trust for the token-endpoint ID token and amend the rule, or (b) add explicit signature verification (for example with the `jose` library and the discovered `jwks_uri`) as defense in depth.

## 2.4 Understanding tokens

Tokens are central to the implementation, so each type gets its own treatment.

| Token | Purpose | Intended audience | Lifetime (per Microsoft) | Creative Studio handling |
|---|---|---|---|---|
| **Authorization code** | Temporary proof the user signed in. Exchanged for tokens. | Our backend, at the token endpoint | About **1 minute**, single use | Arrives on the callback URL. Redeemed immediately. Never stored. |
| **ID token** | Tells the **client** who signed in. | Creative Studio (the client) | **1 hour** | Validated, claims copied into the session, then **discarded**. |
| **Access token** | Lets the holder call a protected **API**. | The API it was issued for (`aud`) | **60–90 minutes**, random per token (75 minutes on average) | Stored encrypted in Redis. Never sent to the browser. See the note below. |
| **Refresh token** | Gets new access tokens without asking the user to sign in again. | The token endpoint | **90 days** of inactivity; otherwise until revoked. Not configurable. | Stored encrypted in Redis. Used only by `TokenService`. |

> **Concept** – Microsoft states that refresh and session token lifetimes are no longer configurable through token lifetime policies, and that to control how often users must sign in you should use **Conditional Access sign-in frequency**. Access and ID token lifetimes can be configured only through Microsoft Graph or PowerShell (there is no portal UI), and with Continuous Access Evaluation a compatible client and API can receive access tokens valid for up to 24–28 hours that are revoked in near real time on critical events.

> **Our implementation** – the access token we obtain today is **not a Creative Studio API token**. We request only OIDC scopes (`openid profile offline_access`). When no resource scope is requested, Entra issues an access token whose audience is **Microsoft Graph**, usable for the UserInfo endpoint. Microsoft documents that such tokens may be opaque or encrypted and that you must not parse tokens for APIs you do not own. The code never inspects it. It is stored and refreshed, but nothing yet calls an API with it. `/api/monday/clients` calls `getValidAccessToken` only to exercise the refresh path. This raises the question of what the access token and refresh cycle are *for*; see finding **F-06** and Question **Q-11**.

### Token lifecycle

```mermaid
flowchart LR
    A["Authorization code<br/>~1 min, single use"] -->|"exchange at token endpoint<br/>(code + PKCE verifier + secret)"| B["Tokens issued"]
    B --> ID["ID token<br/>1 hour<br/>validated, then dropped"]
    B --> AT["Access token<br/>60-90 min<br/>stored encrypted"]
    B --> RT["Refresh token<br/>90 days inactivity<br/>stored encrypted"]
    AT -->|"expired or within 60 s of expiry"| R["Refresh: POST refresh_token"]
    RT --> R
    R --> AT2["New access token<br/>+ new refresh token (replace old)"]
    RT -.->|"revoked, disabled user,<br/>password reset, 90 days idle"| X["invalid_grant<br/>user must sign in again"]
```

### Expiration, renewal, claims and scopes

- **Expiration.** Every token carries `exp`. A resource that receives an expired token must reject it.
- **Renewal.** An access token is renewed by redeeming the refresh token. Microsoft notes refresh tokens "aren't revoked when used to acquire new access tokens"; the app is expected to **discard the old one** and keep the new one.
- **Claims versus scopes.** *Claims* are facts inside a token (`name`, `oid`, `roles`). *Scopes* are permissions requested and granted (`openid`, `User.Read`). An access token lists granted delegated scopes in `scp`; an ID token or access token lists assigned app roles in `roles`.

### Why tokens must not be used interchangeably

| Mistake | Why it is wrong |
|---|---|
| Treating an **access token** as proof of identity in the frontend | It is meant for an API, not for the client. It may be opaque or encrypted. Identity comes from the validated ID token. |
| Sending an **ID token** to an API as a bearer token | Its audience is the client app, not the API. |
| Sending an access token to an API it was **not issued for** | Wrong `aud`. A correct API rejects it, and sending it leaks a usable credential to a third party. |
| **Parsing** tokens for APIs you do not own | Microsoft: "Don't attempt to validate or read tokens for any API you don't own." The format can change. |
| Putting any token in **browser storage or a URL** | Readable by any script on the page (XSS) and leaks through logs and history. |

> **Design decision D-02 consequence** – In our BFF the browser **never receives any token**. React asks `GET /api/session` "am I signed in, and as whom?" and receives only a display name and username. This is the strongest answer to "why not treat the access token as proof of identity in the frontend": the frontend never has one.

## 2.5 Authentication flows supported by Entra ID

Entra supports several flows. We use exactly one, so most of the detail is on that one.

| Flow | Purpose | Use here? |
|---|---|---|
| **Authorization Code + PKCE** | Sign a user in; exchange a code for tokens; PKCE protects the code from interception. | **Yes: our flow.** |
| **Client Credentials** | An application authenticates as *itself*, with no user (daemons, background jobs). | No. Possible later for service-to-service calls. |
| **Device Code** | Sign-in on a device with no browser or keyboard (TVs, CLIs). | No. |
| **On-Behalf-Of (OBO)** | An API exchanges the token it received for a token to call a *downstream* API as the same user. | No. Possible later if a downstream Microsoft-protected API needs user identity (Q-11). |
| **Implicit** | Older SPA flow returning tokens directly in the browser URL. | **No. Not recommended**; superseded by code + PKCE. |
| Resource Owner Password Credentials | App collects the password itself. | **No. Prohibited** by project rules. |

### Our selected approach

> **Design decision D-03 – Authorization Code Flow with PKCE and OpenID Connect, implemented through the Express backend as a confidential web application.**
>
> Microsoft's guidance: use the authorization code flow with PKCE and OIDC for single-page apps, standard server-based web apps, and desktop and mobile apps; the `code_challenge` parameter "is now recommended for all application types, both public and confidential clients."

### The SPA versus server-based web app distinction

This is the most common source of mistakes when following Microsoft's quickstarts. **Our React app is *not* the OAuth client. The Express server is.** We therefore follow the *web application* configuration, not the SPA one.

| Aspect | Single-page app (SPA) | Server-based web app (**ours**) |
|---|---|---|
| Who is the OAuth client | Code running in the browser | The Express server |
| Entra platform to register | **Single-page application** (`spa` redirect URI) | **Web** (`web` redirect URI) |
| Client type | **Public**: cannot keep a secret | **Confidential**: keeps a secret or certificate |
| Credentials at the token endpoint | **None.** Entra *rejects* a secret if the request carries an `Origin` header. | **Client secret or certificate required.** |
| Where the code is redeemed | From the browser, cross-origin (needs CORS) | Server to server (no CORS involved) |
| PKCE | **Required** | Recommended (we use it) |
| Refresh token lifetime | **Fixed 24 hours**; the app must re-authenticate daily | Not fixed; **90 days inactivity**, until revoked |
| Where tokens live | Browser memory or storage | **Server only** |
| Typical error if misconfigured | "Cross-origin token redemption is permitted only for the 'Single-Page Application' client-type." | `AADSTS700025` if the registration makes the client look public while a secret is sent. |

> **Warning for implementers** – Do not copy Microsoft's SPA-specific instructions into the Creative Studio implementation: do not add a `spa` redirect URI, do not enable implicit grant, do not enable **Allow public client flows**, and do not expect the 24-hour refresh-token limit. Those apply to the earlier MSAL.js proof of concept (see [4.2](02-creative-studio-integration.md#42-why-are-we-using-a-backend-for-frontend-bff)), not to the BFF.

---

# 3. Understanding the Microsoft Entra ID architecture

## 3.1 What is a Microsoft Entra tenant?

> **Concept** – A **tenant** is a dedicated, isolated instance of Microsoft Entra ID that an organization receives. It *is* the organization's directory: its users, groups, applications and policies live inside it.

| Question | Answer |
|---|---|
| **Why does an organization need one?** | It is the security boundary: who exists, who can sign in, which applications are trusted, and which policies apply. |
| **What does it contain?** | Users, groups, devices, app registrations, enterprise applications, roles, Conditional Access policies, sign-in and audit logs. |
| **Directory users** | The identities in the tenant: employees (members), external users (guests), and service accounts. |
| **Groups** | Sets of users used to assign access or policies in bulk. Security groups are the type used for access. |
| **Enterprise applications** | The tenant's local record of an application (a service principal): who is assigned, policies, sign-in logs. |
| **App registrations** | The application's *definition* (ID, redirect URIs, credentials, roles). See 3.3. |
| **Tenant ID** | A GUID that uniquely identifies the tenant (the *Directory (tenant) ID*). Used in the authority URL and appears as `tid` in tokens. Not a secret. |
| **Primary domain** | The tenant's default domain, shown on the Overview page. Every tenant starts with `<name>.onmicrosoft.com`; organizations add verified custom domains (for example the company's own domain). |

> **Design decision D-04** – Creative Studio is single-tenant. It uses the tenant GUID in the authority (`.../{tenant-id}/v2.0`). `common` and `organizations` would let accounts from *any* tenant reach the application's sign-in and are rejected by `readConfig`.

## 3.2 Tenant creation

`PROCEDURE` · *This section matters for **development and test tenants**. Trulieve's production directory already exists; see the callout after the steps.*

### Prerequisites

- Microsoft states that **only paid customers can create a new Workforce tenant** from the Entra admin center. Customers on a free tenant or trial subscription cannot create additional tenants there.
- If creation is blocked, check that tenant creation is not switched off in **User settings**, or that you hold at least the **Tenant Creator** role.

### Steps

1. **Access the Microsoft Entra admin center.** Sign in at <https://entra.microsoft.com> (or the Azure portal) and choose **Microsoft Entra ID**.
   > **Screenshot S-01 (not yet captured)** – *Entra ID › Overview › Manage tenants*. See [manifest](screenshots/README.md).
2. **Create a tenant.** Go to **Entra ID › Overview › Manage tenants** and select **Create**.
3. **Select the tenant type.** On the **Basics** tab choose **Microsoft Entra ID** (a workforce tenant for an organization's users and resources). Choose *Microsoft Entra ID (B2C)* only for customer-facing identity, which is not our case. A *Governed Workforce* option exists for add-on tenants that stay linked to a governing home tenant.
   > **Screenshot S-02 (not yet captured)** – *Create a tenant › Basics*.
4. **Provide organization details and the initial domain.** On the **Configuration** tab enter the **Organization name**, the **Initial domain name** (for example `contosoorg`, which becomes `contosoorg.onmicrosoft.com`; choose it carefully because the initial domain cannot be renamed), and the **Country or region** (which determines where the tenant's data is stored, so confirm it with Trulieve IT or compliance for anything beyond a throwaway test tenant).
   > **Screenshot S-03 (not yet captured)** – *Create a tenant › Configuration*.
5. **Review and create.** Check the values and select **Create**.
   > **Screenshot S-04 (not yet captured)** – *Review + create*.
6. **Find the tenant ID.** Open the new tenant: **Entra ID › Overview**. Copy **Tenant ID**. This is `ENTRA_TENANT_ID` in `apps/api/.env.local`.
   > **Screenshot S-05 (not yet captured)** – *Overview showing Tenant ID and Primary domain.*
7. **Assign administrators.** The creator is automatically made **Global Administrator** and technical contact. Microsoft recommends **two cloud-only emergency ("break-glass") accounts** with permanent Global Administrator that are not tied to individuals. For day-to-day work give people the least-privileged role that suffices: **Application Administrator** or **Cloud Application Administrator** can register apps and manage enterprise applications. Add the people responsible as **Owners** of the Creative Studio registration and enterprise application.
8. **Switch between directories.** If you belong to several tenants, use the **Settings** (gear) icon in the top bar › **Directories + subscriptions**, and switch to the tenant that holds the Creative Studio registration. Registering the app in the wrong tenant is a common cause of `AADSTS700016` and `AADSTS90002`.
   > **Screenshot S-06 (not yet captured)** – *Settings › Directories + subscriptions.*

### Development/test tenant versus production tenant

| | Development / test tenant | Production organizational tenant |
|---|---|---|
| Purpose | Build and test sign-in without touching real employees. | The directory that holds real Trulieve employees. |
| Created by | A developer or IT, quickly, as needed. | Already exists. It is Trulieve's corporate directory. |
| Users | Test accounts. | Real employees. |
| Policies | Light. | Corporate MFA and Conditional Access. |
| Administered by | The development team. | **Trulieve IT.** |
| Secrets | Disposable. | Held in a managed secret store; rotated. |
| Lifetime | Disposable. | Permanent. |

> **Design decision D-13 (proposed)** – **Do not create a new tenant for production.** The production Creative Studio registration is created inside Trulieve's existing corporate tenant by Trulieve IT. A personal, trial, or sample tenant must **never** be treated as the production identity directory, because its users, policies and administrators are not Trulieve's and employees do not exist there.
>
> Options for non-production: a separate non-production tenant created by Trulieve IT (preferred), or a Microsoft 365 developer sandbox or free-account tenant *if your account is eligible*. Eligibility and terms for those programs change; confirm current terms with Microsoft.
>
> The POC tenant ID in the project notes (`3c3d4819-ce23-4195-aa46-2e199977680e`) must be treated as non-production until its ownership is confirmed (**Q-02**).

## 3.3 What is an app registration?

> **Concept** – An **app registration** establishes an application's identity inside a tenant. Without it, Entra has no idea your application exists and will not issue tokens for it. Registering creates two objects: the **application object** (the definition) in the app's home tenant, and a **service principal** (the local instance, shown as an *enterprise application*).

| Property | What it is | Why it matters | Creative Studio |
|---|---|---|---|
| **Application (client) ID** | GUID that identifies the app. Public: it appears in every sign-in URL. | The `client_id` in requests; the expected `aud` of the ID token. | `ENTRA_CLIENT_ID` |
| **Directory (tenant) ID** | GUID of the tenant that owns the app. | Part of the authority URL. | `ENTRA_TENANT_ID` |
| **Client credentials** | Secret, certificate, or federated credential that proves the *server* is the real app. | Needed to redeem codes as a confidential client. | `ENTRA_CLIENT_SECRET` (backend only) |
| **Supported account types** | Who may sign in: this tenant only; any organizational tenant; organizational plus personal Microsoft accounts; personal only. | Sets the authorization audience. | **Single tenant** (`signInAudience = AzureADMyOrg`). `TO VERIFY` |
| **Redirect URIs** | Exact URLs Entra may return the browser to. | Prevents code delivery to attackers. | `…/auth/callback` on the API host. |
| **Platform configurations** | How the app type is treated: **Web**, Single-page application, Mobile and desktop, iOS/macOS, Android. | Decides client type, token-redemption rules and refresh lifetime (see 2.5). | **Web** |
| **API permissions** | Scopes and app permissions the app may request, with consent status. | Controls what tokens can contain. | None beyond sign-in. |
| **App roles** | Roles defined *by the app* that can be assigned to users, groups or apps. | Source of the `roles` claim. | Admin, Marketer (to create) |
| **Token configuration** | Optional claims and group claims added to tokens. | Add claims such as `email`, `groups`, `login_hint`. | None needed today. |
| **Manifest** | The app object as JSON. Some settings exist only here. | Precise editing and review. | See below. |

### Manifest properties worth knowing

| Manifest property | Meaning | Value we expect |
|---|---|---|
| `signInAudience` | Who can sign in. | `AzureADMyOrg` |
| `web.redirectUris` | Registered Web redirect URIs. | One per environment's `/auth/callback` (plus a post-logout URI if D-12 is adopted). |
| `web.implicitGrantSettings` | Whether `/authorize` may return ID or access tokens directly (implicit/hybrid). | Both **false** |
| `isFallbackPublicClient` | The portal's *Allow public client flows* switch. | **false**. If true, Entra can classify the client as public and reject our secret. |
| `appRoles` | Role definitions. | Admin and Marketer (see 6.2) |
| `requiredResourceAccess` | Permissions the app asks for. | Minimal; sign-in needs no extra Graph permission. |
| `optionalClaims`, `groupMembershipClaims` | Extra claims in tokens. | None today. |

## 3.4 App registration versus enterprise application

> **Concept** – These are the two halves of one application. People confuse them constantly, and many "it doesn't work" problems come from changing the wrong half.

| App registration | Enterprise application |
|---|---|
| Defines the application's **identity and configuration** | Represents the application's **service principal in a tenant** |
| Defines **redirect URIs** and **API permissions** | Controls **access and assignments** in the tenant |
| Defines **app roles** (the *definitions*) | Assigns users and groups **to** those roles |
| Application-level configuration, one per application | Tenant-level instance, one **per tenant** where the app is used |
| Found under **App registrations** | Found under **Enterprise applications** |
| Holds credentials (secrets, certificates) | Holds **Assignment required?**, sign-in logs, Conditional Access targeting, owners |

```mermaid
flowchart TB
    subgraph HOME["Home tenant (where the app was registered)"]
        APP["App registration<br/>(application object)<br/>client ID · redirect URIs · secrets · app role definitions"]
        SP["Enterprise application<br/>(service principal)<br/>assignments · Assignment required? · sign-in logs"]
        APP -->|"template for"| SP
    end
    U1["User: Jordan<br/>role: Marketer"] -->|"assigned via"| SP
    U2["User: Sam<br/>role: Admin"] -->|"assigned via"| SP
    SP -->|"emits roles claim in ID token"| TOK["Token to Creative Studio"]
```

**How they work together:** the app registration says *"Creative Studio exists, and these roles exist."* The enterprise application says *"in this tenant, Jordan has the Marketer role."* When Jordan signs in, Entra reads both and writes `roles: ["Marketer"]` into the token.

For a **single-tenant** application like ours there is exactly one service principal, in the home tenant, created automatically at registration.

### Where do I configure X?

| I want to… | Go to | Half |
|---|---|---|
| Change a redirect URI | App registrations › *app* › Authentication | Registration |
| Add or rotate a client secret or certificate | App registrations › *app* › Certificates & secrets | Registration |
| Define the Admin and Marketer roles | App registrations › *app* › App roles | Registration |
| Give Jordan the Marketer role | Enterprise applications › *app* › Users and groups | Enterprise app |
| Block everyone who is not assigned | Enterprise applications › *app* › Properties › **Assignment required? = Yes** | Enterprise app |
| See who signed in and why it failed | Enterprise applications › *app* › Sign-in logs (or Monitoring › Sign-in logs) | Enterprise app |
| Require MFA for this app only | Conditional Access, targeting the enterprise application | Enterprise app |

### Classic traps

| Symptom | Cause |
|---|---|
| "I created the role but nobody has it." | Defining a role does not assign it. Assign users in the **enterprise application**. |
| "The user is assigned but the token has no `roles` claim." | They were assigned **Default Access**, which does not emit a `roles` claim. Assign a *named* role. Also define a baseline role (Marketer) so every user gets one. |
| "An unassigned person can still sign in." | **Assignment required?** is **No** (the default). |
| "An unassigned Global Administrator can sign in." | Assignment required does not apply to Global Administrators. Test with an ordinary account. |

## 3.5 Creating the Creative Studio app registration

`PROCEDURE` + `AS-BUILT RECORD`

### 3.5.1 The configuration

| Configuration | What to document | POC (local) | Target (per environment) |
|---|---|---|---|
| **Application name** | Display name. | `Trulieve studio Demo` (from `.env.local` comment) | `Creative Studio – <Local\|QA\|Staging\|Production>` |
| **Application type** | Platform. | **Web** (confidential) | **Web** |
| **Supported account types** | Who can sign in. | Single tenant `TO VERIFY` | **Accounts in this organizational directory only** |
| **Client ID** | Application (client) ID. | `c0566763-d5bb-48f7-a439-f8f6e9dcebcd` | One per environment |
| **Tenant ID** | Directory (tenant) ID. | `3c3d4819-ce23-4195-aa46-2e199977680e` (ownership to confirm, Q-02) | Trulieve production tenant ID for Production |
| **Redirect URI** | Express callback, exact match. | `http://localhost:3000/auth/callback` | `https://<api-host>/auth/callback` |
| **Post-logout redirect URI** | Where Entra returns the browser after sign-out. | **None.** Entra sign-out is not implemented. | Proposed: `https://<api-host>/auth/signed-out` (a BFF page that redirects to the web app) |
| **Client credential** | Secret or certificate, held securely. | Client secret (value in git-ignored `apps/api/.env.local`; **not recorded here**) | **Certificate or federated credential** in a secret store (D-09) |
| **API permissions** | Permissions the app needs. | None configured beyond sign-in `TO VERIFY` | None beyond OIDC sign-in; grant tenant admin consent (see below) |
| **App roles** | Roles users can hold. | **Not created** | `Admin`, `Marketer` (see 6.2) |
| **Assignment required?** | Enterprise application property. | `TO VERIFY` | **Yes** (D-11) |

> **Important** – The client ID and tenant ID shown are **identifiers, not secrets**; they appear in every sign-in URL. The **client secret value is never recorded** in this document. If it was ever pasted into a ticket, chat, or log, rotate it.

### 3.5.2 Procedure

Follow for each environment, using that environment's tenant.

1. **Register.** Entra ID › **App registrations** › **New registration**.
   - **Name:** `Creative Studio – <environment>`.
   - **Supported account types:** *Accounts in this organizational directory only (single tenant)*.
   - **Redirect URI:** platform **Web**, value `https://<api-host>/auth/callback` (local: `http://localhost:3000/auth/callback`).
   - Select **Register**.
   > **Screenshot S-07 (not yet captured)** – *Register an application form with the Web platform selected.*
2. **Record the IDs.** On **Overview** copy **Application (client) ID** → `ENTRA_CLIENT_ID`, and **Directory (tenant) ID** → `ENTRA_TENANT_ID`.
   > **Screenshot S-08 (not yet captured)** – *App Overview "Essentials" panel.*
3. **Check Authentication.** Open **Authentication**:
   - Under **Web › Redirect URIs** the callback appears exactly once, and there is **no** `spa`, **Mobile and desktop** or other platform entry.
   - **Implicit grant and hybrid flows**: both *Access tokens* and *ID tokens* **unchecked**.
   - **Advanced settings › Allow public client flows: No.**
   > **Screenshot S-09 (not yet captured)** – *Authentication: Web redirect URIs.*
   > **Screenshot S-10 (not yet captured)** – *Authentication: implicit grant unchecked and Allow public client flows = No.*
4. **Add a credential.** **Certificates & secrets**. For local development create a **client secret** (Microsoft: lifetime is limited to 24 months; recommends less than 12). Copy the **Value** immediately; it is shown once. For QA, Staging and Production prefer a **certificate** (upload a `.cer`/`.pem`/`.crt`) or a **federated credential**. Microsoft states client secrets "should not be used in production environments."
   > **Screenshot S-11 (not yet captured)** – *Client secrets list showing expiry. The value must be hidden.*
5. **API permissions.** The portal adds Microsoft Graph delegated `User.Read` by default. Sign-in with `openid profile offline_access` needs nothing more. Do **not** add Graph permissions unless a separate feature requires them (least privilege). Because **Assignment required? = Yes** disables user self-consent, a tenant administrator must select **Grant admin consent for <tenant>** once.
   > **Screenshot S-12 (not yet captured)** – *API permissions with admin consent granted.*
6. **App roles.** **App roles › Create app role**, once for `Admin` and once for `Marketer`. See [6.2](04-authorization-and-security.md#62-creating-app-roles-in-entra-id).
   > **Screenshot S-13 (not yet captured)** – *App roles list.* · **S-14** – *Create app role pane.*
7. **Configure the enterprise application.** Entra ID › **Enterprise applications** › *Creative Studio – env*:
   - **Properties › Assignment required? = Yes** › Save.
   - **Users and groups**: assign people to `Admin` or `Marketer` (see [6.3](04-authorization-and-security.md#63-user-to-role-assignment)).
   - **Owners**: add the responsible team members (on both the registration and the enterprise application).
   > **Screenshot S-17 (not yet captured)** – *Enterprise application Overview.* · **S-18** – *Properties: Assignment required = Yes.*
8. **Review the Manifest.** Confirm `signInAudience`, `web.redirectUris`, `web.implicitGrantSettings` (both false), `isFallbackPublicClient` (false) and `appRoles`.
   > **Screenshot S-16 (not yet captured)** – *Manifest excerpt.*
9. **Wire the backend.** Put `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_REDIRECT_URI`, `ENTRA_CLIENT_SECRET` into that environment's configuration (see [Chapter 9](05-deployment-and-operations.md#9-environment-configuration-and-deployment)). Never in `VITE_*` variables.

### 3.5.3 Per-environment registration

Each environment gets its own registration so a leaked development secret can never mint production sign-ins, and so unneeded localhost redirect URIs are never exposed in production. Microsoft's guidance is the same: keep "separate app registrations for development and production."

| Setting | Local development | QA / Development | Staging | Production |
|---|---|---|---|---|
| Registration name | `Creative Studio – Local` | `Creative Studio – QA` | `Creative Studio – Staging` | `Creative Studio – Production` |
| Tenant | POC tenant (non-production) | To decide (Q-01, Q-02) | To decide | **Trulieve production tenant** |
| Redirect URI | `http://localhost:3000/auth/callback` | `https://<qa-api-host>/auth/callback` | `https://<stg-api-host>/auth/callback` | `https://<prod-api-host>/auth/callback` |
| Post-logout URI (proposed) | `http://localhost:3000/auth/signed-out` | `https://<qa-api-host>/auth/signed-out` | `https://<stg-api-host>/auth/signed-out` | `https://<prod-api-host>/auth/signed-out` |
| Credential | Client secret (local file, git-ignored) | Client secret or certificate (secret store) | Certificate (secret store) | **Certificate or federated credential** (secret store) |
| Assignment required? | Optional | Yes | Yes | **Yes** |
| Who administers | Developer | Dev team + IT | Dev team + IT | **Trulieve IT** |

> **Concept** – Redirect URI rules to remember: must begin with `https` (plain `http` only for localhost); case-sensitive; max 256 characters; **wildcards should be avoided**; and for `localhost` URIs **the port is ignored when matching**, so do not register several localhost URIs that differ only by port.

### 3.5.4 Legacy settings to clean up (from the earlier MSAL/NestJS design)

The project's `.env.local` files describe a registration that "exposes `access_as_user`" and use the same registration as SPA, API, and BFF client. Confirm in the portal that none of the following remain, or that they are deliberate:

| Leftover | Why remove |
|---|---|
| A **Single-page application** platform with `http://localhost:5173` redirect URIs | Not used by the BFF. Reachable but unnecessary attack surface. |
| **Expose an API** with the `access_as_user` scope and an Application ID URI | Belonged to the earlier "SPA calls API with bearer token" design. |
| Implicit grant checkboxes | Never needed with code flow. |
| **Allow public client flows = Yes** | Causes `AADSTS700025` when a secret is sent. |
| `VITE_ENTRA_*` variables in `apps/web/.env.*`, `ENTRA_API_CLIENT_ID` in `apps/api/.env.local` | Not read by the BFF code. Remove to avoid confusion. |

> **Screenshot S-15 (not yet captured)** – *Expose an API showing no Application ID URI and no scopes.*

[← Part 00](00-architecture-overview.md) · [Index](README.md) · [Next: Part 02 →](02-creative-studio-integration.md)
