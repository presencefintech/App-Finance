import { z } from 'zod';

export const createEntitySchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, '2 à 10 lettres ou chiffres'),
  prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,5}$/, '2 à 5 lettres ou chiffres'),
});

export type CreateEntityInput = z.infer<typeof createEntitySchema>;

/** Logo en data URL ; absent = inchangé, null = retiré. 1 Mo ≈ 1 400 000 caractères en base64. */
export const entityIdentitySchema = z.object({
  legalName: z.string().trim().max(160).optional(),
  address: z.string().trim().max(300).optional(),
  logo: z.string().max(1_400_000, 'Logo trop lourd (1 Mo maximum)').nullable().optional(),
});

export type EntityIdentityInput = z.infer<typeof entityIdentitySchema>;
