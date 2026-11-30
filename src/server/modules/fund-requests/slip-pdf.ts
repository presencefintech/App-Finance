import 'server-only';
import PDFDocument from 'pdfkit';
import { moneyPlain, pdfSafe } from '@/server/pdf';
import type { SlipData } from './slip';

/** Mise en page du « bon de demande de fonds » papier : noir et blanc, police à empattements, 2 bons par A4. */

export type Doc = InstanceType<typeof PDFDocument>;

export interface SlipHeader { name: string; address: string | null; logo: Buffer | null }

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 40;
const WIDTH = PAGE_W - 2 * LEFT;
const REGULAR = 'Times-Roman';
const BOLD = 'Times-Bold';

export function newSlipPdf(): Doc {
  // Marges nulles : tout est positionné en absolu, aucun saut de page automatique.
  return new PDFDocument({ size: 'A4', margin: 0, info: { Producer: 'Fintrax' } });
}

/** Réduit la police jusqu'à ce que le texte tienne sur une ligne. */
export function fitted(doc: Doc, text: string, x: number, y: number, width: number, size: number, opts: { align?: 'center' | 'left'; underline?: boolean } = {}) {
  let s = size;
  doc.fontSize(s);
  while (s > 6 && doc.widthOfString(text) > width) doc.fontSize((s -= 0.5));
  doc.text(text, x, y, { width, align: opts.align ?? 'left', underline: opts.underline, lineBreak: false });
}

export function dotted(doc: Doc, from: number, to: number, y: number) {
  if (to - from < 4) return;
  doc.moveTo(from, y).lineTo(to, y).lineWidth(0.7).dash(0.7, { space: 2.2 }).strokeColor('#000').stroke().undash();
}

/** Découpe en lignes selon la largeur disponible (la première est plus courte, après le libellé). */
function wrap(doc: Doc, text: string, firstWidth: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && doc.widthOfString(next) > (lines.length ? width : firstWidth)) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * « Libellé : …valeur… » sur `rows` lignes pointillées. Le texte trop long est réduit, puis tronqué avec
 * un renvoi explicite : un motif n'est jamais coupé sans que le lecteur le sache.
 */
export function field(doc: Doc, label: string, value: string, y: number, rows: number, overflowNote = '…', font = REGULAR) {
  const gap = 19;
  doc.font(font).fontSize(11).fillColor('#000').text(label, LEFT, y, { lineBreak: false });
  const start = LEFT + doc.widthOfString(label) + 4;
  const firstWidth = LEFT + WIDTH - start;

  let size = 11;
  let lines = wrap(doc.fontSize(size), pdfSafe(value), firstWidth, WIDTH);
  while (lines.length > rows && size > 8) lines = wrap(doc.fontSize((size -= 0.5)), pdfSafe(value), firstWidth, WIDTH);
  if (lines.length > rows) {
    lines = lines.slice(0, rows);
    let last = lines[rows - 1]!;
    while (last && doc.widthOfString(`${last} ${overflowNote}`) > (rows === 1 ? firstWidth : WIDTH)) last = last.slice(0, -1);
    lines[rows - 1] = `${last} ${overflowNote}`;
  }

  for (let i = 0; i < rows; i++) {
    const x = i === 0 ? start : LEFT;
    const text = lines[i];
    doc.font(font).fontSize(size);
    if (text) fitted(doc, text, x + 2, y + i * gap + (11 - size), LEFT + WIDTH - x - 2, size);
    dotted(doc, x, LEFT + WIDTH, y + i * gap + 12.5);
  }
  return y + rows * gap;
}

function drawSlip(doc: Doc, header: SlipHeader, data: SlipData | null, top: number) {
  if (header.logo) doc.image(header.logo, LEFT, top, { fit: [78, 66], align: 'center', valign: 'center' });

  const midX = LEFT + 88;
  const midW = WIDTH - 88 - 92;
  doc.fillColor('#000').font(BOLD);
  fitted(doc, pdfSafe(header.name), midX, top, midW, 13, { align: 'center' });
  if (header.address) {
    doc.font(BOLD).fontSize(10).text(pdfSafe(header.address), midX, top + 18, { width: midW, align: 'center', height: 34, ellipsis: true });
  }
  doc.font(BOLD);
  fitted(doc, data ? `DATE : ${data.date}` : 'DATE…./…./20….', LEFT + WIDTH - 90, top + 3, 90, 10);

  const title = data ? `DEMANDE DE FONDS N° ${data.number}` : 'DEMANDE DE FONDS N°……..';
  doc.font(BOLD);
  fitted(doc, pdfSafe(title), midX, top + 58, midW, 13, { align: 'center', underline: true });

  const label = `Montant en ${data ? data.currency : 'CDF/USD'}`;
  const boxX = LEFT + 340;
  doc.font(BOLD).fontSize(13).text(label, boxX - 150, top + 100, { width: 140, align: 'right', lineBreak: false });
  doc.rect(boxX, top + 92, WIDTH - 340, 30).fill('#d9d9d9');
  doc.fillColor('#000').font(BOLD);
  if (data) fitted(doc, moneyPlain(data.amount, data.currency), boxX + 4, top + 100, WIDTH - 348, 14, { align: 'center' });

  let y = top + 140;
  y = field(doc, 'Bénéficiaire :', data?.beneficiary ?? '', y, 1);
  y = field(doc, 'Demande faite par :', data?.requester ?? '', y, 1);
  y = field(doc, 'Numéro de téléphone :', data?.phone ?? '', y, 1);
  y = field(doc, 'Motif :', data?.purpose ?? '', y, 3, '… (suite dans le dossier)');
  y = field(doc, 'La somme demandée (en lettres) :', data?.amountWords ?? '', y, 2);

  const signatures: [string, string | null][] = [
    ['Signature du Demandeur', data?.requester ?? null],
    ['Signature Caissier', data?.cashier ?? null],
    ['Signature Responsable', data?.approver ?? null],
  ];
  const w = WIDTH / signatures.length;
  signatures.forEach(([title2, name], i) => {
    const x = LEFT + i * w;
    doc.font(BOLD).fontSize(10.5).text(title2, x, y + 8, { width: w, align: i === 0 ? 'left' : i === 1 ? 'center' : 'right', lineBreak: false });
    if (name) {
      doc.font(REGULAR).fontSize(9).text(pdfSafe(name), x, y + 22, { width: w, align: i === 0 ? 'left' : i === 1 ? 'center' : 'right', height: 11, ellipsis: true });
    }
  });

  if (data?.stamp) {
    doc.save().rotate(-18, { origin: [PAGE_W / 2, top + 200] });
    doc.font(BOLD).fontSize(72).fillColor('#c00', 0.35).text(data.stamp, 0, top + 165, { width: PAGE_W, align: 'center', lineBreak: false });
    doc.restore().fillColor('#000', 1);
  }
}

/** Deux exemplaires identiques, séparés par un trait de coupe au milieu de la page. */
export function drawSlipPage(doc: Doc, header: SlipHeader, data: SlipData | null) {
  drawSlip(doc, header, data, 28);
  doc.moveTo(20, PAGE_H / 2).lineTo(PAGE_W - 20, PAGE_H / 2).lineWidth(0.5).dash(4, { space: 4 }).strokeColor('#999').stroke().undash();
  drawSlip(doc, header, data, PAGE_H / 2 + 22);
}

export function drawSlipCover(doc: Doc, header: SlipHeader, year: number) {
  doc.strokeColor('#000').roundedRect(56, 36, PAGE_W - 112, PAGE_H - 72, 30).lineWidth(1.5).stroke();
  doc.roundedRect(62, 42, PAGE_W - 124, PAGE_H - 84, 26).lineWidth(3).stroke();

  const x = 80;
  const w = PAGE_W - 160;
  doc.fillColor('#000').font(BOLD);
  fitted(doc, pdfSafe(header.name), x, 75, w, 24, { align: 'center' });
  if (header.address) doc.font(BOLD).fontSize(13).text(pdfSafe(header.address), x, 112, { width: w, align: 'center', height: 40, ellipsis: true });
  if (header.logo) doc.image(header.logo, PAGE_W / 2 - 70, 170, { fit: [140, 110], align: 'center', valign: 'center' });

  // Cartouche du titre, coins creusés.
  const [l, r, t, b, c] = [100, PAGE_W - 100, 330, 575, 40];
  doc.moveTo(l + c, t).lineTo(r - c, t).quadraticCurveTo(r - c, t + c, r, t + c).lineTo(r, b - c)
    .quadraticCurveTo(r - c, b - c, r - c, b).lineTo(l + c, b).quadraticCurveTo(l + c, b - c, l, b - c)
    .lineTo(l, t + c).quadraticCurveTo(l + c, t + c, l + c, t).lineWidth(2).stroke();
  doc.font(BOLD).fontSize(42).text('BON DE\nDEMANDE DES\nFONDS', l, 385, { width: r - l, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(30).text(String(year), x, 735, { width: w, align: 'center', lineBreak: false });
}
