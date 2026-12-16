// Makes public/designs/<key>.jpg: the picture of each design that owners see in
// the chooser (components/app/manage/design-chooser.tsx). Run it after adding or
// changing a design:
//
//   npm run designs:previews
//
// It makes a card for a made-up guest, takes its back (the side with the text),
// and turns that into a picture with macOS's Quick Look and `sips`, so it runs
// on a Mac. The pictures are committed; nothing at runtime needs this.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { PDFDocument } from "pdf-lib";

import { DESIGNS } from "@/config/designs";
import { createAccessCardPdf } from "@/lib/access-card";

async function main() {
  mkdirSync("public/designs", { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), "design-previews-"));
  try {
    for (const { key } of DESIGNS) {
      const card = await createAccessCardPdf({
        id: "preview",
        name: "Sample Guest",
        hostName: "Sample Host",
        status: "APPROVED",
        tableNumber: 7,
        checkInUrl: "https://example.test/check-in/SAMPLE-NOT-A-REAL-CODE",
        venue: "Your venue, Your city",
        colourOfTheDay: "Your colour",
        designKey: key,
      });
      const doc = await PDFDocument.load(card);
      doc.removePage(0); // the back shows the layout every design shares; the front is shown in the wizard
      const pdf = path.join(work, `${key}.pdf`);
      writeFileSync(pdf, await doc.save());
      execFileSync("qlmanage", ["-t", "-s", "1000", "-o", work, pdf], { stdio: "ignore" });
      const jpg = path.join(work, `${key}.jpg`);
      execFileSync("sips", ["-Z", "720", "-s", "format", "jpeg", "-s", "formatOptions", "80", `${pdf}.png`, "--out", jpg], { stdio: "ignore" });
      renameSync(jpg, `public/designs/${key}.jpg`);
      console.log(`public/designs/${key}.jpg (${Math.round(readFileSync(`public/designs/${key}.jpg`).length / 1024)} KB)`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

void main();
