import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { parseText, summarizeMonth, renderMonthReportHtml, yearSlots, monthSlots } from "../lib/core.js";

// 실제 회차 데이터(seed/data.json)는 개인정보라 공개 저장소에 없어요. 없으면 그 데이터로 하는 검증은 건너뜀.
const DATA = new URL("../../seed/data.json", import.meta.url);
const HAS = existsSync(DATA);
const data = JSON.parse(readFileSync(HAS ? DATA : new URL("../../seed/data.example.json", import.meta.url), "utf8"));
const presidium = { id: "jabi", ...data.presidia.jabi };
const reports = Object.entries(data.reports).map(([id, r]) => ({ id, ...r }));

test("활동 텍스트 파싱: 별칭·불확실 표시", () => {
  const p = parseText("미사 2, 묵주 25, 주모 8?, 성체조배 1, 평미 5, 외인환자 1");
  assert.deepEqual(p.map((x) => [x.name, x.count, x.unc]), [["미사", 2, false], ["묵주", 25, false], ["주모", 8, true], ["성체", 1, false], ["평일미사", 5, false], ["외인 환자 돌봄", 1, false]]);
});

test("2026 일정: 1/8=1097, 9/3=1131, 10월=1135~1139, 11/26=1143", () => {
  const s = yearSlots(presidium.schedule, 2026);
  assert.equal(s.find((x) => x.date === "2026-01-08").no, 1097);
  assert.equal(s.find((x) => x.date === "2026-09-03").no, 1131);
  assert.deepEqual(monthSlots(presidium, "2026-10").map((x) => x.no), [1135, 1136, 1137, 1138, 1139]);
  assert.equal(s.find((x) => x.date === "2026-11-26").no, 1143);
});

test("10월 합산: 이월 18,000 + 수입 74,000 − 지출 65,000 = 27,000, 완료", { skip: !HAS && "seed/data.json 없음" }, () => {
  const sm = summarizeMonth({ presidium, reports, month: "2026-10", today: "2026-11-01" });
  assert.equal(sm.complete, true); assert.equal(sm.readyToClose, true);
  assert.deepEqual([sm.acct.carry, sm.acct.income, sm.acct.expense, sm.acct.balance], [18000, 74000, 65000, 27000]);
  assert.equal(sm.warnings.length, 0);
  assert.ok(sm.totals["미사"] > 0);
  const html = renderMonthReportHtml(sm, presidium, {});
  assert.match(html, /2026년 10월말 현재/); assert.match(html, /제 1135차 ~ 제 1139차/); assert.match(html, /27,000/);
});

test("임시저장 회차는 합산에서 빠지고 완료가 아님", { skip: !HAS && "seed/data.json 없음" }, () => {
  const rs = reports.map((r) => (r.no === 1139 ? { ...r, status: "draft" } : r));
  const sm = summarizeMonth({ presidium, reports: rs, month: "2026-10", today: "2026-11-01" });
  assert.equal(sm.complete, false); assert.deepEqual(sm.missingNos, [1139]); assert.equal(sm.acct.balance, 12000);
});

test("마지막 회합 전에는 자동 마감 안 함", { skip: !HAS && "seed/data.json 없음" }, () => {
  const sm = summarizeMonth({ presidium, reports, month: "2026-10", today: "2026-10-28" });
  assert.equal(sm.complete, true); assert.equal(sm.readyToClose, false);
});

test("11월 합산: 27,000 + 50,000 − 56,000 = 21,000, 출석 간부 11/16·단원 6/10, 주요 합계가 11월 보고서와 같음", { skip: !HAS && "seed/data.json 없음" }, () => {
  const sm = summarizeMonth({ presidium, reports, month: "2026-11", today: "2026-11-27" });
  assert.equal(sm.complete, true);
  assert.deepEqual([sm.acct.carry, sm.acct.income, sm.acct.expense, sm.acct.balance], [27000, 50000, 56000, 21000]);
  assert.deepEqual(sm.acct.expenseByLabel, { "꽃값": 20000, "의연금": 36000 });
  assert.deepEqual(sm.attendance, { officer: { present: 11, total: 16 }, member: { present: 6, total: 10 } });
  const t = sm.totals;
  assert.deepEqual([t["미사"], t["사제"], t["주모"], t["묵주"], t["화살"], t["연도"], t["장례미사"], t["선행"]], [45, 96, 214, 585, 247, 8, 2, 31]);
});
