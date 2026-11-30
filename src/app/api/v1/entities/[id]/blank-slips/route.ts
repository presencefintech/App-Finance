import { fileResponse, PDF_MIME } from '@/server/files';
import { handler } from '@/server/http';
import { buildBlankSlipsPdf } from '@/server/modules/fund-requests/slip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /entities/:id/blank-slips — couverture et page de bons vierges. */
export const GET = handler(async ({ user, params }) => {
  const { pdf } = await buildBlankSlipsPdf(user!, params.id!);
  return fileResponse(pdf, 'bons-vierges.pdf', PDF_MIME);
});
