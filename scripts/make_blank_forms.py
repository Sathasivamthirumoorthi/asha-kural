"""Build frontend/assets/HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf from the 2014 guidelines.

The annexure pages in the guidelines are portrait pages (612 x 792 pt) with the
form drawn sideways. This script bakes a 90-degree clockwise turn into the page
content, so each output page is a true landscape page (792 x 612 pt) with no
/Rotate flag. That keeps pdf-lib / pdf.js coordinates simple: (0, 0) is the
bottom-left of the upright form.

Output page map:
  1    = Annexure 1a (Mother-Newborn Home Visit Card)   <- guidelines PDF page 26 (book p.16)
  2-3  = Annexure 1b (first examination, Day 1)        <- PDF pages 27-28 (book p.17-18)
  4-7  = Annexure 1c (HBNC Home Visit Form)            <- PDF pages 29-32 (book p.19-22)

Usage:
  pip install pypdf
  python scripts/make_blank_forms.py
"""
from pathlib import Path

from pypdf import PageObject, PdfReader, PdfWriter, Transformation

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "docs" / "source" / "Revised_Home_Based_New_Born_Care_Operational_Guidelines_2014.pdf"
OUT = ROOT / "frontend" / "assets" / "HBNC_Blank_Forms_Annexure_1a_1b_1c.pdf"
PDF_PAGES = range(26, 33)  # 1-based, inclusive of 32


def main() -> None:
    reader = PdfReader(SRC)
    writer = PdfWriter()
    for n in PDF_PAGES:
        src = reader.pages[n - 1]
        w = float(src.mediabox.width)
        h = float(src.mediabox.height)
        page = PageObject.create_blank_page(width=h, height=w)
        # Clockwise 90 deg: (x, y) -> (y, w - x)
        page.merge_transformed_page(src, Transformation((0, -1, 1, 0, 0, w)))
        writer.add_page(page).compress_content_streams()
    writer.compress_identical_objects()
    writer.add_metadata({"/Title": "HBNC Annexure 1a, 1b, 1c (MoHFW 2014), upright"})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("wb") as f:
        writer.write(f)
    print(f"wrote {OUT} ({len(writer.pages)} pages)")


if __name__ == "__main__":
    main()
