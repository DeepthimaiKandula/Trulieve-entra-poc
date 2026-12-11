# 05. Reference reading list: Microsoft Entra, OAuth 2.0 and OpenID Connect

A curated list of external documentation, arranged in the **order it should be read**, with a short note on what each link is about and why it matters for the Creative Studio POC.

**How this file is maintained:** new links are added by pasting the URL only. Each one is then slotted into the right place in the reading order and documented using the same template (see [Adding a new link](#adding-a-new-link)).

**Stack context (for the "Relevance" notes below):** React (Vite) front end, Express 5 backend-for-frontend (BFF) using `openid-client`, Redis-backed sessions, Microsoft Entra ID as the identity provider. Authentication uses the authorization code flow with PKCE.

---

## At a glance

| # | Stage | Topic | Source | Link |
|---|---|---|---|---|
| 1 | Foundations | Microsoft identity platform overview | Microsoft Learn | [v2-overview](https://learn.microsoft.com/en-us/entra/identity-platform/v2-overview) |
| 2 | Foundations | Authentication vs. authorization | Microsoft Learn | [authentication-vs-authorization](https://learn.microsoft.com/en-us/entra/identity-platform/authentication-vs-authorization) |
| 3 | Protocols | OAuth 2.0 and OpenID Connect protocols (map) | Microsoft Learn | [v2-protocols](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols) |
| 4 | Protocols | How OpenID Connect works | OpenID Foundation | [how-connect-works](https://openid.net/developers/how-connect-works/) |
| 5 | Protocols | OpenID Connect on the Microsoft identity platform | Microsoft Learn | [v2-protocols-oidc](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc) |
| 6 | Tokens | ID tokens | Microsoft Learn | [id-tokens](https://learn.microsoft.com/en-us/entra/identity-platform/id-tokens) |
| 7 | Tokens | OAuth 2.0 authorization code flow (request an authorization code) | Microsoft Learn | [v2-oauth2-auth-code-flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow#request-an-authorization-code) |
| 8 | Tokens | Refresh tokens | Microsoft Learn | [refresh-tokens](https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens) |
| 9 | Libraries | Microsoft Authentication Library (MSAL) overview | Microsoft Learn | [msal-overview](https://learn.microsoft.com/en-us/entra/identity-platform/msal-overview) |
| 10 | Libraries | Authentication flows supported by MSAL | Microsoft Learn | [msal-authentication-flows](https://learn.microsoft.com/en-us/entra/identity-platform/msal-authentication-flows) |
| 11 | Portal setup | Register an application | Microsoft Learn | [quickstart-register-app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) |
| 12 | Portal setup | Add a redirect URI | Microsoft Learn | [how-to-add-redirect-uri](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri) |
| 13 | Authorization | Permissions and consent overview | Microsoft Learn | [permissions-consent-overview](https://learn.microsoft.com/en-us/entra/identity-platform/permissions-consent-overview) |
| 14 | Authorization | Quickstart: protect a web API | Microsoft Learn | [quickstart-web-api-dotnet-protect-app](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-web-api-dotnet-protect-app) |
| 15 | Authorization | Group claims and app roles in tokens | Microsoft Learn (Zero Trust) | [configure-tokens-group-claims-app-roles](https://learn.microsoft.com/en-us/security/zero-trust/develop/configure-tokens-group-claims-app-roles) |

**Suggested path:** read 1 to 5 to understand the concepts and the protocol, 6 to 8 to understand the tokens that come out of it, 9 to 10 to see how libraries wrap it all, 11 to 12 to configure Entra, and 13 to 15 to control who can do what.

---

## Stage 1. Foundations

### 1. Microsoft identity platform overview

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/v2-overview>
- **About:** The big-picture introduction to the Microsoft identity platform. It lists the components (the authentication service, the open-source libraries, the app management portal, and the app configuration API) and explains how they fit together to add sign-in and API access to an application.
- **What you take away:**
  - What the platform is and which problems it solves for developers.
  - The vocabulary used everywhere else: tenant, app registration, authority, token, library.
  - Which scenarios it covers (sign in users, call APIs, protect your own APIs).
- **Relevance:** Start here. It gives the context for every other page in this list.

### 2. Authentication vs. authorization

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/authentication-vs-authorization>
- **About:** Explains the difference between *authentication* (proving who the user is) and *authorization* (deciding what that user may access), and how the Microsoft identity platform handles each.
- **What you take away:**
  - Authentication answers "who are you?", authorization answers "what are you allowed to do?".
  - Which protocol does which job: OpenID Connect for authentication, OAuth 2.0 for authorization.
  - Which token is used for which job (ID token versus access token).
- **Relevance:** This is the mental model behind the split in our own docs: sign-in is built, role checks (Admin/Marketer) are still to be built.

---

## Stage 2. Protocols

### 3. OAuth 2.0 and OpenID Connect protocols (map)

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols>
- **About:** A hub page for the protocols the platform supports. It lists the endpoints (authorize, token, discovery, and others), the grant types, and when to use each flow.
- **What you take away:**
  - The tenant-scoped endpoint layout (`/authorize`, `/token`, and so on).
  - Which flow fits which application type (web app, SPA, daemon, and so on).
  - Where to go for the detailed protocol reference of each flow.
- **Relevance:** Use it as the index page. Pages 5, 7 and 8 are the deep dives it points to.

### 4. How OpenID Connect works

- **Link:** <https://openid.net/developers/how-connect-works/>
- **About:** The vendor-neutral explanation from the OpenID Foundation. OpenID Connect (OIDC) is an interoperable authentication protocol built on top of OAuth 2.0 (RFC 6749 and RFC 6750). It lets a client verify a user's identity based on authentication performed by an authorization server, and obtain basic profile information in a standard, REST-like way.
- **What you take away:**
  - The roles in OIDC: end user, relying party (client), and OpenID provider.
  - The basic flow: send an authentication request, the provider authenticates the user, the client receives an ID token and validates it.
  - That OIDC is a *standard*, not a Microsoft feature, so the same concepts apply to any compliant provider.
- **Relevance:** Read this before the Microsoft-specific page so you can tell what is standard OIDC and what is Entra-specific.

### 5. OpenID Connect on the Microsoft identity platform

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc>
- **About:** Microsoft's implementation of OIDC as an extension to OAuth 2.0, used to sign in Microsoft Entra users. It documents the discovery document, the sign-in request and its parameters (including `scope=openid`, `nonce`, `response_type`, `response_mode`), the response, and sign-out.
- **What you take away:**
  - The OpenID configuration (discovery) document at `/.well-known/openid-configuration` and the signing keys it points to.
  - How to build a sign-in request and what comes back (an ID token, and optionally an authorization code).
  - How validation of the ID token and sign-out work.
- **Relevance:** This is the closest match to what `openid-client` does for us in the Express BFF. It is the page to use when debugging a sign-in request.

---

## Stage 3. Tokens

### 6. ID tokens

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/id-tokens>
- **About:** Describes the ID token issued by the Microsoft identity platform: a signed JWT that tells the *client application* who the user is. It lists the claims (`iss`, `aud`, `sub`, `oid`, `tid`, `preferred_username`, `name`, `roles`, `groups`, `nonce`, `exp`, and others) and shows how to validate the token.
- **What you take away:**
  - The ID token is for the client, not for an API. Do not send it to an API as a bearer token.
  - Which claims are stable identifiers (`oid` plus `tid`, or `sub`) and which are only display values.
  - The validation checklist: signature, issuer, audience, expiry, nonce.
- **Relevance:** Our BFF validates the ID token at the callback and builds the server-side session from its claims. The `roles` and `groups` claims here are the input to the authorization design (see items 14 and 15).

### 7. OAuth 2.0 authorization code flow (request an authorization code)

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow#request-an-authorization-code>
- **About:** The protocol reference for the authorization code grant. The linked section covers the first leg of the flow: the browser redirect to `/authorize` with `client_id`, `redirect_uri`, `scope`, `state`, and the PKCE parameters `code_challenge` and `code_challenge_method`, and the authorization code returned to the redirect URI. The rest of the page covers redeeming the code at `/token`.
- **What you take away:**
  - The exact parameters of the authorize request and which are required.
  - Why `state` (CSRF protection) and PKCE (code interception protection) are used.
  - How the code is exchanged for tokens, and the difference between confidential clients (use a secret or certificate) and public clients (PKCE only).
- **Relevance:** This is the flow Creative Studio uses end to end: `/auth/login` builds this request, `/auth/callback` receives the code and redeems it.

### 8. Refresh tokens

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens>
- **About:** Explains refresh tokens: long-lived credentials used to get new access tokens without asking the user to sign in again. It covers how they are issued (the `offline_access` scope), their lifetime, rotation, revocation, and which conditions invalidate them.
- **What you take away:**
  - A refresh token is as sensitive as a password. It must never reach the browser in a BFF design.
  - Refresh tokens are bound to the user and client and can be revoked (password change, admin action, policy).
  - Applications should handle a refresh failure by sending the user back through sign-in.
- **Relevance:** The BFF keeps refresh tokens server-side (encrypted in the Redis session store) and renews access tokens transparently. This page is the reference for that behavior and its failure modes.

---

## Stage 4. Libraries

### 9. Microsoft Authentication Library (MSAL) overview

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/msal-overview>
- **About:** Introduces MSAL, the family of libraries that acquire tokens from the Microsoft identity platform so an app can call Microsoft Graph, other Microsoft APIs, third-party APIs, or your own API. It lists the supported languages and platforms and the benefits (token caching, silent refresh, protocol handling).
- **What you take away:**
  - What a library does for you versus hand-writing HTTP calls to `/authorize` and `/token`.
  - The public client versus confidential client distinction.
  - Which MSAL library matches which app type (for example `msal-browser` for SPAs, `msal-node` for server apps).
- **Relevance:** Our current POC uses `openid-client` in the Express BFF rather than MSAL. The concepts carry over, and an earlier design in this repo used MSAL, so this page helps compare the two approaches.

### 10. Authentication flows supported by MSAL

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/msal-authentication-flows>
- **About:** A comparison of the grant types MSAL supports and the application types each is meant for: authorization code, client credentials, device code, implicit grant (do not use), on-behalf-of (OBO), username/password (ROPC), and integrated Windows authentication (IWA), plus the constraints of each.
- **What you take away:**
  - Authorization code is the default for user sign-in (SPAs must use PKCE).
  - Client credentials is for app-only, server-to-server access with no user.
  - OBO is for an API calling a downstream API as the signed-in user.
  - Implicit grant is legacy; use authorization code with PKCE instead.
- **Relevance:** Confirms why we chose authorization code with PKCE, and shows which flow to reach for if a background job ever needs app-only access.

---

## Stage 5. Portal setup

### 11. Register an application

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app>
- **About:** Step-by-step guide to registering an app in the Microsoft Entra admin center, choosing single-tenant or multitenant, and recording the identifiers you need (application/client ID, tenant/directory ID). It also covers adding credentials (certificate, client secret, or federated credential).
- **What you take away:**
  - Registration is what creates the app's identity in the tenant and what every token is issued for.
  - The supported account types setting decides who can sign in.
  - The values to copy into configuration: client ID, tenant ID, and the credential.
- **Relevance:** This is the portal configuration behind our `.env` values. Several of those settings are marked `TO VERIFY` in the integration docs because they live only in the portal.

### 12. Add a redirect URI

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri>
- **About:** How to add and manage redirect URIs on an app registration, and how to pick the right platform type (Web, Single-page application, or Mobile and desktop). A redirect URI is where Entra sends the user, with the authorization code, after sign-in.
- **What you take away:**
  - The redirect URI sent in the request must match a registered one exactly.
  - The platform type matters: a Web platform supports a client secret, a SPA platform enables CORS for the code redemption and requires PKCE.
  - Use HTTPS in production; `http://localhost` is the allowed exception for development.
- **Relevance:** A redirect URI mismatch is the most common sign-in failure (`AADSTS50011`). Check this page first when `/auth/callback` is not reached.

---

## Stage 6. Authorization

### 13. Permissions and consent overview

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/permissions-consent-overview>
- **About:** The foundational concepts of permissions and consent. It explains the two access scenarios (delegated access on behalf of a signed-in user, and app-only access without a user), the permission types, how delegated and application permissions compare, and how consent is given (user consent, administrator consent, and preauthorization).
- **What you take away:**
  - Delegated permissions are scopes; application permissions are app roles granted to the app itself.
  - The effective access of a delegated call is the *intersection* of what the app was granted and what the user can do.
  - Request only the permissions you need (least privilege).
- **Relevance:** Explains the scopes our backend requests and why an admin may need to grant consent for the tenant.

### 14. Quickstart: protect a web API

- **Link:** <https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-web-api-dotnet-protect-app>
- **About:** A hands-on quickstart that protects an ASP.NET web API using the Microsoft identity platform, with MSAL in the sample client. It walks through registering the API, exposing it (defining delegated scopes and application permissions as app roles), registering the client app, pre-authorizing the client, and optionally limiting sign-in to certain users.
- **What you take away:**
  - How an API publishes scopes and roles, and how a client is granted them.
  - What the API must do on each call: validate the access token, then check the scope or role.
  - How to limit access to specific users or groups (user assignment).
- **Relevance:** The sample is .NET, but the Entra portal steps (Expose an API, scopes, pre-authorization, assignment required) are the same for our Express API. Read it for the concepts, not the code.

### 15. Group claims and app roles in tokens

- **Link:** <https://learn.microsoft.com/en-us/security/zero-trust/develop/configure-tokens-group-claims-app-roles>
- **About:** A Zero Trust developer guidance article on driving authorization from tokens. It explains why putting security groups in tokens does not scale (group overage: when a user belongs to too many groups, the token carries no groups), and recommends instead defining *app roles* and assigning groups to those roles. It also shows how to verify and use roles in code.
- **What you take away:**
  - Prefer app roles over raw group claims for authorization.
  - Group overage is a real failure mode that must be handled.
  - How to check the `roles` claim in application code, applying least privilege.
- **Relevance:** This is the recommended basis for the proposed Admin/Marketer role model in Creative Studio. It is the last read because it builds on tokens (6), consent (13) and API protection (14).

---

## Adding a new link

To add a link, paste the URL into the chat. Each new entry is then:

1. Placed in the reading order (the numbering and the *At a glance* table are updated).
2. Documented with the same fields: **Link**, **About**, **What you take away**, **Relevance**.
3. Tagged with its stage (Foundations, Protocols, Tokens, Libraries, Portal setup, Authorization), or a new stage if none fits.
