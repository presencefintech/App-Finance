import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../src/generated/prisma/enums';
import { createTestDb } from './helpers/db';
import { META, makeActor } from './helpers/fixtures';

type Db = typeof import('../src/server/db').prisma;
let prisma: Db;
let drop: () => Promise<void>;
let limits: typeof import('../src/server/modules/expenses/direct-limit');
let expenses: typeof import('../src/server/modules/expenses/service');
let advances: typeof import('../src/server/modules/advances/service');
let ledger: typeof import('../src/server/ledger');

let A = '';
let B = '';
let cashA = '';
let cashB = '';
let category = '';
type Actor = ReturnType<typeof makeActor>;
const actors: Record<string, Actor> = {};

async function person(name: string, roles: { entityId: string; role: Role }[]) {
  const u = await prisma.user.create({ data: { email: `${name}@t.local`, fullName: name, passwordHash: 'x', roles: { create: roles } } });
  actors[name] = makeActor(u.id, roles);
}

const spend = (amount: string) =>
  expenses.createExpense(actors.controller!, {
    entityId: A, categoryId: category, beneficiary: 'Fournisseur', purpose: 'Petits frais',
    amount, currency: 'USD', paymentMethod: 'CASH', accountId: cashA,
  }, META);

const setLimit = (maxAmount: string | null) =>
  limits.setDirectExpenseLimit(actors.director!, { entityId: A, currency: 'USD', maxAmount }, META);

beforeAll(async () => {
  const db = await createTestDb();
  drop = db.drop;
  prisma = (await import('../src/server/db')).prisma;
  limits = await import('../src/server/modules/expenses/direct-limit');
  expenses = await import('../src/server/modules/expenses/service');
  advances = await import('../src/server/modules/advances/service');
  ledger = await import('../src/server/ledger');
  const accounts = await import('../src/server/modules/accounts/service');

  A = (await prisma.entity.create({ data: { code: 'AAA', prefix: 'AAA', name: 'Entité A' } })).id;
  B = (await prisma.entity.create({ data: { code: 'BBB', prefix: 'BBB', name: 'Entité B' } })).id;
  await person('controller', [{ entityId: A, role: 'CONTROLLER' }, { entityId: B, role: 'CONTROLLER' }]);
  await person('director', [{ entityId: A, role: 'DIRECTOR' }]);
  const mk = async (entityId: string, name: string) =>
    (await accounts.createAccount(actors.controller!, { entityId, type: 'CASH', name, currency: 'USD', openingBalance: '1000.00' }, META)).id;
  cashA = await mk(A, 'Caisse A');
  cashB = await mk(B, 'Caisse B');
  category = (await prisma.category.create({ data: { entityId: A, kind: 'EXPENSE', name: 'Divers' } })).id;
});

afterAll(async () => {
  await drop?.();
});

describe('seuil des dépenses directes', () => {
  it('sans réglage, aucune limite', async () => {
    expect(await limits.listDirectExpenseLimits(actors.controller!, A)).toEqual([
      { entityId: A, currency: 'USD', maxAmount: null }, { entityId: A, currency: 'CDF', maxAmount: null },
    ]);
    await expect(spend('200.00')).resolves.toMatchObject({ amount: '200.00' });
  });

  it('seul un gestionnaire de l’entité le règle, et c’est tracé', async () => {
    await expect(limits.setDirectExpenseLimit(actors.controller!, { entityId: A, currency: 'USD', maxAmount: '9999.00' }, META))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    await setLimit('50.00');
    expect(await prisma.auditLog.count({ where: { action: 'settings.direct-expense-limit' } })).toBe(1);
  });

  it('accepte jusqu’au seuil inclus', async () => {
    await expect(spend('50.00')).resolves.toMatchObject({ amount: '50.00' });
  });

  it('refuse au-dessus, sans aucune écriture', async () => {
    const before = (await ledger.getAccountBalance(prisma, cashA)).toFixed(2);
    await expect(spend('50.01')).rejects.toMatchObject({ code: 'FUND_REQUEST_REQUIRED', httpStatus: 422 });
    expect((await ledger.getAccountBalance(prisma, cashA)).toFixed(2)).toBe(before);
  });

  it('ne limite pas une autre devise', async () => {
    await limits.setDirectExpenseLimit(actors.director!, { entityId: A, currency: 'USD', maxAmount: null }, META);
    await limits.setDirectExpenseLimit(actors.director!, { entityId: A, currency: 'CDF', maxAmount: '0.00' }, META);
    await expect(spend('60.00')).resolves.toMatchObject({ amount: '60.00' });
  });

  it('s’applique aussi à une avance manuelle, selon l’entité bénéficiaire', async () => {
    await setLimit('50.00');
    await expect(advances.createManualAdvance(actors.controller!, {
      lenderAccountId: cashB, borrowerEntityId: A, amount: '75.00', beneficiary: 'Fournisseur', purpose: 'Achat urgent', categoryId: category,
    }, META)).rejects.toMatchObject({ code: 'FUND_REQUEST_REQUIRED' });
  });

  it('seuil à zéro : toute dépense passe par une demande', async () => {
    await setLimit('0.00');
    await expect(spend('1.00')).rejects.toMatchObject({ code: 'FUND_REQUEST_REQUIRED' });
  });
});
