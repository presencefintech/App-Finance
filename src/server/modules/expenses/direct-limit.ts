import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import type { Currency } from '@/generated/prisma/enums';
import { formatMoney } from '@/lib/money';
import { can } from '@/lib/permissions';
import { writeAudit } from '@/server/audit';
import type { CurrentUser, RequestMeta } from '@/server/auth';
import { prisma } from '@/server/db';
import { AppError } from '@/server/errors';
import { D, toMoneyString, type Money } from '@/server/money';
import { assertCan, assertEntityAccess } from '@/server/permissions';
import { requireStepUp } from '@/server/totp';

type Tx = Prisma.TransactionClient;

/**
 * Refuse une dépense saisie sans demande de fonds au-dessus du seuil de l'entité (seuil inclus autorisé).
 * Les décaissements de demandes approuvées ne passent pas par ici. Sans seuil, aucune limite.
 */
export async function assertDirectExpenseAllowed(tx: Tx, input: { entityId: string; amount: Money; currency: Currency }) {
  const row = await tx.directExpenseLimit.findUnique({
    where: { entityId_currency: { entityId: input.entityId, currency: input.currency } },
  });
  if (!row || input.amount.lte(D(row.maxAmount))) return;
  const max = toMoneyString(D(row.maxAmount));
  throw new AppError(
    'FUND_REQUEST_REQUIRED', 422,
    `Au-delà de ${formatMoney(max, input.currency)}, une dépense exige une demande de fonds approuvée`,
    { maxAmount: max, currency: input.currency },
  );
}

/** Seuils d'une entité, pour les deux devises. Lisible par qui saisit des opérations ou administre l'entité. */
export async function listDirectExpenseLimits(actor: CurrentUser, entityId: string) {
  assertEntityAccess(actor, entityId);
  if (!can(actor.roles, 'transaction.record', entityId) && !can(actor.roles, 'settings.manage', entityId)) {
    throw new AppError('FORBIDDEN', 403, 'Action non autorisée pour cette entité');
  }
  const rows = await prisma.directExpenseLimit.findMany({ where: { entityId } });
  return (['USD', 'CDF'] as const).map((currency) => {
    const row = rows.find((r) => r.currency === currency);
    return { entityId, currency, maxAmount: row ? toMoneyString(D(row.maxAmount)) : null };
  });
}

/** Opération sensible ⇒ step-up 2FA + audit avant/après. `maxAmount` null = aucune limite. */
export async function setDirectExpenseLimit(
  actor: CurrentUser, i: { entityId: string; currency: Currency; maxAmount: string | null }, meta: RequestMeta,
) {
  assertEntityAccess(actor, i.entityId);
  assertCan(actor, 'settings.manage', i.entityId);
  requireStepUp(actor);
  return prisma.$transaction(async (tx) => {
    const key = { entityId_currency: { entityId: i.entityId, currency: i.currency } };
    const before = await tx.directExpenseLimit.findUnique({ where: key });
    let row: { id: string } | null = before;
    if (i.maxAmount === null) {
      if (before) await tx.directExpenseLimit.delete({ where: key });
    } else {
      row = await tx.directExpenseLimit.upsert({
        where: key, update: { maxAmount: i.maxAmount },
        create: { entityId: i.entityId, currency: i.currency, maxAmount: i.maxAmount },
      });
    }
    await writeAudit(tx, {
      actorId: actor.id, action: 'settings.direct-expense-limit', entityType: 'DirectExpenseLimit',
      entityId: row?.id ?? `${i.entityId}:${i.currency}`,
      before: { maxAmount: before ? toMoneyString(D(before.maxAmount)) : 'aucun' },
      after: { maxAmount: i.maxAmount ?? 'aucun', currency: i.currency }, ip: meta.ip,
    });
    return { entityId: i.entityId, currency: i.currency, maxAmount: i.maxAmount };
  });
}
