# Security Policy & Architecture

## 1. Overview

The **FLAME University Academic Management System (AMS)** handles sensitive academic records, student biometric data, degree progress audits, faculty evaluations, and financial disbursement details. Maintaining rigorous confidentiality, integrity, and availability across all tiers—Node.js API Gateway, Rust microservices, PostgreSQL/MySQL data stores, and Redis cache clusters—is paramount.

---

## 2. Supported Versions

We release security patches and updates for the following versions:

| Version / Branch | Supported | Security Patch Cadence |
|:---|:---:|:---|
| `main` (Production) | :white_check_mark: | Immediate / Continuous |
| `v1.x` | :white_check_mark: | Critical patches within 48 hours |
| `< 1.0.0` (Legacy / Beta) | :x: | End of Life (Upgrade required) |

---

## 3. Reporting a Vulnerability

We deeply appreciate the efforts of security researchers and community members who help protect our academic ecosystem through responsible disclosure.

> [!CAUTION]
> **Do NOT create public GitHub issues or forum posts for security vulnerabilities.**

### 3.1 Reporting Channel
If you discover a security issue, vulnerability, or potential exploit:
1. **Email:** Send your report directly to **`jofreyjohnmrutu01@gmail.com`** and CC **`adminsctsc@flame.edu.in`**.
2. **Subject Line:** `[SECURITY] Potential Vulnerability in AcademicPlanning - <Component Name>`
3. **Report Contents:**
   - Detailed description of the vulnerability and attack vector.
   - Step-by-step reproduction instructions or a minimal Proof of Concept (PoC).
   - Affected endpoints, parameters, microservice, or UI components.
   - Assessment of impact (e.g., unauthorized data access, privilege escalation, denial of service).
   - Any proposed remediation or code suggestions.

### 3.2 Response SLAs & Disclosure Timeline
- **Initial Acknowledgment:** Within **24 hours**.
- **Triage & Severity Assessment:** Within **48 hours**.
- **Fix Development & Staging Verification:** Within **5–7 business days** (faster for high/critical vulnerabilities).
- **Public Disclosure:** Coordinated only after the patch has been deployed to production and confirmed stable.

---

## 4. Security Architecture & Threat Model

The platform employs a defense-in-depth security model across all architecture layers:

```
                      ┌─────────────────────────────────┐
                      │    Client Browser / SPA (Vite)  │
                      │  AES Encrypted Payloads (Crypto)│
                      └──────────────┬──────────────────┘
                                     │ HTTPS / WSS
                                     ▼
                      ┌─────────────────────────────────┐
                      │    Reverse Proxy (Cloudflare)   │
                      │       SSL/TLS Termination       │
                      └──────────────┬──────────────────┘
                                     │
                                     ▼
        ┌─────────────────────────────────────────────────────────────┐
        │                 Express.js API Gateway                      │
        │  • Helmet CSP & Security Headers   • Redis Rate Limiters    │
        │  • Dual JWT (HTTP-Only Cookie)     • Role-Based 2FA (TOTP)  │
        │  • RBAC Authorization              • Request Audit Logging  │
        └──────────────┬──────────────────────────────┬───────────────┘
                       │                              │
          X-Internal-Key Auth            X-Internal-Key Auth
          (Internal Loopback)            (Internal Loopback)
                       │                              │
                       ▼                              ▼
      ┌─────────────────────────────┐  ┌─────────────────────────────┐
      │  rust-photo-service (:8086) │  │  rust-comm-service (:8085)  │
      │  • Memory-safe Image Decode │  │  • Async SMTP Workers       │
      │  • Biometric Dimension Caps │  │  • Sanitized Templates      │
      │  • Zero-Copy Rust Handlers  │  │  • Audit Snapshot History   │
      └──────────────┬──────────────┘  └──────────────┬──────────────┘
                     │                                │
                     ▼                                ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                 Data Stores & Distributed State                  │
  │  • PostgreSQL (Academic & Audit)   • MySQL (Student Tracking)    │
  │  • Redis (Sessions / Rate Limits)  • Rayon Native Rust N-API     │
  └──────────────────────────────────────────────────────────────────┘
```

### 4.1 Authentication & Session Management
- **Dual JWT Token Pipeline:**
  - Standard JSON Web Tokens (JWT) are signed with strong cryptographic secrets (`JWT_SECRET`) and issued with short expiration windows.
  - Access tokens are transmitted either via the standard `Authorization: Bearer <token>` header or extracted from secure, `HttpOnly`, `SameSite=Strict` cookies (`req.cookies.accessToken`) to protect against Cross-Site Scripting (XSS) token harvesting.
- **Google OAuth2 & Service Accounts:**
  - Administrative synchronization with Google Sheets utilizes Google OAuth2 with secure offline refresh token persistence in PostgreSQL (`app.users.refresh_token`).
  - Refresh tokens are queried only by backend routines and never exposed over client-facing APIs.
- **Multi-Factor Authentication (MFA / 2FA):**
  - Granular, per-role 2FA enforcement via `RoleSetting` rules.
  - Supports Time-based One-Time Passwords (TOTP via RFC 6238 compliant `speakeasy`), QR code onboarding, and dynamic alphanumeric Email OTPs with 10-minute expiration.

### 4.2 Cryptographic Controls & Data Privacy
- **Credential Storage:** Passwords are never stored in plaintext. They are salted and hashed using `bcrypt` with industry-standard cost factors.
- **Payload Encryption in Transit:** Critical authentication requests (e.g., student and administrator credentials) can be encrypted client-side using symmetric AES (`CryptoJS`) prior to network transit, preventing eavesdropping even on untrusted intermediate networks.
- **Internal Microservice Isolation:**
  - High-throughput services (`rust-photo-service` and `rust-comm-service`) bind strictly to `127.0.0.1` (loopback) and are never exposed directly to the public internet.
  - All inter-service proxy calls between Node.js and Rust require a pre-shared cryptographic header: `X-Internal-Key`. Requests lacking a valid matching key are rejected with `401 Unauthorized`.

### 4.3 Network & DoS Protections
- **Distributed Rate Limiting:**
  - Built with `express-rate-limit` coupled with a Redis backing store (`rate-limit-redis`).
  - `globalLimiter`: Enforces per-IP request thresholds across all public and authenticated endpoints.
  - `authLimiter`: Strict thresholding applied to `/api/auth/*` routes to stop dictionary and credential-stuffing attacks.
- **HTTP Header Hardening:**
  - `helmet` middleware configures standard defensive HTTP headers:
    - Content-Security-Policy (CSP) restricting scripts, styles, and font origins.
    - `X-Frame-Options: SAMEORIGIN` (prevents clickjacking).
    - `X-Content-Type-Options: nosniff`.
    - Strict Referrer-Policy and HSTS enforcement in production.

### 4.4 Biometric & Sports Attendance Integrity
- **Physical Device Integration:** Ingests biometric punch data from eSSL biometric devices.
- **Immutable Attendance Overrides:**
  - Any manual override to biometric attendance is restricted to authorized roles (`admin`, `SportsFaculty`, `SportsVisitingFaculty`).
  - Every modification creates an immutable audit record in `SportsAttendanceOverride`, storing the executing `user_id`, previous status, new status, timestamp, and a mandatory enumerated reason code (`Medical exemption`, `Fingerprint did not work`, `Biometric device error`, `Late arrival`).

### 4.5 File Upload & Media Sanitization
- **Strict MIME & Magic Byte Validation:**
  - Photo uploads (e.g., for student ID cards and portal validation) are screened for permitted image encodings (`image/jpeg`, `image/png`).
  - The Rust photo microservice decodes image headers natively using Rust's memory-safe image parser to defend against polyglot file attacks, buffer overruns, or decompression bombs.
- **Storage Boundary Defense:**
  - File paths are strictly validated using alphanumeric checks (`/^[\w-]+$/`) to eliminate directory traversal attacks (`../`).
  - Upload sizes are hard-capped (e.g., 1MB–30MB depending on endpoint purpose) before hitting filesystem storage.

---

## 5. Security Checklist for Developers & Operators

When contributing to or hosting this application:
- [ ] Never commit `.env` files or API secrets into git. Ensure `.gitignore` is maintained.
- [ ] Rotate `JWT_SECRET`, `INTERNAL_API_KEY`, and database credentials periodically.
- [ ] Ensure Redis and database ports (`5432`, `3306`, `6379`) are bound to private networks or loopback interfaces.
- [ ] Always validate input parameters using parameterized Sequelize/SQLx queries to prevent SQL injection.
- [ ] Run `cargo audit` in Rust microservices and `npm audit` in Node.js services prior to deploying releases.
