import { fileResponse, PDF_MIME } from '@/server/files';
import { handler } from '@/server/http';
import { buildCashSlipPdf } from '@/server/modules/registers/cash-slip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /documents/:txId/cash-slip — bon d'entrée ou de sortie de caisse (droits vérifiés par le service). */
export const GET = handler(
  async ({ user, params }) => {
    const { pdf, reference } = await buildCashSlipPdf(user!, params.txId!);
    return fileResponse(pdf, `bon-caisse-${reference}.pdf`, PDF_MIME);
  },
  { permission: 'account.read' },
);
