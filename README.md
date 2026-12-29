<div align="center">

# RhythmVerse Dance School — REST API Server

Production **Express 5**, **MongoDB 8**, **Stripe 23**, and **Firebase Auth** REST API powering the RhythmVerse Dance School platform — complete with cryptographic JWKS verification, strict RBAC/IDOR security, Zod v4 validation, signed Stripe webhooks, analytics, and interactive **OpenAPI 3.1** documentation.

[![Node.js](https://img.shields.io/badge/Node.js-24.x_(%E2%89%A522.24)-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.3.0-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB_Driver-8.0.0-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Stripe](https://img.shields.io/badge/Stripe-23.4.0-635BFF?style=flat-square&logo=stripe&logoColor=white)](https://stripe.com/)
[![Zod](https://img.shields.io/badge/Zod-4.6.7-3E67B1?style=flat-square&logo=zod&logoColor=white)](https://zod.dev/)
[![jose](https://img.shields.io/badge/jose-6.3.1-181420?style=flat-square)](https://github.com/panva/jose)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.1.0-6BA539?style=flat-square&logo=openapiinitiative&logoColor=white)](https://rhythm-verse-dance-school-server.vercel.app/api-docs)
[![Hosting](https://img.shields.io/badge/Hosted_on-Vercel_Serverless-000000?style=flat-square&logo=vercel&logoColor=white)](https://rhythm-verse-dance-school-server.vercel.app)
[![Server CI](https://img.shields.io/github/actions/workflow/status/kamru1i/rhythmverse-dance-school-server/ci.yml?branch=main&style=flat-square&label=Server%20CI)](https://github.com/kamru1i/rhythmverse-dance-school-server/actions/workflows/ci.yml)
[![Tests](https://img.shields.io/badge/node%3Atest-12%2F12_passing-059669?style=flat-square)](#security--engineering-highlights)
[![npm audit](https://img.shields.io/badge/npm_audit-0_vulnerabilities-059669?style=flat-square&logo=npm&logoColor=white)](#security--engineering-highlights)

**[Live REST API](https://rhythm-verse-dance-school-server.vercel.app)** &nbsp;·&nbsp;
**[Swagger UI (`/api-docs`)](https://rhythm-verse-dance-school-server.vercel.app/api-docs)** &nbsp;·&nbsp;
**[Live Client App](https://rhythmverse-dance-school.web.app)** &nbsp;·&nbsp;
**[Client Repository](https://github.com/kamru1i/rhythmverse-dance-school-client)**

</div>

> **Quick Check — Live Public `GET` Endpoints (1-Click Browser Test)**
> - Health Check: [`/health`](https://rhythm-verse-dance-school-server.vercel.app/health)
> - Approved Classes Catalog: [`/classes`](https://rhythm-verse-dance-school-server.vercel.app/classes) &nbsp;|&nbsp; Filter example: [`/classes?category=Ballet`](https://rhythm-verse-dance-school-server.vercel.app/classes?category=Ballet) &nbsp;|&nbsp; Detail example: [`/classes/6482ed4f2fc2edca6a92daac`](https://rhythm-verse-dance-school-server.vercel.app/classes/6482ed4f2fc2edca6a92daac)
> - Deduplicated Instructors: [`/instructors`](https://rhythm-verse-dance-school-server.vercel.app/instructors) &nbsp;|&nbsp; Profile example: [`/instructors/mansiyavp%40gmail.com`](https://rhythm-verse-dance-school-server.vercel.app/instructors/mansiyavp%40gmail.com)
> - Weekly Studio Schedule: [`/schedule`](https://rhythm-verse-dance-school-server.vercel.app/schedule)
> - Interactive API Docs: [`/api-docs`](https://rhythm-verse-dance-school-server.vercel.app/api-docs) &nbsp;|&nbsp; Raw OpenAPI JSON: [`/api-docs.json`](https://rhythm-verse-dance-school-server.vercel.app/api-docs.json)

---

## Table of Contents

- [Project Overview & System Architecture](#project-overview--system-architecture)
- [API Endpoints](#api-endpoints)
- [Query Parameters](#query-parameters)
- [Example JSON Responses](#example-json-responses)
- [Security & Engineering Highlights](#security--engineering-highlights)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Local Development Setup](#local-development-setup)
- [Environment Variables](#environment-variables)
- [CI/CD & Deployment](#cicd--deployment)
- [Author](#author)

---

## Project Overview & System Architecture

This backend demonstrates practical, production-hardened REST API engineering: zero-trust Firebase ID Token verification via remote JWKS (`jose`), strict role-based access control (`student`, `instructor`, `admin`), IDOR ownership enforcement, Zod v4 request validation, server-authoritative Stripe payment pricing with signature-verified raw-body webhooks, deterministic metadata & WebP CDN image enrichment, and automated `node:test` + `supertest` integration testing.

**MongoDB Collections (`rhythmVerseDB`):** `classes`, `users`, `selected`, `payments`, `classUpdates`, `reviews`, and `wishlist`.

```mermaid
flowchart LR
  User["Browser (React 19 SPA)"] -->|"HTTPS + Cached Assets"| Hosting["Firebase Hosting CDN"]
  User -->|"Sign In / ID Token"| FBAuth["Firebase Authentication"]
  User -->|"REST + Bearer Token"| API["Express 5 API (Vercel Node 24)"]
  API -->|"Verify JWKS"| FBAuth
  API -->|"CRUD & Aggregation"| Mongo["MongoDB Atlas (rhythmVerseDB)"]
  API -->|"PaymentIntents"| Stripe["Stripe Sandbox API"]
  Stripe -->|"Signed Webhook"| API
  User -->|"Card Elements"| Stripe
  User -->|"Instructor Cover Upload"| ImgBB["ImgBB Upload API"]
  GH["GitHub (main / PR)"] -->|"GitHub Actions CI/CD"| Hosting
  GH -->|"Auto-Deploy"| API
```

---

## API Endpoints

### System & Documentation

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Public | Service welcome check | `200` |
| `GET` | `/health` | Public | JSON health check with service name, version & timestamp | `200` |
| `GET` | `/api-docs` | Public | Interactive Swagger UI documentation | `200` |
| `GET` | `/api-docs.json` | Public | OpenAPI 3.1.0 JSON specification | `200` |

### Auth & User Roles

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `POST` | `/jwt` | Bearer (Firebase ID Token) | Exchanges a verified Firebase ID Token for an HS256 JWT | `200`, `401`, `503` |
| `PUT` | `/users` | Bearer (`verifyJWT`) | Upserts authenticated user profile (preserves existing role; auto-provisions demo roles unless disabled) | `200`, `400`, `401`, `403` |
| `GET` | `/users/admin/:email` | Bearer (`verifyJWT`) | Checks whether an email holds the `admin` role | `200`, `401`, `403` |
| `GET` | `/users/instructor/:email` | Bearer (`verifyJWT`) | Checks whether an email holds the `instructor` role | `200`, `401`, `403` |

### Classes, Instructors & Schedule

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/classes` | Public | Lists approved classes enriched with metadata, ratings & CDN WebP URLs (supports search, filter, sort, limit) | `200` |
| `GET` | `/classes/:id` | Public | Returns enriched class detail, reviews summary & related classes | `200`, `400`, `404` |
| `GET` | `/instructors` | Public | Deduplicated directory of instructors across approved classes | `200` |
| `GET` | `/instructors/:email` | Public | Instructor profile with bio, specialties, ratings & classes taught | `200`, `404` |
| `GET` | `/schedule` | Public | Sorted weekly Studio A–D timetable slots | `200` |

### Reviews & Wishlist

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/classes/:id/reviews` | Public | Lists reviews and average rating for an approved class | `200`, `400` |
| `POST` | `/classes/:id/reviews` | Bearer (`verifyJWT`) | Creates or updates the user's review (tags verified enrollments) | `201`, `400`, `401`, `404` |
| `DELETE` | `/reviews/:id` | Bearer (Author or Admin) | Deletes a review | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/wishlist` | Bearer (`verifyJWT`) | Lists current user's saved classes | `200`, `401` |
| `POST` | `/wishlist` | Bearer (`verifyJWT`) | Saves an approved class to wishlist (idempotent) | `200`, `201`, `400`, `401`, `404` |
| `DELETE` | `/wishlist/:id` | Bearer (`verifyJWT`) | Removes a class by `classId` or wishlist `_id` | `200`, `401`, `404` |

### Student Enrollment, Payments & Webhooks

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/selected` | Bearer (Owner) | Lists student's selected classes | `200`, `401`, `403` |
| `GET` | `/selected/:id` | Bearer (Owner) | Fetches a single selected class item | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/selected` | Bearer (`verifyJWT`) | Selects an approved class with remaining seats | `200`, `201`, `400`, `401`, `404`, `409` |
| `DELETE` | `/selected/:id` | Bearer (Owner) | Removes a selected class | `200`, `400`, `401`, `403`, `404` |
| `POST` | `/create-payment-intent` | Bearer (`verifyJWT`) | Creates a server-authoritative Stripe `PaymentIntent` | `200`, `400`, `401`, `403`, `404`, `503` |
| `GET` | `/payment` | Bearer (Owner) | Lists student's completed enrollments & receipts | `200`, `401`, `403` |
| `POST` | `/payments` | Bearer (`verifyJWT`) | Records payment (server-verified price), removes selected item & atomically increments seats | `201`, `400`, `401`, `403`, `404`, `409` |
| `PATCH` | `/classes/:id` | Bearer (`verifyJWT`) | Atomically increments student count when seats remain | `200`, `400`, `401`, `404` |
| `POST` | `/webhooks/stripe` | Stripe Signature | Raw-body webhook verifying `stripe-signature`; marks matching payment `webhookVerified: true` | `200`, `400`, `503` |

### Instructor Endpoints

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/myClasses` | Bearer (`verifyInstructor`) | Lists classes owned by the authenticated instructor | `200`, `401`, `403` |
| `POST` | `/classes` | Bearer (`verifyInstructor`) | Submits a new class with status `Pending` | `201`, `400`, `401`, `403` |
| `PATCH` | `/myClasses/:id` | Bearer (Owner Instructor) | Updates seats and price on an owned class | `200`, `400`, `401`, `403`, `404` |
| `DELETE` | `/myClasses/:id` | Bearer (Owner Instructor) | Deletes an owned class | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/analytics/instructor` | Bearer (`verifyInstructor`) | Instructor KPIs and per-class seat occupancy breakdown | `200`, `401`, `403` |

### Admin Moderation & Analytics

| Method | Endpoint | Access | Description | Status Codes |
| --- | --- | --- | --- | --- |
| `GET` | `/manageClasses` | Bearer (`verifyAdmin`) | Lists pending classes awaiting moderation | `200`, `401`, `403` |
| `GET` | `/updatedClasses` | Bearer (`verifyAdmin`) | Lists previously reviewed (`Approved` / `Denied`) classes | `200`, `401`, `403` |
| `PATCH` | `/manageClasses/:id` | Bearer (`verifyAdmin`) | Approves or denies a class (`Approved` / `Denied`) | `200`, `400`, `401`, `403`, `404` |
| `PUT` | `/updateFeedback/:id` | Bearer (`verifyAdmin`) | Saves moderation feedback on an existing class | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/users` | Bearer (`verifyAdmin`) | Lists all registered users | `200`, `401`, `403` |
| `PATCH` | `/user/:id` | Bearer (`verifyAdmin`) | Updates user role (blocks Demo Admin from modifying primary admins) | `200`, `400`, `401`, `403`, `404` |
| `GET` | `/analytics/admin` | Bearer (`verifyAdmin`) | Revenue, enrollments, status breakdown & category analytics | `200`, `401`, `403` |

---

## Query Parameters

| Endpoint | Parameter | Type / Values | Default | Description |
| --- | --- | --- | --- | --- |
| `GET /classes` | `search` | `string` | `""` | Case-insensitive filter across title, style, details & instructor name |
| `GET /classes` | `category` | `string` (e.g., `Ballet`, `Hip-Hop`, `Latin`) | All | Filter by exact dance style category |
| `GET /classes` | `level` | `Beginner` \| `Intermediate` \| `Advanced` \| `All Levels` | All | Filter by class skill level |
| `GET /classes` | `minPrice` | `number` | None | Minimum tuition filter |
| `GET /classes` | `maxPrice` | `number` | None | Maximum tuition filter |
| `GET /classes` | `sort` | `popular` \| `price_asc` \| `price_desc` \| `seats_desc` \| `rating_desc` \| `newest` | `popular` | Sort order for returned classes |
| `GET /classes` | `limit` | `integer` (`1–100`) | None (all) | Caps number of returned items |
| `GET /instructors` | `search` | `string` | `""` | Search by instructor name, email, or specialty |
| `GET /instructors` | `category` | `string` | All | Filter instructors teaching a given dance style |
| `GET /instructors` | `limit` | `integer` (`1–100`) | None (all) | Caps number of returned instructors |
| `GET /schedule` | `day` | `Monday` … `Sunday` | All | Filter timetable slots by weekday |
| `GET /schedule` | `category` | `string` | All | Filter slots by dance style |
| `GET /schedule` | `level` | `Beginner` \| `Intermediate` \| `Advanced` \| `All Levels` | All | Filter slots by skill level |

---

## Example JSON Responses

### `200 OK` — `GET /health`

```json
{
  "ok": true,
  "service": "rhythmverse-dance-school-server",
  "version": "2.1.0",
  "timestamp": "2026-12-29T17:08:45.930Z"
}
```

### `200 OK` — `GET /classes?limit=1`

```json
[
  {
    "_id": "6482ed4f2fc2edca6a92daac",
    "title": "Folk and Cultural Dances",
    "image": "https://rhythmverse-dance-school.web.app/images/classes/folk-culture-dance-2.webp",
    "details": "Dance learning schools may also offer classes in traditional folk or cultural dances from different regions and countries, allowing students to explore diverse dance traditions.",
    "seats": 69,
    "students": 65,
    "price": 299,
    "instructor": {
      "name": "Mansiya V. P.",
      "image": "https://rhythmverse-dance-school.web.app/images/instructors/mansiya-vp.webp",
      "email": "mansiyavp@gmail.com"
    },
    "status": "Approved",
    "availableSeats": 4,
    "category": "Folk & Cultural",
    "level": "All Levels",
    "duration": "8 Weeks",
    "studioRoom": "Studio D — Stage Lab",
    "schedule": [
      { "day": "Saturday", "startTime": "11:00", "endTime": "12:30" },
      { "day": "Sunday", "startTime": "13:00", "endTime": "14:30" }
    ],
    "syllabus": [
      "Week 1–2: Cultural context, musical rhythms, and ensemble formations",
      "Week 3–4: Traditional footwork patterns and expressive hand gestures",
      "Week 5–6: Cross-cultural storytelling and regional choreography",
      "Week 7–8: Community showcase with traditional accompaniment"
    ],
    "avgRating": 0,
    "reviewCount": 0
  }
]
```

### `400 Bad Request` — `GET /classes/invalid-id`

```json
{
  "error": true,
  "message": "Invalid ID format"
}
```

### `401 Unauthorized` — `GET /analytics/admin`

```json
{
  "error": true,
  "message": "Unauthorized Access"
}
```

### `404 Not Found` — `GET /classes/000000000000000000000000`

```json
{
  "error": true,
  "message": "Class not found"
}
```

---

## Security & Engineering Highlights

- **HTTP Hardening & Rate Limiting:** `helmet` v9 (`crossOriginResourcePolicy: "cross-origin"`), `trust proxy: 1`, and `express-rate-limit` (`300` requests / 15 min per IP, skipped when `NODE_ENV=test`).
- **Strict CORS Allowlist:** Allows production Firebase Hosting domains, localhost dev/preview origins, configurable `CORS_ORIGINS`, and Firebase preview channels matching `/^https:\/\/rhythmverse-dance-school--[a-z0-9-]+\.web\.app$/`.
- **Zero-Trust Auth (`middleware/auth.js`):** Verifies **Firebase ID Tokens** cryptographically against Google's remote JWKS using `jose` v6, with HS256 JWT fallback via `ACCESS_TOKEN_SECRET`.
- **RBAC, IDOR & Demo Account Safeguards:** Strict `verifyAdmin` / `verifyInstructor` middleware, ownership checks on `/selected`, `/myClasses`, `/payment`, and `/reviews`, and a rule preventing the Demo Admin account from altering primary admin roles. Demo role auto-provisioning can be turned off with `DISABLE_DEMO_ACCOUNTS=true`.
- **Validation & Authoritative Payments:** Zod v4 schemas (`validation/schemas.js`), `ObjectId` format checks, server-authoritative class tuition lookups in `/create-payment-intent` and `/payments` (preventing client price tampering), and raw-body `POST /webhooks/stripe` registered before `express.json()` for Stripe signature verification.
- **Asset Normalization (`utils/classMetadata.js`):** Deterministically enriches legacy class docs (numeric coercion, schedule, studio room, syllabus) and maps legacy external image URLs to optimized Firebase CDN WebP assets while preserving custom uploaded URLs untouched.
- **Centralized Error Handling & Serverless Reuse:** Returns sanitized JSON errors (hiding 5xx internals in production), caches a lazy singleton `MongoClient` across Vercel serverless invocations, and runs cleanly on Node `24.x` with Fluid Compute.
- **Quality & Audit:** `npm test` (`node --test tests/*.test.js` + `supertest`) → **`12/12` passing**; `npm audit` → **`0 vulnerabilities`**.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Runtime & Framework** | Node.js `>= 22.24.0` (Vercel `24.x`), Express `5.3.0` |
| **Database** | MongoDB Node.js Driver `8.0.0` (MongoDB Atlas `rhythmVerseDB`) |
| **Auth & Security** | `jose` `6.3.1`, `jsonwebtoken` `9.0.3`, `helmet` `9.0.0`, `cors` `2.8.6`, `express-rate-limit` `8.7.6` |
| **Validation & Docs** | Zod `4.6.7`, OpenAPI `3.1.0` + Swagger UI (`docs/openapi.js`) |
| **Payments & Logging** | Stripe `23.4.0`, `dotenv` `18.0.10`, `morgan` `1.12.1` |
| **Testing & Dev Tools** | Node built-in test runner (`node:test`), `supertest` `7.3.2`, `nodemon` `3.1.15` |
| **Hosting & CI** | Vercel Serverless (`@vercel/node`), GitHub Actions (`ci.yml`) |

---

## Project Structure

```text
rhythmverse-dance-school-server/
├── .github/workflows/
│   └── ci.yml                  # Server CI (Node 24: npm ci + npm test)
├── docs/
│   └── openapi.js              # OpenAPI 3.1.0 spec & Swagger UI HTML renderer
├── middleware/
│   └── auth.js                 # Firebase JWKS (jose) & HS256 JWT verification
├── tests/
│   └── api.test.js             # 12 node:test + supertest integration tests
├── utils/
│   └── classMetadata.js        # Deterministic enrichment & CDN WebP image mapping
├── validation/
│   └── schemas.js              # Zod v4 request schemas & error formatter
├── .env.example                # Safe placeholder environment variables
├── .gitignore
├── index.js                    # Express 5 app, routes, webhooks & Mongo singleton
├── package.json
├── README.md
└── vercel.json                 # Vercel @vercel/node serverless routing config
```

---

## Local Development Setup

### Prerequisites
- **Node.js `>= 22.24.0`** (CI & Vercel run **Node 24**) and **npm**
- MongoDB Atlas URI (or local MongoDB instance)
- Optional: Stripe Sandbox test secret key (`sk_test_...`) & webhook secret (`whsec_...`)

### Steps

```bash
# 1. Clone the repository
git clone https://github.com/kamru1i/rhythmverse-dance-school-server.git
cd rhythmverse-dance-school-server

# 2. Install dependencies
npm install

# 3. Create local environment file (never commit .env)
cp .env.example .env
# Populate MongoDB, JWT secret, Firebase project ID, and Stripe test keys

# 4. Run development server with nodemon (http://localhost:5000)
npm run dev
```

### Verification Commands

```bash
npm start       # Start production server (node index.js)
npm test        # Run 12 node:test + supertest tests (in-memory mocks, no live DB needed)
npm audit       # Verify 0 vulnerabilities

# Quick live smoke checks
curl https://rhythm-verse-dance-school-server.vercel.app/health
curl "https://rhythm-verse-dance-school-server.vercel.app/classes?category=Ballet"
curl -X POST https://rhythm-verse-dance-school-server.vercel.app/webhooks/stripe -H "Content-Type: application/json" -d "{}"
# Expected for unsigned webhook: HTTP 400 {"error":true,"message":"Missing stripe-signature header"}
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your own credentials:

| Variable | Required | Description | Example / Default |
| --- | :---: | --- | --- |
| `PORT` | Optional | HTTP port for local execution | `5000` |
| `MONGODB_URI` | Yes* | Full MongoDB connection URI (takes precedence over `DB_USER`/`DB_PASS`) | `mongodb+srv://<db_user>:<db_pass>@cluster0.towmtg1.mongodb.net/?retryWrites=true&w=majority` |
| `DB_USER` | Yes* | Atlas database username (used if `MONGODB_URI` is unset) | `<db_user>` |
| `DB_PASS` | Yes* | Atlas database password (used if `MONGODB_URI` is unset) | `<db_pass>` |
| `DB_HOST` | Optional | MongoDB Atlas cluster hostname | `cluster0.towmtg1.mongodb.net` |
| `DB_NAME` | Optional | Target database name | `rhythmVerseDB` |
| `ACCESS_TOKEN_SECRET` | Optional | Secret for signing/verifying HS256 JWTs on `/jwt` fallback | `<strong_random_secret>` |
| `PAYMENT_SECRET_KEY` | Optional | Stripe secret key (`sk_test_...`) for `/create-payment-intent` | `<stripe_secret_key>` |
| `STRIPE_WEBHOOK_SECRET` | Optional | Stripe webhook signing secret (`whsec_...`) for `POST /webhooks/stripe` | `<stripe_webhook_secret>` |
| `FIREBASE_PROJECT_ID` | Optional | Firebase project ID for ID token issuer/audience validation | `rhythmverse-dance-school` |
| `CORS_ORIGINS` | Optional | Comma-separated extra allowed CORS origins | `https://rhythmverse-dance-school.web.app,http://localhost:5173` |
| `DISABLE_DEMO_ACCOUNTS` | Optional | Set to `true` to disable automatic role provisioning for demo emails | `false` |

*\*Provide either `MONGODB_URI` or the `DB_USER` + `DB_PASS` pair.*

---

## CI/CD & Deployment

- **GitHub Actions (`.github/workflows/ci.yml`):** Triggers on every push and pull request targeting `main`, installs with `npm ci` on **Node 24**, and runs the full `npm test` (`node:test` + `supertest`) suite.
- **Vercel Serverless (`vercel.json`):** Linked directly to `kamru1i/rhythmverse-dance-school-server` (`main` branch) for automatic production deployments using `@vercel/node` (Node `24.x` with Fluid Compute), routing all traffic (`/(.*)`) to `index.js`.
- **Stripe Webhook Integration:** Configure a Stripe webhook endpoint pointing to `https://rhythm-verse-dance-school-server.vercel.app/webhooks/stripe` subscribed to `payment_intent.succeeded`, and store its signing secret in Vercel as `STRIPE_WEBHOOK_SECRET` (`sensitive`).

---

## Author

**Kamrul Islam** (`@kamru1i`) — Full-Stack Web Developer

- **Portfolio:** [https://kamrulislam.me](https://kamrulislam.me)
- **GitHub:** [https://github.com/kamru1i](https://github.com/kamru1i)
- **Live API:** [https://rhythm-verse-dance-school-server.vercel.app](https://rhythm-verse-dance-school-server.vercel.app)
- **Swagger UI:** [https://rhythm-verse-dance-school-server.vercel.app/api-docs](https://rhythm-verse-dance-school-server.vercel.app/api-docs)
- **Companion Client Repo:** [kamru1i/rhythmverse-dance-school-client](https://github.com/kamru1i/rhythmverse-dance-school-client)
