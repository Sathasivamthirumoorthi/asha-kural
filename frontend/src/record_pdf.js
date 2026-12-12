// Visit record PDF for a form that has no official printed blank (the ANC home visit).
//
// One A4 page: the card (who she is), then a table with one column per check-up (ANC 1-4) and one
// row per question, like a paper register. Yes/No = "Y"/"N", don't know = "?", not asked = blank, not applicable = "N/A".
// Tamil text (names, villages) is drawn by the browser and placed as an image (`textImage`), as in
// pdf_fill.js. Works in the browser and in Node (tests pass textImage = null).
import { cellText } from "./pdf_fill.js";
import { pregnancyWeek } from "./schedule.js";
import { skipReason } from "./validation.js";

const LATIN = /^[\x20-\x7E°·]*$/;
const INK = [0.05, 0.15, 0.55];
const GREY = [0.4, 0.4, 0.4];

const ddmmyyyy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

/** Latest confirmed visit per visit number. */
function latestByDay(visits) {
  const by = new Map();
  for (const v of visits) {
    const prev = by.get(v.visit_day);
    if (!prev || v.confirmed_at > prev.confirmed_at) by.set(v.visit_day, v);
  }
  return by;
}

/**
 * @param opts.cardFields [{key, en, kind, options}] the card rows (anc.js ANC_CARD)
 * @param opts.columns    visit numbers, e.g. [1, 2, 3, 4]
 */
export async function makeRecordPdf({ PDFLib, template, beneficiary, cardFields, visits, columns, textImage = null, generatedAt = new Date() }) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.create();
  // Shown as the tab title when the PDF opens in the browser (else the blob id shows).
  doc.setTitle(`${template.record_title ?? "Visit record"}: ${beneficiary.mother_name} (synthetic)`);
  doc.setProducer("ASHA Kural prototype");
  const page = doc.addPage([595, 842]); // A4 portrait
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const color = (c) => rgb(...c);

  /** Text at (x, y); non-Latin text as an image when the browser can draw it. */
  const text = async (t, x, y, { size = 8, f = font, c = INK, maxW = 400 } = {}) => {
    t = String(t ?? "");
    if (!t) return;
    if (LATIN.test(t)) {
      let s = t;
      while (s.length > 1 && f.widthOfTextAtSize(s, size) > maxW) s = s.slice(0, -2) + "…";
      page.drawText(s, { x, y, size, font: f, color: color(c) });
    } else if (textImage) {
      const img = await textImage(t, size);
      if (!img) return;
      const png = await doc.embedPng(img.png);
      const ratio = img.width / img.height;
      let hh = size * 1.4;
      let ww = ratio * hh;
      if (ww > maxW) [ww, hh] = [maxW, maxW / ratio];
      page.drawImage(png, { x, y: y - size * 0.35, width: ww, height: hh });
    }
  };

  let y = 805;
  await text(template.record_title ?? template.template_id, 40, y, { size: 13, f: bold, c: [0, 0, 0], maxW: 515 });
  y -= 14;
  await text("Visit record made by the app. Not an official printed form: there is none for this visit.", 40, y, { size: 7.5, c: GREY, maxW: 515 });

  // Card: two columns of label / value.
  y -= 22;
  const cardRows = cardFields.filter((f) => !(f.hideIf && Object.entries(f.hideIf).every(([k, v]) => beneficiary[k] === v)));
  for (let i = 0; i < cardRows.length; i += 2) {
    for (const [j, f] of cardRows.slice(i, i + 2).entries()) {
      const x = 40 + j * 262;
      const v = beneficiary[f.key];
      const shown = v == null || v === "" ? "—" : f.kind === "date" ? ddmmyyyy(v) : f.kind === "choice" ? f.options.find((o) => o.value === v)?.en ?? String(v) : String(v);
      await text(f.short_en ?? f.en, x, y, { size: 7, c: GREY, maxW: 150 });
      await text(shown, x + 152, y, { size: 8.5, maxW: 105 });
    }
    y -= 13;
  }

  // Table: one row per question, one column per check-up.
  y -= 10;
  const labelW = 255;
  const colW = (515 - labelW) / columns.length;
  const byDay = latestByDay(visits);
  const label = (n) => (template.visit_label?.en ?? "Visit {n}").replace("{n}", n);
  await text("Question", 40, y, { size: 8, f: bold, c: [0, 0, 0] });
  for (const [i, n] of columns.entries()) {
    const v = byDay.get(n);
    await text(label(n), 40 + labelW + i * colW + 3, y, { size: 8, f: bold, c: [0, 0, 0], maxW: colW - 4 });
    if (v) await text(ddmmyyyy(v.visit_date), 40 + labelW + i * colW + 3, y - 9, { size: 7, c: GREY, maxW: colW - 4 });
  }
  y -= 14;
  const line = (yy) => page.drawLine({ start: { x: 40, y: yy }, end: { x: 555, y: yy }, thickness: 0.4, color: rgb(0.75, 0.75, 0.75) });
  line(y + 9);
  for (const s of template.sections) {
    const fields = s.fields.filter((f) => !f.auto);
    if (!fields.length) continue;
    y -= 3;
    await text(s.title_en, 40, y, { size: 7.5, f: bold, c: [0.2, 0.2, 0.2], maxW: 515 });
    y -= 11;
    for (const f of fields) {
      await text(f.label_en, 44, y, { size: 7, c: [0.15, 0.15, 0.15], maxW: labelW - 8 });
      for (const [i, n] of columns.entries()) {
        const visit = byDay.get(n);
        const v = visit?.values?.[f.key];
        let t = f.type === "choice" ? f.options.find((o) => o.value === v)?.label_en ?? cellText(f, v) : cellText(f, v);
        // Not applicable at that check-up (baby movement before week 20): "N/A", so blank means "not asked".
        if (visit && !t) {
          const week = beneficiary.lmp_date && visit.values?.visit_date ? pregnancyWeek(beneficiary.lmp_date, visit.values.visit_date) : undefined;
          if (skipReason(f, visit.values ?? {}, { week })) t = "N/A";
        }
        await text(t, 40 + labelW + i * colW + 3, y, { size: 7.5, maxW: colW - 4 });
      }
      line(y - 3);
      y -= 11.5;
    }
  }

  // Danger signs found, per check-up, in the guideline's words.
  y -= 6;
  await text("Danger signs found (the worker decides on referral)", 40, y, { size: 8, f: bold, c: [0, 0, 0] });
  y -= 11;
  let any = false;
  for (const n of columns) {
    for (const m of byDay.get(n)?.danger_matches ?? []) {
      if (y < 40) break;
      any = true;
      await text(`${label(n)} · ${m.kind}: ${m.text}`, 44, y, { size: 7, c: m.kind === "refer" ? [0.64, 0.2, 0.17] : INK, maxW: 510 });
      y -= 10;
    }
  }
  if (!any) await text("None recorded.", 44, y, { size: 7, c: GREY });

  page.drawText(`Synthetic data. ASHA Kural prototype. Made ${generatedAt.toISOString().slice(0, 16).replace("T", " ")} UTC.`, { x: 40, y: 18, size: 6, font, color: color(GREY) });
  return doc.save();
}
