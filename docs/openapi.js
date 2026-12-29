const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "RhythmVerse Dance School API",
    version: "2.1.0",
    description:
      "Production REST API for RhythmVerse Dance School — featuring Firebase ID Token verification, RBAC (Student/Instructor/Admin), class catalog search & filtering, deduplicated instructor profiles, weekly schedule, wishlist, reviews, Stripe payments & webhooks, and analytics.",
    contact: {
      name: "RhythmVerse Dance School",
      email: "contact@rhythmversedance.com",
    },
  },
  servers: [
    {
      url: "https://rhythm-verse-dance-school-server.vercel.app",
      description: "Production (Vercel)",
    },
    {
      url: "http://localhost:5000",
      description: "Local development",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT (Firebase ID Token or HS256)",
      },
    },
  },
  tags: [
    { name: "System", description: "Health & API docs" },
    { name: "Auth", description: "Token exchange & user roles" },
    { name: "Classes", description: "Public class catalog & details" },
    { name: "Instructors", description: "Unique instructor profiles" },
    { name: "Schedule", description: "Weekly studio timetable" },
    { name: "Reviews", description: "Ratings & student reviews" },
    { name: "Wishlist", description: "Saved classes" },
    { name: "Student", description: "Selected classes & payments" },
    { name: "Instructor", description: "Manage own classes & analytics" },
    { name: "Admin", description: "Approve classes, manage users & analytics" },
  ],
  paths: {
    "/": {
      get: {
        tags: ["System"],
        summary: "API welcome check",
        responses: { 200: { description: "Server running message" } },
      },
    },
    "/health": {
      get: {
        tags: ["System"],
        summary: "Health check endpoint",
        responses: { 200: { description: "Service status JSON" } },
      },
    },
    "/api-docs.json": {
      get: {
        tags: ["System"],
        summary: "OpenAPI 3.1 JSON specification",
        responses: { 200: { description: "OpenAPI spec document" } },
      },
    },
    "/jwt": {
      post: {
        tags: ["Auth"],
        summary: "Exchange verified Firebase ID Token for HS256 JWT",
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: "Signed JWT token" },
          401: { description: "Invalid Firebase ID token" },
        },
      },
    },
    "/classes": {
      get: {
        tags: ["Classes"],
        summary: "List approved classes with search, filter & sort",
        parameters: [
          { name: "search", in: "query", schema: { type: "string" } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "level", in: "query", schema: { type: "string" } },
          { name: "minPrice", in: "query", schema: { type: "number" } },
          { name: "maxPrice", in: "query", schema: { type: "number" } },
          {
            name: "sort",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "popular",
                "price_asc",
                "price_desc",
                "seats_desc",
                "rating_desc",
                "newest",
              ],
            },
          },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: { 200: { description: "Enriched classes array" } },
      },
      post: {
        tags: ["Instructor"],
        summary: "Submit a new class for approval",
        security: [{ bearerAuth: [] }],
        responses: {
          201: { description: "Created pending class" },
          400: { description: "Validation failed" },
          403: { description: "Instructor role required" },
        },
      },
    },
    "/classes/{id}": {
      get: {
        tags: ["Classes"],
        summary: "Get enriched class details, review summary & related classes",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          200: { description: "Enriched class detail payload" },
          400: { description: "Invalid ID format" },
          404: { description: "Class not found" },
        },
      },
      patch: {
        tags: ["Student"],
        summary: "Atomically increment student count if seats remain",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Updated class count" } },
      },
    },
    "/classes/{id}/reviews": {
      get: {
        tags: ["Reviews"],
        summary: "List reviews and average rating for a class",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Reviews summary & items" } },
      },
      post: {
        tags: ["Reviews"],
        summary: "Create or update your review for an approved class",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 201: { description: "Saved review" } },
      },
    },
    "/reviews/{id}": {
      delete: {
        tags: ["Reviews"],
        summary: "Delete a review (author or admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Deleted review" } },
      },
    },
    "/instructors": {
      get: {
        tags: ["Instructors"],
        summary: "Deduplicated directory of instructors across approved classes",
        parameters: [
          { name: "search", in: "query", schema: { type: "string" } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: { 200: { description: "Unique instructor summaries" } },
      },
    },
    "/instructors/{email}": {
      get: {
        tags: ["Instructors"],
        summary: "Instructor profile with all approved classes taught",
        parameters: [
          {
            name: "email",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          200: { description: "Instructor profile" },
          404: { description: "Instructor not found" },
        },
      },
    },
    "/schedule": {
      get: {
        tags: ["Schedule"],
        summary: "Weekly studio class timetable",
        parameters: [
          { name: "day", in: "query", schema: { type: "string" } },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "level", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "Sorted weekly schedule slots" } },
      },
    },
    "/wishlist": {
      get: {
        tags: ["Wishlist"],
        summary: "Get current user's wishlisted classes",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Wishlisted classes" } },
      },
      post: {
        tags: ["Wishlist"],
        summary: "Add class to wishlist",
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: "Saved wishlist item" } },
      },
    },
    "/wishlist/{id}": {
      delete: {
        tags: ["Wishlist"],
        summary: "Remove class from wishlist by classId or wishlist _id",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Removed item" } },
      },
    },
    "/selected": {
      get: {
        tags: ["Student"],
        summary: "List student's selected classes",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Selected classes" } },
      },
      post: {
        tags: ["Student"],
        summary: "Select an approved class with available seats",
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: "Selected class saved" } },
      },
    },
    "/selected/{id}": {
      get: {
        tags: ["Student"],
        summary: "Get single selected class (owner only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Selected class item" } },
      },
      delete: {
        tags: ["Student"],
        summary: "Remove selected class (owner only)",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Deleted count" } },
      },
    },
    "/create-payment-intent": {
      post: {
        tags: ["Student"],
        summary: "Create server-authoritative Stripe PaymentIntent",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Stripe clientSecret" } },
      },
    },
    "/payment": {
      get: {
        tags: ["Student"],
        summary: "List student's payments / enrolled classes",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Payment records" } },
      },
    },
    "/payments": {
      post: {
        tags: ["Student"],
        summary: "Record payment, remove selected item & increment enrollment",
        security: [{ bearerAuth: [] }],
        responses: { 201: { description: "Payment confirmation & receipt data" } },
      },
    },
    "/webhooks/stripe": {
      post: {
        tags: ["Student"],
        summary: "Stripe webhook handler (raw body signature verified)",
        responses: {
          200: { description: "Webhook acknowledged" },
          400: { description: "Invalid signature" },
          503: { description: "Webhook secret not configured" },
        },
      },
    },
    "/myClasses": {
      get: {
        tags: ["Instructor"],
        summary: "List classes created by current instructor",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Instructor classes" } },
      },
    },
    "/myClasses/{id}": {
      patch: {
        tags: ["Instructor"],
        summary: "Update seats and price of own class",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Update result" } },
      },
      delete: {
        tags: ["Instructor"],
        summary: "Delete own class",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Delete result" } },
      },
    },
    "/manageClasses": {
      get: {
        tags: ["Admin"],
        summary: "List pending classes awaiting review",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Pending classes" } },
      },
    },
    "/updatedClasses": {
      get: {
        tags: ["Admin"],
        summary: "List previously approved or denied classes",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Reviewed classes" } },
      },
    },
    "/manageClasses/{id}": {
      patch: {
        tags: ["Admin"],
        summary: "Approve or deny a class",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Status updated" } },
      },
    },
    "/updateFeedback/{id}": {
      put: {
        tags: ["Admin"],
        summary: "Send review feedback for a class",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Feedback saved" } },
      },
    },
    "/users": {
      get: {
        tags: ["Admin"],
        summary: "List all registered users",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Users array" } },
      },
      put: {
        tags: ["Auth"],
        summary: "Upsert authenticated user profile (preserves existing role)",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Upsert result" } },
      },
    },
    "/user/{id}": {
      patch: {
        tags: ["Admin"],
        summary: "Update a user's role",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Role updated" } },
      },
    },
    "/users/admin/{email}": {
      get: {
        tags: ["Auth"],
        summary: "Check whether email has admin role",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "email",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: { 200: { description: "{ admin: boolean }" } },
      },
    },
    "/users/instructor/{email}": {
      get: {
        tags: ["Auth"],
        summary: "Check whether email has instructor role",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "email",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: { 200: { description: "{ instructor: boolean }" } },
      },
    },
    "/analytics/admin": {
      get: {
        tags: ["Admin"],
        summary: "Revenue, enrollment, status & category analytics",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Admin dashboard analytics" } },
      },
    },
    "/analytics/instructor": {
      get: {
        tags: ["Instructor"],
        summary: "Instructor performance KPIs and seat occupancy breakdown",
        security: [{ bearerAuth: [] }],
        responses: { 200: { description: "Instructor analytics" } },
      },
    },
  },
};

function renderApiDocsHtml() {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>RhythmVerse Dance School — API Docs</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.20.1/swagger-ui.css" />
    <style>
      body { margin: 0; background: #faf8f9; font-family: system-ui, sans-serif; }
      .topbar { display: none; }
      .hero-bar { background: #181420; color: #fff; padding: 18px 28px; display: flex; align-items: center; justify-content: space-between; }
      .hero-bar h1 { margin: 0; font-size: 20px; font-weight: 700; }
      .hero-bar a { color: #fdd8d6; text-decoration: none; font-size: 14px; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="hero-bar">
      <h1>RhythmVerse Dance School API — OpenAPI 3.1</h1>
      <a href="/api-docs.json" target="_blank" rel="noreferrer">Download JSON Spec &rarr;</a>
    </div>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5.20.1/swagger-ui-bundle.js"></script>
    <script>
      window.ui = SwaggerUIBundle({
        url: "/api-docs.json",
        dom_id: "#swagger-ui",
        deepLinking: true,
        persistAuthorization: true
      });
    </script>
  </body>
</html>`;
}

module.exports = {
  openApiSpec,
  renderApiDocsHtml,
};
