import { z } from 'zod';
import { PlanSchema } from '../types/enums.js';

export const GoogleAuthRequestSchema = z.object({
  idToken: z.string().min(1),
});

export type GoogleAuthRequest = z.infer<typeof GoogleAuthRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().nullable(),
  avatarUrl: z.string().url().nullable(),
  plan: PlanSchema,
});

export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: AuthUserSchema,
});

export type AuthResponse = z.infer<typeof AuthResponseSchema>;
