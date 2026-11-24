import { z } from "zod";
import { DateTime } from "../../lib/schemas.js";
import { ROLES, USER_STATUSES } from "../../domain/types.js";
import type { User } from "../../generated/prisma/client.js";
import { PasswordSchema } from "../auth/password-schema.js";

export const UserProfileSchema = z
  .strictObject({
    id: z.number().int().meta({ example: 1 }),
    email: z.string().meta({ example: "client@test.local" }),
    name: z.string().nullable().meta({ example: "Test Client" }),
    role: z.enum(ROLES),
    status: z.enum(USER_STATUSES),
    createdAt: DateTime,
  })
  .meta({ id: "UserProfile" });

export type UserProfile = z.infer<typeof UserProfileSchema>;

export const toUserProfile = (user: User): UserProfile => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role as UserProfile["role"],
  status: user.status as UserProfile["status"],
  createdAt: user.createdAt.toISOString(),
});

// Notification settings: shaped for the profile page of the future UI
// (checkboxes, a radio group, a multi-select).
export const DIGESTS = ["none", "daily", "weekly"] as const;
export const CHANNELS = ["email", "sms", "push"] as const;

export const SettingsSchema = z
  .strictObject({
    emailNotifications: z.boolean().meta({ description: "Checkbox" }),
    orderUpdates: z.boolean().meta({ description: "Checkbox" }),
    newsletter: z.boolean().meta({ description: "Checkbox" }),
    digest: z.enum(DIGESTS).meta({ description: "Radio group" }),
    channels: z.array(z.enum(CHANNELS)).max(3).meta({ description: "Multi-select, unique values" }),
  })
  .meta({ id: "Settings" });

export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  emailNotifications: true,
  orderUpdates: true,
  newsletter: false,
  digest: "weekly",
  channels: ["email"],
};

// PUT replaces everything (every field required), PATCH changes only what is sent
export const PutSettingsBody = z.object({
  emailNotifications: z.boolean(),
  orderUpdates: z.boolean(),
  newsletter: z.boolean(),
  digest: z.enum(DIGESTS),
  channels: z
    .array(z.enum(CHANNELS))
    .max(3)
    .refine((list) => new Set(list).size === list.length, "channels must not contain duplicates"),
});
export const PatchSettingsBody = PutSettingsBody.partial();

export const UpdateProfileBody = z.object({
  name: z.string().trim().min(1).max(100).nullable().meta({ description: "null clears the name" }),
});

export const ChangePasswordBody = z.object({
  currentPassword: z.string(),
  newPassword: PasswordSchema,
});
