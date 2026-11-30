import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Role } from '../src/generated/prisma/enums';
import { createTestDb } from './helpers/db';
import { META, makeActor } from './helpers/fixtures';

type Db = typeof import('../src/server/db').prisma;
let prisma: Db;
let drop: () => Promise<void>;
let requests: typeof import('../src/server/modules/fund-requests/service');
let slip: typeof import('../src/server/modules/fund-requests/slip');
let identity: typeof import('../src/server/modules/entities/identity');
let tenant: typeof import('../src/server/tenant');
let otherOrg = '';
let A = '';
let B = '';

type Actor = ReturnType<typeof makeActor>;
const actors: Record<string, Actor> = {};

/** PNG 1×1 valide. */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function person(name: string, roles: { entityId: string; role: Role }[]) {
  const u = await prisma.user.create({ data: { email: `${name}@t.local`, fullName: name, passwordHash: 'x', roles: { create: roles } } });
  actors[name] = makeActor(u.id, roles);
  return actors[name]!;
}

const newRequest = (extra: Record<string, unknown> = {}) =>
  requests.createFundRequest(
    actors.requester!,
    { entityId: A, amount: '1250.50', currency: 'USD', purpose: 'Achat de fournitures de bureau', ...extra },
    META,
  );

beforeAll(async () => {
  const db = await createTestDb({ orgs: ['Org une', 'Org deux'] });
  drop = db.drop;
  otherOrg = db.orgs[1]!.id;
  prisma = (await import('../src/server/db')).prisma;
  requests = await import('../src/server/modules/fund-requests/service');
  slip = await import('../src/server/modules/fund-requests/slip');
  identity = await import('../src/server/modules/entities/identity');
  tenant = await import('../src/server/tenant');

  A = (await prisma.entity.create({ data: { code: 'AAA', prefix: 'AAA', name: 'Entité A' } })).id;
  B = (await prisma.entity.create({ data: { code: 'BBB', prefix: 'BBB', name: 'Entité B' } })).id;
  await person('requester', [{ entityId: A, role: 'REQUESTER' }]);
  await person('requester2', [{ entityId: A, role: 'REQUESTER' }]);
  await person('admin', [{ entityId: A, role: 'ADMIN' }]);
  await person('outsider', [{ entityId: B, role: 'ADMIN' }]);
});

afterAll(async () => {
  await drop?.();
});

describe('identité des documents', () => {
  it('sans réglage, utilise le nom de l’entité, sans adresse ni logo', async () => {
    expect(await identity.getEntityIdentity(actors.admin!, A)).toEqual({
      entityId: A, name: 'Entité A', legalName: null, address: null, logoDataUrl: null,
    });
  });

  it('enregistre raison sociale, adresse et logo, et trace dans l’audit sans copier l’image', async () => {
    const saved = await identity.setEntityIdentity(
      actors.admin!, A, { legalName: 'Société Alpha', address: '1, avenue Test\nVille', logo: PNG }, META,
    );
    expect(saved).toMatchObject({ legalName: 'Société Alpha', address: '1, avenue Test\nVille', logoDataUrl: PNG });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'entity.identity', entityId: A } });
    expect(JSON.stringify(audit.after)).not.toContain('iVBOR');
  });

  it('conserve le logo si absent de la saisie et le retire si null', async () => {
    const kept = await identity.setEntityIdentity(actors.admin!, A, { legalName: 'Société Alpha', address: 'x' }, META);
    expect(kept.logoDataUrl).toBe(PNG);
    const removed = await identity.setEntityIdentity(actors.admin!, A, { legalName: 'Société Alpha', address: 'x', logo: null }, META);
    expect(removed.logoDataUrl).toBeNull();
  });

  it('refuse un fichier qui n’est pas une image PNG ou JPEG lisible', async () => {
    const fake = `data:image/png;base64,${Buffer.from('pas une image').toString('base64')}`;
    await expect(identity.setEntityIdentity(actors.admin!, A, { logo: fake }, META)).rejects.toMatchObject({ code: 'INVALID_LOGO' });
  });

  it('refuse sans le droit de paramétrage, et masque l’entité aux autres', async () => {
    await expect(identity.setEntityIdentity(actors.requester!, A, { legalName: 'Pirate' }, META)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(identity.setEntityIdentity(actors.outsider!, A, { legalName: 'Pirate' }, META)).rejects.toMatchObject({ httpStatus: 404 });
    await expect(identity.getEntityIdentity(actors.outsider!, A)).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('reste invisible depuis une autre organisation (RLS)', async () => {
    const rows = await tenant.runInOrg(otherOrg, async () => await prisma.entityIdentity.findMany());
    expect(rows).toEqual([]);
  });
});

describe('bon de demande de fonds', () => {
  it('reprend l’identité de l’entité et prend le demandeur comme bénéficiaire par défaut', async () => {
    await identity.setEntityIdentity(actors.admin!, A, { legalName: 'Société Alpha', address: '1, avenue Test' }, META);
    const req = await newRequest();
    const data = await slip.getSlipData(actors.requester!, req.id);
    expect(data).toMatchObject({
      header: { name: 'Société Alpha', address: '1, avenue Test' },
      number: req.reference, beneficiary: 'requester', requester: 'requester', phone: null,
      amount: '1250.50', currency: 'USD', stamp: null, cashier: null, approver: null,
    });
    expect(data.amountWords).toContain('dollars américains');
  });

  it('garde le bénéficiaire et le téléphone saisis', async () => {
    const req = await newRequest({ beneficiary: 'Fournisseur X', contactPhone: '0990 000 000' });
    expect(req).toMatchObject({ beneficiary: 'Fournisseur X', contactPhone: '0990 000 000' });
    expect(await slip.getSlipData(actors.requester!, req.id)).toMatchObject({ beneficiary: 'Fournisseur X', phone: '0990 000 000' });
  });

  it('marque une demande annulée', async () => {
    const req = await newRequest();
    await requests.cancelFundRequest(actors.requester!, req.id, META);
    expect((await slip.getSlipData(actors.requester!, req.id)).stamp).toBe('ANNULÉE');
  });

  it('suit la visibilité de la demande', async () => {
    const req = await newRequest();
    await expect(slip.getSlipData(actors.requester2!, req.id)).rejects.toMatchObject({ httpStatus: 404 });
    await expect(slip.getSlipData(actors.outsider!, req.id)).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('ne crée aucune écriture et produit un PDF d’une page, même avec un motif très long', async () => {
    await identity.setEntityIdentity(actors.admin!, A, { legalName: 'Société Alpha', logo: PNG }, META);
    const req = await newRequest({ purpose: 'Motif très détaillé. '.repeat(90) });
    const before = await prisma.ledgerEntry.count();
    const { pdf, reference } = await slip.buildSlipPdf(actors.requester!, req.id);
    expect(reference).toBe(req.reference);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(await prisma.ledgerEntry.count()).toBe(before);
  });

  it('produit le carnet vierge : couverture + une page de bons', async () => {
    const { pdf } = await slip.buildBlankSlipsPdf(actors.admin!, A);
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2);
    await expect(slip.buildBlankSlipsPdf(actors.outsider!, A)).rejects.toMatchObject({ httpStatus: 404 });
  });
});
