import { NextResponse } from 'next/server';
import { entityIdentitySchema } from '@/lib/schemas/entities';
import { handler } from '@/server/http';
import { getEntityIdentity, setEntityIdentity } from '@/server/modules/entities/identity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = handler(async ({ user, params }) => NextResponse.json(await getEntityIdentity(user!, params.id!)));

export const PUT = handler(
  async ({ request, user, params, meta }) =>
    NextResponse.json(await setEntityIdentity(user!, params.id!, entityIdentitySchema.parse(await request.json()), meta)),
  { permission: 'settings.manage', idempotent: true },
);
