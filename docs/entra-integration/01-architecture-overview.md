# Part 00 – Architecture & Overview

**Chapter 1. Introduction and business context**

*Audience: everyone. Architects and Project Managers should read all of it. Developers can skim 1.1 and focus on 1.3 and 1.5.*

[← Index](README.md) · [Next: Part 01 – Entra ID Fundamentals →](01-entra-fundamentals.md)

---

## Executive summary

Trulieve Creative Studio is an internal application that employees use to manage campaign content. We are moving its sign-in to **Microsoft Entra ID** so that employees log in with the same corporate account they use everywhere else, and so that Creative Studio never stores or handles passwords.

The solution has four moving parts:

- A **React** frontend that shows the interface.
- An **Express backend** (a *Backend-for-Frontend*, BFF) that performs the sign-in with Microsoft on the employee's behalf and keeps all credentials server-side.
- **Redis**, which holds the employee's server-side session.
- **Microsoft Entra ID**, which proves who the employee is.

### Where we are today

| Capability | Status | Detail |
|---|---|---|
| Employee signs in with Microsoft (OIDC Authorization Code + PKCE) | `IMPLEMENTED` | Working locally. Covered by automated tests. Not yet validated in a Trulieve tenant. |
| Server-side session in Redis, browser holds only a random cookie | `IMPLEMENTED` | 8-hour absolute lifetime. |
| Token refresh without re-login | `IMPLEMENTED` | Exercised by a demo endpoint only. |
| Application sign-out | `IMPLEMENTED` | Destroys the Redis session and clears the cookie. |
| Microsoft (SSO) sign-out | `NOT IMPLEMENTED` | After sign-out the Microsoft session remains, so signing back in is silent. |
| Admin and Marketer roles | `NOT IMPLEMENTED` | Roles are not read from the token. No role check exists anywhere. |
| State and brand restrictions | `NOT IMPLEMENTED` | A design is proposed in [Chapter 6](04-authorization-and-security.md). A business decision is needed. |
| Production tenant and app registration | `TO VERIFY` | The POC uses a single registration named "Trulieve studio Demo". Its owning tenant must be confirmed. |
| QA, Staging, Production environments | `NOT IMPLEMENTED` | Only local development is configured. |
| Security hardening | `PARTIAL` | A critical logging issue (F-01) must be fixed before any shared environment. See [Appendix D](07-appendices.md#appendix-d--implementation-status-and-findings-register). |

**Bottom line for decision makers:** *authentication* is close to done; *authorization* (who may do what) is the main remaining body of work, and it needs a business decision about where state and brand permissions are managed (Question Q-04 in [1.6](#16-open-questions-and-dependencies)).

```mermaid
flowchart LR
    E["Employee<br/>(browser)"] --> R["React frontend<br/>UI only, no tokens"]
    R <-->|"HTTPS + HttpOnly cookie"| X["Express BFF<br/>sign-in, session, authorization"]
    X <-->|"OIDC"| M["Microsoft Entra ID<br/>identity and tokens"]
    X <--> S[("Redis<br/>sessions")]
    X -.->|"future"| I["Monday.com · AI · AEM<br/>separate credentials"]
```

---

## 1.1 What is Microsoft Entra ID?

*Audience: readers who have never worked with Entra ID. Everything here is **Concept**.*

### 1.1.1 The short version

> **Concept** – **Microsoft Entra ID** (formerly Azure Active Directory, or Azure AD) is Microsoft's cloud identity and access management service. It holds an organization's employee identities, verifies them (password, multi-factor authentication, passkeys), applies access rules (such as Conditional Access), and issues **digitally signed tokens** that applications trust as proof of identity.

Think of it as the company's front desk. Instead of every application running its own security desk with its own list of badges, every application sends visitors to the one front desk, which checks the badge once and hands back a signed pass.

### 1.1.2 The problem it solves

Without a central identity provider, every application must:

- store passwords (and be responsible if they leak);
- build password reset, lockout, and MFA;
- be told, manually, when someone joins or leaves;
- keep its own audit trail.

With 20 applications, an employee has 20 passwords and a departing employee has 20 accounts to disable. Entra ID collapses that into one identity, one set of security policies, and one place to disable an account.

### 1.1.3 Core ideas, in plain language

| Idea | What it means | Creative Studio example |
|---|---|---|
| **Identity management** | Creating, maintaining, and removing digital identities, and controlling what they can reach. | HR hires a marketer; IT creates one directory account; that account can open Creative Studio. |
| **Authentication (AuthN)** | Proving *who you are*. | The employee types their password and approves an MFA prompt. |
| **Authorization (AuthZ)** | Deciding *what you may do* after we know who you are. | A Marketer may edit Florida content; only an Admin may manage all states. |
| **Single Sign-On (SSO)** | Sign in once, reach many applications without signing in again. | An employee already signed in to Outlook opens Creative Studio and is not asked for a password. |
| **Federation** | One system trusting another's proof of identity. | Creative Studio trusts Entra ID's signed tokens instead of checking passwords itself. |

### 1.1.4 How Entra ID manages employees, applications and permissions

| Entra object | Purpose | Where it matters for us |
|---|---|---|
| **Users** | One per employee (and guest). Holds credentials, MFA methods, status (enabled or disabled). | The people who sign in. |
| **Groups** | Collections of users, used to apply the same access or policy to many people. | A possible way to manage who is a Marketer (see [6.4](04-authorization-and-security.md#64-creative-studio-permission-model)). |
| **App registrations** | The *definition* of an application: its ID, redirect URIs, credentials, app roles. | "Creative Studio" is registered once. |
| **Enterprise applications** | The *tenant-local instance* of an application: who is assigned, sign-in logs, policies. | Where an admin assigns employees to the Admin or Marketer role. |
| **Tokens** | Signed documents issued after sign-in. | The proof our backend receives. |
| **Conditional Access** | Policy engine: require MFA, block risky sign-ins, require compliant devices. | Applied by Trulieve IT. Creative Studio inherits it with no code. |

### 1.1.5 Term glossary (starter set)

| Term | Meaning | Creative Studio example |
|---|---|---|
| Identity | A digital representation of a person or service. | A Trulieve employee. |
| Tenant | An organization's dedicated instance of Entra ID: its directory. | Trulieve's directory. |
| User | An identity inside a tenant. | An employee logging in. |
| App registration | An application's identity and configuration in Entra. | Creative Studio. |
| Enterprise application | The application's local instance (service principal) in a tenant. | Where roles are assigned to people. |
| Authentication | Verifying who someone is. | Employee signs in. |
| Authorization | Determining what they can access. | Admin vs Marketer. |
| Token | A digitally signed security credential. | Proof of identity or of API access. |
| Claim | A statement inside a token about the user. | `name`, `oid`, `roles`. |
| Scope | A permission an application asks for. | `openid`, `profile`. |
| App role | A named permission group defined by the application. | `Admin`, `Marketer`. |
| Redirect URI | The exact URL Entra sends the browser back to after sign-in. | `https://…/auth/callback`. |
| BFF | Backend-for-Frontend: a server component that does the sign-in so the browser never holds tokens. | The Express API. |

A fuller glossary is in [Appendix A](07-appendices.md#appendix-a--glossary).

### 1.1.6 Entra ID versus building our own username and password system

| Concern | Own login system | Microsoft Entra ID |
|---|---|---|
| Password storage and breach liability | We hold password hashes. A breach is our incident. | Microsoft holds credentials. We never see a password. |
| Multi-factor authentication | We must build and maintain it. | Built in, enforced centrally. |
| Password reset, lockout, risk detection | Build it ourselves. | Provided, including risk-based sign-in controls. |
| Employee onboarding | Create an account in every app. | Account exists the day IT creates it; assign the app. |
| Employee offboarding | Remember to disable every app account. | Disable one account (but see [8.2](04-authorization-and-security.md#82-what-happens-when-an-employee-leaves-or-is-disabled) for how fast that reaches us). |
| Security policy (location, device, risk) | Per-app, inconsistent. | One Conditional Access policy set for all apps. |
| Audit trail | Per-app. | Central sign-in logs. |
| Developer effort | High and security-critical. | Integration work only. |
| Future enterprise apps | Another login system each time. | Same identity, same SSO. |

> **Concept** – What Entra ID does **not** do for us: it does not know what "Florida content" is, and it does not sign employees in to Monday.com, an AI provider, or Adobe Experience Manager. Those need their own credentials and authorization. This is why [Chapter 6](04-authorization-and-security.md) exists.

---

## 1.2 Why are we integrating Entra ID into Creative Studio?

*Audience: architects and project managers.*

| # | Business reason | What we get | How Creative Studio realizes it | Status |
|---|---|---|---|---|
| 1 | **Centralized employee authentication** | One corporate login. | Express redirects to Entra; no local login form. | `IMPLEMENTED` |
| 2 | **No application-specific passwords** | Nothing to leak, reset, or rotate. | The only secrets we hold are the app's own client secret and encryption key. | `IMPLEMENTED` |
| 3 | **Inherit organizational security policy** | MFA, Conditional Access, risk blocking apply automatically. | Controlled in Entra by Trulieve IT. No code change needed. | `TO VERIFY` (policy is set by Trulieve IT) |
| 4 | **Role-based access control** | Different employees see and do different things. | Entra **app roles** (Admin, Marketer) plus application-owned state/brand permissions. | `NOT IMPLEMENTED` |
| 5 | **Control access to functionality** | Restricting a person to their states and brands. | Backend enforcement on every protected endpoint. | `NOT IMPLEMENTED` |
| 6 | **Support future enterprise integrations** | Same identity can reach other internal apps and, if needed, Microsoft Graph. | Standard OIDC registration, tenant-specific authority. | `IMPLEMENTED` (foundation) |
| 7 | **Easier onboarding and offboarding** | IT manages one account. | Assign the user to the enterprise application. Disable in Entra to remove access. | `PARTIAL` (offboarding latency up to 8 hours today; see [8.2](04-authorization-and-security.md#82-what-happens-when-an-employee-leaves-or-is-disabled)) |

---

## 1.3 What are we trying to achieve?

The expected outcome, step by step, with today's status.

| # | What happens | Component | Status |
|---|---|---|---|
| 1 | An employee opens Creative Studio. | React | `IMPLEMENTED` |
| 2 | They are redirected to Microsoft Entra ID to authenticate. | React → Express `/auth/login` → Entra | `IMPLEMENTED` |
| 3 | Entra validates their identity (password, MFA, Conditional Access). | Entra | `IMPLEMENTED` (by Entra) |
| 4 | Entra returns an authorization response (a one-time code) to the registered callback. | Entra → Express `/auth/callback` | `IMPLEMENTED` |
| 5 | The Express backend validates it, exchanges the code for tokens, and creates a secure application session. | Express + Redis | `IMPLEMENTED` |
| 6 | The backend determines the user's roles and permissions. | Express | `NOT IMPLEMENTED` |
| 7 | The frontend shows functionality based on those permissions. | React | `NOT IMPLEMENTED` |
| 8 | Backend APIs independently enforce authorization on every call. | Express | `NOT IMPLEMENTED` (only "is there a valid session?" is enforced) |

Steps 1–5 are *authentication* ("who are you?"). Steps 6–8 are *authorization* ("what may you do?"). The two are documented in separate chapters on purpose.

### Definition of done for the integration

The Entra integration is complete when all of the following hold:

1. An assigned Trulieve employee signs in to Creative Studio in every environment with their corporate account and MFA.
2. An unassigned or disabled account cannot sign in or cannot keep a session beyond the agreed offboarding window.
3. The backend knows each user's role (Admin or Marketer) from a validated token, and rejects users with no recognized role.
4. Every protected endpoint returns `401` when unauthenticated and `403` when authenticated but not permitted.
5. A Marketer can only reach their assigned states and brands, enforced on the backend.
6. No secret, token, or authorization code is ever written to a log.
7. Each environment has its own app registration, redirect URIs, and credentials, with secrets in a managed secret store.
8. The document you are reading matches the code.

---

## 1.4 Scope, assumptions and non-goals

### In scope

- Employee sign-in and sign-out for Creative Studio using Microsoft Entra ID (OIDC).
- Server-side session management.
- Role and permission enforcement (Admin, Marketer, state/brand) — **designed, not built**.
- Environment configuration and operations for the above.

### Assumptions

| # | Assumption | Source |
|---|---|---|
| A-1 | Creative Studio is for **internal employees of one organization** (single tenant). | `.cursor/rules/auth.mdc` |
| A-2 | Stack is React + TypeScript frontend and Node.js + Express + TypeScript backend as a BFF. | `.cursor/rules/project.mdc`, `TECHSTACK.md` |
| A-3 | Redis is the session store. | `apps/api/src/server.ts` |
| A-4 | Roles are **Admin** and **Marketer**. States include FL, GA, AZ, TX. *Examples supplied by the business; the full list is to be confirmed (Q-05).* | Project brief |
| A-5 | Monday.com, AI providers and AEM are **separate integrations with separately managed credentials**. Entra sign-in does not authenticate to them. | `.cursor/rules/project.mdc` |

### Non-goals (explicitly out of scope)

- Implicit flow, Resource Owner Password Credentials, SAML, WS-Federation.
- Microsoft Graph permissions (unless a separate feature needs them).
- Multi-tenant or customer-facing sign-in.
- Monday.com, AI, and AEM integration logic.

---

## 1.5 Design decision register

Each decision gets an ID so it can be cited in reviews and tickets. Detailed reasoning lives in the chapter named in the last column.

| ID | Decision | Alternatives considered | Status | Detail |
|---|---|---|---|---|
| **D-01** | Use Microsoft Entra ID as the only identity provider for employees. | Application-local passwords; another IdP. | Accepted | [1.1.6](#116-entra-id-versus-building-our-own-username-and-password-system) |
| **D-02** | Express acts as a **confidential-client BFF**; React never holds tokens or secrets. | SPA with MSAL.js and bearer tokens in the browser (the earlier POC). | Accepted, implemented | [4.2](02-creative-studio-integration.md#42-why-are-we-using-a-backend-for-frontend-bff) |
| **D-03** | **Authorization Code Flow with PKCE (S256)**, `state` and `nonce`, over OpenID Connect. | Implicit flow; code flow without PKCE. | Accepted, implemented | [4.3](02-creative-studio-integration.md#43-why-authorization-code-flow-with-pkce) |
| **D-04** | **Single-tenant** authority using the tenant GUID. Never `common` or `organizations`. | Multi-tenant authority. | Accepted, implemented | [3.1](01-entra-fundamentals.md#31-what-is-a-microsoft-entra-tenant) |
| **D-05** | Use **`openid-client`** (a generic, certified OIDC library) rather than MSAL Node. | MSAL Node `ConfidentialClientApplication`. | Accepted for the POC. **Architects should confirm**, because Microsoft recommends its own libraries. | [5 – Step 5](03-implementation-guide.md#step-5--oidc-integration) |
| **D-06** | **Opaque server-side sessions in Redis**; the browser holds only a random session ID in an HttpOnly cookie. | Signed JWT session cookie; in-memory sessions. | Accepted, implemented | [7.3](03-implementation-guide.md#73-redis-session-management) |
| **D-07** | Tokens stored in Redis are **encrypted with AES-256-GCM, bound to the session ID**. | Plaintext tokens; no token storage. | Accepted, implemented | [7.3](03-implementation-guide.md#73-redis-session-management) |
| **D-08** | Request `offline_access`; refresh **on demand, server-side**; refresh does **not** extend the session; **8-hour absolute** lifetime. | No refresh token; sliding expiry. | Accepted, implemented. The *purpose* of refresh needs clarifying (F-06). | [7.2](03-implementation-guide.md#72-refreshing-access-tokens) |
| **D-09** | Use a **client secret** for the POC; move to a **certificate or federated credential** for production. | Secret everywhere. | Proposed | [8.1](04-authorization-and-security.md#81-security-controls-overview) |
| **D-10** | **Authorization model:** Entra **app roles** (Admin, Marketer) for the coarse role; **application-owned data** for state/brand permissions; deny by default. | App role per state; one Entra group per state/brand; roles only. | Proposed. **Needs business confirmation (Q-04).** | [6.4](04-authorization-and-security.md#64-creative-studio-permission-model) |
| **D-11** | Set **Assignment required? = Yes** on the enterprise application. | Allow any tenant user, rely on app logic alone. | Proposed | [6.3](04-authorization-and-security.md#63-user-to-role-assignment) |
| **D-12** | Sign-out = destroy local session **and** redirect through Entra's `end_session_endpoint`. | Local sign-out only (current). | Proposed | [7.4](03-implementation-guide.md#74-logout) |
| **D-13** | **Separate app registration per environment**; production registration lives in the Trulieve production tenant. | One shared registration. | Proposed | [3.5](01-entra-fundamentals.md#35-creating-the-creative-studio-app-registration), [9](05-deployment-and-operations.md#9-environment-configuration-and-deployment) |
| **D-14** | **Offboarding strategy**: how quickly a disabled employee loses access (session revalidation, kill-switch). | Accept up to 8 hours. | **Open** | [8.2](04-authorization-and-security.md#82-what-happens-when-an-employee-leaves-or-is-disabled) |

---

## 1.6 Open questions and dependencies

*For project managers: these are the items most likely to block or reshape work. "Owner" is the role best placed to answer, not an assignment.*

| ID | Question | Why it matters | Likely owner | Blocks |
|---|---|---|---|---|
| **Q-01** | Which Entra tenant is the **production** identity directory, and who administers it? | The production app registration and role assignments must be created there. | Trulieve IT | Production, D-13 |
| **Q-02** | The POC tenant `3c3d4819-ce23-4195-aa46-2e199977680e` (named in project notes): whose tenant is it, and is it approved for QA? | A personal or trial tenant must not become the production directory. | Project lead | D-13 |
| **Q-03** | Does the Trulieve tenant have **Entra ID P1 or P2**? | Group-based assignment of users to roles, and Conditional Access, need P1 or P2. | Trulieve IT | D-10, D-11 options |
| **Q-04** | What is the **source of truth for state and brand entitlements**: Entra groups, an application database, or another system? Who administers it? | Defines the whole authorization data model. | Business owner + Architect | Chapter 6 build |
| **Q-05** | What is the full list of **states and brands**? Are there roles besides Admin and Marketer? | Role and permission model completeness. | Business owner | Chapter 6 build |
| **Q-06** | What hosting platform and domains will web, API and Redis use per environment? | Cookies require the web and API to be **same-site**; the redirect URIs depend on the domains. | Architect + DevOps | QA, Staging, Production |
| **Q-07** | Which **secret store** will hold the client credential and encryption key, and who rotates them? | Required before any shared environment. | DevOps + Security | All non-local environments |
| **Q-08** | Which **Conditional Access / MFA** policies apply to Creative Studio? | Determines sign-in behavior and some error cases. | Trulieve IT + Security | Go-live |
| **Q-09** | What is the acceptable **time from account disable to loss of access**? | Drives D-14 (session revalidation or revocation). | Security | Chapter 8 |
| **Q-10** | Must signing out of Creative Studio also sign the employee out of Microsoft (shared devices)? | Drives D-12 and the post-logout redirect URI. | Security + Product | Step 10 |
| **Q-11** | Will Monday.com, AEM or AI integrations need **per-user delegated identity**, or only service credentials? | Decides whether we ever need On-Behalf-Of tokens or a Creative Studio API scope. | Architect | F-06, Chapter 11 |
| **Q-12** | Is an **8-hour absolute** session right? Is an **idle timeout** needed? | Usability versus security. | Security + Product | Step 8 |
| **Q-13** | What **audit logging** is required (sign-ins, permission changes) and for how long? | Retention and log design. | Security + Compliance | Chapter 8 |
| **Q-14** | Are **guests, contractors or agency users** allowed? | Affects account types, `tid` checks, and role assignment. | Business owner + Trulieve IT | Chapter 3, 6 |

[← Index](README.md) · [Next: Part 01 – Entra ID Fundamentals →](01-entra-fundamentals.md)
