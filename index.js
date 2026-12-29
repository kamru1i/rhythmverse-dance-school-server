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
  formatZodError,
} = require("./validation/schemas");

const app = express();
const port = process.env.PORT || 5000;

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
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  message: { error: true, message: "Too many requests, please try again later." },
});

app.use(apiLimiter);
app.use(express.json({ limit: "256kb" }));

if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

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
  return typeof id === "string" && ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

function normalizeClassDoc(doc) {
  if (!doc) return doc;
  return {
    ...doc,
    seats: Number(doc.seats) || 0,
    students: Number(doc.students) || 0,
    price: Number(doc.price) || 0,
  };
}

function handleValidationError(res, parsed) {
  return res.status(400).json({
    error: true,
    message: "Validation failed",
    details: formatZodError(parsed.error),
  });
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

// --- Routes ---

app.get("/", (req, res) => {
  res.send("RhythmVerse is running...");
});

app.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "rhythmverse-dance-school-server",
    timestamp: new Date().toISOString(),
  });
});

// JWT exchange endpoint (requires verified Firebase ID token)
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

// Public approved classes
app.get("/classes", async (req, res) => {
  const { classesCollection } = await getCollections();
  const rawLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 0;

  const docs = await classesCollection
    .find({ status: "Approved" })
    .sort({ students: -1 })
    .limit(limit)
    .toArray();

  res.json(docs.map(normalizeClassDoc));
});

// Instructor's own classes
app.get("/myClasses", verifyJWT, verifyInstructor, async (req, res) => {
  const decodedEmail = normalizeEmail(req.decoded.email);
  if (req.query.email && normalizeEmail(req.query.email) !== decodedEmail) {
    return res.status(403).json({ error: true, message: "Access Forbidden" });
  }
  const { classesCollection } = await getCollections();
  const docs = await classesCollection
    .find({ "instructor.email": emailFilter(decodedEmail) })
    .toArray();

  return res.json(docs.map(normalizeClassDoc));
});

// Admin: pending classes
app.get("/manageClasses", verifyJWT, verifyAdmin, async (req, res) => {
  const { classesCollection } = await getCollections();
  const pendingClasses = await classesCollection
    .find({ status: "Pending" })
    .sort({ students: -1 })
    .toArray();
  return res.json(pendingClasses.map(normalizeClassDoc));
});

// Admin: updated (approved/denied) classes
app.get("/updatedClasses", verifyJWT, verifyAdmin, async (req, res) => {
  const { classUpdatesCollection } = await getCollections();
  const docs = await classUpdatesCollection
    .find({ title: { $exists: true }, instructor: { $exists: true } })
    .sort({ students: -1 })
    .toArray();
  return res.json(docs.map(normalizeClassDoc));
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
  const userDoc = await usersCollection.findOne({ email: emailFilter(decodedEmail) });

  const classDoc = {
    title: parsed.data.title,
    image: parsed.data.image,
    students: 0,
    seats: parsed.data.seats,
    price: parsed.data.price,
    details: parsed.data.details,
    status: "Pending",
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
        role: "student",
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

// --- Student selected classes ---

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

    if (selectedItem.classId && isValidObjectId(selectedItem.classId)) {
      const cls = await classesCollection.findOne({
        _id: new ObjectId(selectedItem.classId),
      });
      if (cls) {
        priceNum = Number(cls.price) || 0;
      } else {
        priceNum = Number(selectedItem.price) || 0;
      }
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

  const { classId, selectedClassId, transactionId, date } = parsed.data;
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
