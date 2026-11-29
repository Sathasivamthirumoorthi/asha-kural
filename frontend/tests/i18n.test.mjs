// English-only mode: Tamil parts of UI strings are dropped, English kept, nothing English is lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { englishOnly } from "../src/i18n.js";

test("keeps the English side of a mixed label", () => {
  assert.equal(englishOnly("இன்று · Due today"), "Due today");
  assert.equal(englishOnly("Fill form · நிரப்பு"), "Fill form");
  assert.equal(englishOnly("நாள் 7 · Day 7 visit · baby is on day 7 · Pudur"), "Day 7 visit · baby is on day 7 · Pudur");
});

test("drops Tamil words inside an English sentence", () => {
  assert.equal(englishOnly("Tap the 🎤 on your keyboard. விசைப்பலகையில் பேசுங்கள்."), "Tap the 🎤 on your keyboard.");
});

test("keeps the icon of a dropped Tamil part", () => {
  assert.equal(englishOnly("🎤 இந்த பகுதியைப் பேசுங்கள் · Speak this section"), "🎤 Speak this section");
  assert.equal(englishOnly("⌨️🎤 இணையம் இல்லை · Offline voice"), "⌨️🎤 Offline voice");
});

test("translates one-word answers", () => {
  assert.equal(englishOnly("ஆம்"), "Yes");
  assert.equal(englishOnly(" இல்லை "), " No ");
  assert.equal(englishOnly("தெரியாது"), "Don't know");
});

test("all-Tamil text: hidden only when English sits next to it", () => {
  assert.equal(englishOnly("குழந்தை எடை", true), "");
  assert.equal(englishOnly("குழந்தை எடை", false), null);
});

test("leaves English and numbers alone", () => {
  assert.equal(englishOnly("Visits due today"), null);
  assert.equal(englishOnly("2.5 kg"), null);
});
