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
};

const APPROVED_CLASS_ID = new ObjectId();
const PENDING_CLASS_ID = new ObjectId();
const FULL_CLASS_ID = new ObjectId();
const SELECTED_B_ID = new ObjectId();

let collections;
let lastPaymentIntentArgs;

beforeEach(() => {
  lastPaymentIntentArgs = null;
  collections = {
    classesCollection: createMockCollection([
      {
        _id: APPROVED_CLASS_ID,
        title: "Ballet Basics",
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
        title: "Full Hip-Hop",
        image: "https://example.com/hiphop.jpg",
        details: "Urban hip-hop choreography class that is currently at capacity.",
        seats: 10,
        students: 10,
        price: 99,
        status: "Approved",
        instructor: {
          name: "Instructor A",
          email: "instructora@example.com",
          image: "https://example.com/ia.jpg",
        },
      },
    ]),
    usersCollection: createMockCollection(Object.values(USERS)),
    selectedCollection: createMockCollection([
      {
        _id: SELECTED_B_ID,
        classId: APPROVED_CLASS_ID.toString(),
        name: "Ballet Basics",
        instructor: "Instructor A",
        image: "https://example.com/ballet.jpg",
        price: 150,
        email: "studentb@example.com",
      },
    ]),
    paymentsCollection: createMockCollection([]),
    classUpdatesCollection: createMockCollection([]),
  };

  app.setCollectionProvider(async () => collections);
  app.setTokenVerifier(async (token) => {
    const map = {
      "tok-student-a": { uid: "u-sa", email: "studenta@example.com", name: "Student A" },
      "tok-student-b": { uid: "u-sb", email: "studentb@example.com", name: "Student B" },
      "tok-inst-a": { uid: "u-ia", email: "instructora@example.com", name: "Instructor A" },
      "tok-inst-b": { uid: "u-ib", email: "instructorb@example.com", name: "Instructor B" },
      "tok-admin": { uid: "u-ad", email: "admin@example.com", name: "Admin User" },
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
  });
});

after(() => {
  app.resetCollectionProvider();
  app.resetTokenVerifier();
  app.resetStripeClient();
});

describe("RhythmVerse API v2", () => {
  it("GET / and GET /health return healthy responses", async () => {
    const root = await request(app).get("/");
    assert.equal(root.status, 200);
    assert.match(root.text, /RhythmVerse is running/);

    const health = await request(app).get("/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
  });

  it("GET /classes returns only approved classes with coerced numeric fields and respects limit", async () => {
    const res = await request(app).get("/classes?limit=1");
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].title, "Full Hip-Hop");
    assert.equal(typeof res.body[0].seats, "number");
    assert.equal(typeof res.body[0].price, "number");

    const all = await request(app).get("/classes");
    assert.equal(all.status, 200);
    assert.equal(all.body.length, 2);
    const ballet = all.body.find((c) => c.title === "Ballet Basics");
    assert.equal(ballet.seats, 20);
    assert.equal(ballet.price, 150);
  });

  it("rejects unauthenticated requests to protected endpoints with 401", async () => {
    const checks = [
      request(app).get("/users"),
      request(app).get("/manageClasses"),
      request(app).get("/myClasses"),
      request(app).post("/classes").send({}),
      request(app).get("/selected"),
      request(app).post("/selected").send({}),
      request(app).put("/users").send({}),
      request(app).post("/create-payment-intent").send({ price: 50 }),
      request(app).post("/payments").send({}),
    ];
    for (const req of checks) {
      const res = await req;
      assert.equal(res.status, 401);
    }
  });

  it("enforces RBAC: student cannot access admin or instructor endpoints", async () => {
    assert.equal(
      (await request(app).get("/manageClasses").set("Authorization", "Bearer tok-student-a")).status,
      403
    );
    assert.equal(
      (await request(app).get("/users").set("Authorization", "Bearer tok-student-a")).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .patch(`/user/${USERS.studentA._id}`)
          .set("Authorization", "Bearer tok-student-a")
          .send({ role: "admin" })
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .post("/classes")
          .set("Authorization", "Bearer tok-student-a")
          .send({
            title: "Test Class",
            image: "https://example.com/x.jpg",
            seats: 10,
            price: 50,
            details: "Some valid details here",
          })
      ).status,
      403
    );
  });

  it("enforces instructor ownership on PATCH and DELETE /myClasses/:id", async () => {
    const patchRes = await request(app)
      .patch(`/myClasses/${PENDING_CLASS_ID}`)
      .set("Authorization", "Bearer tok-inst-a")
      .send({ seats: 25, price: 140 });
    assert.equal(patchRes.status, 403);

    const deleteRes = await request(app)
      .delete(`/myClasses/${PENDING_CLASS_ID}`)
      .set("Authorization", "Bearer tok-inst-a");
    assert.equal(deleteRes.status, 403);
  });

  it("prevents IDOR on /selected and /payment", async () => {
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
          .get(`/selected/${SELECTED_B_ID}`)
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      403
    );
    assert.equal(
      (
        await request(app)
          .delete(`/selected/${SELECTED_B_ID}`)
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      404
    );
    assert.equal(
      (
        await request(app)
          .get("/payment?email=studentb@example.com")
          .set("Authorization", "Bearer tok-student-a")
      ).status,
      403
    );
  });

  it("PUT /users preserves existing admin role and sets student role only on insert", async () => {
    const adminUpsert = await request(app)
      .put("/users")
      .set("Authorization", "Bearer tok-admin")
      .send({
        name: "Admin Updated",
        email: "admin@example.com",
        image: "https://example.com/new.jpg",
      });
    assert.equal(adminUpsert.status, 200);
    const adminDoc = await collections.usersCollection.findOne({
      email: "admin@example.com",
    });
    assert.equal(adminDoc.role, "admin");
    assert.equal(adminDoc.name, "Admin Updated");

    const newUpsert = await request(app)
      .put("/users")
      .set("Authorization", "Bearer tok-new")
      .send({
        name: "New User",
        email: "newuser@example.com",
        image: "https://example.com/newu.jpg",
      });
    assert.equal(newUpsert.status, 200);
    const newDoc = await collections.usersCollection.findOne({
      email: "newuser@example.com",
    });
    assert.equal(newDoc.role, "student");
  });

  it("PUT /updateFeedback/:id returns 404 for missing class and never upserts skeleton classUpdates", async () => {
    const missingId = new ObjectId();
    const res404 = await request(app)
      .put(`/updateFeedback/${missingId}`)
      .set("Authorization", "Bearer tok-admin")
      .send({ feedback: "Missing class feedback" });
    assert.equal(res404.status, 404);
    assert.equal(collections.classUpdatesCollection._docs.length, 0);

    const resOk = await request(app)
      .put(`/updateFeedback/${PENDING_CLASS_ID}`)
      .set("Authorization", "Bearer tok-admin")
      .send({ feedback: "Please add clearer syllabus details" });
    assert.equal(resOk.status, 200);
    assert.equal(resOk.body.classesResult.modifiedCount, 1);
    assert.equal(resOk.body.classUpdatesResult.matchedCount, 0);
    assert.equal(collections.classUpdatesCollection._docs.length, 0);
  });

  it("handles full student flow: select -> payment intent (server price) -> payment record & seat increment", async () => {
    // Full class cannot be selected
    const fullRes = await request(app)
      .post("/selected")
      .set("Authorization", "Bearer tok-student-a")
      .send({ classId: FULL_CLASS_ID.toString() });
    assert.equal(fullRes.status, 400);

    // Select approved class (even if client tries sending price: 1)
    const selectRes = await request(app)
      .post("/selected")
      .set("Authorization", "Bearer tok-student-a")
      .send({ classId: APPROVED_CLASS_ID.toString(), price: 1 });
    assert.equal(selectRes.status, 201);
    const selectedId = selectRes.body.insertedId;

    // Payment intent uses authoritative class price (150 * 100 = 15000)
    const intentRes = await request(app)
      .post("/create-payment-intent")
      .set("Authorization", "Bearer tok-student-a")
      .send({ selectedClassId: selectedId, price: 1 });
    assert.equal(intentRes.status, 200);
    assert.equal(intentRes.body.clientSecret, "pi_test_secret_123");
    assert.equal(lastPaymentIntentArgs.amount, 15000);

    // Complete payment
    const payRes = await request(app)
      .post("/payments")
      .set("Authorization", "Bearer tok-student-a")
      .send({
        transactionId: "pi_tx_unique_001",
        classId: APPROVED_CLASS_ID.toString(),
        selectedClassId: selectedId,
        price: 1,
      });
    assert.equal(payRes.status, 201);
    assert.equal(payRes.body.deleteResult.deletedCount, 1);

    const updatedClass = await collections.classesCollection.findOne({
      _id: APPROVED_CLASS_ID,
    });
    assert.equal(updatedClass.students, 6);

    const savedPayment = await collections.paymentsCollection.findOne({
      transactionId: "pi_tx_unique_001",
    });
    assert.equal(savedPayment.price, 150);
  });

  it("validates ObjectIds and Zod schemas with 400", async () => {
    const badId = await request(app)
      .get("/selected/not-an-object-id")
      .set("Authorization", "Bearer tok-student-a");
    assert.equal(badId.status, 400);

    const badBody = await request(app)
      .post("/classes")
      .set("Authorization", "Bearer tok-inst-a")
      .send({ title: "x", image: "not-a-url", seats: -1, price: -5, details: "short" });
    assert.equal(badBody.status, 400);
    assert.equal(badBody.body.message, "Validation failed");
  });
});
