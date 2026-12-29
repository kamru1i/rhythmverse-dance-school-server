const jwt = require("jsonwebtoken");

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let jwksPromise = null;
let jwtVerifyFn = null;
let customVerifier = null;

function getProjectId() {
  return process.env.FIREBASE_PROJECT_ID || "rhythmverse-dance-school";
}

async function getJoseVerifier() {
  if (!jwksPromise || !jwtVerifyFn) {
    const jose = await import("jose");
    jwtVerifyFn = jose.jwtVerify;
    jwksPromise = jose.createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));
  }
  return { jwtVerify: jwtVerifyFn, jwks: jwksPromise };
}

async function verifyFirebaseIdToken(token) {
  if (customVerifier) {
    const user = await customVerifier(token);
    if (!user?.email) {
      const err = new Error("Invalid authentication token");
      err.statusCode = 401;
      throw err;
    }
    return {
      uid: String(user.uid || ""),
      email: String(user.email).trim().toLowerCase(),
      name: String(user.name || "").trim(),
    };
  }

  const projectId = getProjectId();
  const { jwtVerify, jwks } = await getJoseVerifier();
  const { payload } = await jwtVerify(token, jwks, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
  });

  if (!payload?.sub || !payload?.email) {
    const err = new Error("Token missing required user claims");
    err.statusCode = 401;
    throw err;
  }

  return {
    uid: String(payload.sub),
    email: String(payload.email).trim().toLowerCase(),
    name: String(payload.name || "").trim(),
  };
}

function verifyLegacyJwt(token) {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret) {
    throw new Error("ACCESS_TOKEN_SECRET is not configured");
  }
  const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
  if (!decoded || typeof decoded !== "object" || !decoded.email) {
    throw new Error("Invalid legacy token payload");
  }
  return {
    uid: String(decoded.uid || decoded.sub || ""),
    email: String(decoded.email).trim().toLowerCase(),
    name: String(decoded.name || "").trim(),
  };
}

function setTokenVerifier(fn) {
  customVerifier = fn;
}

function resetTokenVerifier() {
  customVerifier = null;
}

async function verifyJWT(req, res, next) {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) {
    return res
      .status(401)
      .json({ error: true, message: "Unauthorized Access" });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res
      .status(401)
      .json({ error: true, message: "Unauthorized Access" });
  }

  try {
    req.decoded = await verifyFirebaseIdToken(token);
    return next();
  } catch (firebaseErr) {
    if (firebaseErr?.statusCode === 503) {
      return next(firebaseErr);
    }
    if (process.env.ACCESS_TOKEN_SECRET) {
      try {
        req.decoded = verifyLegacyJwt(token);
        return next();
      } catch {
        // Fall through to 401
      }
    }
    return res
      .status(401)
      .json({ error: true, message: "Unauthorized Access" });
  }
}

module.exports = {
  verifyFirebaseIdToken,
  verifyJWT,
  setTokenVerifier,
  resetTokenVerifier,
};
