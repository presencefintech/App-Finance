import 'server-only';
import { amountInWords } from '@/lib/amount-words';
import { formatDate } from '@/lib/format';
import { can } from '@/lib/permissions';
import type { CurrentUser } from '@/server/auth';
import { prisma } from '@/server/db';
import { AppError } from '@/server/errors';
import { D, toMoneyString } from '@/server/money';
import { toBuffer } from '@/server/pdf';
import { accessibleEntityIds } from '@/server/permissions';
import { newSlipPdf } from '../fund-requests/slip-pdf';
import { drawCashSlipPage } from './cash-slip-pdf';

export interface CashSlipData {
  direction: 'IN' | 'OUT';
  number: string; date: string; currency: 'USD' | 'CDF'; amount: string; amountWords: string;
  /** Entrée : de qui vient l'argent. Sortie : qui le reçoit. */
  party: string;
  purpose: string;
  stamp: 'CONTRE-PASSÉE' | null;
}

/** Un solde d'ouverture n'est pas un mouvement ; une contre-passation se lit sur le bon d'origine barré. */
const NO_SLIP_KINDS = ['OPENING_BALANCE', 'REVERSAL'];

/** Un bon par mouvement de caisse de l'opération, limité aux caisses que l'utilisateur peut consulter. */
export async function getCashSlips(actor: CurrentUser, txId: string): Promise<CashSlipData[]> {
  const notFound = () => new AppError('NOT_FOUND', 404, 'Opération introuvable');
  const tx = await prisma.financialTransaction.findUnique({ where: { id: txId }, include: { entries: true } });
  if (!tx) throw notFound();
  const accounts = await prisma.account.findMany({
    where: { id: { in: tx.entries.map((e) => e.accountId) } },
    select: { id: true, name: true, type: true, entityId: true },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const visible = accessibleEntityIds(actor);
  if (![tx.entityId, ...accounts.map((a) => a.entityId)].some((id) => visible.includes(id))) throw notFound();

  const cashEntries = tx.entries
    .filter((e) => {
      const account = byId.get(e.accountId);
      return account?.type === 'CASH' && can(actor.roles, 'account.read', account.entityId);
    })
    // Sortie avant entrée, comme le mouvement réel.
    .sort((a, b) => D(a.amount).comparedTo(D(b.amount)));
  if (NO_SLIP_KINDS.includes(tx.kind) || cashEntries.length === 0) {
    throw new AppError('NO_CASH_MOVEMENT', 409, 'Aucun bon de caisse pour cette opération');
  }

  const [income, expense] = await Promise.all([
    tx.incomeId ? prisma.income.findUnique({ where: { id: tx.incomeId } }) : null,
    tx.expenseId ? prisma.expense.findUnique({ where: { id: tx.expenseId } }) : null,
  ]);

  return cashEntries.map((entry) => {
    const direction = D(entry.amount).isNegative() ? 'OUT' : 'IN';
    const counterparts = tx.entries
      .filter((e) => e.id !== entry.id && D(e.amount).isNegative() !== (direction === 'OUT'))
      .map((e) => byId.get(e.accountId)?.name ?? '');
    const amount = toMoneyString(D(entry.amount).abs());
    return {
      direction,
      number: tx.reference,
      date: formatDate(tx.date),
      currency: entry.currency,
      amount,
      amountWords: amountInWords(amount, entry.currency),
      party: (direction === 'IN' ? income?.source : expense?.beneficiary) ?? counterparts.join(', '),
      purpose: (direction === 'IN' ? income?.note : expense?.purpose) || tx.description,
      stamp: tx.status === 'REVERSED' ? 'CONTRE-PASSÉE' : null,
    };
  });
}

export async function buildCashSlipPdf(actor: CurrentUser, txId: string): Promise<{ pdf: Buffer; reference: string }> {
  const slips = await getCashSlips(actor, txId);
  const doc = newSlipPdf();
  slips.forEach((slip, i) => {
    if (i > 0) doc.addPage();
    drawCashSlipPage(doc, slip);
  });
  return { pdf: await toBuffer(doc), reference: slips[0]!.number };
}
