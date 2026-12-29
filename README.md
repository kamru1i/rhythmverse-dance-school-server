# RhythmVerse Dance School — Server API v2.1

Express 5 + MongoDB Node Driver 8 + Stripe + Firebase Auth REST API powering **RhythmVerse Dance School**.

## Live Endpoints
- **Production API:** https://rhythm-verse-dance-school-server.vercel.app
- **Health Check:** https://rhythm-verse-dance-school-server.vercel.app/health
- **Interactive OpenAPI / Swagger Docs:** https://rhythm-verse-dance-school-server.vercel.app/api-docs
- **OpenAPI 3.1 JSON Spec:** https://rhythm-verse-dance-school-server.vercel.app/api-docs.json

## Key Features
- **Auth & Security:** Firebase ID Token verification (`jose` JWKS) with HS256 JWT fallback, strict RBAC (`student`, `instructor`, `admin`), IDOR ownership checks, `helmet`, strict CORS allowlist, `express-rate-limit`, Zod v4 validation, `ObjectId` validation.
- **Catalog & Discovery:** Enriched classes (`category`, `level`, `duration`, `studioRoom`, `schedule`, `syllabus`, `avgRating`), search/filter/sort on `GET /classes`, `GET /classes/:id` with related classes & reviews.
- **Unique Instructors & Timetable:** Deduplicated `GET /instructors`, `GET /instructors/:email` profile, and `GET /schedule` weekly timetable.
- **Engagement:** `GET/POST/DELETE /wishlist`, `GET/POST /classes/:id/reviews` (with verified enrollment badge), `DELETE /reviews/:id`.
- **Payments & Webhooks:** Server-authoritative Stripe PaymentIntents, `POST /payments` returning receipt data & atomic seat increment, plus raw-body signature-verified `POST /webhooks/stripe`.
- **Analytics:** `GET /analytics/admin` & `GET /analytics/instructor`.
- **Demo Accounts:** Role-safe auto-provisioning for `demo.student@`, `demo.instructor@`, and `demo.admin@rhythmversedance.com` (toggle with `DISABLE_DEMO_ACCOUNTS=true`). Demo Admin is blocked from modifying primary admin accounts.

## Setup & Scripts

```bash
npm install
cp .env.example .env
npm run dev
```

- `npm start` — Run server
- `npm run dev` — Run with nodemon
- `npm test` — Run `node:test` + `supertest` suite
