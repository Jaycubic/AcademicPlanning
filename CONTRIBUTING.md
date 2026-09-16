# Contributing to FLAME University Academic Management System (AMS)

Thank you for your interest in contributing to the **FLAME University Academic Management System (AMS)**. This document outlines our development workflows, code standards, and pull request procedures.

---

## 1. Code of Conduct

We are committed to providing a respectful, welcoming, and productive environment for all contributors. All participants are expected to adhere to standard professional etiquette, communicate with empathy, and uphold academic data confidentiality and integrity.

---

## 2. Licensing Notice

> [!IMPORTANT]
> This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)**.
> By contributing code, documentation, or other assets to this repository, you agree that your contributions will be licensed under the terms of the GNU General Public License v3.0.

---

## 3. Getting Started

### 3.1 Prerequisites
Before you begin, ensure you have the following installed locally:
- **Node.js**: v18.0.0 or higher
- **Rust Toolchain**: 1.70.0+ (stable channel) with `cargo`
- **PostgreSQL**: v14+
- **MySQL**: v8.0+
- **Redis**: v6.0+
- **Git**: v2.30+

### 3.2 Setting Up Your Local Environment
1. **Clone the Repository:**
   ```bash
   git clone https://github.com/Jaycubic/AcademicPlanning.git
   cd AcademicPlanning
   ```
2. **Setup the Node.js API Gateway & Native Engine:**
   ```bash
   cd server
   npm install
   cd audit-engine-native
   npm install
   npm run build
   cd ..
   ```
3. **Setup the Rust Microservices:**
   ```bash
   # Photo service
   cd ../rust-photo-service
   cargo build
   
   # Communication service
   cd ../rust-comm-service
   cargo build
   ```
4. **Setup the React Frontend:**
   ```bash
   cd ../Code
   npm install
   ```

---

## 4. Branching & Git Workflow

We follow a structured Git branching workflow:

### 4.1 Branch Naming Conventions
Always create descriptive branch names prefixed with the category of change:
- `feat/<feature-name>`: A new capability, controller, or UI page (e.g., `feat/sports-leave-upload`)
- `fix/<bug-name>`: A bug fix or calculation patch (e.g., `fix/sem6-credits-threshold`)
- `perf/<optimization>`: Performance improvements (e.g., `perf/audit-native-rayon-pool`)
- `refactor/<scope>`: Code refactoring without behavioral changes (e.g., `refactor/student-service`)
- `docs/<subject>`: Documentation additions or updates (e.g., `docs/api-specification`)

### 4.2 Commit Message Standards
We follow the **Conventional Commits** specification:
```
<type>(<scope>): <short summary>

[optional detailed body]

[optional footer(s)]
```
**Examples:**
- `feat(audit): add semester 8 credit shortfall calculation in Rust engine`
- `fix(photo-portal): correct aspect-ratio crop calculation for iPhone uploads`
- `refactor(sports): optimize punch-window matching queries in sportsAttendanceController`

---

## 5. Coding Standards & Conventions

### 5.1 Node.js & Express Gateway
- **Asynchronous Code:** Always use `async`/`await` with explicit `try...catch` blocks.
- **SQL Injection Prevention:** Never concatenate raw user input into SQL queries. Always use Sequelize model queries or parameterized replacements (`:param`).
- **Structured Logging:** Use the built-in Pino logger (`server/utils/logger.js`) instead of raw `console.log` in production routines.
- **Microservice Communication:** Always route requests to internal Rust services via the designated service proxies (`rustPhotoProxy.js`, `rustCommProxy.js`) and pass the `X-Internal-Key` header.
- **Long-Running Operations:** Never execute CPU-intensive tasks (e.g., large PDF builds, mass imports) on the Express event loop. Offload them to BullMQ queues in `server/queues/`.

### 5.2 Rust Microservices & Native Addon
- **Code Formatting:** Format code with `cargo fmt` and verify with `cargo clippy --all-targets --all-features`.
- **Error Handling:** Use `anyhow::Result` for application-level operations and avoid unhandled `.unwrap()` calls in production request handlers.
- **Memory Safety:** Maintain zero-copy idioms where possible when handling large photo buffers in `rust-photo-service`.
- **Tracing:** Use `tracing::info!`, `tracing::warn!`, and `tracing::error!` with structured key-value context.

### 5.3 React & Frontend SPA
- **Component Architecture:** Maintain modular components in `Code/src/components/` and dedicated view logic in `Code/src/pages/`.
- **UI & Design Consistency:** Use Chakra UI tokens and components as the primary design foundation, supplemented by Tailwind utilities for layout adjustments.
- **State & Realtime:** Manage WebSocket state using the centralized Socket.IO client and preserve collaborative document integrity when using Yjs bindings.
- **Input Validation:** Perform client-side boundary checking on forms prior to submitting requests to API endpoints.

---

## 6. Security Guidelines

- **No Secrets in Version Control:** Never commit `.env` files, private keys, Google Service Account JSONs, or database credentials.
- **Role Verification:** Ensure all new admin routes are protected by `validateToken` and appropriate role-check middleware.
- **File Upload Protection:** Ensure all file upload handlers validate MIME types, restrict file sizes, and sanitize filenames against path traversal.
- **Audit Logs:** Ensure any manual alteration of attendance, grades, or degree requirements produces an immutable record in the corresponding audit table.

---

## 7. Pull Request (PR) Checklist

Before submitting a Pull Request:
- [ ] Code builds cleanly without errors across all tiers (`server`, `Code`, `rust-photo-service`, `rust-comm-service`, `audit-engine-native`).
- [ ] No extraneous console logs, debug prints, or scratch files are committed.
- [ ] Database migrations or schema updates are included in `migrations/` if new tables or columns were introduced.
- [ ] New endpoints and controllers include appropriate error handling and rate limiting.
- [ ] The PR description clearly explains the motivation, implementation details, and verification steps.
- [ ] The branch is rebased on top of the latest `main` branch.

Thank you for helping build and improve the FLAME University Academic Management System (AMS) ecosystem!
