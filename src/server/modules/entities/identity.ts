import 'server-only';
import { createHash } from 'node:crypto';
import PDFDocument from 'pdfkit';
import type { EntityIdentityInput } from '@/lib/schemas/entities';
import { writeAudit } from '@/server/audit';
import type { CurrentUser, RequestMeta } from '@/server/auth';
import { prisma } from '@/server/db';
import { AppError } from '@/server/errors';
import { accessibleEntityIds, assertCan } from '@/server/permissions';

const MAX_LOGO_BYTES = 1024 * 1024;

export interface EntityIdentityView {
  entityId: string; name: string; legalName: string | null; address: string | null; logoDataUrl: string | null;
}

/** Charge l'entité en appliquant l'isolation (même 404 qu'elle n'existe pas ou soit inaccessible). */
async function loadEntity(actor: CurrentUser, entityId: string) {
  const entity = accessibleEntityIds(actor).includes(entityId)
    ? await prisma.entity.findUnique({ where: { id: entityId }, select: { id: true, name: true } })
    : null;
  if (!entity) throw new AppError('NOT_FOUND', 404, 'Entité introuvable');
  return entity;
}

export async function getEntityIdentity(actor: CurrentUser, entityId: string): Promise<EntityIdentityView> {
  const entity = await loadEntity(actor, entityId);
  const row = await prisma.entityIdentity.findUnique({ where: { entityId } });
  return {
    entityId, name: entity.name, legalName: row?.legalName ?? null, address: row?.address ?? null,
    logoDataUrl: row?.logo && row.logoMime ? `data:${row.logoMime};base64,${Buffer.from(row.logo).toString('base64')}` : null,
  };
}

/** Le contenu réel est vérifié (signature + lecture par pdfkit) : un fichier illisible casserait tous les bons. */
function decodeLogo(dataUrl: string): { data: Buffer<ArrayBuffer>; mime: string } {
  const invalid = () => new AppError('INVALID_LOGO', 400, 'Le logo doit être une image PNG ou JPEG valide');
  const match = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!match) throw invalid();
  const data = Buffer.from(match[1]!, 'base64');
  if (data.length > MAX_LOGO_BYTES) throw new AppError('INVALID_LOGO', 400, 'Logo trop lourd (1 Mo maximum)');
  const isPng = data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const isJpeg = data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (!isPng && !isJpeg) throw invalid();
  try {
    new PDFDocument({ autoFirstPage: true }).image(data, 0, 0, { fit: [10, 10] });
  } catch {
    throw invalid();
  }
  return { data, mime: isPng ? 'image/png' : 'image/jpeg' };
}

export async function setEntityIdentity(
  actor: CurrentUser, entityId: string, input: EntityIdentityInput, meta: RequestMeta,
): Promise<EntityIdentityView> {
  await loadEntity(actor, entityId);
  assertCan(actor, 'settings.manage', entityId);

  const logo = input.logo ? decodeLogo(input.logo) : null;
  const data = {
    legalName: input.legalName?.trim() || null,
    address: input.address?.trim() || null,
    ...(input.logo === undefined ? {} : { logo: logo?.data ?? null, logoMime: logo?.mime ?? null }),
  };

  await prisma.$transaction(async (tx) => {
    const before = await tx.entityIdentity.findUnique({ where: { entityId }, select: { legalName: true, address: true, logoMime: true } });
    await tx.entityIdentity.upsert({ where: { entityId }, update: data, create: { entityId, ...data } });
    await writeAudit(tx, {
      actorId: actor.id, action: 'entity.identity', entityType: 'Entity', entityId,
      before: before ?? undefined,
      // Jamais l'image dans le journal : son empreinte suffit à prouver le changement.
      after: {
        legalName: data.legalName, address: data.address,
        ...(input.logo === undefined ? {} : { logoSha256: logo ? createHash('sha256').update(logo.data).digest('hex') : null }),
      },
      ip: meta.ip,
    });
  });
  return getEntityIdentity(actor, entityId);
}
