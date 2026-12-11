# Trulieve Creative Studio – Microsoft Entra ID Integration

**Authentication, Authorization, Architecture and End-to-End Implementation Guide**

| | |
|---|---|
| Document type | Technical Design Document (TDD) and implementation guide. A living document, versioned with the code. |
| Version | 0.2, draft for stakeholder review |
| Date | 11 December 2026 |
| Applies to | Creative Studio authentication POC: React (Vite) + Express 5 BFF + Redis + Microsoft Entra ID |
| Verified against | `entra-sample` working tree on 4 Dec 2026. API typecheck clean, 61/61 API tests and 15/15 web tests passing. See [baseline note](#baseline-note-read-this-first). |
| Audience | Architects, Project Managers, Frontend Developers, Backend Developers, Security reviewers |

---

## Baseline note (read this first)

Three facts about the baseline affect how far you can trust any statement in this document.

1. **The BFF implementation is not committed.** The last commit on `main` (`b85f7b9`) is the *earlier* MSAL (React) + NestJS design. The Express BFF described here exists only as staged/unstaged changes in the working tree. Commit it before treating it as a baseline (finding F-15 in [Appendix D](07-appendices.md#appendix-d--implementation-status-and-findings-register)).
2. **Authentication is built. Authorization is not.** Sign-in, callback, PKCE, session, token refresh and local logout exist and are tested. Role checks (Admin/Marketer), state/brand restrictions, and 403 responses do **not** exist yet. [Chapter 6](04-authorization-and-security.md#6-authorization-and-role-based-access-control-rbac) is therefore a *proposed design*, not a description of code.
3. **The Entra portal configuration could not be inspected.** Values that live only in the Entra admin center (platform type, supported account types, app roles, "Assignment required?", secret expiry) are marked `TO VERIFY`. A fill-in checklist is in [Appendix B.3](07-appendices.md#b3-entra-as-built-record-fill-in).

Every section carries a status tag so you can tell fact from intent:

| Tag | Meaning |
|---|---|
| `IMPLEMENTED` | Exists in the working tree and is covered by the code references given. |
| `PARTIAL` | Some of it exists; the gap is stated. |
| `NOT IMPLEMENTED` | Not in the code. The text describes the intended behavior. |
| `PROPOSED` | A recommendation awaiting a decision. |
| `TO VERIFY` | Depends on tenant/portal/ops state that must be confirmed by someone with access. |

---

## How to read this document

Each statement is labelled with one of three block types, so Microsoft's general behavior is never confused with what Creative Studio does.

> **Concept** – General Microsoft Entra / OAuth 2.0 / OpenID Connect behavior. True for any application.

> **Our implementation** – What Creative Studio does today, with file and function references.

> **Design decision `D-nn`** – Why we chose this approach, and what we rejected. IDs are listed in [Chapter 1.5](00-architecture-overview.md#15-design-decision-register).

### Reading paths by role

| Role | Start here | Then read | You can skip |
|---|---|---|---|
| **Project Manager** | [00 – 1.3, 1.5, 1.6](00-architecture-overview.md) | [Appendix D](07-appendices.md#appendix-d--implementation-status-and-findings-register) | Parts 01 and 03 detail |
| **Architect** | [00](00-architecture-overview.md), [02](02-creative-studio-integration.md) | [04 – Ch 6, Ch 8](04-authorization-and-security.md), [01 – 2.5, 3.4](01-entra-fundamentals.md) | Step-level detail in 03 |
| **Backend developer** | [02](02-creative-studio-integration.md), [03](03-implementation-guide.md) | [04](04-authorization-and-security.md), [07 – Appendix B, C](07-appendices.md#appendix-b--configuration-reference) | 01 – 3.2 (tenant creation) |
| **Frontend developer** | [00 – 1.3](00-architecture-overview.md), [02 – 4.1, 4.4](02-creative-studio-integration.md) | [03 – Step 13](03-implementation-guide.md#step-13--frontend-integration), [04 – 6.4](04-authorization-and-security.md#64-creative-studio-permission-model), [07 – C.1](07-appendices.md#c1-http-api) | Token internals |
| **Security reviewer** | [04 – Ch 8](04-authorization-and-security.md#8-security-considerations), [Appendix D](07-appendices.md#appendix-d--implementation-status-and-findings-register) | [02 – 4.2, 4.3](02-creative-studio-integration.md), [03 – Ch 7](03-implementation-guide.md#7-token-lifecycle-and-session-management) | Tenant creation |
| **New team member** | Read in order: 00, 01, 02, 03 | – | – |

## Chapter map

The numbering follows the agreed outline, so a reference such as "section 6.4" is stable. Chapters are grouped into five parts plus appendices.

| Part | File | Chapters |
|---|---|---|
| **00 – Architecture & Overview** | [00-architecture-overview.md](00-architecture-overview.md) | 1. Introduction and business context (1.1 What is Entra ID, 1.2 Why, 1.3 Goals, 1.4 Scope, 1.5 Decisions, 1.6 Open questions) |
| **01 – Entra ID Fundamentals** | [01-entra-fundamentals.md](01-entra-fundamentals.md) | 2. Authentication fundamentals (AuthN/AuthZ, OAuth 2.0, OIDC, tokens, flows). 3. Entra architecture (tenant, tenant creation, app registration, app registration vs enterprise application, creating the Creative Studio registration) |
| **02 – Creative Studio Integration** | [02-creative-studio-integration.md](02-creative-studio-integration.md) | 4. Proposed architecture (components, why BFF, why PKCE, login sequence) |
| **03 – Implementation Guide** | [03-implementation-guide.md](03-implementation-guide.md) | 5. Implementation walkthrough (14 steps). 7. Token lifecycle and session management |
| **04 – Authorization & Security** | [04-authorization-and-security.md](04-authorization-and-security.md) | 6. Authorization and RBAC (6.1 What is RBAC, 6.2 App roles, 6.3 User-to-role assignment, 6.4 Permission model). 8. Security considerations (8.2 Offboarding, 8.3 Secrets, credentials and local environment variables, 8.8 Threat model, 8.10 Least privilege) |
| **Appendices** | [07-appendices.md](07-appendices.md) | A Glossary. B Configuration reference. C API and code reference. D Status and findings register. E Microsoft references |

Chapter 7 sits in Part 03 and Chapter 12 (documentation standards) is the "Documentation standards" section below, because both are more useful next to the material they govern.

Chapters 9 (deployment), 10 (testing and troubleshooting) and 11 (future enhancements) are not part of this document set. Section numbers were **not** renumbered, so the gaps are intentional: Chapter 6 ends at 6.4, and Chapter 8 contains 8.2, 8.3, 8.8 and 8.10 only.

## Documentation standards

These rules apply to every contributor.

1. **Concept before implementation.** Explain what a thing is and why Entra needs it before showing the setting. Example: explain a redirect URI first, then show where we register it.
2. **Three diagram types in every chapter that needs them.** Architecture (components), sequence (exact protocol interactions), authorization (how a decision is evaluated). All diagrams are Mermaid, so they diff in Git and render in GitHub, VS Code and Cursor.
3. **Screenshots for portal steps.** Tenant creation, app registration, authentication, API permissions, app roles, enterprise application assignments, sanitized token claims. Where a screenshot is wanted, the text carries a numbered placeholder (S-nn) that names what to capture and what to redact. No screenshots and no screenshot manifest are kept in this folder at present, so every placeholder is still to be captured.
4. **Code references for every implementation statement.** File, function, and (in Appendix C) line numbers. Line numbers drift; function names are the stable anchor.
5. **Use the three labels** (Concept, Our implementation, Design decision) and the five status tags.
6. **Never put secrets in this document.** Client secrets, encryption keys, tokens, authorization codes and session IDs must not appear, even from test accounts. Tenant IDs and client IDs are identifiers, not secrets.
7. **Update the document in the same pull request as the code.** A change to `auth.routes.ts`, `env.ts` or the Entra registration should update the matching chapter and the status tags.

## Review workflow

| Reviewer | Validates | Signs off on |
|---|---|---|
| Architect | Design decisions, trust boundaries, the authorization model | Chapters 1.5, 4, 6, 8 |
| Backend developer | Accuracy of code references and step-by-step instructions | Chapters 5, 7, Appendix B and C |
| Frontend developer | Login state handling and how the permission model reaches the UI | Chapter 5 (Step 13), 6.4 |
| Project Manager | Scope, status, dependencies, open decisions | Chapters 1.3, 1.6, Appendix D |
| Security reviewer | Offboarding, secrets and local configuration, threat model, findings register | Chapter 8, Appendix D |

## Known drift in other project documents

Other files in the repository disagree with the code. This document follows the **code**. The drift is listed so nobody is surprised.

| Document | Says | Code does |
|---|---|---|
| `README.md` (repo root) | "The access token and ID token are dropped after validation. Only the refresh token is kept." | Both the **access token** and refresh token are stored (encrypted). Only the ID token is dropped. |
| `README.md` | "Not built yet: using the refresh token to renew anything" | `TokenService` refreshes on demand. |
| `README.md` troubleshooting | "Dashboard says 'You are not signed in'. Expected for now: sessions are not built yet." | Sessions are built. |
| `.cursor/rules/auth.mdc`, `entra-auth-guide/auth.md` | Callback on port `4000`; scope `openid profile` or `openid profile email` | Port `3000`; scope `openid profile offline_access`. |
| `.cursor/rules/auth.mdc` | Validate the ID token "Signature using keys from discovered JWKS" | The library validates `iss`, `aud`, `exp`, `nonce` but **not** the JWS signature for a token received directly from the token endpoint (permitted by OIDC Core; see [2.3](01-entra-fundamentals.md#23-what-is-openid-connect-oidc) and finding F-05). |
| `apps/web/.env.local`, `apps/api/.env.local` | `VITE_ENTRA_*`, `ENTRA_API_CLIENT_ID`, "exposes access_as_user" | Leftovers from the MSAL/NestJS design. Neither is read by the BFF code. |

## Change log

| Version | Date | Change |
|---|---|---|
| 0.2 | 2026-12-11 | Removed Part 05 (deployment and operations), Part 06 (roadmap) and the screenshot manifest from the document set. In Part 04, removed 6.5 (frontend vs backend authorization and the test matrix), 8.1 (security controls overview), 8.4 to 8.7 (cookies, CSRF, XSS, logging) and the "what Creative Studio does today" and "mitigations" subsections of 8.2. Added the local environment variable reference under 8.3. This README updated to match; section numbers were not renumbered. |
| 0.1 | 2026-12-04 | First complete draft. Verified against working tree and Microsoft Learn. Authorization chapter is a proposal. No Entra portal screenshots yet (S-22 and S-23 UI screenshots captured). Parts 06, 07 and the screenshot manifest added; all Mermaid diagrams render and all internal links resolve. |
