import { z } from "zod";

// Password policy, shared by registration and password change
export const PasswordSchema = z
  .string()
  .min(8)
  .max(72)
  .refine(
    (value) => /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value),
    "Password must contain a lowercase letter, an uppercase letter and a digit",
  )
  .meta({ example: "Password1!", description: "8..72 chars, at least one lowercase, one uppercase letter and a digit" });
