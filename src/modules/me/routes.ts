import { Router } from "express";
import { prisma, tx } from "../../db/client.js";
import { hashPassword, verifyPassword } from "../../lib/crypto.js";
import { badRequest, unprocessable } from "../../lib/errors.js";
import { RouteGroup } from "../../lib/route.js";
import { parseBody } from "../../lib/validation.js";
import { currentUser } from "../../middleware/auth.js";
import { revokeAllSessions } from "../auth/service.js";
import {
  ChangePasswordBody,
  DEFAULT_SETTINGS,
  PatchSettingsBody,
  PutSettingsBody,
  SettingsSchema,
  UpdateProfileBody,
  UserProfileSchema,
  toUserProfile,
  type Settings,
} from "./schemas.js";

const readSettings = (raw: string): Settings => ({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) });

export function meRoutes(prefix: string) {
  const routes = new RouteGroup(Router(), prefix);

  routes.add({
    method: "get",
    path: "/me",
    tags: ["Profile"],
    summary: "Current user profile",
    responses: { 200: { description: "Profile", schema: UserProfileSchema } },
    handler: async (req, res) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: currentUser(req).id } });
      res.json(toUserProfile(user));
    },
  });

  routes.add({
    method: "patch",
    path: "/me",
    tags: ["Profile"],
    summary: "Update profile fields",
    body: UpdateProfileBody,
    responses: { 200: { description: "Updated profile", schema: UserProfileSchema } },
    errors: { 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(UpdateProfileBody, req);
      const user = await tx((db) => db.user.update({ where: { id: currentUser(req).id }, data: { name: body.name } }));
      res.json(toUserProfile(user));
    },
  });

  routes.add({
    method: "post",
    path: "/me/password",
    tags: ["Profile"],
    summary: "Change password",
    description: "Closes all other sessions of the user. The current session keeps working.",
    body: ChangePasswordBody,
    responses: { 204: { description: "Password changed" } },
    errors: { 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const body = parseBody(ChangePasswordBody, req);
      const auth = currentUser(req);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.id } });
      if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
        throw unprocessable("UNPROCESSABLE", "Current password is wrong", [
          { field: "currentPassword", issue: "wrong_password", message: "Current password is wrong" },
        ]);
      }
      if (body.currentPassword === body.newPassword) {
        throw unprocessable("UNPROCESSABLE", "New password must differ from the current one", [
          { field: "newPassword", issue: "same_as_current", message: "New password must differ from the current one" },
        ]);
      }
      const passwordHash = await hashPassword(body.newPassword);
      await tx(async (db) => {
        await db.user.update({ where: { id: auth.id }, data: { passwordHash } });
        await revokeAllSessions(db, auth.id, auth.sessionId);
      });
      res.status(204).end();
    },
  });

  routes.add({
    method: "get",
    path: "/me/settings",
    tags: ["Profile"],
    summary: "Notification settings",
    responses: { 200: { description: "Settings", schema: SettingsSchema } },
    handler: async (req, res) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { id: currentUser(req).id } });
      res.json(readSettings(user.settings));
    },
  });

  routes.add({
    method: "put",
    path: "/me/settings",
    tags: ["Profile"],
    summary: "Replace all settings (PUT: every field is required)",
    description: "PUT replaces the whole resource: a missing field is a 400. Compare with PATCH.",
    body: PutSettingsBody,
    responses: { 200: { description: "Saved settings", schema: SettingsSchema } },
    errors: { 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const settings = parseBody(PutSettingsBody, req);
      await tx((db) => db.user.update({ where: { id: currentUser(req).id }, data: { settings: JSON.stringify(settings) } }));
      res.json(settings);
    },
  });

  routes.add({
    method: "patch",
    path: "/me/settings",
    tags: ["Profile"],
    summary: "Change some settings (PATCH: only the fields sent)",
    description: "PATCH changes only the fields present in the body; at least one field is required.",
    body: PatchSettingsBody,
    responses: { 200: { description: "Saved settings", schema: SettingsSchema } },
    errors: { 422: ["UNPROCESSABLE"] },
    handler: async (req, res) => {
      const patch = parseBody(PatchSettingsBody, req);
      if (Object.keys(patch).length === 0) {
        throw badRequest("VALIDATION_ERROR", "Body must contain at least one setting", [
          { issue: "empty_patch", message: "Send at least one field" },
        ]);
      }
      const settings = await tx(async (db) => {
        const user = await db.user.findUniqueOrThrow({ where: { id: currentUser(req).id } });
        const merged = { ...readSettings(user.settings), ...patch };
        await db.user.update({ where: { id: user.id }, data: { settings: JSON.stringify(merged) } });
        return merged;
      });
      res.json(settings);
    },
  });

  return routes.finalize();
}
