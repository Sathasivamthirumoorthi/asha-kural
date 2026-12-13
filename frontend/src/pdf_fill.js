// Fill the official HBNC PDF (Annexure 1a card + 1c home visit form) from confirmed visits.
//
// - Positions come from template.pdf_layout (measured from the vector form by scripts/measure_layout.py).
// - A visit on day N goes into the day-N column; earlier visits of the same baby fill their columns
//   too, so one PDF shows the whole series. Yes/No = "Y"/"N", don't know = "?", not asked = blank,
//   not applicable (baby questions after a death) = "N/A".
// - Text is shrunk to fit its cell, never overflowing.
// - pdf-lib cannot shape Tamil (vowel signs would print in the wrong order), so any non-Latin text is
//   drawn by the browser (canvas, correct shaping) and placed as an image: `textImage` hook.
// - Output: the full form set, all 7 pages in the official order (1a card, 1b Day 1 exam, 1c form),
//   so the ASHA keeps and uses the same paper she knows. 1b is not filled (out of scope): left blank
//   for her to fill by hand.
//
// Works in the browser (window.PDFLib from vendor/pdf-lib.min.js) and in Node (tests, sample script).

import { breathText } from "./breath.js";
import { skipReason } from "./validation.js";

const NA = "N/A"; // printed for a question that does not apply (e.g. baby questions after a death)
const LATIN = /^[\x20-\x7E°·]*$/; // printable with the PDF standard font (WinAnsi)
const OUTPUT_PAGES = [1, 2, 3, 4, 5, 6, 7];
const INK = [0.05, 0.15, 0.55]; // blue pen
const FOOTER = "Filled from voice and entry, confirmed by the ASHA. Synthetic data. ASHA Kural prototype.";

function ddmm(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}`;
}
const ddmmyyyy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

/** Text for one field value in a narrow day cell. */
export function cellText(field, v) {
  if (v === null || v === undefined || v === "") return "";
  if (v === "unknown") return "?";
  if (field.type === "yes_no") return v === "yes" ? "Y" : v === "no" ? "N" : "?";
  if (field.type === "date") return ddmm(v);
  if (field.type === "number" || field.type === "integer") {
    if (field.unit === "kg") return `${v}kg`;
    if (field.unit === "F") return `${v}°F`;
    return String(v);
  }
  return String(v);
}

/**
 * Lines to print in one form row for one visit (several fields can share a row, e.g. A1, D1).
 * detail = true: only the non-yes/no fields (referral date, reason, place), full dates.
 */
export function rowLines(template, rowId, values, { detail = null, breathCounts = null } = {}) {
  const lines = [];
  for (const s of template.sections) {
    for (const f of s.fields) {
      const rows = [f.form_row, ...(f.also_form_rows ?? [])];
      if (!rows.includes(rowId)) continue;
      if (detail === true && f.type === "yes_no") continue;
      if (detail === false && f.type !== "yes_no") continue;
      // Not applicable (baby questions after a death): "N/A", so blank still means "not asked".
      if (skipReason(f, values)) {
        if (!lines.includes(NA)) lines.push(NA);
        continue;
      }
      const t = detail === true && f.type === "date" ? ddmmyyyy(values[f.key]) : cellText(f, values[f.key]);
      if (t) lines.push(t);
    }
  }
  // E7 is yes/no on the form; add the counted breaths under it (app addition).
  // Exactly 60 counted three times: "avg 60/min (61,60,59)" (breath.js).
  if (rowId === "E7" && typeof values.breath_count_per_min === "number" && !lines.includes(NA)) lines.push(breathText(values.breath_count_per_min, breathCounts));
  return lines;
}

/** Fit lines in a box: shrink, then wrap. Returns {size, lines}. */
function fit(font, lines, w, h, { max = 8, min = 4 } = {}) {
  const pad = 1.2;
  const width = (t, s) => (LATIN.test(t) ? font.widthOfTextAtSize(t, s) : t.length * s * 0.62);
  for (let size = max; size >= min; size -= 0.25) {
    const fitsWidth = lines.every((t) => width(t, size) <= w - 2 * pad);
    if (fitsWidth && lines.length * size * 1.15 <= h - 2 * pad) return { size, lines };
  }
  // Wrap words at the minimum size, then cut lines that still do not fit.
  const wrapped = [];
  for (const t of lines) {
    let cur = "";
    for (const word of t.split(/\s+/)) {
      const next = cur ? `${cur} ${word}` : word;
      if (width(next, min) <= w - 2 * pad) cur = next;
      else {
        if (cur) wrapped.push(cur);
        cur = word;
      }
    }
    if (cur) wrapped.push(cur);
  }
  const maxLines = Math.max(1, Math.floor((h - 2 * pad) / (min * 1.15)));
  return { size: min, lines: wrapped.slice(0, maxLines) };
}

/**
 * @param opts.PDFLib       the pdf-lib module
 * @param opts.template     HBNC template (with pdf_layout)
 * @param opts.beneficiary  1a card data
 * @param opts.visits       confirmed visits of this baby (latest per day is used)
 * @param opts.blankPdf     bytes of HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf
 * @param opts.textImage    async (text, sizePt) => {png: Uint8Array, width, height} | null, for non-Latin text
 * @returns Uint8Array (the filled PDF)
 */
export async function fillVisitPdf({ PDFLib, template, beneficiary, visits, blankPdf, textImage = null, generatedAt = new Date() }) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const layout = template.pdf_layout;
  const src = await PDFDocument.load(blankPdf);
  const doc = await PDFDocument.create();
  doc.setTitle(`HBNC home visits: ${beneficiary.mother_name} (synthetic)`);
  doc.setProducer("ASHA Kural prototype");
  const copied = await doc.copyPages(src, OUTPUT_PAGES.map((n) => n - 1));
  copied.forEach((p) => doc.addPage(p));
  const pageOf = (n) => doc.getPage(OUTPUT_PAGES.indexOf(n));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(...INK);

  async function drawLines(page, [x0, y0, x1, y1], lines, { align = "center", max = 8, min = 4, useBold = true } = {}) {
    if (!lines.length) return;
    const f = useBold ? bold : font;
    const { size, lines: out } = fit(f, lines, x1 - x0, y1 - y0, { max, min });
    const lineH = size * 1.15;
    // Top-aligned in tall cells, centred in short ones.
    const blockH = out.length * lineH;
    let y = y1 - Math.max(1.2, Math.min((y1 - y0 - blockH) / 2, 3)) - size * 0.85;
    for (const t of out) {
      if (LATIN.test(t)) {
        const w = f.widthOfTextAtSize(t, size);
        const x = align === "left" ? x0 + 1.5 : x0 + (x1 - x0 - w) / 2;
        page.drawText(t, { x, y, size, font: f, color: ink });
      } else if (textImage) {
        const img = await textImage(t, size);
        if (img) {
          const png = await doc.embedPng(img.png);
          let h = size * 1.25;
          let w = (img.width / img.height) * h;
          if (w > x1 - x0 - 2) {
            h *= (x1 - x0 - 2) / w;
            w = x1 - x0 - 2;
          }
          const x = align === "left" ? x0 + 1.5 : x0 + (x1 - x0 - w) / 2;
          page.drawImage(png, { x, y: y - size * 0.25, width: w, height: h });
        }
      }
      y -= lineH;
    }
  }

  // ---- 1c: one column per visit day ----
  const latest = new Map();
  for (const v of visits) {
    const prev = latest.get(v.visit_day);
    if (!prev || v.confirmed_at > prev.confirmed_at) latest.set(v.visit_day, v);
  }
  const detailRows = new Set(layout.detail_rows ?? []);
  for (const [pageNo, spec] of Object.entries(layout.visit_pages)) {
    const page = pageOf(Number(pageNo));
    for (const [day, visit] of latest) {
      const col = spec.day_columns[String(day)];
      if (!col) continue;
      for (const [rowId, [y0, y1]] of Object.entries(spec.rows)) {
        const detail = detailRows.has(rowId) ? false : null;
        await drawLines(page, [col[0], y0, col[1], y1], rowLines(template, rowId, visit.values, { detail, breathCounts: visit.capture?.breath_counts }), { max: 7.5 });
      }
    }
    // Referral details: "Day 7: 28/11/2026 · reason · place" in the action column, one line per visit.
    for (const rowId of detailRows) {
      if (!spec.rows[rowId] || !spec.action_column) continue;
      const notes = [...latest.entries()]
        .sort(([a], [b]) => a - b)
        .map(([day, v]) => [day, rowLines(template, rowId, v.values, { detail: true, breathCounts: v.capture?.breath_counts })])
        .filter(([, l]) => l.length)
        .map(([day, l]) => `Day ${day}: ${l.join(" · ")}`);
      const [y0, y1] = spec.rows[rowId];
      await drawLines(page, [spec.action_column[0], y0, spec.action_column[1], y1], notes, { align: "left", max: 8, min: 5, useBold: false });
    }
  }

  // ---- 1c name block: latest value said at any visit ----
  const ordered = [...latest.values()].sort((a, b) => a.visit_day - b.visit_day);
  const lastSaid = (key) => ordered.map((v) => v.values[key]).filter((x) => x !== null && x !== undefined).at(-1);
  const fields = Object.fromEntries(template.sections.flatMap((s) => s.fields.map((f) => [f.key, f])));
  const signPage = pageOf(layout.sign_block.page);
  for (const [key, rect] of Object.entries(layout.sign_block.boxes)) {
    const v = lastSaid(key);
    if (v === undefined) {
      const last = ordered.at(-1)?.values;
      if (last && fields[key] && skipReason(fields[key], last)) await drawLines(signPage, rect, [NA], { max: 7, useBold: false });
      continue;
    }
    await drawLines(signPage, rect, [fields[key].type === "yes_no" ? cellText(fields[key], v) : String(v)], { max: 7, useBold: false });
  }

  // ---- 1a card (top copy) ----
  const card = pageOf(layout.card.page);
  const b = beneficiary;
  const cardText = {
    village: b.village, sub_center: b.sub_center, block: b.block, mother_name: b.mother_name, father_name: b.father_name,
    asha_name: b.asha_name, delivery_date: ddmmyyyy(b.delivery_date), discharge_date_mother: ddmmyyyy(b.discharge_date_mother),
    discharge_date_baby: ddmmyyyy(b.discharge_date_baby), birth_weight_g: b.birth_weight_g ? String(b.birth_weight_g) : "", mcts_id: b.mcts_id,
  };
  const cardChoice = {
    delivery_place: b.delivery_place, baby_sex: b.baby_sex, delivery_mode: b.delivery_mode,
    still_birth: b.still_birth === true ? "yes" : b.still_birth === false ? "no" : null,
    breastfeeding_started: b.breastfeeding_started,
    birth_registration: b.birth_registration === true ? "yes" : b.birth_registration === false ? "no" : null,
  };
  for (const [key, box] of Object.entries(layout.card.boxes)) {
    if (box.kind === "text") {
      if (cardText[key]) await drawLines(card, box.rect, [cardText[key]], { align: "left", max: 8, useBold: false });
    } else {
      for (const [x0, y0, x1, y1] of box.options?.[cardChoice[key]] ?? []) {
        card.drawEllipse({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, xScale: (x1 - x0) / 2 + 2.2, yScale: (y1 - y0) / 2 + 1.6, borderColor: ink, borderWidth: 0.9 });
      }
    }
  }

  // ---- footer on every page ----
  const stamp = `${FOOTER} Generated ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`;
  for (const page of doc.getPages()) {
    page.drawText(stamp, { x: 30, y: 12, size: 6, font, color: rgb(0.35, 0.35, 0.35) });
  }
  return doc.save();
}

// ---------------------------------------------------------------- browser helpers

/** Load vendor/pdf-lib.min.js once (UMD, sets window.PDFLib). Cached by the service worker. */
export function loadPdfLib() {
  if (globalThis.PDFLib) return Promise.resolve(globalThis.PDFLib);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "vendor/pdf-lib.min.js";
    s.onload = () => resolve(globalThis.PDFLib);
    s.onerror = () => reject(new Error("Could not load pdf-lib"));
    document.head.append(s);
  });
}

/** Draw non-Latin text (Tamil) with the browser's shaping engine; return a PNG for the PDF. */
export async function canvasTextImage(text, sizePt) {
  const scale = 4; // sharp when printed
  const px = Math.round(sizePt * scale);
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  const fontCss = `600 ${px}px "Noto Sans Tamil", "Latha", "Nirmala UI", sans-serif`;
  ctx.font = fontCss;
  const w = Math.ceil(ctx.measureText(text).width) + 4;
  const h = Math.ceil(px * 1.5);
  c.width = w;
  c.height = h;
  ctx.font = fontCss;
  ctx.fillStyle = `rgb(${INK.map((v) => Math.round(v * 255)).join(",")})`;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 2, h / 2);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  return { png: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
}

let blankCache = null;
/** Fill the PDF in the browser for one baby. */
export async function buildPdfForBaby(template, beneficiary, visits) {
  const PDFLib = await loadPdfLib();
  blankCache ??= new Uint8Array(await (await fetch("assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf")).arrayBuffer());
  const bytes = await fillVisitPdf({ PDFLib, template, beneficiary, visits, blankPdf: blankCache, textImage: canvasTextImage });
  return new Blob([bytes], { type: "application/pdf" });
}
