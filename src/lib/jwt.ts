// Access tokens are short-lived JWTs signed with HS256.
// Payload: sub = user id, sid = session id (so logout can invalidate the token).

import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { unauthorized } from "./errors.js";

const ISSUER = "broker-sandbox";
const AUDIENCE = "broker-sandbox-api";

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  role: string;
}

export function signAccessToken(payload: AccessTokenPayload, ttlSec = config.accessTokenTtlSec): string {
  return jwt.sign({ sid: payload.sid, role: payload.role }, config.jwtSecret, {
    algorithm: "HS256",
    subject: payload.sub,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: ttlSec,
  });
}

// Token with exp in the past, for practicing the "expired token -> 401" case
export function signExpiredAccessToken(payload: AccessTokenPayload): string {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign({ sid: payload.sid, role: payload.role, iat: now - 120, exp: now - 60 }, config.jwtSecret, {
    algorithm: "HS256",
    subject: payload.sub,
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    // algorithms is pinned: a token with "alg": "none" or RS256 is rejected
    const decoded = jwt.verify(token, config.jwtSecret, {
      algorithms: ["HS256"],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof decoded === "string" || !decoded.sub || typeof decoded.sid !== "string") {
      throw unauthorized("TOKEN_INVALID", "Access token payload is invalid");
    }
    return { sub: decoded.sub, sid: decoded.sid, role: String(decoded.role) };
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw unauthorized("TOKEN_EXPIRED", "Access token has expired");
    if (err instanceof jwt.JsonWebTokenError) throw unauthorized("TOKEN_INVALID", "Access token is invalid");
    throw err;
  }
}
