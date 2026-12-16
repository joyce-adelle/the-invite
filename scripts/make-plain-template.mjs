// Makes template/designs/plain/template.pdf, the artwork of the "Plain" card
// design: two pages of 242.88 × 153 pt (the size of every card). Page 1 is the
// front, page 2 is the back that the guest's text and QR code are printed on.
//
//   node scripts/make-plain-template.mjs
//
// The artwork is drawn here so it can be changed and regenerated; the PDF it
// makes is committed, and is what the app reads. Colours match `color` in
// config/designs/plain.ts.
import { mkdirSync, writeFileSync } from "node:fs";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const WIDTH = 242.88;
const HEIGHT = 153;
const GREEN = rgb(0x1f / 255, 0x4d / 255, 0x3a / 255);
const PAPER = rgb(0xfb / 255, 0xf8 / 255, 0xf1 / 255);

const doc = await PDFDocument.create();
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const regular = await doc.embedFont(StandardFonts.Helvetica);

function paper(page) {
  page.drawRectangle({ x: 0, y: 0, width: WIDTH, height: HEIGHT, color: PAPER });
  // One frame close to the edge: the QR code starts 6 pt in and the bottom text 7 pt up, so both stay clear of it.
  page.drawRectangle({ x: 3, y: 3, width: WIDTH - 6, height: HEIGHT - 6, borderColor: GREEN, borderWidth: 1.4 });
}

function centred(page, text, font, size, y) {
  page.drawText(text, { x: (WIDTH - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color: GREEN });
}

// Page 1: the front.
const front = doc.addPage([WIDTH, HEIGHT]);
paper(front);
centred(front, "YOU ARE", regular, 13, 92);
centred(front, "INVITED", bold, 30, 62);
front.drawLine({ start: { x: 86, y: 50 }, end: { x: WIDTH - 86, y: 50 }, thickness: 0.8, color: GREEN });
centred(front, "PRESENT THIS CARD AT THE DOOR", regular, 5.5, 36);

// Page 2: the back. Only the frame: the app prints everything else on it.
paper(doc.addPage([WIDTH, HEIGHT]));

mkdirSync("template/designs/plain", { recursive: true });
writeFileSync("template/designs/plain/template.pdf", await doc.save());
console.log("Wrote template/designs/plain/template.pdf");
