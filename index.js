const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const morgan = require("morgan");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
require("dotenv").config({ quiet: true });

const {
  verifyFirebaseIdToken,
  verifyJWT,
  setTokenVerifier,
  resetTokenVerifier,
} = require("./middleware/auth");
const {
  createClassSchema,
  updateClassSchema,
  manageClassStatusSchema,
  feedbackSchema,
  updateUserRoleSchema,
  upsertUserSchema,
  selectedClassSchema,
  paymentIntentSchema,
  paymentRecordSchema,
  reviewSchema,
  wishlistSchema,
  formatZodError,
} = require("./validation/schemas");
const { enrichClassDoc, getDayRank } = require("./utils/classMetadata");
const { openApiSpec, renderApiDocsHtml } = require("./docs/openapi");

const app = express();
const port = process.env.PORT || 5000;

const DEMO_ROLES = {
  "demo.student@rhythmversedance.com": "student",
  "demo.instructor@rhythmversedance.com": "instructor",
  "demo.admin@rhythmversedance.com": "admin",
};

app.set("trust proxy", 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

const DEFAULT_ALLOWED_ORIGINS = [
  "https://rhythmverse-dance-school.web.app",
  "https://rhythmverse-dance-school.firebaseapp.com",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
];

const PREVIEW_ORIGIN_REGEX =
  /^https:\/\/rhythmverse-dance-school--[a-z0-9-]+\.web\.app$/;

function getAllowedOrigins() {
  const extras = String(process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extras]);
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      if (
        getAllowedOrigins().has(origin) ||
        PREVIEW_ORIGIN_REGEX.test(origin)
      ) {
        return callback(null, true);
      }
      const err = new Error("Not allowed by CORS");
      err.statusCode = 403;
      return callback(err);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: true, message: "Too many requests, please try again later." },
});

app.use(apiLimiter);

// --- Database & Stripe lazy singletons ---

let clientPromise = null;
let customCollectionProvider = null;
let stripeInstance = null;
let customStripeClient = null;

function setCollectionProvider(fn) {
  customCollectionProvider = fn;
}

function resetCollectionProvider() {
  customCollectionProvider = null;
}

function setStripeClient(client) {
  customStripeClient = client;
}

function resetStripeClient() {
  customStripeClient = null;
}

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function getMongoUri() {
  if (process.env.MONGODB_URI && process.env.MONGODB_URI.trim()) {
    return process.env.MONGODB_URI.trim();
  }
  const dbUser = process.env.DB_USER;
  const dbPass = process.env.DB_PASS;
  const dbHost = process.env.DB_HOST || "cluster0.towmtg1.mongodb.net";
  if (dbUser && dbPass) {
    return `mongodb+srv://${encodeURIComponent(dbUser)}:${encodeURIComponent(
      dbPass
    )}@${dbHost}/?retryWrites=true&w=majority`;
  }
  return null;
}

async function getCollections() {
  if (customCollectionProvider) {
    return customCollectionProvider();
  }

  const uri = getMongoUri();
  if (!uri) {
    throw createHttpError(
      503,
      "Database configuration is missing. Set MONGODB_URI or DB_USER/DB_PASS."
    );
  }

  if (!clientPromise) {
    const client = new MongoClient(uri, {
      serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
      },
    });
    clientPromise = client.connect().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }

  const client = await clientPromise;
  const db = client.db(process.env.DB_NAME || "rhythmVerseDB");

  return {
    classesCollection: db.collection("classes"),
    usersCollection: db.collection("users"),
    selectedCollection: db.collection("selected"),
    paymentsCollection: db.collection("payments"),
    classUpdatesCollection: db.collection("classUpdates"),
    reviewsCollection: db.collection("reviews"),
    wishlistCollection: db.collection("wishlist"),
  };
}

function getStripe() {
  if (customStripeClient) {
    return customStripeClient;
  }
  if (!process.env.PAYMENT_SECRET_KEY) {
    throw createHttpError(503, "Payment gateway is not configured.");
  }
  if (!stripeInstance) {
    stripeInstance = require("stripe")(process.env.PAYMENT_SECRET_KEY);
  }
  return stripeInstance;
}

// --- Stripe Webhook (must be mounted BEFORE express.json) ---

app.post(
  "/webhooks/stripe",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return res
        .status(503)
        .json({ error: true, message: "Stripe webhook secret not configured" });
    }

    const sig = req.headers["stripe-signature"];
    if (!sig) {
      return res
        .status(400)
        .json({ error: true, message: "Missing stripe-signature header" });
    }

    let event;
    try {
      const stripe = getStripe();
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch {
      return res
        .status(400)
        .json({ error: true, message: "Invalid webhook signature" });
    }

    if (event?.type === "payment_intent.succeeded") {
      const intent = event.data?.object;
      const transactionId = intent?.id;
      if (transactionId) {
        const { paymentsCollection, selectedCollection, classesCollection } =
          await getCollections();
        const existing = await paymentsCollection.findOne({ transactionId });
        if (existing) {
          await paymentsCollection.updateOne(
            { transactionId },
            { $set: { webhookVerified: true, verifiedAt: new Date() } }
          );
        } else {
          const meta = intent.metadata || {};
          if (meta.classId && meta.email && isValidObjectId(meta.classId)) {
            const cls = await classesCollection.findOne({
              _id: new ObjectId(meta.classId),
            });
            const normalizedEmail = normalizeEmail(meta.email);
            await paymentsCollection.insertOne({
              email: normalizedEmail,
              transactionId,
              price: Number(intent.amount_received || intent.amount || 0) / 100,
              name: cls?.title || meta.className || "",
              classId: meta.classId,
              selectedClassId: meta.selectedClassId || "",
              image: cls?.image || "",
              paymentMethod: "stripe",
              webhookVerified: true,
              verifiedAt: new Date(),
              date: new Intl.DateTimeFormat("en-US", {
                dateStyle: "long",
                timeStyle: "short",
              }).format(new Date()),
              createdAt: new Date(),
            });
            if (meta.selectedClassId && isValidObjectId(meta.selectedClassId)) {
              await selectedCollection.deleteOne({
                _id: new ObjectId(meta.selectedClassId),
                email: emailFilter(normalizedEmail),
              });
            }
            if (cls && (Number(cls.students) || 0) < (Number(cls.seats) || 0)) {
              await classesCollection.updateOne(
                { _id: new ObjectId(meta.classId) },
                { $inc: { students: 1 } }
              );
            }
          }
        }
      }
    }

    return res.json({ received: true });
  }
);

// Standard JSON parsing after raw webhook route
app.use(express.json({ limit: "256kb" }));

if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

// --- Helpers ---

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function emailFilter(email) {
  return {
    $regex: new RegExp(`^${escapeRegex(String(email || "").trim())}$`, "i"),
  };
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function isValidObjectId(id) {
  return (
    typeof id === "string" &&
    ObjectId.isValid(id) &&
    String(new ObjectId(id)) === id
  );
}

function handleValidationError(res, parsed) {
  return res.status(400).json({
    error: true,
    message: "Validation failed",
    details: formatZodError(parsed.error),
  });
}

async function getReviewStatsMap(reviewsCollection) {
  if (!reviewsCollection) return new Map();
  const reviews = await reviewsCollection.find().toArray();
  const map = new Map();
  for (const rev of reviews) {
    const key = String(rev.classId || "");
    if (!key) continue;
    const curr = map.get(key) || { sum: 0, reviewCount: 0 };
    curr.sum += Number(rev.rating) || 0;
    curr.reviewCount += 1;
    map.set(key, curr);
  }
  const result = new Map();
  for (const [key, value] of map.entries()) {
    result.set(key, {
      avgRating: value.reviewCount > 0 ? value.sum / value.reviewCount : 0,
      reviewCount: value.reviewCount,
    });
  }
  return result;
}

// --- Role Guards ---

async function verifyAdmin(req, res, next) {
  const email = normalizeEmail(req.decoded?.email);
  if (!email) {
    return res.status(401).json({ error: true, message: "Unauthorized Access" });
  }
  const { usersCollection } = await getCollections();
  const user = await usersCollection.findOne({ email: emailFilter(email) });
  if (user?.role !== "admin") {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  return next();
}

async function verifyInstructor(req, res, next) {
  const email = normalizeEmail(req.decoded?.email);
  if (!email) {
    return res.status(401).json({ error: true, message: "Unauthorized Access" });
  }
  const { usersCollection } = await getCollections();
  const user = await usersCollection.findOne({ email: emailFilter(email) });
  if (user?.role !== "instructor") {
    return res
      .status(403)
      .json({ error: true, message: "Instructor access required" });
  }
  return next();
}

// --- System & OpenAPI Docs ---

app.get("/", (req, res) => {
  res.send("RhythmVerse is running...");
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "rhythmverse-dance-school-server",
    version: "2.1.0",
    timestamp: new Date().toISOString(),
  });
});

app.get("/api-docs.json", (req, res) => {
  res.json(openApiSpec);
});

app.get("/api-docs", (req, res) => {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self' https://unpkg.com; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://unpkg.com;"
  );
  res.type("html").send(renderApiDocsHtml());
});

// --- JWT Exchange ---

app.post("/jwt", async (req, res) => {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret) {
    return res
      .status(503)
      .json({ error: true, message: "Token signing secret is not configured" });
  }

  const authHeader = String(req.headers.authorization || "");
  const headerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const idToken = headerToken || String(req.body?.idToken || "").trim();

  if (!idToken) {
    return res
      .status(401)
      .json({ error: true, message: "Firebase ID token is required" });
  }

  try {
    const verified = await verifyFirebaseIdToken(idToken);
    const token = jwt.sign(
      { email: verified.email, uid: verified.uid },
      secret,
      { expiresIn: "1h", algorithm: "HS256" }
    );
    return res.json({ token });
  } catch {
    return res
      .status(401)
      .json({ error: true, message: "Invalid Firebase ID token" });
  }
});

// --- Public Classes Catalog (Search, Filter, Sort) ---

app.get("/classes", async (req, res) => {
  const { classesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classesCollection.find({ status: "Approved" }).toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  let items = docs.map((doc) =>
    enrichClassDoc(doc, statsMap.get(String(doc._id)))
  );

  const search = String(req.query.search || "").trim().toLowerCase();
  if (search) {
    items = items.filter(
      (cls) =>
        String(cls.title || "").toLowerCase().includes(search) ||
        String(cls.details || "").toLowerCase().includes(search) ||
        String(cls.category || "").toLowerCase().includes(search) ||
        String(cls.instructor?.name || "").toLowerCase().includes(search)
    );
  }

  const category = String(req.query.category || "").trim().toLowerCase();
  if (category && category !== "all") {
    items = items.filter(
      (cls) => String(cls.category || "").toLowerCase() === category
    );
  }

  const level = String(req.query.level || "").trim().toLowerCase();
  if (level && level !== "all") {
    items = items.filter(
      (cls) => String(cls.level || "").toLowerCase() === level
    );
  }

  const minPrice = Number.parseFloat(req.query.minPrice);
  if (Number.isFinite(minPrice) && minPrice >= 0) {
    items = items.filter((cls) => cls.price >= minPrice);
  }

  const maxPrice = Number.parseFloat(req.query.maxPrice);
  if (Number.isFinite(maxPrice) && maxPrice >= 0) {
    items = items.filter((cls) => cls.price <= maxPrice);
  }

  const sortKey = String(req.query.sort || "popular").trim().toLowerCase();
  switch (sortKey) {
    case "price_asc":
      items.sort((a, b) => a.price - b.price);
      break;
    case "price_desc":
      items.sort((a, b) => b.price - a.price);
      break;
    case "seats_desc":
      items.sort((a, b) => b.availableSeats - a.availableSeats);
      break;
    case "rating_desc":
      items.sort(
        (a, b) => b.avgRating - a.avgRating || b.reviewCount - a.reviewCount
      );
      break;
    case "newest":
      items.sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() -
          new Date(a.createdAt || 0).getTime()
      );
      break;
    case "popular":
    default:
      items.sort((a, b) => b.students - a.students);
      break;
  }

  const rawLimit = Number.parseInt(req.query.limit, 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 0;
  if (limit > 0) {
    items = items.slice(0, limit);
  }

  return res.json(items);
});

// Single class details with reviews summary & related classes
app.get("/classes/:id", async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const { classesCollection, reviewsCollection } = await getCollections();
  const doc = await classesCollection.findOne({ _id: new ObjectId(id) });
  if (!doc || doc.status !== "Approved") {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const [allApproved, statsMap, classReviews] = await Promise.all([
    classesCollection.find({ status: "Approved" }).toArray(),
    getReviewStatsMap(reviewsCollection),
    reviewsCollection
      ? reviewsCollection
          .find({ classId: id })
          .sort({ createdAt: -1, _id: -1 })
          .toArray()
      : Promise.resolve([]),
  ]);

  const enriched = enrichClassDoc(doc, statsMap.get(id));
  const relatedClasses = allApproved
    .filter((item) => String(item._id) !== id)
    .map((item) => enrichClassDoc(item, statsMap.get(String(item._id))))
    .sort((a, b) => {
      const sameA = a.category === enriched.category ? 1 : 0;
      const sameB = b.category === enriched.category ? 1 : 0;
      return sameB - sameA || b.students - a.students;
    })
    .slice(0, 3);

  return res.json({
    ...enriched,
    reviews: {
      averageRating: enriched.avgRating,
      totalReviews: enriched.reviewCount,
      items: classReviews,
    },
    relatedClasses,
  });
});

// --- Reviews ---

app.get("/classes/:id/reviews", async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const { reviewsCollection } = await getCollections();
  const reviews = await reviewsCollection
    .find({ classId: id })
    .sort({ createdAt: -1, _id: -1 })
    .toArray();
  const totalReviews = reviews.length;
  const averageRating =
    totalReviews > 0
      ? Number(
          (
            reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) /
            totalReviews
          ).toFixed(1)
        )
      : 0;

  return res.json({ averageRating, totalReviews, reviews });
});

app.post("/classes/:id/reviews", verifyJWT, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const {
    classesCollection,
    reviewsCollection,
    usersCollection,
    paymentsCollection,
  } = await getCollections();

  const cls = await classesCollection.findOne({ _id: new ObjectId(id) });
  if (!cls || cls.status !== "Approved") {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const [userDoc, enrollment] = await Promise.all([
    usersCollection.findOne({ email: emailFilter(decodedEmail) }),
    paymentsCollection.findOne({
      email: emailFilter(decodedEmail),
      classId: id,
    }),
  ]);

  const now = new Date();
  const existing = await reviewsCollection.findOne({
    classId: id,
    userEmail: emailFilter(decodedEmail),
  });

  if (existing) {
    await reviewsCollection.updateOne(
      { _id: existing._id },
      {
        $set: {
          rating: parsed.data.rating,
          comment: parsed.data.comment,
          userName: userDoc?.name || req.decoded.name || "Student",
          userImage: userDoc?.image || "",
          verifiedEnrollment: Boolean(enrollment),
          updatedAt: now,
        },
      }
    );
    const updated = await reviewsCollection.findOne({ _id: existing._id });
    return res.status(201).json(updated);
  }

  const newReview = {
    classId: id,
    userEmail: decodedEmail,
    userName: userDoc?.name || req.decoded.name || "Student",
    userImage: userDoc?.image || "",
    rating: parsed.data.rating,
    comment: parsed.data.comment,
    verifiedEnrollment: Boolean(enrollment),
    createdAt: now,
    updatedAt: now,
  };
  const insertResult = await reviewsCollection.insertOne(newReview);
  return res.status(201).json({ _id: insertResult.insertedId, ...newReview });
});

app.delete("/reviews/:id", verifyJWT, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const { reviewsCollection, usersCollection } = await getCollections();
  const review = await reviewsCollection.findOne({ _id: new ObjectId(id) });
  if (!review) {
    return res.status(404).json({ error: true, message: "Review not found" });
  }

  const caller = await usersCollection.findOne({
    email: emailFilter(decodedEmail),
  });
  if (
    normalizeEmail(review.userEmail) !== decodedEmail &&
    caller?.role !== "admin"
  ) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }

  const result = await reviewsCollection.deleteOne({ _id: new ObjectId(id) });
  return res.json(result);
});

// --- Unique Instructors Directory & Profile ---

app.get("/instructors", async (req, res) => {
  const { classesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classesCollection.find({ status: "Approved" }).toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  const map = new Map();
  for (const doc of docs) {
    const email = normalizeEmail(doc.instructor?.email || doc.instructor?.name);
    if (!email) continue;
    const enriched = enrichClassDoc(doc, statsMap.get(String(doc._id)));
    if (!map.has(email)) {
      map.set(email, {
        name: doc.instructor?.name || "Instructor",
        email: doc.instructor?.email || email,
        image: enriched.instructor?.image || "",
        specialtiesSet: new Set(),
        classCount: 0,
        totalStudents: 0,
        totalSeats: 0,
        ratingSum: 0,
        ratingWeight: 0,
        classes: [],
      });
    }
    const entry = map.get(email);
    entry.specialtiesSet.add(enriched.category);
    entry.classCount += 1;
    entry.totalStudents += enriched.students;
    entry.totalSeats += enriched.seats;
    if (enriched.reviewCount > 0) {
      entry.ratingSum += enriched.avgRating * enriched.reviewCount;
      entry.ratingWeight += enriched.reviewCount;
    }
    entry.classes.push({
      _id: enriched._id,
      title: enriched.title,
      image: enriched.image,
      category: enriched.category,
      level: enriched.level,
      price: enriched.price,
      students: enriched.students,
      seats: enriched.seats,
      availableSeats: enriched.availableSeats,
      avgRating: enriched.avgRating,
      reviewCount: enriched.reviewCount,
    });
  }

  let instructors = Array.from(map.values()).map((entry) => ({
    name: entry.name,
    email: entry.email,
    image: entry.image,
    specialties: Array.from(entry.specialtiesSet),
    classCount: entry.classCount,
    totalStudents: entry.totalStudents,
    totalSeats: entry.totalSeats,
    avgRating:
      entry.ratingWeight > 0
        ? Number((entry.ratingSum / entry.ratingWeight).toFixed(1))
        : 0,
    reviewCount: entry.ratingWeight,
    classes: entry.classes,
  }));

  const search = String(req.query.search || "").trim().toLowerCase();
  if (search) {
    instructors = instructors.filter(
      (inst) =>
        inst.name.toLowerCase().includes(search) ||
        inst.email.toLowerCase().includes(search) ||
        inst.specialties.some((s) => s.toLowerCase().includes(search))
    );
  }

  const category = String(req.query.category || "").trim().toLowerCase();
  if (category && category !== "all") {
    instructors = instructors.filter((inst) =>
      inst.specialties.some((s) => s.toLowerCase() === category)
    );
  }

  instructors.sort((a, b) => b.totalStudents - a.totalStudents);

  const rawLimit = Number.parseInt(req.query.limit, 10);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 0;
  if (limit > 0) {
    instructors = instructors.slice(0, limit);
  }

  return res.json(instructors);
});

app.get("/instructors/:email", async (req, res) => {
  const targetEmail = normalizeEmail(req.params.email);
  const { classesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classesCollection
      .find({
        status: "Approved",
        "instructor.email": emailFilter(targetEmail),
      })
      .toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  if (docs.length === 0) {
    return res
      .status(404)
      .json({ error: true, message: "Instructor not found" });
  }

  const classes = docs
    .map((doc) => enrichClassDoc(doc, statsMap.get(String(doc._id))))
    .sort((a, b) => b.students - a.students);

  const specialties = Array.from(new Set(classes.map((c) => c.category)));
  const totalStudents = classes.reduce((s, c) => s + c.students, 0);
  const totalSeats = classes.reduce((s, c) => s + c.seats, 0);
  let ratingSum = 0;
  let reviewCount = 0;
  for (const cls of classes) {
    if (cls.reviewCount > 0) {
      ratingSum += cls.avgRating * cls.reviewCount;
      reviewCount += cls.reviewCount;
    }
  }

  return res.json({
    name: classes[0].instructor?.name || "Instructor",
    email: classes[0].instructor?.email || targetEmail,
    image: classes[0].instructor?.image || "",
    bio: `${classes[0].instructor?.name || "This instructor"} specializes in ${specialties.join(
      ", "
    )} with ${totalStudents}+ enrolled dancers across ${classes.length} studio ${
      classes.length === 1 ? "course" : "courses"
    }.`,
    specialties,
    classCount: classes.length,
    totalStudents,
    totalSeats,
    avgRating: reviewCount > 0 ? Number((ratingSum / reviewCount).toFixed(1)) : 0,
    reviewCount,
    classes,
  });
});

// --- Weekly Schedule / Timetable ---

app.get("/schedule", async (req, res) => {
  const { classesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classesCollection.find({ status: "Approved" }).toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  let slots = [];
  for (const doc of docs) {
    const cls = enrichClassDoc(doc, statsMap.get(String(doc._id)));
    for (const slot of cls.schedule) {
      slots.push({
        classId: String(cls._id),
        title: cls.title,
        image: cls.image,
        category: cls.category,
        level: cls.level,
        studioRoom: cls.studioRoom,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        instructor: cls.instructor,
        price: cls.price,
        seats: cls.seats,
        students: cls.students,
        availableSeats: cls.availableSeats,
      });
    }
  }

  const day = String(req.query.day || "").trim().toLowerCase();
  if (day && day !== "all") {
    slots = slots.filter((slot) => slot.day.toLowerCase() === day);
  }

  const category = String(req.query.category || "").trim().toLowerCase();
  if (category && category !== "all") {
    slots = slots.filter((slot) => slot.category.toLowerCase() === category);
  }

  const level = String(req.query.level || "").trim().toLowerCase();
  if (level && level !== "all") {
    slots = slots.filter((slot) => slot.level.toLowerCase() === level);
  }

  slots.sort(
    (a, b) =>
      getDayRank(a.day) - getDayRank(b.day) ||
      String(a.startTime).localeCompare(String(b.startTime))
  );

  return res.json(slots);
});

// --- Wishlist ---

app.get("/wishlist", verifyJWT, async (req, res) => {
  const decodedEmail = normalizeEmail(req.decoded.email);
  const { wishlistCollection, classesCollection, reviewsCollection } =
    await getCollections();

  const [savedItems, statsMap] = await Promise.all([
    wishlistCollection
      .find({ email: emailFilter(decodedEmail) })
      .sort({ addedAt: -1, _id: -1 })
      .toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  const enriched = [];
  for (const item of savedItems) {
    if (!isValidObjectId(item.classId)) continue;
    const cls = await classesCollection.findOne({
      _id: new ObjectId(item.classId),
    });
    if (cls && cls.status === "Approved") {
      enriched.push({
        _id: item._id,
        classId: item.classId,
        addedAt: item.addedAt,
        classData: enrichClassDoc(cls, statsMap.get(String(cls._id))),
      });
    }
  }

  return res.json(enriched);
});

app.post("/wishlist", verifyJWT, async (req, res) => {
  const parsed = wishlistSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const classId = parsed.data.classId;
  if (!isValidObjectId(classId)) {
    return res
      .status(400)
      .json({ error: true, message: "Invalid class ID format" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const { classesCollection, wishlistCollection } = await getCollections();
  const cls = await classesCollection.findOne({ _id: new ObjectId(classId) });
  if (!cls || cls.status !== "Approved") {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const existing = await wishlistCollection.findOne({
    email: emailFilter(decodedEmail),
    classId,
  });
  if (existing) {
    return res.status(200).json({ ...existing, alreadySaved: true });
  }

  const doc = {
    email: decodedEmail,
    classId,
    addedAt: new Date(),
  };
  const result = await wishlistCollection.insertOne(doc);
  return res.status(201).json({ _id: result.insertedId, ...doc });
});

app.delete("/wishlist/:id", verifyJWT, async (req, res) => {
  const id = req.params.id;
  const decodedEmail = normalizeEmail(req.decoded.email);
  const { wishlistCollection } = await getCollections();

  const orConditions = [{ classId: id }];
  if (isValidObjectId(id)) {
    orConditions.push({ _id: new ObjectId(id) });
  }

  const result = await wishlistCollection.deleteOne({
    email: emailFilter(decodedEmail),
    $or: orConditions,
  });

  if (result.deletedCount === 0) {
    return res
      .status(404)
      .json({ error: true, message: "Wishlist item not found" });
  }
  return res.json(result);
});

// --- Analytics (Admin & Instructor) ---

app.get("/analytics/admin", verifyJWT, verifyAdmin, async (req, res) => {
  const {
    classesCollection,
    usersCollection,
    paymentsCollection,
    reviewsCollection,
  } = await getCollections();

  const [classes, users, payments, statsMap] = await Promise.all([
    classesCollection.find().toArray(),
    usersCollection.find().toArray(),
    paymentsCollection.find().sort({ createdAt: -1, _id: -1 }).toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  const enrichedClasses = classes.map((doc) =>
    enrichClassDoc(doc, statsMap.get(String(doc._id)))
  );

  const totalRevenue = payments.reduce(
    (sum, p) => sum + (Number(p.price) || 0),
    0
  );
  const totalSeats = enrichedClasses
    .filter((c) => c.status === "Approved")
    .reduce((sum, c) => sum + c.seats, 0);
  const totalEnrolled = enrichedClasses
    .filter((c) => c.status === "Approved")
    .reduce((sum, c) => sum + c.students, 0);
  const avgOccupancy =
    totalSeats > 0 ? Math.round((totalEnrolled / totalSeats) * 100) : 0;

  const categoryMap = new Map();
  for (const cls of enrichedClasses.filter((c) => c.status === "Approved")) {
    const curr = categoryMap.get(cls.category) || {
      category: cls.category,
      students: 0,
      revenue: 0,
      classes: 0,
    };
    curr.students += cls.students;
    curr.revenue += cls.students * cls.price;
    curr.classes += 1;
    categoryMap.set(cls.category, curr);
  }

  const statusMap = new Map();
  for (const cls of enrichedClasses) {
    const key = cls.status || "Pending";
    statusMap.set(key, (statusMap.get(key) || 0) + 1);
  }

  return res.json({
    kpis: {
      totalRevenue: Math.round(totalRevenue),
      totalPayments: payments.length,
      totalClasses: enrichedClasses.length,
      approvedClasses: enrichedClasses.filter((c) => c.status === "Approved")
        .length,
      pendingClasses: enrichedClasses.filter((c) => c.status === "Pending")
        .length,
      totalUsers: users.length,
      totalInstructors: users.filter((u) => u.role === "instructor").length,
      totalStudents: users.filter((u) => u.role === "student").length,
      totalEnrollments: totalEnrolled,
      avgOccupancy,
    },
    revenueByCategory: Array.from(categoryMap.values()).sort(
      (a, b) => b.revenue - a.revenue
    ),
    statusBreakdown: Array.from(statusMap.entries()).map(([name, value]) => ({
      name,
      value,
    })),
    topClasses: enrichedClasses
      .filter((c) => c.status === "Approved")
      .sort((a, b) => b.students - a.students)
      .slice(0, 6)
      .map((c) => ({
        _id: c._id,
        title: c.title,
        category: c.category,
        students: c.students,
        seats: c.seats,
        price: c.price,
        estimatedRevenue: c.students * c.price,
      })),
    recentPayments: payments.slice(0, 8).map((p) => ({
      ...p,
      price: Number(p.price) || 0,
    })),
  });
});

app.get(
  "/analytics/instructor",
  verifyJWT,
  verifyInstructor,
  async (req, res) => {
    const decodedEmail = normalizeEmail(req.decoded.email);
    const { classesCollection, reviewsCollection } = await getCollections();
    const [docs, statsMap] = await Promise.all([
      classesCollection
        .find({ "instructor.email": emailFilter(decodedEmail) })
        .toArray(),
      getReviewStatsMap(reviewsCollection),
    ]);

    const myClasses = docs.map((doc) =>
      enrichClassDoc(doc, statsMap.get(String(doc._id)))
    );
    const totalStudents = myClasses.reduce((s, c) => s + c.students, 0);
    const totalSeats = myClasses.reduce((s, c) => s + c.seats, 0);
    const estimatedRevenue = myClasses.reduce(
      (s, c) => s + c.students * c.price,
      0
    );

    let ratingSum = 0;
    let reviewCount = 0;
    for (const c of myClasses) {
      if (c.reviewCount > 0) {
        ratingSum += c.avgRating * c.reviewCount;
        reviewCount += c.reviewCount;
      }
    }

    return res.json({
      kpis: {
        totalClasses: myClasses.length,
        approvedClasses: myClasses.filter((c) => c.status === "Approved").length,
        pendingClasses: myClasses.filter((c) => c.status === "Pending").length,
        totalStudents,
        totalSeats,
        occupancyRate:
          totalSeats > 0 ? Math.round((totalStudents / totalSeats) * 100) : 0,
        estimatedRevenue: Math.round(estimatedRevenue),
        avgRating:
          reviewCount > 0 ? Number((ratingSum / reviewCount).toFixed(1)) : 0,
        reviewCount,
      },
      classPerformance: myClasses.map((c) => ({
        _id: c._id,
        title: c.title,
        status: c.status,
        students: c.students,
        seats: c.seats,
        availableSeats: c.availableSeats,
        price: c.price,
        estimatedRevenue: c.students * c.price,
        avgRating: c.avgRating,
        reviewCount: c.reviewCount,
      })),
    });
  }
);

// --- Instructor's Own Classes ---

app.get("/myClasses", verifyJWT, verifyInstructor, async (req, res) => {
  const decodedEmail = normalizeEmail(req.decoded.email);
  if (req.query.email && normalizeEmail(req.query.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  const { classesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classesCollection
      .find({ "instructor.email": emailFilter(decodedEmail) })
      .toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);

  return res.json(
    docs.map((doc) => enrichClassDoc(doc, statsMap.get(String(doc._id))))
  );
});

// Admin: pending classes
app.get("/manageClasses", verifyJWT, verifyAdmin, async (req, res) => {
  const { classesCollection, reviewsCollection } = await getCollections();
  const [pendingClasses, statsMap] = await Promise.all([
    classesCollection
      .find({ status: "Pending" })
      .sort({ students: -1 })
      .toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);
  return res.json(
    pendingClasses.map((doc) =>
      enrichClassDoc(doc, statsMap.get(String(doc._id)))
    )
  );
});

// Admin: updated (approved/denied) classes
app.get("/updatedClasses", verifyJWT, verifyAdmin, async (req, res) => {
  const { classUpdatesCollection, reviewsCollection } = await getCollections();
  const [docs, statsMap] = await Promise.all([
    classUpdatesCollection
      .find({ title: { $exists: true }, instructor: { $exists: true } })
      .sort({ students: -1 })
      .toArray(),
    getReviewStatsMap(reviewsCollection),
  ]);
  return res.json(
    docs.map((doc) =>
      enrichClassDoc(doc, statsMap.get(String(doc.classId || doc._id)))
    )
  );
});

// Admin: approve or deny a class
app.patch("/manageClasses/:id", verifyJWT, verifyAdmin, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const parsed = manageClassStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const nextStatus = parsed.data.updateStatus?.status || parsed.data.status;
  const { classesCollection, classUpdatesCollection } = await getCollections();
  const filter = { _id: new ObjectId(id) };
  const existing = await classesCollection.findOne(filter);
  if (!existing) {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const updateResult = await classesCollection.updateOne(filter, {
    $set: { status: nextStatus },
  });

  const cleanUpdateData = {
    classId: id,
    title: existing.title,
    image: existing.image,
    details: existing.details,
    price: Number(existing.price) || 0,
    seats: Number(existing.seats) || 0,
    students: Number(existing.students) || 0,
    instructor: existing.instructor,
    status: nextStatus,
    ...(existing.category ? { category: existing.category } : {}),
    ...(existing.level ? { level: existing.level } : {}),
    ...(existing.duration ? { duration: existing.duration } : {}),
    ...(existing.studioRoom ? { studioRoom: existing.studioRoom } : {}),
    ...(existing.schedule ? { schedule: existing.schedule } : {}),
    ...(existing.feedback ? { feedback: existing.feedback } : {}),
  };

  const addResult = await classUpdatesCollection.updateOne(
    { classId: id },
    { $set: cleanUpdateData },
    { upsert: true }
  );

  return res.json({ updateResult, addResult });
});

// Admin: send feedback without creating skeleton documents
app.put("/updateFeedback/:id", verifyJWT, verifyAdmin, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const parsed = feedbackSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const { classesCollection, classUpdatesCollection } = await getCollections();
  const filterClasses = { _id: new ObjectId(id) };
  const existing = await classesCollection.findOne(filterClasses);
  if (!existing) {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const updateDoc = { $set: { feedback: parsed.data.feedback } };
  const classesResult = await classesCollection.updateOne(
    filterClasses,
    updateDoc
  );
  const classUpdatesResult = await classUpdatesCollection.updateOne(
    { classId: id },
    updateDoc
  );

  return res.json({ classesResult, classUpdatesResult });
});

// Instructor: update seats & price of own class
app.patch("/myClasses/:id", verifyJWT, verifyInstructor, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const parsed = updateClassSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const { classesCollection, classUpdatesCollection } = await getCollections();
  const filter = { _id: new ObjectId(id) };
  const existing = await classesCollection.findOne(filter);
  if (!existing) {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  if (normalizeEmail(existing.instructor?.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }

  if (parsed.data.seats < (Number(existing.students) || 0)) {
    return res.status(400).json({
      error: true,
      message: "Available seats cannot be less than enrolled students",
    });
  }

  const updateDoc = {
    $set: {
      seats: parsed.data.seats,
      price: parsed.data.price,
    },
  };

  const result = await classesCollection.updateOne(filter, updateDoc);
  await classUpdatesCollection.updateOne({ classId: id }, updateDoc);

  return res.json(result);
});

// Instructor: delete own class
app.delete("/myClasses/:id", verifyJWT, verifyInstructor, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const { classesCollection, classUpdatesCollection } = await getCollections();
  const filter = { _id: new ObjectId(id) };
  const existing = await classesCollection.findOne(filter);
  if (!existing) {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  if (normalizeEmail(existing.instructor?.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }

  const result = await classesCollection.deleteOne(filter);
  await classUpdatesCollection.deleteOne({ classId: id });
  return res.json(result);
});

// Instructor: create a class (always Pending, 0 students)
app.post("/classes", verifyJWT, verifyInstructor, async (req, res) => {
  const parsed = createClassSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const { classesCollection, usersCollection } = await getCollections();
  const userDoc = await usersCollection.findOne({
    email: emailFilter(decodedEmail),
  });

  const classDoc = {
    title: parsed.data.title,
    image: parsed.data.image,
    students: 0,
    seats: parsed.data.seats,
    price: parsed.data.price,
    details: parsed.data.details,
    status: "Pending",
    ...(parsed.data.category ? { category: parsed.data.category } : {}),
    ...(parsed.data.level ? { level: parsed.data.level } : {}),
    ...(parsed.data.duration ? { duration: parsed.data.duration } : {}),
    ...(parsed.data.studioRoom ? { studioRoom: parsed.data.studioRoom } : {}),
    ...(parsed.data.schedule ? { schedule: parsed.data.schedule } : {}),
    ...(parsed.data.syllabus ? { syllabus: parsed.data.syllabus } : {}),
    instructor: {
      name:
        parsed.data.instructor?.name ||
        userDoc?.name ||
        req.decoded.name ||
        "Instructor",
      email: decodedEmail,
      image: parsed.data.instructor?.image || userDoc?.image || "",
    },
    createdAt: new Date(),
  };

  const result = await classesCollection.insertOne(classDoc);
  return res.status(201).json(result);
});

// Authenticated: atomically increment enrolled student count if seats remain
app.patch("/classes/:id", verifyJWT, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const { classesCollection } = await getCollections();
  const filter = { _id: new ObjectId(id) };
  const existing = await classesCollection.findOne(filter);
  if (!existing) {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  if ((Number(existing.students) || 0) >= (Number(existing.seats) || 0)) {
    return res
      .status(400)
      .json({ error: true, message: "No available seats remaining" });
  }

  const updateResult = await classesCollection.updateOne(filter, {
    $inc: { students: 1 },
  });
  return res.json(updateResult);
});

// --- Users API ---

app.get("/users", verifyJWT, verifyAdmin, async (req, res) => {
  const { usersCollection } = await getCollections();
  const result = await usersCollection.find().toArray();
  return res.json(result);
});

app.patch("/user/:id", verifyJWT, verifyAdmin, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const parsed = updateUserRoleSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const { usersCollection } = await getCollections();
  const filter = { _id: new ObjectId(id) };
  const existing = await usersCollection.findOne(filter);
  if (!existing) {
    return res.status(404).json({ error: true, message: "User not found" });
  }

  const callerEmail = normalizeEmail(req.decoded.email);
  const targetEmail = normalizeEmail(existing.email);
  if (
    callerEmail === "demo.admin@rhythmversedance.com" &&
    existing.role === "admin" &&
    !DEMO_ROLES[targetEmail]
  ) {
    return res.status(403).json({
      error: true,
      message: "Demo Admin cannot modify primary admin accounts",
    });
  }

  const result = await usersCollection.updateOne(filter, {
    $set: { role: parsed.data.role },
  });
  return res.json(result);
});

// Authenticated user upsert — never overwrites an existing role!
app.put("/users", verifyJWT, async (req, res) => {
  const parsed = upsertUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  if (normalizeEmail(parsed.data.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }

  const allowDemo = process.env.DISABLE_DEMO_ACCOUNTS !== "true";
  const initialRole = allowDemo ? DEMO_ROLES[decodedEmail] || "student" : "student";

  const { usersCollection } = await getCollections();
  const result = await usersCollection.updateOne(
    { email: emailFilter(decodedEmail) },
    {
      $set: {
        name: parsed.data.name,
        email: decodedEmail,
        image: parsed.data.image || "",
      },
      $setOnInsert: {
        role: initialRole,
      },
    },
    { upsert: true }
  );
  return res.json(result);
});

// Role checks
app.get("/users/instructor/:email", verifyJWT, async (req, res) => {
  const email = normalizeEmail(req.params.email);
  if (normalizeEmail(req.decoded.email) !== email) {
    return res.json({ instructor: false });
  }
  const { usersCollection } = await getCollections();
  const user = await usersCollection.findOne({ email: emailFilter(email) });
  return res.json({ instructor: user?.role === "instructor" });
});

app.get("/users/admin/:email", verifyJWT, async (req, res) => {
  const email = normalizeEmail(req.params.email);
  if (normalizeEmail(req.decoded.email) !== email) {
    return res.json({ admin: false });
  }
  const { usersCollection } = await getCollections();
  const user = await usersCollection.findOne({ email: emailFilter(email) });
  return res.json({ admin: user?.role === "admin" });
});

// --- Student Selected Classes ---

app.get("/selected", verifyJWT, async (req, res) => {
  const decodedEmail = normalizeEmail(req.decoded.email);
  if (req.query.email && normalizeEmail(req.query.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  const { selectedCollection } = await getCollections();
  const result = await selectedCollection
    .find({ email: emailFilter(decodedEmail) })
    .toArray();
  return res.json(
    result.map((item) => ({ ...item, price: Number(item.price) || 0 }))
  );
});

app.get("/selected/:id", verifyJWT, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }
  const { selectedCollection } = await getCollections();
  const item = await selectedCollection.findOne({ _id: new ObjectId(id) });
  if (!item) {
    return res
      .status(404)
      .json({ error: true, message: "Selected class not found" });
  }
  if (normalizeEmail(item.email) !== normalizeEmail(req.decoded.email)) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  return res.json({ ...item, price: Number(item.price) || 0 });
});

app.post("/selected", verifyJWT, async (req, res) => {
  const parsed = selectedClassSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const {
    usersCollection,
    classesCollection,
    selectedCollection,
    paymentsCollection,
  } = await getCollections();

  const userDoc = await usersCollection.findOne({
    email: emailFilter(decodedEmail),
  });
  if (userDoc?.role === "admin" || userDoc?.role === "instructor") {
    return res.status(403).json({
      error: true,
      message: "Admins and instructors cannot select classes",
    });
  }

  const classId = parsed.data.classId;
  if (!isValidObjectId(classId)) {
    return res
      .status(400)
      .json({ error: true, message: "Invalid class ID format" });
  }

  const cls = await classesCollection.findOne({ _id: new ObjectId(classId) });
  if (!cls || cls.status !== "Approved") {
    return res.status(404).json({ error: true, message: "Class not found" });
  }

  const availableSeats = (Number(cls.seats) || 0) - (Number(cls.students) || 0);
  if (availableSeats <= 0) {
    return res
      .status(400)
      .json({ error: true, message: "No available seats remaining" });
  }

  const alreadySelected = await selectedCollection.findOne({
    email: emailFilter(decodedEmail),
    $or: [{ classId }, { name: cls.title }],
  });
  if (alreadySelected) {
    return res.send("Already Exists");
  }

  const alreadyEnrolled = await paymentsCollection.findOne({
    email: emailFilter(decodedEmail),
    classId,
  });
  if (alreadyEnrolled) {
    return res.status(409).json({
      error: true,
      message: "Already enrolled in this class",
    });
  }

  const selectedDoc = {
    classId,
    instructor: cls.instructor?.name || "",
    name: cls.title,
    image: cls.image,
    price: Number(cls.price) || 0,
    email: decodedEmail,
  };

  const result = await selectedCollection.insertOne(selectedDoc);
  return res.status(201).json(result);
});

app.delete("/selected/:id", verifyJWT, async (req, res) => {
  const id = req.params.id;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const { selectedCollection } = await getCollections();
  const result = await selectedCollection.deleteOne({
    _id: new ObjectId(id),
    email: emailFilter(decodedEmail),
  });

  if (result.deletedCount === 0) {
    return res
      .status(404)
      .json({ error: true, message: "Selected class not found" });
  }
  return res.json(result);
});

// --- Stripe Payments ---

app.post("/create-payment-intent", verifyJWT, async (req, res) => {
  const parsed = paymentIntentSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  let priceNum = parsed.data.price;
  let metadata = { email: decodedEmail };

  if (parsed.data.selectedClassId) {
    if (!isValidObjectId(parsed.data.selectedClassId)) {
      return res
        .status(400)
        .json({ error: true, message: "Invalid selectedClassId format" });
    }
    const { selectedCollection, classesCollection } = await getCollections();
    const selectedItem = await selectedCollection.findOne({
      _id: new ObjectId(parsed.data.selectedClassId),
    });
    if (!selectedItem) {
      return res
        .status(404)
        .json({ error: true, message: "Selected class not found" });
    }
    if (normalizeEmail(selectedItem.email) !== decodedEmail) {
      return res.status(403).json({ error: true, message: "Access Forbidden" });
    }

    metadata.selectedClassId = parsed.data.selectedClassId;
    metadata.classId = String(selectedItem.classId || "");
    metadata.className = String(selectedItem.name || "");

    if (selectedItem.classId && isValidObjectId(selectedItem.classId)) {
      const cls = await classesCollection.findOne({
        _id: new ObjectId(selectedItem.classId),
      });
      priceNum = cls ? Number(cls.price) || 0 : Number(selectedItem.price) || 0;
    } else {
      priceNum = Number(selectedItem.price) || 0;
    }
  }

  const amount = Math.round(Number(priceNum) * 100);
  if (!Number.isFinite(amount) || amount < 50) {
    return res.status(400).json({
      error: true,
      message: "Payment amount must be at least $0.50",
    });
  }

  const stripe = getStripe();
  const paymentIntent = await stripe.paymentIntents.create({
    amount,
    currency: "usd",
    payment_method_types: ["card"],
    metadata,
  });

  return res.json({ clientSecret: paymentIntent.client_secret });
});

app.get("/payment", verifyJWT, async (req, res) => {
  const decodedEmail = normalizeEmail(req.decoded.email);
  if (req.query.email && normalizeEmail(req.query.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  const { paymentsCollection } = await getCollections();
  const result = await paymentsCollection
    .find({ email: emailFilter(decodedEmail) })
    .sort({ createdAt: -1, _id: -1 })
    .toArray();

  return res.json(
    result.map((item) => ({ ...item, price: Number(item.price) || 0 }))
  );
});

app.post("/payments", verifyJWT, async (req, res) => {
  const parsed = paymentRecordSchema.safeParse(req.body);
  if (!parsed.success) {
    return handleValidationError(res, parsed);
  }

  const { classId, selectedClassId, transactionId, date, paymentMethod } =
    parsed.data;
  if (!isValidObjectId(classId) || !isValidObjectId(selectedClassId)) {
    return res.status(400).json({ error: true, message: "Invalid ID format" });
  }

  const decodedEmail = normalizeEmail(req.decoded.email);
  const { paymentsCollection, selectedCollection, classesCollection } =
    await getCollections();

  const existingPayment = await paymentsCollection.findOne({ transactionId });
  if (existingPayment) {
    return res
      .status(409)
      .json({ error: true, message: "Payment transaction already recorded" });
  }

  const selectedItem = await selectedCollection.findOne({
    _id: new ObjectId(selectedClassId),
  });
  if (!selectedItem) {
    return res
      .status(404)
      .json({ error: true, message: "Selected class not found" });
  }
  if (normalizeEmail(selectedItem.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }

  const cls = await classesCollection.findOne({ _id: new ObjectId(classId) });
  const authoritativePrice = cls
    ? Number(cls.price) || 0
    : Number(selectedItem.price) || 0;

  const paymentDoc = {
    email: decodedEmail,
    transactionId,
    price: authoritativePrice,
    name: cls?.title || selectedItem.name || parsed.data.name || "",
    classId,
    selectedClassId,
    image: cls?.image || selectedItem.image || parsed.data.image || "",
    instructorName: cls?.instructor?.name || selectedItem.instructor || "",
    paymentMethod: paymentMethod || "stripe",
    webhookVerified: false,
    date:
      date ||
      new Intl.DateTimeFormat("en-US", {
        dateStyle: "long",
        timeStyle: "short",
      }).format(new Date()),
    createdAt: new Date(),
  };

  const insertResult = await paymentsCollection.insertOne(paymentDoc);
  const deleteResult = await selectedCollection.deleteOne({
    _id: new ObjectId(selectedClassId),
    email: emailFilter(decodedEmail),
  });

  let classUpdateResult = { matchedCount: 0, modifiedCount: 0 };
  if (cls && (Number(cls.students) || 0) < (Number(cls.seats) || 0)) {
    classUpdateResult = await classesCollection.updateOne(
      { _id: new ObjectId(classId) },
      { $inc: { students: 1 } }
    );
  }

  return res.status(201).json({
    insertResult,
    deleteResult,
    classUpdateResult,
    payment: { _id: insertResult.insertedId, ...paymentDoc },
  });
});

// --- 404 & Error Handling ---

app.use((req, res) => {
  res.status(404).json({ error: true, message: "Route not found" });
});

app.use((err, req, res, _next) => {
  const statusCode = Number(err?.statusCode || err?.status) || 500;
  if (statusCode >= 500 && process.env.NODE_ENV !== "test") {
    console.error("Server error:", err?.message || err);
  }
  const message =
    statusCode >= 500 ? "Internal server error" : err?.message || "Request error";
  return res.status(statusCode).json({ error: true, message });
});

// Test helpers attached for node:test suite
app.setCollectionProvider = setCollectionProvider;
app.resetCollectionProvider = resetCollectionProvider;
app.setTokenVerifier = setTokenVerifier;
app.resetTokenVerifier = resetTokenVerifier;
app.setStripeClient = setStripeClient;
app.resetStripeClient = resetStripeClient;

if (require.main === module) {
  app.listen(port, () => {
    console.log(`RhythmVerse server listening on port ${port}`);
  });
}

module.exports = app;
