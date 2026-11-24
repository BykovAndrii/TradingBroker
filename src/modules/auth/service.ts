// Sessions and tokens.
// - access token: JWT, 15 min by default, sent as "Authorization: Bearer <token>"
// - refresh token: random string, 7 days, stored only as a hash, rotated on every refresh

import { randomUUID } from "node:crypto";
import { config } from "../../config.js";
import { prisma, tx, type Tx } from "../../db/client.js";
import type { User } from "../../generated/prisma/client.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import { forbidden, unauthorized } from "../../lib/errors.js";
import { signAccessToken } from "../../lib/jwt.js";
import { toUserProfile } from "../me/schemas.js";

function authResponse(user: User, sessionId: string, refreshToken: string) {
  return {
    accessToken: signAccessToken({ sub: String(user.id), sid: sessionId, role: user.role }),
    refreshToken,
    tokenType: "Bearer" as const,
    expiresIn: config.accessTokenTtlSec,
    refreshExpiresIn: config.refreshTokenTtlSec,
    user: toUserProfile(user),
  };
}

export async function createSession(user: User) {
  const refreshToken = randomToken();
  const session = await tx((db) =>
    db.session.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        refreshTokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + config.refreshTokenTtlSec * 1000),
      },
    }),
  );
  return authResponse(user, session.id, refreshToken);
}

export async function refreshSession(refreshToken: string) {
  const session = await prisma.session.findUnique({
    where: { refreshTokenHash: sha256(refreshToken) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw unauthorized("REFRESH_TOKEN_INVALID", "Refresh token is invalid, expired or already used");
  }
  if (session.user.status === "blocked") throw forbidden("USER_BLOCKED", "User is blocked");

  // Rotation: the old refresh token stops working, the client must use the new one
  const nextRefreshToken = randomToken();
  const rotated = await tx((db) =>
    db.session.updateMany({
      where: { id: session.id, refreshTokenHash: session.refreshTokenHash, revokedAt: null },
      data: {
        refreshTokenHash: sha256(nextRefreshToken),
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + config.refreshTokenTtlSec * 1000),
      },
    }),
  );
  // Two parallel refreshes with the same token: only the first one wins
  if (rotated.count === 0) {
    throw unauthorized("REFRESH_TOKEN_INVALID", "Refresh token is invalid, expired or already used");
  }
  return authResponse(session.user, session.id, nextRefreshToken);
}

export async function revokeSession(sessionId: string) {
  await tx((db) => db.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } }));
}

export async function revokeAllSessions(db: Tx, userId: number, exceptId?: string) {
  await db.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { revokedAt: new Date() },
  });
}
