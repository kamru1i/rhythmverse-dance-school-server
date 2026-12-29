process.env.NODE_ENV = "test";
process.env.ACCESS_TOKEN_SECRET = "test-secret-key-for-unit-tests-only";

const { describe, it, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { ObjectId } = require("mongodb");

const app = require("../index");

function matchFilter(doc, filter = {}) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === "$or" && Array.isArray(condition)) {
      return condition.some((sub) => matchFilter(doc, sub));
    }
    const value = key.split(".").reduce((acc, part) => acc?.[part], doc);

    if (condition instanceof ObjectId) {
      return value instanceof ObjectId && value.equals(condition);
    }
    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      if ("$regex" in condition) {
        return condition.$regex.test(String(value ?? ""));
      }
      if ("$exists" in condition) {
        return condition.$exists ? value !== undefined : value === undefined;
      }
    }
    return value === condition;
  });
}

function setByPath(target, path, val) {
  const parts = path.split(".");
  let curr = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!curr[parts[i]] || typeof curr[parts[i]] !== "object") {
      curr[parts[i]] = {};
    }
    curr = curr[parts[i]];
  }
  curr[parts[parts.length - 1]] = val;
}

function createMockCollection(initialDocs = []) {
  const docs = initialDocs.map((d) => ({ ...d }));

  return {
    _docs: docs,
    find(filter = {}) {
      let matched = docs.filter((doc) => matchFilter(doc, filter));
      const cursor = {
        sort(spec = {}) {
          const entries = Object.entries(spec);
          matched = [...matched].sort((a, b) => {
            for (const [k, dir] of entries) {
              const av = a[k] ?? 0;
              const bv = b[k] ?? 0;
              if (av < bv) return dir < 0 ? 1 : -1;
              if (av > bv) return dir < 0 ? -1 : 1;
            }
            return 0;
          });
          return cursor;
        },
        limit(n) {
          if (n > 0) {
            matched = matched.slice(0, n);
          }
          return cursor;
        },
        async toArray() {
          return matched.map((d) => ({ ...d }));
        },
      };
      return cursor;
    },
    async findOne(filter = {}) {
      const found = docs.find((doc) => matchFilter(doc, filter));
      return found ? { ...found } : null;
    },
    async insertOne(doc) {
      const _id = doc._id || new ObjectId();
      docs.push({ ...doc, _id });
      return { acknowledged: true, insertedId: _id };
    },
    async updateOne(filter, update, options = {}) {
      const idx = docs.findIndex((doc) => matchFilter(doc, filter));
      if (idx === -1) {
        if (options.upsert) {
          const created = { _id: new ObjectId() };
          if (filter && !("$or" in filter)) {
            for (const [k, v] of Object.entries(filter)) {
              if (!(v && typeof v === "object" && "$regex" in v)) {
                setByPath(created, k, v);
              }
            }
          }
          if (update.$setOnInsert) {
            for (const [k, v] of Object.entries(update.$setOnInsert)) {
              setByPath(created, k, v);
            }
          }
          if (update.$set) {
            for (const [k, v] of Object.entries(update.$set)) {
              setByPath(created, k, v);
            }
          }
          docs.push(created);
          return {
            acknowledged: true,
            matchedCount: 0,
            modifiedCount: 0,
            upsertedCount: 1,
            upsertedId: created._id,
          };
        }
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      }

      const target = { ...docs[idx] };
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          setByPath(target, k, v);
        }
      }
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          const curr = Number(target[k]) || 0;
          setByPath(target, k, curr + Number(v));
        }
      }
      docs[idx] = target;
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    },
    async deleteOne(filter) {
      const idx = docs.findIndex((doc) => matchFilter(doc, filter));
      if (idx === -1) {
        return { acknowledged: true, deletedCount: 0 };
      }
      docs.splice(idx, 1);
      return { acknowledged: true, deletedCount: 1 };
    },
  };
}

const USERS = {
  studentA: {
    _id: new ObjectId(),
    name: "Student A",
    email: "studenta@example.com",
    image: "https://example.com/a.jpg",
    role: "student",
  },
  studentB: {
    _id: new ObjectId(),
    name: "Student B",
    email: "studentb@example.com",
    image: "https://example.com/b.jpg",
    role: "student",
  },
  instructorA: {
    _id: new ObjectId(),
    name: "Instructor A",
    email: "instructora@example.com",
    image: "https://example.com/ia.jpg",
    role: "instructor",
  },
  instructorB: {
    _id: new ObjectId(),
    name: "Instructor B",
    email: "instructorb@example.com",
    image: "https://example.com/ib.jpg",
    role: "instructor",
  },
  admin: {
    _id: new ObjectId(),
    name: "Admin User",
    email: "admin@example.com",
    image: "https://example.com/admin.jpg",
    role: "admin",
  },
  demoAdmin: {
    _id: new ObjectId(),
    name: "Demo Admin",
    email: "demo.admin@rhythmversedance.com",
    image: "https://example.com/da.jpg",
    role: "admin",
  },
};

const APPROVED_CLASS_ID = new ObjectId();
const SECOND_APPROVED_ID = new ObjectId();
const PENDING_CLASS_ID = new ObjectId();
const FULL_CLASS_ID = new ObjectId();
const SELECTED_B_ID = new ObjectId();

let collections;
let lastPaymentIntentArgs;

beforeEach(() => {
  lastPaymentIntentArgs = null;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.DISABLE_DEMO_ACCOUNTS;

  collections = {
    classesCollection: createMockCollection([
      {
        _id: APPROVED_CLASS_ID,
        title: "Ballet Dance",
        image: "https://example.com/ballet.jpg",
        details: "Classical ballet techniques and graceful movement fundamentals.",
        seats: "20",
        students: 5,
        price: "150",
        status: "Approved",
        instructor: {
          name: "Instructor A",
          email: "instructora@example.com",
          image: "https://example.com/ia.jpg",
        },
      },
      {
        _id: SECOND_APPROVED_ID,
        title: "Contemporary Dance",
        image: "https://example.com/contemp.jpg",
        details: "Fluid and expressive contemporary movement workshop.",
        seats: 25,
        students: 12,
        price: 220,
        status: "Approved",
        instructor: {
          name: "Instructor A",
          email: "instructora@example.com",
          image: "https://example.com/ia.jpg",
        },
      },
      {
        _id: PENDING_CLASS_ID,
        title: "Jazz Fusion",
        image: "https://example.com/jazz.jpg",
        details: "High-energy jazz fusion workshop for intermediate dancers.",
        seats: 15,
        students: 0,
        price: 120,
        status: "Pending",
        instructor: {
          name: "Instructor B",
          email: "instructorb@example.com",
          image: "https://example.com/ib.jpg",
        },
      },
      {
        _id: FULL_CLASS_ID,
        title: "Hip-Hop Dance",
        image: "https://example.com/hiphop.jpg",
        details: "Urban hip-hop choreography class currently at capacity.",
        seats: 10,
        students: 10,
        price: 99,
        status: "Approved",
        instructor: {
          name: "Instructor B",
          email: "instructorb@example.com",
          image: "https://example.com/ib.jpg",
        },
      },
    ]),
    usersCollection: createMockCollection(Object.values(USERS)),
    selectedCollection: createMockCollection([
      {
        _id: SELECTED_B_ID,
        classId: APPROVED_CLASS_ID.toString(),
        name: "Ballet Dance",
        instructor: "Instructor A",
        image: "https://example.com/ballet.jpg",
        price: 150,
        email: "studentb@example.com",
      },
    ]),
    paymentsCollection: createMockCollection([]),
    classUpdatesCollection: createMockCollection([]),
    reviewsCollection: createMockCollection([]),
    wishlistCollection: createMockCollection([]),
  };

  app.setCollectionProvider(async () => collections);
  app.setTokenVerifier(async (token) => {
    const map = {
      "tok-student-a": { uid: "u-sa", email: "studenta@example.com", name: "Student A" },
      "tok-student-b": { uid: "u-sb", email: "studentb@example.com", name: "Student B" },
      "tok-inst-a": { uid: "u-ia", email: "instructora@example.com", name: "Instructor A" },
      "tok-inst-b": { uid: "u-ib", email: "instructorb@example.com", name: "Instructor B" },
      "tok-admin": { uid: "u-ad", email: "admin@example.com", name: "Admin User" },
      "tok-demo-admin": { uid: "u-da", email: "demo.admin@rhythmversedance.com", name: "Demo Admin" },
      "tok-demo-inst": { uid: "u-di", email: "demo.instructor@rhythmversedance.com", name: "Demo Instructor" },
      "tok-new": { uid: "u-new", email: "newuser@example.com", name: "New User" },
    };
    if (!map[token]) {
      throw new Error("Invalid token");
    }
    return map[token];
  });
  app.setStripeClient({
    paymentIntents: {
      async create(args) {
        lastPaymentIntentArgs = args;
        return { client_secret: "pi_test_secret_123" };
      },
    },
    webhooks: {
      constructEvent(rawBody, sig) {
        if (sig !== "valid_sig") {
          throw new Error("Signature mismatch");
        }
        return JSON.parse(rawBody.toString("utf8"));
      },
    },
  });
});

after(() => {
  app.resetCollectionProvider();
  app.resetTokenVerifier();
  app.resetStripeClient();
});

describe("RhythmVerse API v2.1", () => {
  it("GET / and GET /health and GET /api-docs.json return valid responses", async () => {
    const root = await request(app).get("/");
    assert.equal(root.status, 200);
    assert.match(root.text, /RhythmVerse is running/);

    const health = await request(app).get("/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.version, "2.1.0");

    const spec = await request(app).get("/api-docs.json");
    assert.equal(spec.status, 200);
    assert.equal(spec.body.openapi, "3.1.0");
    assert.ok(spec.body.paths["/classes"]);

    const docsHtml = await request(app).get("/api-docs");
    assert.equal(docsHtml.status, 200);
    assert.match(docsHtml.text, /swagger-ui/i);
  });

  it("GET /classes supports enrichment, search, category, level, price, sort & limit", async () => {
    const res = await request(app).get("/classes?limit=1");
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, "Contemporary Dance");
    assert.equal(typeof res.body[0].seats, "number");
    assert.equal(typeof res.body[0].availableSeats, "number");
    assert.ok(Array.isArray(res.body[0].schedule));
    assert.ok(Array.isArray(res.body[0].syllabus));

    const balletOnly = await request(app).get("/classes?category=Ballet");
    assert.equal(balletOnly.status, 200);
    assert.equal(balletOnly.body.length, 1);
    assert.equal(balletOnly.body[0].category, "Ballet");

    const sortedPrice = await request(app).get("/classes?sort=price_asc");
    assert.equal(sortedPrice.status, 200);
    assert.equal(sortedPrice.body[0].price, 99);
    assert.equal(sortedPrice.body[sortedPrice.body.length - 1].price, 220);

    const searched = await request(app).get("/classes?search=hip-hop");
    assert.equal(searched.status, 200);
    assert.equal(searched.body.length, 1);
  });

  it("GET /classes/:id returns enriched class details, reviews & related classes", async () => {
    const res = await request(app).get(`/classes/${APPROVED_CLASS_ID}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.title, "Ballet Dance");
    assert.equal(res.body.category, "Ballet");
    assert.ok(Array.isArray(res.body.relatedClasses));
    assert.equal(res.body.reviews.totalReviews, 0);

    const pendingRes = await request(app).get(`/classes/${PENDING_CLASS_ID}`);
    assert.equal(pendingRes.status, 404);
  });

  it("GET /instructors deduplicates instructors and GET /instructors/:email returns profile", async () => {
    const list = await request(app).get("/instructors");
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 2);
    const instA = list.body.find((i) => i.email === "instructora@example.com");
    assert.equal(instA.classCount, 2);
    assert.equal(instA.totalStudents, 17);
    assert.ok(instA.specialties.includes("Ballet"));
    assert.ok(instA.specialties.includes("Contemporary"));

    const profile = await request(app).get("/instructors/instructora@example.com");
    assert.equal(profile.status, 200);
    assert.equal(profile.body.classes.length, 2);

    const notFound = await request(app).get("/instructors/nobody@example.com");
    assert.equal(notFound.status, 404);
  });

  it("GET /schedule returns sorted timetable slots and supports day/category filter", async () => {
    const all = await request(app).get("/schedule");
    assert.equal(all.status, 200);
    assert.ok(all.body.length >= 4);

    const tuesday = await request(app).get("/schedule?day=Tuesday");
    assert.equal(tuesday.status, 200);
    assert.ok(tuesday.body.every((s) => s.day === "Tuesday"));
  });

  it("supports wishlist CRUD", async () => {
    const add = await request(app)
      .post("/wishlist")
      .set("Authorization", "Bearer tok-student-a")
      .send({ classId: APPROVED_CLASS_ID.toString() });
    assert.equal(add.status, 201);

    const list = await request(app)
      .get("/wishlist")
      .set("Authorization", "Bearer tok-student-a");
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].classData.title, "Ballet Dance");

    const del = await request(app)
      .delete(`/wishlist/${APPROVED_CLASS_ID}`)
      .set("Authorization", "Bearer tok-student-a");
    assert.equal(del.status, 200);

    const afterDel = await request(app)
      .get("/wishlist")
      .set("Authorization", "Bearer tok-student-a");
    assert.equal(afterDel.body.length, 0);
  });

  it("supports reviews CRUD and updates class average rating", async () => {
    const created = await request(app)
      .post(`/classes/${APPROVED_CLASS_ID}/reviews`)
      .set("Authorization", "Bearer tok-student-a")
      .send({ rating: 5, comment: "Amazing ballet instruction and studio space!" });
    assert.equal(created.status, 201);
    assert.equal(created.body.rating, 5);
    const reviewId = created.body._id;

    const reviews = await request(app).get(`/classes/${APPROVED_CLASS_ID}/reviews`);
    assert.equal(reviews.status, 200);
    assert.equal(reviews.body.totalReviews, 1);
    assert.equal(reviews.body.averageRating, 5);

    // Another student cannot delete Student A's review
    const forbidden = await request(app)
      .delete(`/reviews/${reviewId}`)
      .set("Authorization", "Bearer tok-student-b");
    assert.equal(forbidden.status, 403);

    // Author can delete own review
    const deleted = await request(app)
      .delete(`/reviews/${reviewId}`)
      .set("Authorization", "Bearer tok-student-a");
    assert.equal(deleted.status, 200);
  });

  it("returns analytics for admin and instructor with proper RBAC", async () => {
    assert.equal(
      (
        await request(app)
          .get("/analytics/admin")
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      403
    );

    const adminStats = await request(app)
      .get("/analytics/admin")
      .set("Authorization", "Bearer tok-admin");
    assert.equal(adminStats.status, 200);
    assert.equal(adminStats.body.kpis.approvedClasses, 3);
    assert.equal(adminStats.body.kpis.pendingClasses, 1);
    assert.ok(Array.isArray(adminStats.body.revenueByCategory));

    const instStats = await request(app)
      .get("/analytics/instructor")
      .set("Authorization", "Bearer tok-inst-a");
    assert.equal(instStats.status, 200);
    assert.equal(instStats.body.kpis.totalClasses, 2);
    assert.equal(instStats.body.kpis.totalStudents, 17);
  });

  it("handles demo role provisioning and prevents demo admin from modifying primary admin", async () => {
    await request(app)
      .put("/users")
      .set("Authorization", "Bearer tok-demo-inst")
      .send({
        name: "Demo Instructor",
        email: "demo.instructor@rhythmversedance.com",
        image: "https://example.com/di.jpg",
      });
    const demoInst = await collections.usersCollection.findOne({
      email: "demo.instructor@rhythmversedance.com",
    });
    assert.equal(demoInst.role, "instructor");

    const blocked = await request(app)
      .patch(`/user/${USERS.admin._id}`)
      .set("Authorization", "Bearer tok-demo-admin")
      .send({ role: "student" });
    assert.equal(blocked.status, 403);
  });

  it("handles Stripe webhook verification and marks payment webhookVerified", async () => {
    const noSecret = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .send("{}");
    assert.equal(noSecret.status, 503);

    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_123";
    const badSig = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "bad_sig")
      .send("{}");
    assert.equal(badSig.status, 400);

    await collections.paymentsCollection.insertOne({
      email: "studenta@example.com",
      transactionId: "pi_webhook_001",
      price: 150,
      classId: APPROVED_CLASS_ID.toString(),
      webhookVerified: false,
    });

    const validEvent = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "valid_sig")
      .send(
        JSON.stringify({
          type: "payment_intent.succeeded",
          data: { object: { id: "pi_webhook_001" } },
        })
      );
    assert.equal(validEvent.status, 200);
    assert.equal(validEvent.body.received, true);

    const updated = await collections.paymentsCollection.findOne({
      transactionId: "pi_webhook_001",
    });
    assert.equal(updated.webhookVerified, true);
  });

  it("rejects unauthenticated requests, enforces RBAC/IDOR & validates input", async () => {
    assert.equal((await request(app).get("/users")).status, 401);
    assert.equal(
      (
        await request(app)
          .get("/selected?email=studentb@example.com")
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .patch(`/myClasses/${PENDING_CLASS_ID}`)
          .set("Authorization", "Bearer tok-inst-a")
          .send({ seats: 25, price: 140 })
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .get("/selected/not-an-object-id")
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      400
    );
  });

  it("handles full student flow: select -> payment intent -> payment record & receipt", async () => {
    const fullRes = await request(app)
      .post("/selected")
      .set("Authorization", "Bearer tok-student-a")
      .send({ classId: FULL_CLASS_ID.toString() });
    assert.equal(fullRes.status, 400);

    const selectRes = await request(app)
      .post("/selected")
      .set("Authorization", "Bearer tok-student-a")
      .send({ classId: APPROVED_CLASS_ID.toString(), price: 1 });
    assert.equal(selectRes.status, 201);
    const selectedId = selectRes.body.insertedId;

    const intentRes = await request(app)
      .post("/create-payment-intent")
      .set("Authorization", "Bearer tok-student-a")
      .send({ selectedClassId: selectedId, price: 1 });
    assert.equal(intentRes.status, 200);
    assert.equal(lastPaymentIntentArgs.amount, 15000);

    const payRes = await request(app)
      .post("/payments")
      .set("Authorization", "Bearer tok-student-a")
      .send({
        transactionId: "pi_tx_unique_001",
        classId: APPROVED_CLASS_ID.toString(),
        selectedClassId: selectedId,
        price: 1,
        paymentMethod: "demo",
      });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.body.payment.price, 150);
    assert.equal(payRes.body.payment.paymentMethod, "demo");
  });
});
