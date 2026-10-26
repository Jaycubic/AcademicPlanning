# FLAME University Academic Management System (AMS)

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](https://www.gnu.org/licenses/gpl-3.0)
[![Node.js Version](https://img.shields.io/badge/Node.js-18+-green.svg)](https://nodejs.org/)
[![Rust Edition](https://img.shields.io/badge/Rust-2021%20Edition-orange.svg)](https://www.rust-lang.org/)
[![React Version](https://img.shields.io/badge/React-18.2-61dafb.svg)](https://react.dev/)
[![Chakra UI](https://img.shields.io/badge/UI-Chakra%20UI%20%2B%20Tailwind-319795.svg)](https://chakra-ui.com/)
[![Database](https://img.shields.io/badge/Database-PostgreSQL%20%7C%20MySQL%20%7C%20Redis-4169e1.svg)](https://www.postgresql.org/)

---
##We need to create Similar Importer, will use the same email, same sender except the subject changes to "Report results (Students Details Active Batches (AMS))" and the CSV has the Following columns 
1.App Reference ID	
2.Category	
3.Citizenship	
4.Are you an Indian	
5.Account Name	
6.Reported on Campus	
7.Salutation	
8.First Name	
9.Last Name	
10.Gender	
11.Email	
12.CVUE Student Number	
13.Program Version	
14.Date of Birth	
15.Mailing City	
16.Blood Group	
17.CGPA	
18.Contact City	
19.City	
20.Religion	
21.Scholastic Name	
22.Contact Record Type	
23.Primary Contact Type	
24.Father's Email ID	
25.Mother's Email ID	
26.Father's Mobile No.	
27.Mother's Mobile No.	
28.Mobile	
29.Student Batch

NOTE there are columns that we have to Drop cause theya re really not important rather just enlraging the databse drop the following column in our local databse, salutation, contact_id, all withdraw columns all of them 

## 1. Executive Summary & Conceptual Architecture

The **FLAME University Academic Management System (AMS)** is an enterprise-scale Academic Resource Planning (ERP) and Degree Audit platform designed for modern higher education institutions. It provides automated, real-time academic governance spanning curriculum management, student graduation compliance, physical biometric attendance, faculty compensation, student identity issuance, and course evaluation analytics.

At its core, the platform answers critical institutional questions:
1. **Degree Progress & Graduation Compliance:** Has a student met all graduation requirements (Major/Minor credit thresholds, Foundation Core courses, Experiential Learning projects, University mandates, and Sports credits) across 3-year exit and 4-year honors tracks?
2. **Biometric Sports Auditing:** Did the student fulfill mandatory physical education hours across academic terms, verified via physical biometric device logs?
3. **Student Identity & Life Cycle:** How are student identity records, biometric photographs, and print-ready high-resolution ID cards managed throughout their enrollment?
4. **Faculty Operations & Compensation:** How are visiting and permanent faculty sessions tracked, compensated (with automated TDS/GST deductions), and reviewed by students?
5. **Real-time Institutional Communication:** How are academic warnings, deficiency notices, and grade snapshots communicated to students and advisors with complete audit trails?

```
                                  ┌────────────────────────────────────────────────────────┐
                                  │           React 18 + Chakra UI + Vite SPA              │
                                  │   (50+ Specialized Portals, Dashboards & Consoles)     │
                                  └──────────────────────────┬─────────────────────────────┘
                                                             │ HTTPS / WebSocket
                                                             ▼
                                  ┌────────────────────────────────────────────────────────┐
                                  │            Node.js / Express API Gateway               │
                                  │   • Authentication & RBAC        • BullMQ Worker Queues│
                                  │   • Google OAuth & Workspace API • Socket.IO & Yjs CRDT│
                                  │   • Document Templating (PDF)    • Multi-DB Middleware │
                                  └───────────────┬────────────────────────┬───────────────┘
                                                  │                        │
                      ┌───────────────────────────┴───────┐                │
                      │  Native Rust Audit Engine (N-API) │                │
                      │  • Rayon Multithreaded Processing │                │
                      │  • Degree Compliance Shortfalls   │                │
                      └───────────────────────────────────┘                │
                                                                           │
                       ┌───────────────────────────────────────────────────┴───────────────────────────────┐
                       │                   Dedicated Internal Rust Microservices                           │
                       │                        (Loopback 127.0.0.1 Auth)                                  │
                       ├─────────────────────────────────────────┬─────────────────────────────────────────┤
                       │       rust-photo-service (:8086)        │        rust-comm-service (:8085)        │
                       │   • High-Performance Image Decode       │   • Asynchronous SMTP Worker            │
                       │   • Zero-Copy Photo Normalization       │   • Batch Warning Notice Dispatch       │
                       │   • Biometric Facial Dimension Checks   │   • Snapshot Audit Mail History         │
                       └────────────────────┬────────────────────┴────────────────────┬────────────────────┘
                                            │                                         │
                                            ▼                                         ▼
  ┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
  │                                    Data Tier & Distributed Caching                                     │
  │   • PostgreSQL: Primary Academic Records, Degree Progress Audit, Feedback, Faculty Master, Tasks      │
  │   • MySQL: Student Tracking System (STS), Live Enrollment Master, Photo Upload Metadata                │
  │   • Redis: Session Store, Global & Auth Rate Limiters, BullMQ Job Queues, Fast Read-Caches             │
  └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Core Functional Pillars

### 2.1 Multi-Tier Degree Progress Audit Engine
The degree audit engine evaluates hundreds of complex graduation rules per cohort, distinguishing between Undergraduate (UG), Postgraduate (PG), and 4th-Year Honors tracks.
- **Credit Thresholds & Pathways:**
  - **4-Year Degree (Sem 8):** Requires $\ge 66$ Major credits and $\ge 31$ Minor credits.
  - **3-Year Exit Pathway (Sem 6):** Requires $\ge 49$ Major credits and $\ge 25$ Minor credits.
  - **Automated Gating:** Cross-references `FourthYearStudentData` to separate continuing honors students from 3-year exiting graduates.
- **Foundation Core Auditing:** Audits mandatory university foundation courses mapped across Semesters 1–8 and Terms 1–4.
- **Specialization (Major / Minor) Compliance:** Analyzes course prerequisites, negative course constraints (forbidden course pairs), course equivalencies, and study-abroad credit transfers (`StudyAbroad`).
- **Experiential Learning Auditing:** Validates completion of institutional field programs:
  - **Year 1:** `DAPG101` (Developmental Activities Program)
  - **Year 2:** `DIPG203` (Discover India Program)
  - **Year 3:** `INTS285` (Internship / Field Project)
- **University-Level Mandates (UOK / General Ed):** Tracks mandatory courses across Fine & Performing Arts, Global Studies, Humanities, Physical & Natural Sciences, and Social Sciences.
- **Postgraduate (PG M.Sc / MBA) Tracks:** Audits PG Core courses, Liberal Education electives, Capstone projects, and Graduation theses.
- **Native Rust N-API Acceleration (`audit-engine-native`):**
  - To eliminate Node.js event-loop blocking during mass batch audits (thousands of students across decades of courses), critical audit algorithms are implemented in Rust using `rayon` parallel iterators and exposed via Node-API (`.node`).

### 2.2 Biometric Sports Attendance & Auditing
- **Physical Device Ingestion:** Connects directly with institutional eSSL biometric devices to ingest punch logs (`SportsAttDeviceLog1Part1`).
- **Schedule & Punch Windows:** Matches timestamped biometric punches against course schedules, student registrations (`SportsRegisteredStudents`), and sport-specific punch windows.
- **Attendance Override Audit Trail:**
  - Facilitates manual attendance overrides for legitimate absences.
  - Enforces mandatory audit records in `SportsAttendanceOverride` logging the admin/faculty ID, timestamp, and enumerated reason code (`Medical exemption`, `Fingerprint did not work`, `Biometric device error`, `Late arrival`).
- **Sports Degree Compliance:** Evaluates whether students have earned the mandatory physical education credits across their active academic years.

### 2.3 Student Identity, Photo Portal & Dynamic PDF Generation
- **Self-Service Photo Upload Portal (`PhotoUpload.jsx`):**
  - Public-facing student portal protected by dynamic token authentication.
  - Forwards image streams to `rust-photo-service` for validation (dimension verification, aspect ratio checks, file size caps, and format normalization).
- **Automated ID Card Generation (`pdfController.js`):**
  - Uses `pdf-lib` to dynamically overlay student demographic data, bar codes, QR codes, and normalized photos onto degree-specific PDF master templates (`BA.pdf`, `BBA.pdf`, `BBACA.pdf`, `BDES.pdf`, `Bsc.pdf`, `FSPP.pdf`, `PGPEI.pdf`, etc.).
  - Automated generation report emails dispatched to campus security and admissions upon batch issuance.

### 2.4 Faculty Management, Compensation & Feedback
- **Faculty Directory & Profiles:** Manages permanent and visiting faculty across academic schools, departments, and areas.
- **Visiting Faculty Payment Engine (`visitingFacultyPaymentController.js`):**
  - Reconciles conducted sessions against minimum contractual requirements.
  - Automatically calculates honorarium, applicable Tax Deducted at Source (TDS 10%), and Goods and Services Tax (GST).
  - Handles dual-stage payments: Partial mid-term disbursements and final reconciliations (with travel/petrol invoice accounting).
- **Multi-Phase Course Feedback & NLP Comment Analysis:**
  - Gathers student feedback during mid-term and end-term evaluation windows.
  - Integrates with a Google Apps Script service (`googleAppScript.gs`) to run natural language sentiment analysis on student qualitative remarks.

### 2.5 Audit Communication & Snapshot System
- **Snapshot Engine:** Captures immutable point-in-time snapshots of student degree shortfalls (`AuditSnapshot`).
- **Rust Communication Microservice (`rust-comm-service`):**
  - Proxied via Node.js to trigger batch email notifications (Academic Warnings, Graduation Deficiencies) with high throughput.
  - Dynamic template variables (`{{student_name}}`, `{{batch}}`, `{{shortfall_details}}`).
  - Full audit logging of sent messages in `StudentCommunicationLog`.

---

## 3. Technology Stack

| Layer | Technologies | Key Libraries / Frameworks |
|:---|:---|:---|
| **Frontend SPA** | React 18, Vite | Chakra UI, Emotion, TailwindCSS, Framer Motion, Recharts, FullCalendar, date-fns |
| **Realtime & Collab** | WebSockets, CRDT | Socket.IO Client, Yjs, y-protocols, FingerprintJS |
| **API Gateway** | Node.js (v18+), Express | Sequelize ORM, Helmet, Cookie-Parser, Multer, Pino Logger, BullMQ |
| **Native Audit Engine** | Rust (2021 Edition) | N-API (`napi-rs`), Rayon, Serde, Regex |
| **Photo Microservice** | Rust, Actix-web | Actix-web, Image crate, MySQL Pool (sqlx), Tracing |
| **Comm Microservice** | Rust, Actix-web | Actix-web, Lettre (SMTP), PostgreSQL Pool (sqlx), Deadpool Redis |
| **Databases** | Relational & In-Memory | PostgreSQL (v14+), MySQL (v8+), Redis (v6+) |
| **Document Processing** | Node.js Engines | `pdf-lib`, `@pdf-lib/fontkit`, `exceljs`, `fast-csv`, `qrcode` |
| **Integrations** | Google Cloud & Devices | Google Sheets API, Google OAuth2, Nodemailer, eSSL Biometric SDK |

---

## 4. Repository Structure

```
AcademicPlanning/
├── Code/                          # Frontend React SPA (Vite + Chakra UI)
│   ├── src/
│   │   ├── components/            # Reusable UI components, tables, and navbars
│   │   ├── pages/                 # 50+ Dedicated Application Pages
│   │   ├── services/              # API clients and HTTP abstraction layers
│   │   ├── App.jsx                # Route registry & role protection
│   │   └── main.jsx               # Application entry point
│   ├── package.json               # Frontend dependencies
│   └── vite.config.js             # Vite build configuration
│
├── server/                        # Node.js Express API Gateway
│   ├── app.js                     # Express setup, middleware & route mounting
│   ├── audit-engine-native/       # High-performance Rust N-API audit engines
│   │   ├── src/
│   │   │   ├── engines/           # Specialized audit algorithms (credits, sports, cgpa, etc.)
│   │   │   └── lib.rs             # N-API bindings exposed to Node.js
│   │   └── Cargo.toml             # Rust crate configuration for cdylib
│   ├── config/                    # Sequelize & database connection pools
│   ├── controllers/               # 90+ Express controller handlers
│   ├── cron/                      # Scheduled recurring background jobs
│   ├── models/                    # Sequelize ORM schema definitions (80+ models)
│   ├── queues/                    # BullMQ job queues (PDF generation, file imports)
│   ├── routes/                    # Express REST route endpoints
│   ├── service/                   # Domain services, caches, and Rust microservice proxies
│   ├── socket.js                  # Socket.IO event setup
│   ├── workers/                   # BullMQ background workers
│   └── package.json               # Gateway dependencies
│
├── rust-photo-service/            # High-performance photo validation microservice
│   ├── src/
│   │   ├── handlers/              # Actix-web upload and validation handlers
│   │   ├── config.rs              # Environment configuration loader
│   │   └── main.rs                # HTTP server binding (:8086)
│   └── Cargo.toml                 # Rust dependencies (actix-web, image, sqlx)
│
├── rust-comm-service/             # High-throughput email communication microservice
│   ├── src/
│   │   ├── handlers/              # Email dispatch, templates, and history handlers
│   │   ├── config.rs              # SMTP & database configuration
│   │   └── main.rs                # HTTP server binding (:8085)
│   └── Cargo.toml                 # Rust dependencies (actix-web, lettre, sqlx)
│
├── migrations/                    # Database schema migration scripts
├── triggers.sql                   # SQL triggers for audit logs and timestamp tracking
├── LICENSE                        # GNU General Public License v3.0 (GPL-3.0)
├── SECURITY.md                    # Enterprise security policy & disclosure procedures
├── CONTRIBUTING.md                # Development, coding style & PR guidelines
└── README.md                      # System documentation (this file)
```

---

## 5. Subsystem Deep Dive: Controllers

The `server/controllers` directory contains the core business logic. Below is a breakdown of key controller domains:

### 5.1 Degree Progress & Academic Auditing
- [`creditsAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/creditsAuditingController.js): Evaluates graduation credit minimums for Sem 6 (Year 3 exit: 49 Major / 25 Minor) and Sem 8 (Year 4: 66 Major / 31 Minor). Invokes `runCreditsAudit` in Rust N-API.
- [`specializationAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/specializationAuditingController.js): Audits Major and Minor specialization mandatory courses, negative course restrictions, and study-abroad substitutions.
- [`foundationCoreAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/foundationCoreAuditingController.js): Audits mandatory foundation courses mapped across terms/semesters.
- [`experientialLearningAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/experientialLearningAuditingController.js): Validates DAPG101, DIPG203, and INTS285 internship completion.
- [`sportsAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsAuditingController.js): Audits physical education requirements across academic years and terms.
- [`uokAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/uokAuditingController.js): Audits university-level general education distribution requirements.
- [`cgpaAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/cgpaAuditingController.js) & [`pgCgpaAuditingController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/pgCgpaAuditingController.js): Tracks minimum cumulative GPA requirements and flags academic warnings.
- **Postgraduate Auditing Suite (`controllers/PgMscAudit/`):** Dedicated controllers auditing PG Core Courses, Liberal Education, Capstone projects, Specializations, and Graduation Projects.

### 5.2 Sports Attendance & Biometrics
- [`sportsAttendanceController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsAttendanceController.js): Ingests and processes eSSL biometric device punches, checks schedule punch windows, and logs manual overrides with operator details and reason codes.
- [`sportsRegisteredStudentsController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsRegisteredStudentsController.js): Handles student registration for sports disciplines and add/drop changes.
- [`sportsStudentUniqueScheduleController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/sportsStudentUniqueScheduleController.js): Computes unique sports schedule matrices per student.

### 5.3 Student Management & ID Cards
- [`StudentController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/StudentController.js): Core controller for the Student Tracking System (STS), managing student directories, residential college (RC) housing, IN/OUT campus status, and photo verification.
- [`pdfController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/pdfController.js): Renders high-resolution printable ID cards using `pdf-lib` and degree templates, with embedded QR/barcodes and automated email reporting.
- [`photoPortalController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/photoPortalController.js): Manages photo portal requests and proxies image payloads directly to `rust-photo-service`.
- [`certificatesController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/certificatesController.js): Dispatches student certificate generation tasks to BullMQ workers (`certificatesWorker.js`).

### 5.4 Faculty Operations & Feedback
- [`facultyController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/facultyController.js) & [`FacultyProfileController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/FacultyProfileController.js): Manages faculty profiles, designations, areas, and courses.
- [`visitingFacultyPaymentController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/visitingFacultyPaymentController.js): Tracks conducted sessions, calculates honoraria, computes 10% TDS and GST, and prepares partial/final payment disbursements.
- [`endTermSemFacultyFeedbackController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/endTermSemFacultyFeedbackController.js) & [`midTermSemFacultyFeedbackController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/midTermSemFacultyFeedbackController.js): Collects student survey responses evaluating instructors and course delivery.
- [`commentAnalysisController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/commentAnalysisController.js): Triggers asynchronous NLP sentiment analysis on qualitative comments via Google Apps Script.

### 5.5 Institutional Operations & Communication
- [`communicationDashboardController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/communicationDashboardController.js): Coordinates snapshot-based student communications, querying shortfalls in Node.js and proxying email delivery to `rust-comm-service`.
- [`taskController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/taskController.js): Collaborative task management system supporting assignees, status transitions, attachments, and real-time updates.
- [`annexureController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/annexureController.js) & [`courseAreaMasterController.js`](file:///d:/AcademicPlanning/AcademicPlanning/server/controllers/courseAreaMasterController.js): Academic catalog management defining course offerings, credit allocations, and faculty assignments.

---

## 6. Frontend Page & User Journey Inventory

The React frontend (`Code/src/pages/`) contains over 50 dedicated views mapped in [`App.jsx`](file:///d:/AcademicPlanning/AcademicPlanning/Code/src/App.jsx):

| Route | Page Component | Primary Target Persona | Functional Purpose |
|:---|:---|:---|:---|
| `/` | `Dashboard.jsx` | All Authenticated | Executive overview of academic statistics, enrollments, and pending alerts |
| `/login` | `Login.jsx` | All Users | Dual-factor login portal (Password + TOTP / Email OTP) with AES encryption |
| `/PhotoUpload` | `PhotoUpload.jsx` | Students | Self-service biometric photo upload portal with live aspect-ratio validation |
| `/auditing-console` | `AuditingConsole.jsx` | Academic Office | Comprehensive UG degree audit console (Credits, Core, Sports, Major/Minor) |
| `/pg-auditing-console` | `PgAuditingConsole.jsx` | PG Academic Dean | Postgraduate degree audit console (Core, Liberal Ed, Capstone, Project) |
| `/degree-progress-audit` | `DegreeProgressAudit.jsx` | Academic Advisors | Student-by-student academic transcript and graduation eligibility review |
| `/sports-dashboard` | `SportsAttendanceDashboard.jsx` | Sports Department | Live biometric attendance dashboard and attendance percentage matrices |
| `/sports-override-logs`| `SportsAttendanceOverrideLogs.jsx`| Sports Director | Immutable audit trail of manual attendance overrides and medical leaves |
| `/id-cards` | `IDcards.jsx` | Operations / Admin | Batch generation and printing of standardized student ID cards |
| `/fourth-year-id-cards`| `FourthYearIDCards.jsx` | Operations / Admin | Specialized ID generation for 4th-Year Honors / FSPP cohorts |
| `/visiting-faculty-payment`| `VisitingFacultyPayment.jsx` | Accounts / Finance | Visiting faculty session compensation and TDS/GST payment vouchers |
| `/my-payments` | `FacultyPaymentView.jsx` | Visiting Faculty | Self-service honorarium and session payment statement view |
| `/faculty-feedback` | `EndTermSemFacultyFeedback.jsx`| Academic Admin | Detailed analytics and ratings for end-term course instructor evaluations |
| `/audit-communication` | `AuditCommunicationDashboard.jsx`| Program Office | Automated shortfall notification dispatch via `rust-comm-service` |
| `/task-manager` | `TaskManager.jsx` | Administrative Staff | Collaborative operational task board with real-time assignment tracking |
| `/calendar` | `Calendar.jsx` | Faculty & Staff | Institutional academic calendar, term dates, and examination schedules |
| `/certificates` | `CertificatesTable.jsx` | Examination Cell | Bulk graduation certificate generation and verification console |

---

## 7. Setup & Installation Guide

### 7.1 Prerequisites
- **Node.js**: v18.0.0 or higher
- **Rust Toolchain**: 1.70.0+ (stable) with `cargo`
- **PostgreSQL**: v14+ (database: `academic_planning`)
- **MySQL**: v8.0+ (database: `student_tracking`)
- **Redis**: v6.0+ (running on default port `6379`)
- **Package Managers**: `pnpm` or `npm`

### 7.2 Database Setup
1. Create PostgreSQL and MySQL databases:
   ```sql
   -- In PostgreSQL
   CREATE DATABASE academic_planning;

   -- In MySQL
   CREATE DATABASE student_tracking;
   ```
2. Execute triggers and schema seeds:
   ```bash
   psql -U postgres -d academic_planning -f triggers.sql
   ```

### 7.3 Backend Gateway Setup (`server`)
1. Navigate to the server directory:
   ```bash
   cd server
   npm install
   ```
2. Build the native Rust audit engine:
   ```bash
   cd audit-engine-native
   npm install
   npm run build
   cd ..
   ```
3. Configure environment variables in `server/.env`:
   ```env
   PORT=5050
   NODE_ENV=development
   DATABASE_URL=postgres://postgres:password@localhost:5432/academic_planning
   MYSQL_DATABASE_URL=mysql://root:password@localhost:3306/student_tracking
   REDIS_HOST=127.0.0.1
   REDIS_PORT=6379
   JWT_SECRET=super_secret_jwt_key_here
   INTERNAL_API_KEY=shared_internal_microservice_secret
   GOOGLE_CLIENT_ID=your_google_client_id
   GOOGLE_CLIENT_SECRET=your_google_client_secret
   EMAIL_USER=your_email@flame.edu.in
   EMAIL_PASS=your_email_app_password
   ```
4. Start the server:
   ```bash
   npm run start
   ```

### 7.4 Rust Microservices Setup

#### `rust-photo-service`
1. Navigate to `rust-photo-service`:
   ```bash
   cd rust-photo-service
   cp .env.example .env
   # Ensure PORT=8086 and INTERNAL_API_KEY matches server/.env
   cargo build --release
   cargo run --release
   ```

#### `rust-comm-service`
1. Navigate to `rust-comm-service`:
   ```bash
   cd rust-comm-service
   cp .env.example .env
   # Ensure PORT=8085 and INTERNAL_API_KEY matches server/.env
   cargo build --release
   cargo run --release
   ```

### 7.5 Frontend Setup (`Code`)
1. Navigate to `Code`:
   ```bash
   cd Code
   npm install
   ```
2. Configure `Code/.env`:
   ```env
   VITE_API_URL=http://localhost:5050
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```

---

## 8. Background Jobs & Worker Architecture

The application runs multi-tier background scheduling to ensure high throughput:
- **BullMQ Workers (`server/workers/`):**
  - `certificatesWorker.js`: Offloads memory-intensive PDF generation from the main Node thread.
  - `importWorker.js`: Processes large Google Sheets and Excel files asynchronously.
  - `feedbackImportWorker.js`: Imports student evaluations in bulk without HTTP request timeouts.
- **Node-Cron Daemons (`server/cron/` & `server/service/`):**
  - `updateMandatoryCoursesCache.js`: Periodically refreshes program curriculum requirements.
  - `generateSportsAttendance.js`: Aggregates punch logs from eSSL devices into attendance summaries.
  - `cleanupGeneratedPdfs.js`: Purges temporary PDF exports older than retention limits.

---

## 9. License

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License as published by the Free Software Foundation, version 3 (GPL-3.0)**.

```
FLAME University Academic Management System (AMS)
Copyright (C) 2025-2026 Jofrey Joseph <jofreyjohnmrutu01@gmail.com>
and FLAME University Contributors.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.
```

See the full license text in the [LICENSE](file:///d:/AcademicPlanning/AcademicPlanning/LICENSE) file.
