const { z } = require("zod");

function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const httpUrlSchema = z
  .string()
  .trim()
  .refine(isHttpUrl, { message: "Must be a valid http or https URL" });

const scheduleSlotSchema = z.object({
  day: z.enum([
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ]),
  startTime: z.string().trim().regex(/^\d{2}:\d{2}$/, "Use HH:MM format"),
  endTime: z.string().trim().regex(/^\d{2}:\d{2}$/, "Use HH:MM format"),
});

const createClassSchema = z.object({
  title: z.string().trim().min(2).max(120),
  image: httpUrlSchema,
  seats: z.coerce.number().int().min(1).max(1000),
  price: z.coerce.number().finite().min(0).max(100000),
  details: z.string().trim().min(10).max(2000),
  category: z.string().trim().min(2).max(60).optional(),
  level: z
    .enum(["Beginner", "Intermediate", "Advanced", "All Levels"])
    .optional(),
  duration: z.string().trim().min(2).max(40).optional(),
  studioRoom: z.string().trim().min(2).max(80).optional(),
  schedule: z.array(scheduleSlotSchema).max(7).optional(),
  syllabus: z.array(z.string().trim().min(3).max(240)).max(12).optional(),
  instructor: z
    .object({
      name: z.string().trim().min(1).max(120).optional(),
      image: z.string().trim().optional(),
      email: z.string().trim().email().optional(),
    })
    .optional(),
});

const updateClassSchema = z.object({
  seats: z.coerce.number().int().min(1).max(1000),
  price: z.coerce.number().finite().min(0).max(100000),
});

const manageClassStatusSchema = z
  .object({
    updateStatus: z
      .object({
        status: z.enum(["Approved", "Denied"]),
      })
      .optional(),
    status: z.enum(["Approved", "Denied"]).optional(),
  })
  .refine((data) => Boolean(data.updateStatus?.status || data.status), {
    message: "Status must be Approved or Denied",
  });

const feedbackSchema = z.object({
  feedback: z.string().trim().min(2).max(1000),
});

const updateUserRoleSchema = z.object({
  role: z.enum(["student", "instructor", "admin"]),
});

const upsertUserSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  image: z.string().trim().max(2000).optional().default(""),
});

const selectedClassSchema = z.object({
  classId: z.string().trim().min(1),
  name: z.string().trim().max(120).optional(),
  instructor: z.string().trim().max(120).optional(),
  image: z.string().trim().max(2000).optional(),
  price: z.coerce.number().finite().min(0).max(100000).optional(),
  email: z.string().trim().email().optional(),
});

const paymentIntentSchema = z
  .object({
    selectedClassId: z.string().trim().min(1).optional(),
    price: z.coerce.number().finite().positive().max(100000).optional(),
  })
  .refine((data) => Boolean(data.selectedClassId || data.price !== undefined), {
    message: "Either selectedClassId or price is required",
  });

const paymentRecordSchema = z.object({
  email: z.string().trim().email().optional(),
  transactionId: z.string().trim().min(3).max(200),
  price: z.coerce.number().finite().min(0).max(100000).optional(),
  name: z.string().trim().max(120).optional(),
  classId: z.string().trim().min(1),
  selectedClassId: z.string().trim().min(1),
  image: z.string().trim().max(2000).optional(),
  date: z.string().trim().max(120).optional(),
  paymentMethod: z.enum(["stripe", "demo"]).optional().default("stripe"),
});

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(5).max(1000),
});

const wishlistSchema = z.object({
  classId: z.string().trim().min(1),
});

function formatZodError(error) {
  const issues = error?.issues || error?.errors || [];
  return issues.map((issue) => ({
    path: Array.isArray(issue.path) ? issue.path.join(".") : "",
    message: issue.message,
  }));
}

module.exports = {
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
};
