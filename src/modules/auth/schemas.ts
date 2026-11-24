import { z } from "zod";
import { UserProfileSchema } from "../me/schemas.js";
import { PasswordSchema } from "./password-schema.js";

export const RegisterBody = z.object({
  email: z.email().max(254).meta({ example: "jane@example.com" }),
  password: PasswordSchema,
  name: z.string().trim().min(1).max(100).optional().meta({ example: "Jane" }),
});

export const LoginBody = z.object({
  email: z.string().min(1).meta({ example: "client@test.local" }),
  password: z.string().min(1).meta({ example: "Password1!" }),
});

export const RefreshBody = z.object({
  refreshToken: z.string().min(1),
});

export const AuthResponseSchema = z
  .strictObject({
    accessToken: z.string(),
    refreshToken: z.string(),
    tokenType: z.literal("Bearer"),
    expiresIn: z.number().int().meta({ description: "Access token lifetime, seconds", example: 900 }),
    refreshExpiresIn: z.number().int().meta({ description: "Refresh token lifetime, seconds", example: 604800 }),
    user: UserProfileSchema,
  })
  .meta({ id: "AuthResponse" });
