import 'server-only';
import { amountInWords } from '@/lib/amount-words';
import { localDay } from '@/lib/dates';
import { formatDate } from '@/lib/format';
import type { CurrentUser } from '@/server/auth';
import { prisma } from '@/server/db';
import { toBuffer } from '@/server/pdf';
import { getEntityIdentity } from '../entities/identity';
import { drawSlipCover, drawSlipPage, newSlipPdf, type SlipHeader } from './slip-pdf';
import { getFundRequest } from './service';

export interface SlipData {
  header: SlipHeader;
  number: string; date: string; amount: string; currency: 'USD' | 'CDF'; amountWords: string;
  beneficiary: string; requester: string; phone: string | null; purpose: string;
  cashier: string | null; approver: string | null;
  /** Mention en travers : le bon d'une demande écartée ne doit pas servir à décaisser. */
  stamp: 'REJETÉE' | 'ANNULÉE' | null;
}

async function loadHeader(actor: CurrentUser, entityId: string): Promise<SlipHeader> {
  const identity = await getEntityIdentity(actor, entityId);
  const logo = identity.logoDataUrl ? Buffer.from(identity.logoDataUrl.split(',')[1]!, 'base64') : null;
  return { name: identity.legalName ?? identity.name, address: identity.address, logo };
}

/** Contenu du bon d'une demande. Mêmes droits que la consultation de la demande ; lecture seule. */
export async function getSlipData(actor: CurrentUser, requestId: string): Promise<SlipData> {
  const req = await getFundRequest(actor, requestId);
  const { approvedById, disbursedById } = await prisma.fundRequest.findUniqueOrThrow({
    where: { id: requestId }, select: { approvedById: true, disbursedById: true },
  });
  const ids = [approvedById, disbursedById].filter((x): x is string => Boolean(x));
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
  const nameOf = (id: string | null) => users.find((u) => u.id === id)?.fullName ?? null;
  const requester = req.requesterName ?? '';

  return {
    header: await loadHeader(actor, req.entityId),
    number: req.reference,
    date: formatDate(req.submittedAt ?? req.createdAt),
    amount: req.amount,
    currency: req.currency,
    amountWords: amountInWords(req.amount, req.currency),
    beneficiary: req.beneficiary ?? requester,
    requester,
    phone: req.contactPhone,
    purpose: req.purpose,
    cashier: nameOf(disbursedById),
    approver: nameOf(approvedById),
    stamp: req.status === 'REJECTED' ? 'REJETÉE' : req.status === 'CANCELLED' ? 'ANNULÉE' : null,
  };
}

/** Une page A4 : deux exemplaires identiques à découper. */
export async function buildSlipPdf(actor: CurrentUser, requestId: string): Promise<{ pdf: Buffer; reference: string }> {
  const data = await getSlipData(actor, requestId);
  const doc = newSlipPdf();
  drawSlipPage(doc, data.header, data);
  return { pdf: await toBuffer(doc), reference: data.number };
}

/** Carnet vierge pour le circuit papier : couverture puis une page de deux bons à photocopier. */
export async function buildBlankSlipsPdf(actor: CurrentUser, entityId: string): Promise<{ pdf: Buffer }> {
  const header = await loadHeader(actor, entityId);
  const doc = newSlipPdf();
  drawSlipCover(doc, header, localDay(new Date()).getUTCFullYear());
  doc.addPage();
  drawSlipPage(doc, header, null);
  return { pdf: await toBuffer(doc) };
}
