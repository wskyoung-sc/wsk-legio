// 레지오 주회 공통 로직 — 웹(public/core.js)과 Cloud Functions(functions/lib/core.js)가 같은 파일을 쓴다.
// 이 파일만 고치고 `npm run sync`(루트)로 두 곳에 복사한다.

export const DEFAULT_ITEMS = [
  "미사", "묵주", "주모", "사제", "수도", "주교", "복음", "화살", "청년", "십자가", "성체",
  "가정성화", "협조단원 돌봄", "차량봉사", "주차봉사", "본당협조", "성지순례", "선행", "연도",
  "남성소공", "전례봉사", "외인상가 방문", "외인 환자 돌봄", "외인 병문안", "평일미사", "장례미사", "희생",
];

export const ALIAS = {
  "성체조배": "성체", "협조단원돌봄": "협조단원 돌봄", "협조단원": "협조단원 돌봄",
  "차량": "차량봉사", "주차": "주차봉사", "전례": "전례봉사", "외인상가": "외인상가 방문",
  "외인상가방문": "외인상가 방문", "병문안": "외인 병문안", "외인병문안": "외인 병문안",
  "외인환자": "외인 환자 돌봄", "외인환자돌봄": "외인 환자 돌봄", "외인환자방문": "외인 환자 돌봄",
  "주모송": "주모", "묵주기도": "묵주", "미사영성체": "미사", "화살기도": "화살", "복음묵상": "복음",
  "평미": "평일미사", "가족성화": "가정성화",
};

export const OFFICER_ROLES = ["단장", "부단장", "서기", "회계"];
export const EXP_LABELS = ["꽃값", "의연금", "인쇄비", "초값", "위령미사", "기타"];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const won = (n) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("ko-KR"));
export const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return isNaN(n) ? 0 : n; };
export const memberKey = (m) => `${m.name} ${m.baptismal || ""}`.trim();
export function monthLabel(m) { if (!m) return "월 미지정"; const [y, mm] = m.split("-"); return `${y}년 ${+mm}월`; }
export function isoDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

/* ---------- 활동 텍스트: "미사 2, 묵주 25, 주모 8?" ---------- */
export function canon(name, items = DEFAULT_ITEMS) {
  const raw = String(name || "").replace(/\?/g, "").trim();
  const k = raw.replace(/\s+/g, "");
  if (ALIAS[k]) return ALIAS[k];
  return items.find((i) => i.replace(/\s+/g, "") === k) || raw;
}
export function parseText(t, items = DEFAULT_ITEMS) {
  return String(t || "").split(/[,，、\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)\s*(\d+)\s*(\?)?\s*(회)?\s*(\?)?$/);
    if (!m) return { name: canon(s, items), count: null, unc: true, raw: s };
    return { name: canon(m[1], items), count: +m[2], unc: !!(m[3] || m[5]) || /\?/.test(m[1]), raw: s };
  });
}
export function fmtActivities(list) { return list.map((a) => `${a.name} ${a.count ?? "?"}${a.unc && a.count != null ? "?" : ""}`).join(", "); }
export function addTotals(tot, list) { for (const a of list) { if (a.count == null) continue; tot[a.name] = (tot[a.name] || 0) + a.count; } return tot; }
export function orderTotals(tot, items = DEFAULT_ITEMS) {
  const o = items.filter((i) => tot[i]).map((i) => [i, tot[i]]);
  for (const k in tot) if (!items.includes(k) && tot[k]) o.push([k, tot[k]]);
  return o;
}
export function totalsText(tot, items = DEFAULT_ITEMS) { return orderTotals(tot, items).map(([k, v]) => `${k} ${v}`).join(", ") || "–"; }

/* ---------- 회계 ---------- */
export function acctOf(r) {
  const a = r?.acct || {};
  const exp = (a.expenses || []).reduce((s, e) => s + num(e.amount), 0);
  const inc = num(a.carry) + num(a.offering);
  return { carry: num(a.carry), offering: num(a.offering), income: inc, expense: exp, balance: inc - exp,
    written: a.balance === "" || a.balance == null ? null : num(a.balance) };
}

/* ---------- 회합 일정 (요일 + 첫 회차 + 휴회) ---------- */
export function yearSlots(schedule, y) {
  const sc = schedule?.[y];
  if (!sc || sc.weekday == null || !sc.firstNo) return null;
  const d = new Date(y, 0, 1);
  while (d.getDay() !== +sc.weekday) d.setDate(d.getDate() + 1);
  let no = +sc.firstNo; const out = []; const skips = sc.skips || [];
  while (d.getFullYear() === y) {
    const ds = isoDate(d); const skip = skips.includes(ds);
    out.push({ date: ds, month: ds.slice(0, 7), no: skip ? null : no++, skip });
    d.setDate(d.getDate() + 7);
  }
  return out;
}
export function monthSlots(presidium, month) {
  const s = yearSlots(presidium?.schedule, +month.slice(0, 4));
  return s ? s.filter((x) => x.month === month && !x.skip) : null;
}
export function lastDayOfMonth(month) { const [y, m] = month.split("-").map(Number); return isoDate(new Date(y, m, 0)); }
export function prevMonth(month) { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 2, 1); return isoDate(d).slice(0, 7); }

/* ---------- 확인 필요 표시 ---------- */
export function reportIssues(r, prev, items = DEFAULT_ITEMS) {
  const out = []; const a = acctOf(r);
  if (a.written != null && a.written !== a.balance) out.push({ lv: "bad", t: `검산 불일치: 계산 ${won(a.balance)} / 적힌 잔액 ${won(a.written)}` });
  if (prev && acctOf(prev).balance !== a.carry) out.push({ lv: "warn", t: `이월금 ${won(a.carry)} ≠ 제${prev.no}차 잔액 ${won(acctOf(prev).balance)}` });
  let unc = 0; const neu = new Set();
  for (const g of r.groups || []) {
    for (const x of parseText(g.text, items)) { if (x.unc) unc++; if (!items.includes(x.name)) neu.add(x.name); }
    if (!g.member || /\?/.test(g.member)) unc++;
  }
  if (unc) out.push({ lv: "warn", t: `확인 필요 ${unc}곳` });
  if (neu.size) out.push({ lv: "warn", t: `새 항목: ${[...neu].join(", ")}` });
  return out;
}

/* ---------- 월 합산 (확정된 회차만) ---------- */
/** 회차를 저장할 때 같이 남기는 그 시점의 간부·단원 명단 */
export function rosterOf(presidium) {
  const act = (presidium.members || []).filter((m) => m.active !== false);
  return { officers: act.filter((m) => OFFICER_ROLES.includes(m.role)).map(memberKey), members: act.filter((m) => !OFFICER_ROLES.includes(m.role)).map(memberKey) };
}

export function summarizeMonth({ presidium, reports, month, items = DEFAULT_ITEMS, today = isoDate(new Date()) }) {
  const all = reports.filter((r) => r.presidiumId === presidium.id).sort((a, b) => a.no - b.no);
  const inMonth = all.filter((r) => r.month === month);
  const confirmed = inMonth.filter((r) => r.status === "confirmed");
  const drafts = inMonth.filter((r) => r.status !== "confirmed");
  const slots = monthSlots(presidium, month);
  const expectedNos = slots ? slots.map((s) => s.no) : null;
  const confirmedNos = confirmed.map((r) => r.no);
  const missingNos = expectedNos ? expectedNos.filter((n) => !confirmedNos.includes(n)) : [];
  const lastMeeting = slots?.length ? slots[slots.length - 1].date : null;
  const complete = expectedNos ? expectedNos.length > 0 && missingNos.length === 0 : confirmed.length > 0 && drafts.length === 0;

  const members = presidium.members || [];
  const officerKeys = members.filter((m) => OFFICER_ROLES.includes(m.role)).map(memberKey);
  const memberKeys = members.filter((m) => m.active !== false && !OFFICER_ROLES.includes(m.role)).map(memberKey);
  const tot = {}; const mem = {}; const warns = [];
  const att = { officer: { present: 0, total: 0 }, member: { present: 0, total: 0 } };
  const expenseByLabel = {};
  for (const r of confirmed) {
    const prev = all.filter((x) => x.no < r.no).slice(-1)[0];
    reportIssues(r, prev, items).filter((i) => i.lv === "bad").forEach((i) => warns.push(`제${r.no}차: ${i.t}`));
    for (const g of r.groups || []) {
      const pl = parseText(g.text, items); addTotals(tot, pl);
      const k = g.member || "?"; mem[k] = mem[k] || { rounds: 0, totals: {} }; mem[k].rounds++; addTotals(mem[k].totals, pl);
    }
    const present = r.attendance?.present || (r.groups || []).map((g) => g.member).filter(Boolean);
    // 저장 당시 명단(roster)이 있으면 그것으로 셈 → 나중에 직책이 바뀌어도 지난 달 출석은 그대로
    const oK = r.roster?.officers || officerKeys, mK = r.roster?.members || memberKeys;
    att.officer.total += oK.length; att.member.total += mK.length;
    att.officer.present += present.filter((p) => oK.includes(p)).length;
    att.member.present += present.filter((p) => mK.includes(p)).length;
    for (const e of r.acct?.expenses || []) { const l = e.label || "기타"; expenseByLabel[l] = (expenseByLabel[l] || 0) + num(e.amount); }
  }
  const ac = confirmed.map(acctOf);
  const acct = confirmed.length ? {
    carry: ac[0].carry, income: ac.reduce((s, a) => s + a.offering, 0), expense: ac.reduce((s, a) => s + a.expense, 0),
    balance: ac[ac.length - 1].balance, expenseByLabel,
  } : null;
  if (acct && acct.carry + acct.income - acct.expense !== acct.balance) warns.push("회차 사이 이월금이 이어지지 않아요");
  const memberOrder = members.map(memberKey);
  const memberRows = Object.keys(mem).sort((a, b) => (memberOrder.indexOf(a) + 1 || 99) - (memberOrder.indexOf(b) + 1 || 99))
    .map((k) => ({ member: k, rounds: mem[k].rounds, totals: mem[k].totals }));
  return {
    presidiumId: presidium.id, month, expectedNos, confirmedNos, draftNos: drafts.map((r) => r.no), missingNos,
    lastMeeting, complete, readyToClose: complete && (!lastMeeting || lastMeeting <= today),
    totals: tot, members: memberRows, acct, attendance: att, warnings: warns,
    reports: confirmed.map((r) => ({ no: r.no, date: r.date || "", groups: r.groups || [], acct: acctOf(r), expenses: r.acct?.expenses || [], present: r.attendance?.present || null })),
  };
}

/* ---------- 월례보고서 HTML (메일 본문으로도 쓰므로 인라인 스타일) ---------- */
export function renderMonthReportHtml(sm, presidium, { curiaName = "모든 성인의 모후", items = DEFAULT_ITEMS, note = "", generatedAt = new Date() } = {}) {
  const T = "border-collapse:collapse;width:100%;font-size:13px;margin:6px 0 14px";
  const TH = "border:1px solid #9aa5c0;background:#eef2f9;padding:5px 6px;text-align:center;white-space:nowrap";
  const TD = "border:1px solid #9aa5c0;padding:5px 6px;vertical-align:top";
  const TDN = TD + ";text-align:right;white-space:nowrap";
  const H = "font-size:15px;margin:18px 0 6px;color:#17223b";
  const [y, m] = sm.month.split("-").map(Number);
  const nos = sm.confirmedNos; const range = nos.length ? `제 ${nos[0]}차 ~ 제 ${nos[nos.length - 1]}차` : "";
  const officers = (presidium.members || []).filter((x) => OFFICER_ROLES.includes(x.role))
    .sort((a, b) => OFFICER_ROLES.indexOf(a.role) - OFFICER_ROLES.indexOf(b.role));
  const head = officers.find((o) => o.role === "단장");
  const a = sm.acct || { carry: 0, income: 0, expense: 0, balance: 0, expenseByLabel: {} };
  const ok = a.carry + a.income - a.expense === a.balance;
  const itemRows = orderTotals(sm.totals, items);
  const activeCount = (presidium.members || []).filter((x) => x.active !== false).length;
  const wd = ["일", "월", "화", "수", "목", "금", "토"][presidium.schedule?.[y]?.weekday ?? 4];

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(presidium.name)} 월례보고서 ${y}년 ${m}월</title></head>
<body style="margin:0;background:#f5f7fb;font-family:'Noto Sans KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#17223b">
<div style="max-width:760px;margin:0 auto;background:#fff;padding:24px 20px">
<div style="text-align:center;font-size:13px;color:#5d6782">레지오 마리애</div>
<h1 style="text-align:center;font-size:21px;margin:4px 0">${esc(presidium.name)} 쁘레시디움 월례 보고서</h1>
<div style="text-align:center;font-size:14px;margin-bottom:12px">${y}년 ${m}월말 현재 &nbsp; ${range}</div>

<h2 style="${H}">1. 주회합 일시 · 장소</h2>
<p style="margin:0">매주 ${wd}요일 ${esc(presidium.meetingTime || "20시 00분")} &nbsp;/&nbsp; ${esc(presidium.place || "")}</p>

<h2 style="${H}">2. 출석</h2>
<p style="margin:0">간부 <b>${sm.attendance.officer.present} / ${sm.attendance.officer.total}</b> &nbsp;&nbsp; 단원 <b>${sm.attendance.member.present} / ${sm.attendance.member.total}</b> &nbsp; <span style="color:#5d6782;font-size:12px">(행동단원 ${activeCount}명, 주회 ${nos.length}회)</span></p>

<h2 style="${H}">3. 간부 명단${presidium.spiritualDirector ? ` <span style="font-weight:400;font-size:13px">(영성지도신부: ${esc(presidium.spiritualDirector)})</span>` : ""}</h2>
<table style="${T}"><tr><th style="${TH}">직책</th><th style="${TH}">성명</th><th style="${TH}">세례명</th><th style="${TH}">임명일</th></tr>
${officers.map((o) => `<tr><td style="${TD};text-align:center">${esc(o.role)}</td><td style="${TD}">${esc(o.name)}</td><td style="${TD}">${esc(o.baptismal)}</td><td style="${TD}">${esc(o.appointed || "")}</td></tr>`).join("") || `<tr><td style="${TD}" colspan="4">설정에서 직책을 지정하세요</td></tr>`}
</table>

<h2 style="${H}">4. 회계 보고 <span style="font-weight:400;font-size:13px">(월말 기준)</span></h2>
<table style="${T}"><tr><th style="${TH}">이월금</th><th style="${TH}">수입</th><th style="${TH}">지출</th><th style="${TH}">잔액</th></tr>
<tr><td style="${TDN}">${won(a.carry)}</td><td style="${TDN}">${won(a.income)}</td><td style="${TDN}">${won(a.expense)}</td><td style="${TDN}"><b>${won(a.balance)}</b></td></tr></table>
<p style="margin:0 0 4px">중요 지출 내역: ${Object.entries(a.expenseByLabel || {}).map(([k, v]) => `(${esc(k)}) ${won(v)}`).join(" &nbsp; ") || "없음"}</p>
<p style="margin:0;font-size:12px;color:${ok ? "#1d7a46" : "#b3261e"}">※ 검산: ${won(a.carry)} + ${won(a.income)} − ${won(a.expense)} = ${won(a.carry + a.income - a.expense)} ${ok ? "✓" : "(잔액과 다름, 확인 필요)"}</p>
<table style="${T}"><tr><th style="${TH}">회차</th><th style="${TH}">날짜</th><th style="${TH}">이월</th><th style="${TH}">헌금</th><th style="${TH}">지출</th><th style="${TH}">잔액</th></tr>
${sm.reports.map((r) => `<tr><td style="${TD};text-align:center">${r.no}</td><td style="${TD};white-space:nowrap">${esc(r.date)}</td><td style="${TDN}">${won(r.acct.carry)}</td><td style="${TDN}">${won(r.acct.offering)}</td><td style="${TD}">${r.expenses.map((e) => `${esc(e.label)} ${won(e.amount)}`).join(", ") || "–"}</td><td style="${TDN}">${won(r.acct.balance)}</td></tr>`).join("")}
</table>

<h2 style="${H}">5. 주요 활동 내역 (월 합계)</h2>
<table style="${T}"><tr><th style="${TH}">항목</th><th style="${TH}">횟수</th><th style="${TH}">항목</th><th style="${TH}">횟수</th></tr>
${Array.from({ length: Math.ceil(itemRows.length / 2) }, (_, i) => { const L = itemRows[i * 2], R = itemRows[i * 2 + 1];
    return `<tr><td style="${TD}">${esc(L[0])}</td><td style="${TDN}">${L[1]}</td><td style="${TD}">${R ? esc(R[0]) : ""}</td><td style="${TDN}">${R ? R[1] : ""}</td></tr>`; }).join("") || `<tr><td style="${TD}" colspan="4">확정된 활동이 없어요</td></tr>`}
</table>

<h2 style="${H}">6. 단원별 월 합계</h2>
<table style="${T}"><tr><th style="${TH}">단원</th><th style="${TH}">보고</th><th style="${TH}">활동 합계</th></tr>
${sm.members.map((x) => `<tr><td style="${TD};white-space:nowrap">${esc(x.member)}</td><td style="${TDN}">${x.rounds}회</td><td style="${TD}">${esc(totalsText(x.totals, items))}</td></tr>`).join("")}
</table>

<h2 style="${H}">7. 회차별 활동 보고</h2>
${sm.reports.map((r) => `<div style="font-weight:700;margin-top:8px">제${r.no}차 ${esc(r.date)}</div>
<table style="${T}"><tr><th style="${TH}">조</th><th style="${TH}">단원</th><th style="${TH}">활동</th></tr>
${r.groups.map((g) => `<tr><td style="${TD};text-align:center">${esc(g.group)}</td><td style="${TD};white-space:nowrap">${esc(g.member)}</td><td style="${TD}">${esc(fmtActivities(parseText(g.text, items)))}</td></tr>`).join("")}
</table>`).join("")}

<h2 style="${H}">8. 기타</h2>
<p style="margin:0;white-space:pre-wrap">${esc(note) || "–"}</p>
${sm.warnings.length ? `<p style="margin:10px 0 0;font-size:12px;color:#b3261e">확인 필요: ${sm.warnings.map(esc).join(" / ")}</p>` : ""}

<p style="margin:22px 0 0;text-align:right">(평의회) ${esc(curiaName)} 직속<br>${esc(presidium.name)} 쁘레시디움 단장 ${head ? `${esc(head.name)}(${esc(head.baptismal)})` : ""}</p>
<p style="margin:14px 0 0;font-size:11px;color:#9aa5c0;text-align:center">레지오 주회 관리 앱에서 ${esc(isoDate(generatedAt))}에 자동 생성</p>
</div></body></html>`;
}
