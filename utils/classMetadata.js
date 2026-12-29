const DAY_ORDER = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const STUDIO_ROOMS = [
  "Studio A — Grand Hall",
  "Studio B — Rhythm Loft",
  "Studio C — Mirrors Room",
  "Studio D — Stage Lab",
];

const CATEGORY_PRESETS = [
  {
    match: /fusion/i,
    category: "Contemporary Fusion",
    level: "Intermediate",
    duration: "10 Weeks",
    studioRoom: "Studio C — Mirrors Room",
    schedule: [
      { day: "Tuesday", startTime: "18:00", endTime: "19:30" },
      { day: "Thursday", startTime: "18:00", endTime: "19:30" },
    ],
    syllabus: [
      "Week 1–2: Blending contemporary floorwork with ballet alignment and jazz isolations",
      "Week 3–5: Dynamic transitions, breath control, and musicality exploration",
      "Week 6–8: Partnering phrases, spatial awareness, and expressive improvisation",
      "Week 9–10: Original fusion choreography rehearsal and live showcase filming",
    ],
  },
  {
    match: /contemporary/i,
    category: "Contemporary",
    level: "All Levels",
    duration: "10 Weeks",
    studioRoom: "Studio A — Grand Hall",
    schedule: [
      { day: "Monday", startTime: "17:30", endTime: "19:00" },
      { day: "Wednesday", startTime: "17:30", endTime: "19:00" },
    ],
    syllabus: [
      "Week 1–2: Grounded posture, spinal articulation, and release technique",
      "Week 3–5: Suspension, momentum, and traveling across the floor",
      "Week 6–8: Emotional storytelling and contemporary phrase building",
      "Week 9–10: Group piece composition and studio performance evening",
    ],
  },
  {
    match: /ballet/i,
    category: "Ballet",
    level: "Beginner",
    duration: "12 Weeks",
    studioRoom: "Studio A — Grand Hall",
    schedule: [
      { day: "Monday", startTime: "16:00", endTime: "17:15" },
      { day: "Friday", startTime: "16:00", endTime: "17:15" },
    ],
    syllabus: [
      "Week 1–3: Five classical positions, barre fundamentals, and turnout alignment",
      "Week 4–6: Pliés, tendus, dégagés, and graceful port de bras",
      "Week 7–9: Center adagio, balance drills, and petit allegro jumps",
      "Week 10–12: Classical variation phrasing and recital preparation",
    ],
  },
  {
    match: /hip[\s-]?hop/i,
    category: "Hip-Hop",
    level: "All Levels",
    duration: "8 Weeks",
    studioRoom: "Studio B — Rhythm Loft",
    schedule: [
      { day: "Tuesday", startTime: "19:30", endTime: "21:00" },
      { day: "Saturday", startTime: "14:00", endTime: "15:30" },
    ],
    syllabus: [
      "Week 1–2: Groove foundations, bounce, rock, and boom-bap musicality",
      "Week 3–4: Popping, locking, and sharp isolation control",
      "Week 5–6: Urban choreography combos and stage confidence",
      "Week 7–8: Freestyle cyphers and crew video showcase",
    ],
  },
  {
    match: /street|urban/i,
    category: "Street / Urban",
    level: "Intermediate",
    duration: "8 Weeks",
    studioRoom: "Studio B — Rhythm Loft",
    schedule: [
      { day: "Wednesday", startTime: "19:30", endTime: "21:00" },
      { day: "Saturday", startTime: "16:00", endTime: "17:30" },
    ],
    syllabus: [
      "Week 1–2: Footwork fundamentals, breaking grooves, and rhythm layers",
      "Week 3–4: Krump energy control, waacking lines, and tutting geometry",
      "Week 5–6: High-impact choreography and camera-ready blocking",
      "Week 7–8: Battle etiquette, freestyle rounds, and live showcase",
    ],
  },
  {
    match: /jazz/i,
    category: "Jazz",
    level: "Intermediate",
    duration: "10 Weeks",
    studioRoom: "Studio C — Mirrors Room",
    schedule: [
      { day: "Monday", startTime: "19:15", endTime: "20:30" },
      { day: "Thursday", startTime: "19:15", endTime: "20:30" },
    ],
    syllabus: [
      "Week 1–2: Warm-up isolations, jazz walks, and syncopated footwork",
      "Week 3–5: Turns, pirouettes, leaps, and directional changes",
      "Week 6–8: Broadway-inspired and commercial jazz combinations",
      "Week 9–10: Full routine polish and spotlight presentation",
    ],
  },
  {
    match: /tap/i,
    category: "Tap",
    level: "Beginner",
    duration: "8 Weeks",
    studioRoom: "Studio C — Mirrors Room",
    schedule: [
      { day: "Wednesday", startTime: "16:00", endTime: "17:15" },
      { day: "Sunday", startTime: "11:00", endTime: "12:15" },
    ],
    syllabus: [
      "Week 1–2: Clean brushes, flaps, shuffles, and weight shifts",
      "Week 3–4: Cramp rolls, paradiddles, and clear acoustic tone",
      "Week 5–6: Syncopation, call-and-response rhythm circles, and swing",
      "Week 7–8: Improvisational trading fours and rhythmic showcase",
    ],
  },
  {
    match: /latin/i,
    category: "Latin",
    level: "All Levels",
    duration: "8 Weeks",
    studioRoom: "Studio B — Rhythm Loft",
    schedule: [
      { day: "Thursday", startTime: "18:30", endTime: "20:00" },
      { day: "Sunday", startTime: "15:00", endTime: "16:30" },
    ],
    syllabus: [
      "Week 1–2: Salsa & bachata basic timing, Cuban motion, and frame",
      "Week 3–4: Lead/follow connection, cross-body leads, and turns",
      "Week 5–6: Cha-cha-cha footwork and vibrant musical accents",
      "Week 7–8: Social dancing fluency and Latin night mini-showcase",
    ],
  },
  {
    match: /ballroom/i,
    category: "Ballroom",
    level: "All Levels",
    duration: "10 Weeks",
    studioRoom: "Studio A — Grand Hall",
    schedule: [
      { day: "Friday", startTime: "18:00", endTime: "19:30" },
      { day: "Sunday", startTime: "17:00", endTime: "18:30" },
    ],
    syllabus: [
      "Week 1–2: Frame, posture, and classic waltz box step mastery",
      "Week 3–5: Foxtrot gliding lines and rhythmic swing basics",
      "Week 6–8: Tango drama, rumba hip action, and floor craft",
      "Week 9–10: Partner medley choreography and formal studio gala",
    ],
  },
  {
    match: /folk|cultural/i,
    category: "Folk & Cultural",
    level: "All Levels",
    duration: "8 Weeks",
    studioRoom: "Studio D — Stage Lab",
    schedule: [
      { day: "Saturday", startTime: "11:00", endTime: "12:30" },
      { day: "Sunday", startTime: "13:00", endTime: "14:30" },
    ],
    syllabus: [
      "Week 1–2: Cultural context, musical rhythms, and ensemble formations",
      "Week 3–4: Traditional footwork patterns and expressive hand gestures",
      "Week 5–6: Cross-cultural storytelling and regional choreography",
      "Week 7–8: Community showcase with traditional accompaniment",
    ],
  },
  {
    match: /musical|theater/i,
    category: "Musical Theater",
    level: "Intermediate",
    duration: "10 Weeks",
    studioRoom: "Studio D — Stage Lab",
    schedule: [
      { day: "Tuesday", startTime: "16:30", endTime: "18:00" },
      { day: "Friday", startTime: "19:45", endTime: "21:15" },
    ],
    syllabus: [
      "Week 1–2: Stage presence, character motivation, and lyric phrasing",
      "Week 3–5: Show-stopping jazz & Fosse-inspired staging vocabulary",
      "Week 6–8: Ensemble synchronization and quick audition combos",
      "Week 9–10: Theatrical showcase number with dramatic lighting cues",
    ],
  },
];

function inferPreset(title = "") {
  const found = CATEGORY_PRESETS.find((preset) => preset.match.test(title));
  if (found) {
    return found;
  }
  const idx = Math.abs(
    String(title)
      .split("")
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  );
  return {
    category: "Contemporary",
    level: "All Levels",
    duration: "8 Weeks",
    studioRoom: STUDIO_ROOMS[idx % STUDIO_ROOMS.length],
    schedule: [
      {
        day: DAY_ORDER[idx % 5],
        startTime: "18:00",
        endTime: "19:30",
      },
    ],
    syllabus: [
      "Week 1–2: Core posture, rhythm sensitivity, and movement warm-ups",
      "Week 3–4: Foundational vocabulary and musical phrase building",
      "Week 5–6: Dynamic sequences and stylistic expression",
      "Week 7–8: Final choreography polish and studio showcase",
    ],
  };
}

const CDN_BASE = "https://rhythmverse-dance-school.web.app/images";

const LEGACY_IMAGE_MAP = {
  // Class cover images
  "https://i.ibb.co/58YmxBY/folk-culture-dance-2.jpg": `${CDN_BASE}/classes/folk-culture-dance-2.webp`,
  "https://i.ibb.co/yShZdwF/Street-Dance.jpg": `${CDN_BASE}/classes/street-dance.webp`,
  "https://i.ibb.co/BPcfX9y/Musical-Theater-Dance.jpg": `${CDN_BASE}/classes/musical-theater-dance.webp`,
  "https://i.ibb.co/P50T4yv/hip-hop-dance.jpg": `${CDN_BASE}/classes/hip-hop-dance.webp`,
  "https://i.ibb.co/yFRGgqD/Contemporary-Fusion-dance.jpg": `${CDN_BASE}/classes/contemporary-fusion-dance.webp`,
  "https://i.ibb.co/MM46sW5/Contemporary-dance.jpg": `${CDN_BASE}/classes/contemporary-dance.webp`,
  "https://i.ibb.co/XVmp4L2/ballroom-dance.jpg": `${CDN_BASE}/classes/ballroom-dance.webp`,
  "https://i.ibb.co/Y7gWWBH/tap-dance.jpg": `${CDN_BASE}/classes/tap-dance.webp`,
  "https://i.ibb.co/kyCZfLr/ballet-dance.jpg": `${CDN_BASE}/classes/ballet-dance.webp`,
  "https://i.ibb.co/0tgTsYh/latin-dance.jpg": `${CDN_BASE}/classes/latin-dance.webp`,
  "https://i.ibb.co/dkXgX2s/jaaz-dance.jpg": `${CDN_BASE}/classes/jazz-dance.webp`,
  "https://i.ibb.co/ThJ2R23/folk-culture-dance.jpg": `${CDN_BASE}/classes/cultural-style-dance.webp`,
  "https://i.ibb.co/bW8zCBX/Urban-Styles-dance.jpg": `${CDN_BASE}/classes/urban-style-dance.webp`,
  // Instructor portraits
  "https://i.ibb.co/GpN0Lwx/mansiya-vp.gif": `${CDN_BASE}/instructors/mansiya-vp.webp`,
  "https://i.ibb.co/M5K7jrf/les-twins.webp": `${CDN_BASE}/instructors/les-twins.webp`,
  "https://i.ibb.co/XWDTkYk/Joan-Bayley.jpg": `${CDN_BASE}/instructors/joan-bayley.webp`,
  "https://i.ibb.co/tJMMJcs/MC-Hammer.webp": `${CDN_BASE}/instructors/mc-hammer.webp`,
  "https://i.ibb.co/rM3pFYy/akram-khan.jpg": `${CDN_BASE}/instructors/akram-khan.webp`,
  "https://i.ibb.co/KbCZ5My/Martha-Graham.jpg": `${CDN_BASE}/instructors/martha-graham.webp`,
  "https://i.ibb.co/wdr7dq5/arthur-murray.webp": `${CDN_BASE}/instructors/arthur-murray.webp`,
  "https://i.ibb.co/sjYRZBQ/Savion-Glover.webp": `${CDN_BASE}/instructors/savion-glover.webp`,
  "https://i.ibb.co/dGPH3QH/Henry-Danton.webp": `${CDN_BASE}/instructors/henry-danton.webp`,
  "https://i.ibb.co/mt52VCs/Albert-Torres.jpg": `${CDN_BASE}/instructors/albert-torres.webp`,
  "https://i.ibb.co/61G4hQv/Graciela-Daniele.webp": `${CDN_BASE}/instructors/graciela-daniele.webp`,
  "https://lh3.googleusercontent.com/a/AAcHTtd4y0DZlCh-1GqILYt7Ihrxn0pR4RJfZSj-ysrwNg=s96-c": `${CDN_BASE}/instructors/alaul-bashar.webp`,
};

const INSTRUCTOR_EMAIL_IMAGE_MAP = {
  "safa@kabir.com": `${CDN_BASE}/instructors/safa-kabir.webp`,
  "alaulbasharkamrul@gmail.com": `${CDN_BASE}/instructors/alaul-bashar.webp`,
};

function resolveOptimizedImage(url, { instructorEmail, fallback } = {}) {
  const emailKey = String(instructorEmail || "").trim().toLowerCase();
  if (emailKey && INSTRUCTOR_EMAIL_IMAGE_MAP[emailKey]) {
    return INSTRUCTOR_EMAIL_IMAGE_MAP[emailKey];
  }
  const cleanUrl = typeof url === "string" ? url.trim() : "";
  if (cleanUrl && LEGACY_IMAGE_MAP[cleanUrl]) {
    return LEGACY_IMAGE_MAP[cleanUrl];
  }
  return cleanUrl || fallback || "";
}

function enrichClassDoc(doc, ratingStats) {
  if (!doc) return doc;
  const preset = inferPreset(doc.title);
  const seats = Number(doc.seats) || 0;
  const students = Number(doc.students) || 0;
  const price = Number(doc.price) || 0;
  const availableSeats = Math.max(0, seats - students);

  const avgRating =
    ratingStats && ratingStats.reviewCount > 0
      ? Number(ratingStats.avgRating.toFixed(1))
      : 0;
  const reviewCount = ratingStats ? ratingStats.reviewCount : 0;

  const enrichedInstructor = doc.instructor
    ? {
        ...doc.instructor,
        image: resolveOptimizedImage(doc.instructor.image, {
          instructorEmail: doc.instructor.email,
        }),
      }
    : doc.instructor;

  return {
    ...doc,
    image: resolveOptimizedImage(doc.image),
    instructor: enrichedInstructor,
    seats,
    students,
    price,
    availableSeats,
    category: doc.category || preset.category,
    level: doc.level || preset.level,
    duration: doc.duration || preset.duration,
    studioRoom: doc.studioRoom || preset.studioRoom,
    schedule:
      Array.isArray(doc.schedule) && doc.schedule.length > 0
        ? doc.schedule
        : preset.schedule,
    syllabus:
      Array.isArray(doc.syllabus) && doc.syllabus.length > 0
        ? doc.syllabus
        : preset.syllabus,
    avgRating,
    reviewCount,
  };
}

function getDayRank(day) {
  const idx = DAY_ORDER.indexOf(day);
  return idx === -1 ? 99 : idx;
}

module.exports = {
  DAY_ORDER,
  STUDIO_ROOMS,
  inferPreset,
  enrichClassDoc,
  resolveOptimizedImage,
  getDayRank,
};
