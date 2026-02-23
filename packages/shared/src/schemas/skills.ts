import { z } from 'zod';

export const ClawHubSkillSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  summary: z.string(),
  category: z.string(),
  stats: z.object({
    downloads: z.number(),
    stars: z.number(),
    installsCurrent: z.number(),
  }),
});

export const ClawHubSkillsResponseSchema = z.object({
  skills: z.array(ClawHubSkillSchema),
  maxFreeSkills: z.number(),
  total: z.number(),
});

export type ClawHubSkill = z.infer<typeof ClawHubSkillSchema>;
export type ClawHubSkillsResponse = z.infer<typeof ClawHubSkillsResponseSchema>;
