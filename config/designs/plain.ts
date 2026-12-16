// Design: "Plain", cream paper with a frame, in a colour the owner chooses. The
// paper is drawn by scripts/make-plain-template.mjs; the frame, the front's
// words and every value are drawn by the card code in the chosen colour. The
// back's text sits where it does on the floral card, in the same font.

import { classicFloral } from "./classic-floral";
import type { CardDesign, EmailTheme, PaletteColour } from "./types";

const green: EmailTheme = {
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
};

const palette: PaletteColour[] = [
  { key: "green", name: "Forest green", color: green.primary, email: green },
  {
    key: "navy",
    name: "Navy",
    color: "#1f3a5f",
    email: {
      primary: "#1f3a5f",
      onPrimary: "#d3e0f0",
      accent: "#8fa9c8",
      page: "#eef1f5",
      panel: "#f7f9fb",
      line: "#cfd8e3",
      label: "#4f5e72",
      ink: "#1b2433",
      body: "#374354",
      muted: "#55606f",
    },
  },
  {
    key: "burgundy",
    name: "Burgundy",
    color: "#6b1f3a",
    email: {
      primary: "#6b1f3a",
      onPrimary: "#f3d5de",
      accent: "#c98a9f",
      page: "#f5eef0",
      panel: "#fbf6f7",
      line: "#e3cfd5",
      label: "#6e5560",
      ink: "#2a1a20",
      body: "#4a3a40",
      muted: "#655a5f",
    },
  },
  {
    key: "charcoal",
    name: "Charcoal",
    color: "#2b2b2b",
    email: {
      primary: "#2b2b2b",
      onPrimary: "#e6e6e6",
      accent: "#a0a0a0",
      page: "#f1f0ee",
      panel: "#f9f8f6",
      line: "#dcd9d4",
      label: "#5d5b57",
      ink: "#1f1f1f",
      body: "#3d3d3d",
      muted: "#5c5c5c",
    },
  },
];

export const plain: CardDesign = {
  ...classicFloral,
  templatePath: "template/designs/plain/template.pdf",
  color: green.primary,
  email: green,
  palette,
  paper: "#fbf8f1",
  frame: { inset: 3.7, width: 1.4 },
  front: {
    lines: [
      {
        key: "line1",
        label: "Small line",
        max: 40,
        default: "You are invited to",
        uppercase: true,
        baseline: 50,
        size: 9,
        oneLineMinSize: 6,
        minSize: 6,
        maxWidth: 200,
      },
      {
        key: "line2",
        label: "Title",
        max: 60,
        default: "EVENT_NAME",
        uppercase: false,
        baseline: 84,
        size: 24,
        oneLineMinSize: 15,
        twoLines: [76, 96],
        minSize: 11,
        maxWidth: 206,
      },
    ],
    rule: { baseline: 110, width: 70 },
    fixed: [{ text: "PRESENT THIS CARD AT THE DOOR", baseline: 126, size: 5.5 }],
  },
};
