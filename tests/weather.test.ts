import { test } from "node:test";
import assert from "node:assert/strict";
import { weatherAdvice, weatherIcon, weatherKind } from "../src/lib/weather";

const day = (tMax: number, rainPct: number) => ({ date: "2026-11-12", tMin: tMax - 5, tMax, rainPct, rainMm: 0, code: 3 });

test("Thời tiết: mưa > 60% cảnh báo, lạnh < 22°C giảm ca", () => {
  assert.deepEqual([weatherAdvice(day(30, 40)).reduce, weatherAdvice(day(30, 40)).factor], [false, 1]);
  assert.equal(weatherAdvice(day(30, 60)).rain, false); // đúng 60% chưa cảnh báo
  assert.equal(weatherAdvice(day(30, 61)).factor, 0.8);
  assert.equal(weatherAdvice(day(21, 10)).cold, true);
  assert.equal(weatherAdvice(day(21, 80)).factor, 0.65);
  assert.match(weatherAdvice(day(21, 80)).text, /mưa 80%.*lạnh.*nên giảm ca/);
  // lạnh theo nhiệt độ TRUNG BÌNH ngày: 17–23° → TB 20° → lạnh; 20–25° → TB 22,5° → không lạnh (dù thấp nhất 20°)
  assert.equal(weatherAdvice({ date: "2026-12-01", tMin: 17, tMax: 23, rainPct: 0, rainMm: 0, code: 2 }).cold, true);
  assert.match(weatherAdvice({ date: "2026-12-01", tMin: 17, tMax: 23, rainPct: 0, rainMm: 0, code: 2 }).text, /TB 20°/);
  assert.equal(weatherAdvice({ date: "2026-12-01", tMin: 20, tMax: 25, rainPct: 0, rainMm: 0, code: 2 }).cold, false);
  assert.equal(weatherIcon(63), "🌧️");
  assert.equal(weatherIcon(0), "☀️");
});

test("Thời tiết: ngày đã qua mưa theo lượng mưa thực", () => {
  const w = { date: "2026-10-01", tMin: 24, tMax: 30, rainPct: 30, rainMm: 12, code: 63 };
  assert.equal(weatherKind(w, true), "rain");
  assert.equal(weatherKind(w), "normal");
});
