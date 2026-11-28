"""Measure the cell grid of the blank-forms PDF and write template.pdf_layout.

The forms are vector drawings, so instead of clicking box corners by hand we read
the filled cell rectangles straight from the page:
  - Annexure 1c (pages 4-7): the light-green cells are the day columns and the
    action/supervisor columns. Day columns = the 7 narrow ones, left to right.
    Rows are assigned to form rows top to bottom (ROW_ORDER below).
  - Annexure 1a (page 1, top copy) and the name block on page 7: measured once
    from the same drawings and kept as constants here.

Output coordinates are PDF points, origin bottom-left (what pdf-lib uses):
  rect = [x0, y0, x1, y1] with y0 < y1.

Usage (dev only):
  pip install pymupdf
  python scripts/measure_layout.py            # writes the template
  python scripts/measure_layout.py --check    # also renders an overlay PNG per page
"""
import argparse
import json
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT / "frontend" / "assets" / "HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf"
TEMPLATE = ROOT / "frontend" / "assets" / "hbnc_home_visit.v1.json"
PAGE_H = 612.0
DAY_CELL_FILL = (0.87, 0.92, 0.75)
DAYS = [1, 3, 7, 14, 21, 28, 42]

# Day-cell rows on each 1c page, top to bottom. None = a row we skip (repeated "Day" header, "Ask/examine").
ROW_ORDER = {
    4: ["A1", "A2", "A3", "A4", "A5", "A6", "B1", "B2", "B3", "B4"],
    5: ["B5", None, "C1", "C2"],
    6: ["C3", "C4", "C5", "C6", "C7", "D1", "D2"],
    7: [None, "E_date", None, "E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"],
}

# Rows whose day cells use a different fill colour (header band), top-left coords (top, bottom).
EXTRA_ROWS_TL = {4: {"date": (113.0, 140.6)}}

# Page 7 name block (top-left coords as measured: x0, top, x1, bottom).
SIGN_BLOCK_TL = {
    "asha_name": (246.6, 364.6, 294.8, 380.2),
    "facilitator_name": (246.6, 380.2, 294.8, 395.8),
    "dpt1_received": (367.1, 395.8, 415.3, 447.4),
    "dpt1_age_days": (615.1, 395.8, 689.9, 447.4),
    "worker_notes": (246.6, 447.4, 415.3, 463.0),
}

# Page 1, Annexure 1a top copy. kind "text": write the value. kind "options": the box has
# the choices printed in it; Phase 4 marks the chosen one.
CARD_TL = {
    "village": ("text", (182.5, 119.6, 272.0, 131.1)),
    "sub_center": ("text", (364.6, 119.6, 441.2, 131.1)),
    "block": ("text", (535.6, 119.6, 691.3, 131.1)),
    "mother_name": ("text", (182.5, 142.7, 272.0, 154.3)),
    "father_name": ("text", (364.6, 142.7, 441.2, 154.3)),
    "asha_name": ("text", (535.6, 142.7, 691.3, 154.3)),
    "delivery_date": ("text", (182.5, 165.8, 272.0, 201.4)),
    "delivery_place": ("options", (364.6, 165.8, 441.2, 201.4)),
    "baby_sex": ("options", (535.6, 165.8, 626.4, 201.4)),
    "delivery_mode": ("options", (182.5, 213.0, 272.0, 236.5)),
    "still_birth": ("options", (364.6, 213.0, 441.2, 236.5)),
    "breastfeeding_started": ("options", (535.6, 213.0, 669.8, 236.5)),
    "discharge_date_mother": ("text", (364.6, 248.1, 441.2, 259.7)),
    "discharge_date_baby": ("text", (535.6, 248.1, 626.4, 259.7)),
    "birth_weight_g": ("text", (182.5, 271.2, 272.0, 282.8)),
    "birth_registration": ("options", (364.6, 271.2, 441.2, 282.8)),
    "mcts_id": ("text", (535.6, 271.2, 691.3, 282.8)),
}


# Printed choices inside the 1a "options" boxes, already bottom-left PDF coords [x0, y0, x1, y1].
# Found by clustering the glyph outlines inside each box (the form's text is vector, not text).
# The chosen one gets an oval drawn around it. A list = the option is printed on two lines.
CARD_OPTIONS = {
    "delivery_place": {"public": [[379, 422.5, 407, 433]], "private": [[370, 411.5, 401, 421]], "home": [[403, 411.5, 431, 421]]},
    "baby_sex": {"male": [[541, 422.5, 564, 433]], "female": [[583, 422.5, 616, 433]]},
    "delivery_mode": {"normal": [[188, 387.5, 222, 398]], "assisted": [[227, 387.5, 264, 398]], "c_section": [[187, 376, 230, 386]]},
    "still_birth": {"yes": [[369, 382, 385, 391.5]], "no": [[404, 382, 418, 391.5]]},
    "breastfeeding_started": {
        "lt_1h": [[541, 388.5, 572, 398]],
        "1_4h": [[589, 388.5, 630, 398]],
        "4_24h": [[632, 388.5, 664, 398], [540.5, 375.5, 579, 386]],
        "gt_24h": [[597, 376, 630, 386]],
    },
    "birth_registration": {"yes": [[369, 329.5, 385, 339]], "no": [[393, 329.5, 406.5, 339]]},
}


def flip(x0, top, x1, bottom):
    """Top-left (PyMuPDF) -> bottom-left (PDF / pdf-lib)."""
    return [round(x0, 1), round(PAGE_H - bottom, 1), round(x1, 1), round(PAGE_H - top, 1)]


def day_cells(page):
    for dr in page.get_drawings():
        fill = dr.get("fill")
        if dr["type"] == "f" and fill and tuple(round(v, 2) for v in fill) == DAY_CELL_FILL:
            return [it[1] for it in dr["items"] if it[0] == "re"]
    raise RuntimeError(f"no day cells found on page {page.number + 1}")


def measure_1c(page, order):
    cells = day_cells(page)
    xs = sorted({(round(r.x0, 1), round(r.x1, 1)) for r in cells})
    day_xs = [x for x in xs if x[1] - x[0] < 30]
    assert len(day_xs) == 7, day_xs
    first = day_xs[0]
    ys = sorted({(round(r.y0, 1), round(r.y1, 1)) for r in cells if round(r.x0, 1) == first[0]})
    assert len(ys) == len(order), (page.number + 1, len(ys), ys)
    columns = {str(d): [x0, x1] for d, (x0, x1) in zip(DAYS, day_xs)}
    # The wide "Action taken by ASHA" column (blank on the referral rows: details go there).
    action = next([x0, x1] for x0, x1 in xs if x1 - x0 > 150)
    rows = {}
    for row_id, (top, bottom) in zip(order, ys):
        if row_id:
            rows[row_id] = [round(PAGE_H - bottom, 1), round(PAGE_H - top, 1)]
    for row_id, (top, bottom) in EXTRA_ROWS_TL.get(page.number + 1, {}).items():
        rows[row_id] = [round(PAGE_H - bottom, 1), round(PAGE_H - top, 1)]
    return {"day_columns": columns, "action_column": action, "rows": rows}


def build_layout(doc):
    layout = {
        "units": "pt",
        "origin": "bottom-left",
        "page_size": [792, 612],
        "note": "Generated by scripts/measure_layout.py. Cell for a visit on day N = day_columns[N] x rows[form_row].",
        # Rows where the form asks for date, reason and place: Y/N in the day cell, details in the
        # (blank) action column, prefixed with the day.
        "detail_rows": ["D1", "D2"],
        "visit_pages": {},
        "sign_block": {"page": 7, "boxes": {k: flip(*v) for k, v in SIGN_BLOCK_TL.items()}},
        "card": {
            "page": 1,
            "boxes": {k: {"kind": kind, "rect": flip(*r), **({"options": CARD_OPTIONS[k]} if k in CARD_OPTIONS else {})} for k, (kind, r) in CARD_TL.items()},
        },
    }
    for page_no, order in ROW_ORDER.items():
        layout["visit_pages"][str(page_no)] = measure_1c(doc[page_no - 1], order)
    return layout


def render_check(doc, layout, out_dir: Path):
    out_dir.mkdir(parents=True, exist_ok=True)
    red = (0.85, 0.1, 0.1)
    for page_no, spec in layout["visit_pages"].items():
        page = doc[int(page_no) - 1]
        for row_id, (y0, y1) in spec["rows"].items():
            for day, (x0, x1) in spec["day_columns"].items():
                r = pymupdf.Rect(x0, PAGE_H - y1, x1, PAGE_H - y0)
                page.draw_rect(r, color=red, width=0.4)
                page.insert_text((x0 + 1.5, PAGE_H - y1 + 7), f"{row_id}", fontsize=5, color=red)
    for name, rect in layout["sign_block"]["boxes"].items():
        x0, y0, x1, y1 = rect
        doc[6].draw_rect(pymupdf.Rect(x0, PAGE_H - y1, x1, PAGE_H - y0), color=red, width=0.6)
        doc[6].insert_text((x0 + 1.5, PAGE_H - y1 + 7), name, fontsize=5, color=red)
    for name, box in layout["card"]["boxes"].items():
        x0, y0, x1, y1 = box["rect"]
        doc[0].draw_rect(pymupdf.Rect(x0, PAGE_H - y1, x1, PAGE_H - y0), color=red, width=0.6)
        doc[0].insert_text((x0 + 1.5, PAGE_H - y1 + 7), name, fontsize=5, color=red)
        for rects in box.get("options", {}).values():
            for ox0, oy0, ox1, oy1 in rects:
                doc[0].draw_oval(pymupdf.Rect(ox0, PAGE_H - oy1, ox1, PAGE_H - oy0), color=(0, 0, 0.8), width=0.6)
    for page_no in (1, 4, 5, 6, 7):
        doc[page_no - 1].get_pixmap(dpi=90).save(out_dir / f"layout_check_p{page_no}.png")
    print(f"check images in {out_dir}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", metavar="OUT_DIR", help="render overlay PNGs into this folder")
    args = ap.parse_args()

    doc = pymupdf.open(PDF)
    layout = build_layout(doc)

    template = json.loads(TEMPLATE.read_text(encoding="utf-8"))
    template["pdf_layout"] = layout
    TEMPLATE.write_text(json.dumps(template, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"pdf_layout written to {TEMPLATE.name}")

    if args.check:
        render_check(doc, layout, Path(args.check))


if __name__ == "__main__":
    main()
