import { fileResponse, PDF_MIME } from '@/server/files';
import { handler } from '@/server/http';
import { buildSlipPdf } from '@/server/modules/fund-requests/slip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /fund-requests/:id/slip — bon de demande de fonds imprimable (droits vérifiés par le service). */
export const GET = handler(async ({ user, params }) => {
  const { pdf, reference } = await buildSlipPdf(user!, params.id!);
  return fileResponse(pdf, `bon-${reference}.pdf`, PDF_MIME);
});
