import { test } from "node:test";
import assert from "node:assert/strict";
import { addDaysYmd, zonedParts } from "../../src/lib/clock";

test("hora local de Bogotá (UTC-5)", () => {
  const z = zonedParts(new Date("2026-10-06T03:30:00Z"), "America/Bogota");
  assert.equal(z.ymd, "2026-10-05");
  assert.equal(z.hour, 22);
  assert.equal(z.weekday, 1); // lunes
});

test("sumar días cruza meses y años", () => {
  assert.equal(addDaysYmd("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysYmd("2026-03-01", -1), "2026-02-28");
});
