// Makes template/designs/plain/template.pdf, the paper of the "Plain" card
// design: two pages of 242.88 × 153 pt (the size of every card). Page 1 is the
// front, page 2 the back. Both are just cream paper: the frame, the front's
// words and every value are drawn by the card code (lib/access-card.ts) in the
// colour the owner chose, so nothing here has a colour of its own.
//
//   node scripts/make-plain-template.mjs
//
// The PDF it makes is committed, and is what the app reads.
import { mkdirSync, writeFileSync } from "node:fs";

import { PDFDocument, rgb } from "pdf-lib";

const WIDTH = 242.88;
const HEIGHT = 153;
const PAPER = rgb(0xfb / 255, 0xf8 / 255, 0xf1 / 255);

const doc = await PDFDocument.create();
for (let i = 0; i < 2; i++) {
  doc.addPage([WIDTH, HEIGHT]).drawRectangle({ x: 0, y: 0, width: WIDTH, height: HEIGHT, color: PAPER });
}

mkdirSync("template/designs/plain", { recursive: true });
writeFileSync("template/designs/plain/template.pdf", await doc.save());
console.log("Wrote template/designs/plain/template.pdf");
