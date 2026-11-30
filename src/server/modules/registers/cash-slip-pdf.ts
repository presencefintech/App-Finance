import 'server-only';
import { moneyPlain, pdfSafe } from '@/server/pdf';
import { field, fitted, type Doc } from '../fund-requests/slip-pdf';
import type { CashSlipData } from './cash-slip';

/** Mise en page des bons « entrée caisse » / « sortie caisse » papier : 2 exemplaires identiques par A4. */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 40;
const WIDTH = PAGE_W - 2 * LEFT;
const REGULAR = 'Helvetica';
const BOLD = 'Helvetica-Bold';
const GREY = '#c9c9c9';

const LABELS = {
  IN: { title: 'BON D’ENTREE CAISSE N°', party: 'Reçu de :', amount: 'Montant encaissé :', purpose: 'Motif d’encaissement :' },
  OUT: { title: 'BON DE SORTIE CAISSE N°', party: 'Sortie de :', amount: 'Montant décaissé :', purpose: 'Motif de décaissement :' },
};

function greyBar(doc: Doc, x: number, y: number, width: number, text: string) {
  doc.rect(x, y, width, 26).fill(GREY);
  doc.fillColor('#000').font(BOLD);
  fitted(doc, pdfSafe(text), x + 6, y + 7, width - 12, 13);
}

function drawCashSlip(doc: Doc, data: CashSlipData, top: number) {
  const labels = LABELS[data.direction];
  doc.fillColor('#000').font(REGULAR).fontSize(11).text(data.date, LEFT, top, { width: WIDTH, align: 'right', lineBreak: false });

  // « Montant [CDF] [USD] [valeur] » : la devise non utilisée est barrée.
  const boxY = top + 22;
  const boxes = [
    { x: LEFT + WIDTH - 215, w: 40, currency: 'CDF' },
    { x: LEFT + WIDTH - 175, w: 40, currency: 'USD' },
  ] as const;
  doc.font(BOLD).fontSize(11).text('Montant', boxes[0].x - 70, boxY + 7, { width: 62, align: 'right', lineBreak: false });
  for (const box of boxes) {
    doc.rect(box.x, boxY, box.w, 22).lineWidth(0.8).strokeColor('#000').stroke();
    doc.font(BOLD).fontSize(9).text(box.currency, box.x, boxY + 7, { width: box.w, align: 'center', lineBreak: false });
    if (box.currency !== data.currency) doc.moveTo(box.x + 8, boxY + 19).lineTo(box.x + box.w - 8, boxY + 3).lineWidth(1.2).stroke();
  }
  const valueX = LEFT + WIDTH - 135;
  doc.rect(valueX, boxY, 135, 22).lineWidth(0.8).stroke();
  doc.font(BOLD);
  fitted(doc, moneyPlain(data.amount, data.currency), valueX + 4, boxY + 6, 127, 11, { align: 'center' });

  doc.font(BOLD);
  fitted(doc, pdfSafe(`${labels.title} ${data.number}`), LEFT, top + 58, WIDTH, 13, { align: 'center', underline: true });

  field(doc, labels.party, data.party, top + 92, 1, '…', REGULAR);

  doc.font(REGULAR).fontSize(11).text(labels.amount, LEFT, top + 116, { lineBreak: false });
  greyBar(doc, LEFT + 105, top + 114, WIDTH - 105, moneyPlain(data.amount, data.currency));

  doc.font(BOLD).fontSize(11).text('( En toutes lettres )', LEFT, top + 150, { width: WIDTH, align: 'center', lineBreak: false });
  greyBar(doc, LEFT, top + 168, WIDTH, data.amountWords);

  field(doc, labels.purpose, data.purpose, top + 206, 2, '… (suite dans le dossier)', REGULAR);

  doc.font(BOLD).fontSize(11);
  doc.text('Signature de la Direction', LEFT, top + 266, { lineBreak: false });
  doc.text('Signature de la Caisse', LEFT, top + 274, { width: WIDTH, align: 'right', lineBreak: false });

  if (data.stamp) {
    doc.save().rotate(-15, { origin: [PAGE_W / 2, top + 160] });
    doc.font(BOLD).fontSize(52).fillColor('#c00', 0.35).text(data.stamp, 0, top + 135, { width: PAGE_W, align: 'center', lineBreak: false });
    doc.restore().fillColor('#000', 1);
  }
}

export function drawCashSlipPage(doc: Doc, data: CashSlipData) {
  drawCashSlip(doc, data, 40);
  doc.moveTo(20, PAGE_H / 2).lineTo(PAGE_W - 20, PAGE_H / 2).lineWidth(0.5).dash(4, { space: 4 }).strokeColor('#999').stroke().undash();
  drawCashSlip(doc, data, PAGE_H / 2 + 40);
}
