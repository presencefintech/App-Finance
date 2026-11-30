import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../src/generated/prisma/enums';
import { createTestDb } from './helpers/db';
import { META, makeActor } from './helpers/fixtures';

type Db = typeof import('../src/server/db').prisma;
let prisma: Db;
let drop: () => Promise<void>;
let slips: typeof import('../src/server/modules/registers/cash-slip');
let ledger: typeof import('../src/server/ledger');
let money: typeof import('../src/server/money');

let A = '';
let cashId = '';
let cash2Id = '';
let bankId = '';
type Actor = ReturnType<typeof makeActor>;
const actors: Record<string, Actor> = {};
const txIds: Record<string, string> = {};

async function person(name: string, roles: { entityId: string; role: Role }[]) {
  const u = await prisma.user.create({ data: { email: `${name}@t.local`, fullName: name, passwordHash: 'x', roles: { create: roles } } });
  actors[name] = makeActor(u.id, roles);
}

beforeAll(async () => {
  const db = await createTestDb();
  drop = db.drop;
  prisma = (await import('../src/server/db')).prisma;
  slips = await import('../src/server/modules/registers/cash-slip');
  ledger = await import('../src/server/ledger');
  money = await import('../src/server/money');
  const accounts = await import('../src/server/modules/accounts/service');

  A = (await prisma.entity.create({ data: { code: 'AAA', prefix: 'AAA', name: 'Entité A' } })).id;
  const B = (await prisma.entity.create({ data: { code: 'BBB', prefix: 'BBB', name: 'Entité B' } })).id;
  await person('controller', [{ entityId: A, role: 'CONTROLLER' }]);
  await person('outsider', [{ entityId: B, role: 'CONTROLLER' }]);

  const mk = async (type: 'CASH' | 'BANK', name: string, openingBalance?: string) =>
    (await accounts.createAccount(actors.controller!, { entityId: A, type, name, currency: 'USD', openingBalance, ...(type === 'BANK' ? { bankName: 'Banque' } : {}) }, META)).id;
  cashId = await mk('CASH', 'Caisse principale', '1000.00');
  cash2Id = await mk('CASH', 'Petite caisse');
  bankId = await mk('BANK', 'Compte courant', '500.00');

  const post = async (kind: 'INCOME' | 'EXPENSE' | 'CASH_TO_CASH' | 'BANK_FEE', lines: [string, string][], links: { incomeId?: string; expenseId?: string } = {}) =>
    (await prisma.$transaction((tx) => ledger.postTransaction(tx, {
      entityId: A, kind, date: new Date('2026-10-31T10:00:00Z'), description: `Libellé ${kind}`, createdById: actors.controller!.id,
      lines: lines.map(([accountId, amount]) => ({ accountId, amount: money.D(amount) })), links,
    }))).id;

  const common = { entityId: A, date: new Date(), currency: 'USD' as const, paymentMethod: 'CASH' as const, accountId: cashId, createdById: actors.controller!.id };
  await prisma.income.create({ data: { ...common, id: 'inc1', reference: 'R1', source: 'Payeur Alpha', categoryId: 'c', amount: '440.00', note: 'Frais de novembre' } });
  await prisma.expense.create({ data: { ...common, id: 'exp1', reference: 'D1', categoryId: 'c', beneficiary: 'Fournisseur Beta', purpose: 'Achat de craies', amount: '25.00' } });

  txIds.income = await post('INCOME', [[cashId, '440.00']], { incomeId: 'inc1' });
  txIds.expense = await post('EXPENSE', [[cashId, '-25.00']], { expenseId: 'exp1' });
  txIds.transfer = await post('CASH_TO_CASH', [[cashId, '-100.00'], [cash2Id, '100.00']]);
  txIds.bank = await post('BANK_FEE', [[bankId, '-5.00']]);
});

afterAll(async () => {
  await drop?.();
});

describe('bons de caisse', () => {
  it('entrée : « reçu de » la source de la recette, montant en lettres calculé', async () => {
    const [slip, ...rest] = await slips.getCashSlips(actors.controller!, txIds.income!);
    expect(rest).toEqual([]);
    expect(slip).toMatchObject({ direction: 'IN', party: 'Payeur Alpha', amount: '440.00', currency: 'USD', purpose: 'Frais de novembre', date: '31/10/2026', stamp: null });
    expect(slip!.amountWords).toBe('quatre cent quarante dollars américains');
  });

  it('sortie : « sortie de » désigne qui reçoit l’argent', async () => {
    const [slip] = await slips.getCashSlips(actors.controller!, txIds.expense!);
    expect(slip).toMatchObject({ direction: 'OUT', party: 'Fournisseur Beta', amount: '25.00', purpose: 'Achat de craies' });
  });

  it('transfert entre caisses : un bon de sortie et un bon d’entrée, avec l’autre compte', async () => {
    const result = await slips.getCashSlips(actors.controller!, txIds.transfer!);
    expect(result.map((s) => [s.direction, s.party])).toEqual([['OUT', 'Petite caisse'], ['IN', 'Caisse principale']]);
  });

  it('refuse une opération sans mouvement de caisse et un solde d’ouverture', async () => {
    await expect(slips.getCashSlips(actors.controller!, txIds.bank!)).rejects.toMatchObject({ code: 'NO_CASH_MOVEMENT' });
    const opening = await prisma.financialTransaction.findFirstOrThrow({ where: { kind: 'OPENING_BALANCE', entries: { some: { accountId: cashId } } } });
    await expect(slips.getCashSlips(actors.controller!, opening.id)).rejects.toMatchObject({ code: 'NO_CASH_MOVEMENT' });
  });

  it('masque l’opération aux autres entités', async () => {
    await expect(slips.getCashSlips(actors.outsider!, txIds.income!)).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('marque une opération contre-passée', async () => {
    await prisma.financialTransaction.update({ where: { id: txIds.expense! }, data: { status: 'REVERSED' } });
    expect((await slips.getCashSlips(actors.controller!, txIds.expense!))[0]!.stamp).toBe('CONTRE-PASSÉE');
  });

  it('produit une page A4 par mouvement de caisse', async () => {
    const { pdf } = await slips.buildCashSlipPdf(actors.controller!, txIds.transfer!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2);
  });
});
