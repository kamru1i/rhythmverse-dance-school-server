# RhythmVerse Dance School — Server API

Express 5 + MongoDB Node Driver 8 + Stripe + Firebase Auth backend API for **RhythmVerse Dance School**.

## Live URL
- Production API: `https://rhythm-verse-dance-school-server.vercel.app`
- Health Check: `https://rhythm-verse-dance-school-server.vercel.app/health`

## Tech Stack
- **Express 5** with **Helmet**, **CORS allowlist**, **express-rate-limit**
- **MongoDB Atlas** (`rhythmVerseDB`) with cached serverless client reuse
- **Firebase ID Token verification** (`jose` JWKS) with HS256 JWT fallback
- **Zod v4** request validation
- **Stripe** server-authoritative PaymentIntents
- **node:test + supertest** automated API test suite

## Setup

```bash
npm install
cp .env.example .env
npm run dev
```

## Scripts
- `npm start` — Run production server
- `npm run dev` — Run with nodemon
- `npm test` — Run unit/integration tests
