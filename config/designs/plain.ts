// Design: "Plain", a green frame on cream paper with no artwork. The artwork is
// drawn by scripts/make-plain-template.mjs. The text sits where it does on the
// floral card (there are no flowers to keep clear of, so names have room to
// spare), in the same font, in the frame's green.

import { classicFloral } from "./classic-floral";
import type { CardDesign } from "./types";

export const plain: CardDesign = {
  ...classicFloral,
  templatePath: "template/designs/plain/template.pdf",
  color: "#1f4d3a",
  email: {
    primary: "#1f4d3a",
    onPrimary: "#cfe3d6",
    accent: "#8fb39f",
    page: "#f2efe6",
    panel: "#fbf8f1",
    line: "#d9d2bd",
    label: "#5a6e62",
    ink: "#1d2a24",
    body: "#3b4a42",
    muted: "#5c6b63",
  },
};
