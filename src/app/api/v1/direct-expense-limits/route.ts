import { NextResponse } from 'next/server';
import { directExpenseLimitSchema } from '@/lib/schemas/operations';
import { AppError } from '@/server/errors';
import { handler } from '@/server/http';
import { listDirectExpenseLimits, setDirectExpenseLimit } from '@/server/modules/expenses/direct-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Seuils des dépenses sans demande d'une entité (lus par le formulaire de dépense et par les paramètres). */
export const GET = handler(async ({ request, user }) => {
  const entityId = new URL(request.url).searchParams.get('entityId');
  if (!entityId) throw new AppError('VALIDATION_ERROR', 400, 'entityId requis');
  return NextResponse.json({ data: await listDirectExpenseLimits(user!, entityId) });
});

export const PUT = handler(
  async ({ request, user, meta }) =>
    NextResponse.json(await setDirectExpenseLimit(user!, directExpenseLimitSchema.parse(await request.json()), meta)),
  { permission: 'settings.manage', idempotent: true },
);
