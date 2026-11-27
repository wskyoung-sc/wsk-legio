// 레지오 주회 관리 — 웹 앱 (Firebase Hosting)
import * as F from "./vendor/firebase.js";
import {
  DEFAULT_ITEMS, EXP_LABELS, OFFICER_ROLES, esc, won, num, memberKey, monthLabel, isoDate,
  canon, parseText, addTotals, rosterOf, totalsText, acctOf, yearSlots, reportIssues, summarizeMonth, renderMonthReportHtml,
} from "./core.js";

/* ---------- Firebase 초기화 (Hosting 이 /__/firebase/init.json 으로 설정을 줌) ---------- */
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
async function firebaseConfig() {
  try { const r = await fetch("/__/firebase/init.json"); if (r.ok) return await r.json(); } catch (e) {}
  if (LOCAL) return { apiKey: "demo-key", projectId: "demo-legio", authDomain: "localhost", storageBucket: "demo-legio.appspot.com" };
  throw new Error("Firebase 설정을 찾지 못했어요. Firebase Hosting 으로 배포했는지 확인하세요.");
}
const cfg0 = await firebaseConfig();
const fapp = F.initializeApp(cfg0);
const auth = F.getAuth(fapp), fs = F.getFirestore(fapp), st = F.getStorage(fapp), fn = F.getFunctions(fapp, "asia-northeast3");
if (LOCAL && location.port === "5000") {
  F.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  F.connectFirestoreEmulator(fs, "127.0.0.1", 8080);
  F.connectStorageEmulator(st, "127.0.0.1", 9199);
  F.connectFunctionsEmulator(fn, "127.0.0.1", 5001);
}
/* ---------- 앱(Flutter) 안에서 열렸을 때: 로그인·푸시는 앱이 맡음 ---------- */
// 앱은 User-Agent 끝에 "LegioApp/버전" 을 붙이고, flutter_inappwebview 의 callHandler 로 통신해요.
const NATIVE = /LegioApp\//.test(navigator.userAgent);
const nativeReady = new Promise((res) => {
  if (!NATIVE) return res(false);
  if (window.flutter_inappwebview?.callHandler) return res(true);
  window.addEventListener("flutterInAppWebViewPlatformReady", () => res(true), { once: true });
  setTimeout(() => res(!!window.flutter_inappwebview?.callHandler), 4000);
});
async function native(name, ...args) { if (!(await nativeReady)) throw new Error("앱 연결을 찾지 못했어요."); return window.flutter_inappwebview.callHandler(name, ...args); }
async function nativeLogin() {
  const r = await native("googleLogin");
  if (!r || r.error) { if (r?.error !== "cancelled") toast(r?.error || "로그인하지 못했어요."); return; }
  await F.signInWithCredential(auth, F.GoogleAuthProvider.credential(r.idToken, r.accessToken || null));
}
// 푸시 토큰 등록: pushTokens/{토큰} = { email, platform } (Functions 가 이 목록으로 알림을 보냄)
async function registerPush() {
  if (!NATIVE || !S.user) return;
  try {
    const r = await native("pushToken"); if (!r?.token) return;
    await F.setDoc(F.doc(fs, "pushTokens", r.token), { email: S.user.email.toLowerCase(), platform: r.platform || "", updatedAt: F.serverTimestamp() });
  } catch (e) { console.warn("push", e); }
}

const call = (name, data) => F.httpsCallable(fn, name, { timeout: 540000 })(data).then((r) => r.data);

/* ---------- 상태 ---------- */
const S = { user: null, acl: null, cfg: null, presidia: [], reports: [], closings: [], pid: null, chosen: false, editing: null, unsub: [] };
const $ = (s) => document.querySelector(s);
const items = () => (S.cfg?.items?.length ? S.cfg.items : DEFAULT_ITEMS);
const curia = () => S.cfg?.curiaName || "모든 성인의 모후";
const pres = () => S.presidia.find((p) => p.id === S.pid);
const canEdit = () => S.acl && ["admin", "editor"].includes(S.acl.role);
const isAdmin = () => S.acl?.role === "admin";
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
function toast(m) { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 3000); }
const errMsg = (e) => (e?.code === "permission-denied" || e?.code === "functions/permission-denied" ? "권한이 없어요." : String(e?.message || e).replace(/\s*\[\d+\]$/, ""));
const todayISO = () => isoDate(new Date());
const thisMonth = () => todayISO().slice(0, 7);
const presReports = (pid, month) => S.reports.filter((r) => r.presidiumId === pid && (!month || r.month === month)).sort((a, b) => a.no - b.no);
const prevOf = (r) => S.reports.filter((x) => x.presidiumId === r.presidiumId && x.no < r.no).sort((a, b) => b.no - a.no)[0];
const closingOf = (pid, month) => S.closings.find((c) => c.presidiumId === pid && c.month === month);
const pWithId = () => ({ ...pres(), id: S.pid });

/* ---------- 로그인·데이터 구독 ---------- */
F.onAuthStateChanged(auth, async (u) => {
  S.unsub.forEach((f) => f()); S.unsub = []; S.user = u; S.acl = null;
  if (!u) return render();
  try { const a = await F.getDoc(F.doc(fs, "allowlist", u.email.toLowerCase())); S.acl = a.exists() ? a.data() : null; }
  catch (e) { S.acl = null; }
  if (!S.acl) return render();
  registerPush();
  S.unsub.push(F.onSnapshot(F.doc(fs, "config", "app"), (d) => { S.cfg = d.data() || {}; render(); }));
  S.unsub.push(F.onSnapshot(F.collection(fs, "presidia"), (q) => {
    S.presidia = q.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => isAdmin() || !(S.acl.presidia || []).length || S.acl.presidia.includes(p.id))
      .sort((a, b) => (a.order || 99) - (b.order || 99));
    const saved = ls.get("pid");
    if (!S.pid && saved && S.presidia.some((p) => p.id === saved)) { S.pid = saved; S.chosen = true; }
    if (!S.pid && S.presidia.length === 1) { S.pid = S.presidia[0].id; S.chosen = true; }
    subscribeReports(); render();
  }));
  S.unsub.push(F.onSnapshot(F.collection(fs, "closings"), (q) => { S.closings = q.docs.map((d) => ({ id: d.id, ...d.data() })); render(); }));
  render();
});
let repUnsub = null, repPid = null;
function subscribeReports() {
  if (repPid === S.pid) return; repUnsub?.(); repPid = S.pid; S.reports = [];
  if (!S.pid) return;
  repUnsub = F.onSnapshot(F.query(F.collection(fs, "reports"), F.where("presidiumId", "==", S.pid)), (q) => {
    S.reports = q.docs.map((d) => ({ id: d.id, ...d.data() })); render();
  }, (e) => toast(errMsg(e)));
}

/* ---------- 라우팅 ---------- */
const VIEWS = ["reports", "month", "curia", "setup"];
const view = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : "reports"; };
function render() {
  const app = $("#app"); const on = !!(S.user && S.acl);
  $("#tabs").hidden = !on; $("#bnav").hidden = !on; document.body.classList.toggle("authed", on); document.body.classList.toggle("editing", !!S.editing); $("#userbox").hidden = !S.user; $("#pick").hidden = !on || !S.chosen;
  $("#userEmail").textContent = S.user?.email || ""; $("#curiaLabel").textContent = on ? `${curia()} 꾸리아` : "";
  $("#pName").textContent = pres()?.name || "";
  document.querySelectorAll("#tabs a, #bnav a").forEach((a) => (a.dataset.v === view() ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  if (!S.user) return renderLogin(app);
  if (!S.acl) { app.innerHTML = `<div class="card login stack"><h2>등록되지 않은 계정이에요</h2><p class="muted" style="margin:0">${esc(S.user.email)} 계정은 아직 사용 권한이 없어요. 관리자에게 이 이메일을 등록해 달라고 하세요.</p></div>`; return; }
  if (S.editing) return; // 편집 중에는 다시 그리지 않음
  if (S.formLock && view() === "setup") return; // 설정 입력 중에는 다시 그리지 않음
  if (!S.presidia.length && view() !== "setup") { app.innerHTML = `<div class="card empty"><h2>쁘레시디움이 아직 없어요</h2><p>설정에서 쁘레시디움을 추가하세요.</p><a class="btn" href="#setup">설정</a></div>`; return; }
  if (!S.chosen && ["reports", "month"].includes(view())) return renderPick(app);
  ({ reports: renderReports, month: renderMonth, curia: renderCuria, setup: renderSetup })[view()](app);
}
window.addEventListener("hashchange", () => { S.editing = null; S.formLock = false; render(); });
$("#pSwitch").onclick = () => { S.editing = null; S.chosen = false; location.hash = "reports"; render(); };
$("#logout").onclick = async () => {
  if (NATIVE) {
    try { const r = await native("pushToken"); if (r?.token) await F.deleteDoc(F.doc(fs, "pushTokens", r.token)); } catch (e) {}
    try { await native("googleLogout"); } catch (e) {}
  }
  F.signOut(auth);
};

function renderLogin(app) {
  app.innerHTML = `<div class="card login stack"><div class="stack" style="gap:6px"><h1>레지오 주회 관리</h1>
   <p class="muted" style="margin:0">주회 보고서 사진을 올리면 활동·회계를 정리하고, 확정한 회차가 월에 합산되어 월말에 보고서 메일이 나가요.</p></div>
   <div><button id="gLogin" class="glogin"><svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Google 계정으로 로그인</button></div><p class="small muted">등록된 이메일만 사용할 수 있어요.</p>
   ${LOCAL ? `<div class="row" style="justify-content:center"><input id="devEmail" placeholder="에뮬레이터 테스트 이메일" value="admin@example.com"><button id="devLogin">테스트 로그인</button></div>` : ""}</div>`;
  // 로컬 에뮬레이터 전용: 가짜 Google 토큰으로 로그인 (배포 환경에서는 보이지 않음)
  $("#devLogin")?.addEventListener("click", () => { const e = $("#devEmail").value.trim();
    F.signInWithCredential(auth, F.GoogleAuthProvider.credential(JSON.stringify({ sub: e, email: e, email_verified: true }))).catch((err) => toast(errMsg(err))); });
  $("#gLogin").onclick = async () => {
    if (NATIVE) { try { await nativeLogin(); } catch (e) { toast(errMsg(e)); } return; }
    const p = new F.GoogleAuthProvider();
    try { await F.signInWithPopup(auth, p); } catch (e) { if (e.code === "auth/popup-blocked") F.signInWithRedirect(auth, p); else toast(errMsg(e)); }
  };
}

function renderPick(app) {
  app.innerHTML = `<div class="stack" style="max-width:520px;margin:24px auto 0"><h1>쁘레시디움을 고르세요</h1>
    <div class="stack" style="gap:8px">${S.presidia.map((p) => `<button class="card" data-pick="${esc(p.id)}" style="text-align:left;display:flex;justify-content:space-between;align-items:center">
      <span><b style="font-size:17px">${esc(p.name)}</b><br><span class="small muted">단원 ${(p.members || []).filter((m) => m.active !== false).length}명</span></span><span class="chip">선택</span></button>`).join("")}</div></div>`;
  app.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { S.pid = b.dataset.pick; S.chosen = true; ls.set("pid", S.pid); subscribeReports(); render(); }));
}

/* ---------- 활동 표시 ---------- */
function itemsHTML(list) {
  return list.map((a) => {
    const nm = items().includes(a.name) ? esc(a.name) : `<span class="newitem" title="항목 목록에 없는 이름">${esc(a.name)}</span>`;
    const c = a.count == null ? '<span class="unc">?</span>' : a.unc ? `<span class="unc">${a.count}?</span>` : a.count;
    return `${nm} ${c}`;
  }).join(", ");
}
function statusChip(r) {
  if (!r) return "";
  if (r.status === "confirmed") return reportIssues(r, prevOf(r), items()).some((i) => i.lv === "bad") ? '<span class="chip warn">확정·검산확인</span>' : '<span class="chip good">확정</span>';
  return '<span class="chip warn">임시저장</span>';
}

/* ---------- 주회 보고: 연간 회차 표 ---------- */
const WD = ["일", "월", "화", "수", "목", "금", "토"];
let yearSel = null, detailMonth = null;
async function saveSchedule(y, patch) {
  const p = pres(); const sch = JSON.parse(JSON.stringify(p.schedule || {})); sch[y] = { ...(sch[y] || {}), ...patch };
  try { await F.updateDoc(F.doc(fs, "presidia", p.id), { schedule: sch }); return true; } catch (e) { toast(errMsg(e)); return false; }
}
function renderReports(app) {
  const p = pres(); const y = yearSel || new Date().getFullYear(); yearSel = y;
  const slots = yearSlots(p?.schedule, y); const today = todayISO(); const ro = !canEdit();
  const byNo = {}; presReports(S.pid).forEach((r) => (byNo[r.no] = r));
  const years = [...new Set([new Date().getFullYear(), y, y - 1, y + 1, ...Object.keys(p?.schedule || {}).map(Number)])].sort();
  let body;
  if (!slots) {
    body = `<div class="card stack" style="gap:10px"><h2>${y}년 회합 일정 정하기</h2>
     <p class="muted" style="margin:0">회합 요일과 ${y}년 첫 회차 번호를 넣으면 1년 치 회차가 만들어져요. 회합이 없던 주는 휴회로 표시하면 뒤 회차 번호가 맞춰져요.</p>
     <div class="row" style="gap:12px"><label class="f">회합 요일<select id="scWd">${WD.map((w, i) => `<option value="${i}" ${i === 4 ? "selected" : ""}>${w}요일</option>`).join("")}</select></label>
     <label class="f">${y}년 첫 회차<input id="scNo" type="number" inputmode="numeric" style="width:110px" placeholder="예: 1097"></label>
     <button class="primary" id="scSave" ${ro ? "disabled" : ""} style="align-self:end">일정 만들기</button></div></div>`;
  } else {
    const real = slots.filter((s) => !s.skip); const past = real.filter((s) => s.date <= today);
    const conf = real.filter((s) => byNo[s.no]?.status === "confirmed").length;
    const draft = real.filter((s) => byNo[s.no] && byNo[s.no].status !== "confirmed").length;
    const miss = past.filter((s) => !byNo[s.no]).length; const sc = p.schedule[y];
    const months = [...Array(12)].map((_, i) => `${y}-${String(i + 1).padStart(2, "0")}`);
    body = `<div class="row" style="gap:6px"><span class="chip good">확정 ${conf}</span><span class="chip warn">임시저장 ${draft}</span><span class="chip bad">미입력 ${miss}</span><span class="chip plain">예정 ${real.length - past.length}</span>
      <span class="small muted">${WD[sc.weekday]}요일 · 제${sc.firstNo}차부터 ${ro ? "" : '· <button class="ghost tiny" id="scEdit">일정 바꾸기</button>'}</span></div><div id="scBox"></div>
     <div class="year">${months.map((m) => { const ms = slots.filter((s) => s.month === m); const c = closingOf(S.pid, m);
       return `<section class="card month"><div class="row between"><button class="ghost mhead" data-month="${m}">${+m.slice(5)}월</button>${c ? '<span class="chip good">마감·발송</span>' : ""}</div>
       ${ms.map((s) => { const r = s.no != null && byNo[s.no]; const dd = `${+s.date.slice(5, 7)}/${+s.date.slice(8)}`;
         if (s.skip) return `<div class="slot skip"><span class="sd">${dd}</span><span>휴회</span>${ro || c ? "" : `<button class="ghost tiny" data-unskip="${s.date}">취소</button>`}</div>`;
         const stc = r ? statusChip(r) : s.date <= today ? '<span class="chip bad">미입력</span>' : '<span class="chip plain">예정</span>';
         return `<div class="slot"><button class="slotbtn" data-slot="${s.no}" data-date="${s.date}"><span class="sd">${dd}</span><span class="sn">제${s.no}차</span>${stc}</button>${!r && !ro && !c ? `<button class="ghost tiny" data-skip="${s.date}">휴회</button>` : ""}</div>`; }).join("")}
       </section>`; }).join("")}</div>`;
  }
  const dm = detailMonth; const dl = dm ? presReports(S.pid, dm) : [];
  // 이번 회차: 마지막 확정 회차 뒤로 지난 회합 중 확정 안 된 것, 없으면 다음 회합
  const cur = slots && (() => { const real = slots.filter((s) => !s.skip);
    const lastConf = Math.max(0, ...real.filter((s) => byNo[s.no]?.status === "confirmed").map((s) => s.no));
    return real.filter((s) => s.date <= today && s.no > lastConf && byNo[s.no]?.status !== "confirmed").slice(-1)[0] || real.find((s) => s.date > today) || real.slice(-1)[0]; })();
  const curR = cur && byNo[cur.no];
  const hero = cur ? `<section class="hero"><span class="hero-mark" aria-hidden="true">LEGIO MARIAE</span>
     <div class="hero-top"><span class="hero-label">${cur.date <= today ? "이번 회차" : "다음 회차"}</span>${curR ? statusChip(curR) : cur.date <= today ? '<span class="chip bad">미입력</span>' : '<span class="chip plain">예정</span>'}</div>
     <div class="hero-no">제${cur.no}차</div>
     <div class="hero-date">${+cur.date.slice(5, 7)}월 ${+cur.date.slice(8)}일 ${WD[new Date(cur.date).getDay()]}요일${p.place ? ` · ${esc(p.place)}` : ""}</div>
     <div class="hero-actions">${ro ? "" : `<button class="primary cam" data-cam="${cur.no}" data-date="${cur.date}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/></svg>보고서 사진 찍기</button>`}
       <button data-slot="${cur.no}" data-date="${cur.date}">${curR ? "열기" : "직접 입력"}</button></div></section>` : "";
  const wide = matchMedia("(min-width:769px)").matches;
  app.innerHTML = `<div class="stack">
   ${hero}
   <div class="row between"><h1>${esc(p?.name || "")} ${y}년 주회</h1><select id="ySel" aria-label="연도">${years.map((v) => `<option value="${v}" ${v === y ? "selected" : ""}>${v}년</option>`).join("")}</select></div>
   <p class="small muted" style="margin:0">회차를 눌러 사진을 올리고 정리한 뒤 <b>확정</b>하세요. 확정한 회차만 월 합산에 들어가요. 월 이름을 누르면 그 달 회차별 표가 아래에 나와요.</p>
   ${slots ? `<details class="yearbox" ${wide || S.yearOpen ? "open" : ""}><summary>1년 회차 일정</summary>${body}</details>` : body}
   ${dm ? `<section class="stack" id="detail"><h2>${monthLabel(dm)} 회차별 표</h2>
     ${dl.length ? dl.map((r) => { const a = acctOf(r); const iss = reportIssues(r, prevOf(r), items());
       return `<article class="card stack" style="gap:10px"><div class="row"><b style="font-size:18px">제${r.no}차</b><span class="small muted">${esc(r.date || "")}</span>${statusChip(r)}
       <span class="small muted">이월 ${won(a.carry)} + 헌금 ${won(a.offering)} − 지출 ${won(a.expense)} = 잔액 <b>${won(a.balance)}</b></span>
       ${iss.map((i) => `<span class="chip ${i.lv}">${esc(i.t)}</span>`).join("")}<button class="ghost" style="margin-left:auto" data-edit="${esc(r.id)}">열기</button></div>
       ${groupTable(r)}</article>`; }).join("") : `<div class="card empty">입력된 회차가 없어요.</div>`}</section>` : ""}
  </div>`;
  $("details.yearbox")?.addEventListener("toggle", (e) => (S.yearOpen = e.target.open));
  app.querySelectorAll("[data-cam]").forEach((b) => (b.onclick = () => { const no = +b.dataset.cam; const r = byNo[no];
    if (r) openEditor(r, null, true); else openEditor(null, { no, date: b.dataset.date, month: b.dataset.date.slice(0, 7) }, true); }));
  $("#ySel").onchange = (e) => { yearSel = +e.target.value; detailMonth = null; render(); };
  $("#scSave")?.addEventListener("click", async () => { const no = +$("#scNo").value; if (!no) return toast("첫 회차 번호를 넣으세요"); if (await saveSchedule(y, { weekday: +$("#scWd").value, firstNo: no, skips: [] })) toast("일정을 만들었어요"); });
  $("#scEdit")?.addEventListener("click", () => { const sc = p.schedule[y];
    $("#scBox").innerHTML = `<div class="card row" style="gap:12px"><label class="f">회합 요일<select id="scWd">${WD.map((w, i) => `<option value="${i}" ${i === +sc.weekday ? "selected" : ""}>${w}요일</option>`).join("")}</select></label>
     <label class="f">${y}년 첫 회차<input id="scNo" type="number" style="width:110px" value="${sc.firstNo}"></label><button class="primary" id="scSave2" style="align-self:end">저장</button></div>`;
    $("#scSave2").onclick = async () => { const no = +$("#scNo").value; if (no && (await saveSchedule(y, { weekday: +$("#scWd").value, firstNo: no }))) toast("일정을 바꿨어요"); }; });
  app.querySelectorAll("[data-skip]").forEach((b) => (b.onclick = () => { const sk = new Set(p.schedule[y].skips || []); sk.add(b.dataset.skip); saveSchedule(y, { skips: [...sk].sort() }); }));
  app.querySelectorAll("[data-unskip]").forEach((b) => (b.onclick = () => saveSchedule(y, { skips: (p.schedule[y].skips || []).filter((x) => x !== b.dataset.unskip) })));
  app.querySelectorAll("[data-month]").forEach((b) => (b.onclick = () => { detailMonth = detailMonth === b.dataset.month ? null : b.dataset.month; render(); if (detailMonth) $("#detail")?.scrollIntoView({ behavior: "smooth" }); }));
  app.querySelectorAll("[data-slot]").forEach((b) => (b.onclick = () => { const no = +b.dataset.slot; const r = byNo[no];
    if (r) openEditor(r); else if (!canEdit()) toast("보기 전용 권한이에요"); else openEditor(null, { no, date: b.dataset.date, month: b.dataset.date.slice(0, 7) }); }));
  app.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => openEditor(S.reports.find((r) => r.id === b.dataset.edit))));
}
function groupTable(r) {
  const rows = (r.groups || []).map((g) => `<tr><td class="num">${esc(g.group)}조</td><td style="white-space:nowrap">${esc(g.member || "?")}</td><td>${itemsHTML(parseText(g.text, items()))}</td></tr>`).join("");
  return `<div class="tbl"><table><thead><tr><th class="num">조</th><th>단원</th><th>활동</th></tr></thead><tbody>${rows || '<tr><td colspan="3" class="muted">활동 보고 없음</td></tr>'}</tbody></table></div>`;
}

/* ---------- 편집기 ---------- */
function openEditor(r, pre, camera = false) {
  const last = presReports(S.pid).filter((x) => x.no < (pre?.no ?? r?.no ?? 1e9)).slice(-1)[0];
  const d = r ? JSON.parse(JSON.stringify(r)) : { presidiumId: S.pid, no: pre.no, month: pre.month, date: pre.date, status: "draft", groups: [],
    attendance: { present: [] }, acct: { carry: last ? acctOf(last).balance : 0, offering: "", expenses: [{ label: "꽃값", amount: 5000 }], balance: "" }, photos: [] };
  d.groups ||= []; d.photos ||= []; d.acct ||= { expenses: [] }; d.attendance ||= { present: [] };
  S.editing = { orig: r, d, sel: 0, urls: {}, locked: !!closingOf(S.pid, d.month), busy: false };
  drawEditor(); window.scrollTo(0, 0); loadPhotoUrls(); render();
  if (camera) $("#eCam")?.click(); // 버튼을 누른 그 순간에 카메라를 열어야 휴대폰이 허용함
}
async function loadPhotoUrls() {
  const E = S.editing; if (!E) return;
  for (const ph of E.d.photos) if (!E.urls[ph.path]) { try { E.urls[ph.path] = await F.getDownloadURL(F.storageRef(st, ph.path)); } catch (e) { E.urls[ph.path] = ""; } }
  if (S.editing === E) redraw(false);
}
function drawEditor() {
  const E = S.editing, d = E.d, p = pres(), ro = E.locked || !canEdit();
  const mem = (p?.members || []).filter((m) => m.active !== false).map(memberKey);
  const tot = {}; d.groups.forEach((g) => addTotals(tot, parseText(g.text, items())));
  const ph = d.photos.map((x) => ({ ...x, url: E.urls[x.path] }));
  const confirmed = d.status === "confirmed";
  $("#app").innerHTML = `<div class="stack">
  <div class="row between"><h1>제${esc(d.no)}차 주회 보고 ${E.orig ? statusChip(E.orig) : '<span class="chip plain">새로 입력</span>'}</h1>
    <div class="row actions"><button id="eBack">목록으로</button>${ro ? "" : confirmed ? '<button id="eUnconfirm">확정 취소</button>' : '<button id="eSave">임시 저장</button><button class="good" id="eConfirm">확정</button>'}</div></div>
  ${E.locked ? `<div class="banner">${monthLabel(d.month)}은 마감되어 고칠 수 없어요. 관리자가 월 합산 화면에서 마감을 취소하면 고칠 수 있어요.</div>` : !canEdit() ? '<div class="banner">보기 전용 권한이에요.</div>' : confirmed ? '<div class="banner good">확정된 회차예요. 고치려면 먼저 확정 취소를 누르세요.</div>' : ""}
  <div class="card row" style="gap:12px">
    <label class="f">회차<input type="number" value="${esc(d.no)}" disabled style="width:100px"></label>
    <label class="f">주회 날짜<input id="eDate" type="date" value="${esc(d.date)}" ${ro || confirmed ? "disabled" : ""}></label>
    <label class="f">보고 월<input id="eMonth" type="month" value="${esc(d.month)}" ${ro || confirmed ? "disabled" : ""}></label>
  </div>
  <div class="editor ${ph.length ? "has-photo" : ""}">
   <section class="card stack photos-col" style="gap:10px">
     <div class="row between"><h2>보고서 사진</h2>${ro || confirmed ? "" : `<div class="row" style="gap:6px"><label class="btn" for="eCam">카메라</label><label class="btn" for="eFile">앨범</label></div><input id="eCam" type="file" accept="image/*" capture="environment" hidden><input id="eFile" type="file" accept="image/*" multiple hidden>`}</div>
     ${ph.length ? `<img id="eBig" class="bigphoto" alt="보고서 사진" src="${esc(ph[Math.min(E.sel, ph.length - 1)].url || "")}">
       <div class="thumbs">${ph.map((x, i) => `<div class="t"><img data-i="${i}" class="${i === E.sel ? "on" : ""}" alt="사진 ${i + 1}" src="${esc(x.url || "")}">${ro || confirmed ? "" : `<button class="x" data-delph="${i}" aria-label="사진 삭제">✕</button>`}</div>`).join("")}</div>`
       : `<p class="muted small" style="margin:0">회계 보고(12번)와 활동 보고(13번)를 바로 세워 그림자 없이 찍어 올리세요. 여러 장 한 번에 올릴 수 있어요.</p>`}
     ${ro || confirmed ? "" : `<div class="row"><button class="primary" id="eOcr" ${ph.length ? "" : "disabled"}>사진 정리(AI)</button><span id="eOcrMsg" class="small muted">${E.busy ? "읽는 중… 1~2분 걸려요" : ""}</span></div>
     <p class="small muted" style="margin:0">Claude가 사진을 읽어 아래 칸을 채워요. 흐린 글자는 <span class="unc">?</span>로 표시되니 사진과 비교해 고친 뒤 확정하세요.</p>`}
   </section>
   <div class="stack" style="min-width:0">
   <section class="card stack" style="gap:6px">
     <div class="row between"><h2>활동 보고 (13번)</h2>${ro || confirmed ? "" : '<button id="eAddG">조 추가</button>'}</div>
     <p class="small muted" style="margin:0">보고서에 적힌 순서대로 <b>미사 2, 묵주 25, 주모 8?</b>처럼 적어요. 결과란에 적힌 것도 같은 칸에 넣어요.</p>
     <datalist id="memList">${mem.map((m) => `<option value="${esc(m)}">`).join("")}</datalist>
     <div id="gList">${d.groups.map((g, i) => `<div class="gline" data-g="${i}">
       <input aria-label="조" type="number" data-k="group" value="${esc(g.group)}" ${ro || confirmed ? "disabled" : ""}>
       <input aria-label="단원" list="memList" data-k="member" placeholder="단원 이름" value="${esc(g.member)}" ${ro || confirmed ? "disabled" : ""}>
       <textarea aria-label="활동" rows="2" data-k="text" placeholder="미사 2, 묵주 25, …" ${ro || confirmed ? "disabled" : ""}>${esc(g.text)}</textarea>
       ${ro || confirmed ? "<span></span>" : `<button class="ghost" data-del="${i}" aria-label="이 조 삭제">✕</button>`}
       <div class="parsed">${itemsHTML(parseText(g.text, items()))}</div></div>`).join("") || '<p class="muted small">아직 조가 없어요. 사진 정리를 누르거나 조 추가를 누르세요.</p>'}</div>
     <div><span class="small muted">이 회차 총계</span><br><span id="gTot">${esc(totalsText(tot, items()))}</span></div>
   </section>
   <section class="card stack" style="gap:8px"><h2>출석</h2>
     <div class="att">${mem.map((m) => `<label><input type="checkbox" data-att="${esc(m)}" ${d.attendance.present.includes(m) ? "checked" : ""} ${ro || confirmed ? "disabled" : ""}>${esc(m)}</label>`).join("")}</div>
     <span class="small muted" id="attCount">출석 ${d.attendance.present.length} / ${mem.length}</span>
   </section>
   <section class="card stack" style="gap:10px"><h2>회계 보고 (12번)</h2>
     <div class="row" style="gap:12px">
       <label class="f">이월금<input id="aCarry" inputmode="numeric" style="width:120px" value="${esc(d.acct.carry)}" ${ro || confirmed ? "disabled" : ""}></label>
       <label class="f">비밀헌금<input id="aOff" inputmode="numeric" style="width:120px" value="${esc(d.acct.offering)}" ${ro || confirmed ? "disabled" : ""}></label>
       <label class="f">보고서에 적힌 잔액<input id="aBal" inputmode="numeric" style="width:120px" value="${esc(d.acct.balance ?? "")}" ${ro || confirmed ? "disabled" : ""}></label>
     </div>
     <datalist id="expList">${EXP_LABELS.map((x) => `<option value="${x}">`).join("")}</datalist>
     <div class="stack" style="gap:6px">${(d.acct.expenses || []).map((e, i) => `<div class="row" data-e="${i}">
        <input aria-label="지출 내용" list="expList" data-k="label" style="flex:1 1 140px" value="${esc(e.label)}" ${ro || confirmed ? "disabled" : ""}>
        <input aria-label="지출 금액" inputmode="numeric" data-k="amount" style="width:120px" value="${esc(e.amount)}" ${ro || confirmed ? "disabled" : ""}>
        ${ro || confirmed ? "" : `<button class="ghost" data-edel="${i}" aria-label="지출 삭제">✕</button>`}</div>`).join("")}
     ${ro || confirmed ? "" : '<div><button class="ghost" id="eAddE" style="padding-left:0">+ 지출 추가</button></div>'}</div>
     <div id="acctCalc">${acctCalcHTML(d)}</div>
   </section>
   ${E.orig && !ro && !confirmed ? '<div class="row"><button class="danger" id="eDel">이 회차 삭제</button><span id="eDelC"></span></div>' : ""}
   </div></div></div>`;
  bindEditor();
}
function acctCalcHTML(d) {
  const a = acctOf(d), prev = prevOf(d);
  return `<div class="calc"><div><div class="k">수입 계</div><div class="v">${won(a.income)}</div></div><div><div class="k">지출 계</div><div class="v">${won(a.expense)}</div></div>
       <div><div class="k">계산 잔액</div><div class="v">${won(a.balance)}</div></div>
       <div><div class="k">검산</div><div class="v">${a.written == null ? '<span class="chip plain">잔액 미입력</span>' : a.written === a.balance ? '<span class="chip good">맞음 ✓</span>' : `<span class="chip bad">차이 ${won(a.written - a.balance)}</span>`}</div></div></div>
     ${prev ? `<div class="small">${acctOf(prev).balance === a.carry ? `<span class="muted">제${prev.no}차 잔액 ${won(acctOf(prev).balance)}에서 이어져요.</span>` : `<span class="chip warn">제${prev.no}차 잔액은 ${won(acctOf(prev).balance)}인데 이월금이 ${won(a.carry)}예요</span>`}</div>` : ""}`;
}
// 입력할 때는 화면 전체를 다시 그리지 않고 계산 결과만 바꿈 (다른 칸으로 옮길 때 입력이 사라지지 않게)
function refreshDerived() {
  const d = S.editing.d; const tot = {};
  document.querySelectorAll("[data-g]").forEach((el) => { const g = d.groups[+el.dataset.g]; const pl = parseText(g.text, items()); addTotals(tot, pl); el.querySelector(".parsed").innerHTML = itemsHTML(pl); });
  if ($("#gTot")) $("#gTot").textContent = totalsText(tot, items());
  if ($("#attCount")) $("#attCount").textContent = `출석 ${d.attendance.present.length} / ${document.querySelectorAll("[data-att]").length}`;
  if ($("#acctCalc")) $("#acctCalc").innerHTML = acctCalcHTML(d);
}
function syncEditor() {
  const d = S.editing.d; if (S.editing.locked || d.status === "confirmed") return;
  if ($("#eDate")) { d.date = $("#eDate").value; d.month = $("#eMonth").value || d.month; }
  document.querySelectorAll("[data-g]").forEach((el) => { const g = d.groups[+el.dataset.g]; el.querySelectorAll("[data-k]").forEach((i) => (g[i.dataset.k] = i.dataset.k === "group" ? (i.value === "" ? "" : +i.value) : i.value)); });
  const att = [...document.querySelectorAll("[data-att]")]; if (att.length) d.attendance.present = att.filter((c) => c.checked).map((c) => c.dataset.att);
  if ($("#aCarry")) { d.acct.carry = $("#aCarry").value === "" ? "" : num($("#aCarry").value); d.acct.offering = $("#aOff").value === "" ? "" : num($("#aOff").value); d.acct.balance = $("#aBal").value === "" ? "" : num($("#aBal").value); }
  document.querySelectorAll("[data-e]").forEach((el) => { const e = d.acct.expenses[+el.dataset.e]; el.querySelectorAll("[data-k]").forEach((i) => (e[i.dataset.k] = i.dataset.k === "amount" ? (i.value === "" ? "" : num(i.value)) : i.value)); });
}
function redraw(sync = true) { if (!S.editing) return; if (sync) syncEditor(); const y = window.scrollY; drawEditor(); window.scrollTo(0, y); }
function bindEditor() {
  const E = S.editing;
  // 활동 칸은 내용 길이에 맞춰 높이를 늘림
  const fit = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; };
  document.querySelectorAll("#gList textarea").forEach((t) => { fit(t); t.addEventListener("input", () => fit(t)); });
  $("#eBack").onclick = () => { S.editing = null; render(); };
  $("#eSave")?.addEventListener("click", () => saveReport("draft"));
  $("#eConfirm")?.addEventListener("click", () => saveReport("confirmed"));
  $("#eUnconfirm")?.addEventListener("click", () => saveReport("draft", true));
  $("#eAddG")?.addEventListener("click", () => { syncEditor(); const n = E.d.groups.length; E.d.groups.push({ group: n ? (+E.d.groups[n - 1].group || n) + 1 : 1, member: "", text: "" }); redraw(false); });
  $("#eAddE")?.addEventListener("click", () => { syncEditor(); E.d.acct.expenses.push({ label: "", amount: "" }); redraw(false); });
  document.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { syncEditor(); E.d.groups.splice(+b.dataset.del, 1); redraw(false); }));
  document.querySelectorAll("[data-edel]").forEach((b) => (b.onclick = () => { syncEditor(); E.d.acct.expenses.splice(+b.dataset.edel, 1); redraw(false); }));
  document.querySelectorAll("#app input:not([type=file]), #app textarea").forEach((i) => i.addEventListener(i.type === "checkbox" ? "change" : "input", () => { syncEditor(); refreshDerived(); }));
  document.querySelectorAll(".thumbs img").forEach((t) => (t.onclick = () => { E.sel = +t.dataset.i; redraw(); }));
  document.querySelectorAll("[data-delph]").forEach((b) => (b.onclick = async () => { syncEditor(); const [x] = E.d.photos.splice(+b.dataset.delph, 1); E.sel = 0; redraw(false);
    try { await F.deleteObject(F.storageRef(st, x.path)); } catch (e) {} }));
  $("#eBig")?.addEventListener("click", (e) => e.target.classList.toggle("zoom"));
  $("#eFile")?.addEventListener("change", (e) => uploadPhotos([...e.target.files]));
  $("#eCam")?.addEventListener("change", (e) => uploadPhotos([...e.target.files]));
  $("#eOcr")?.addEventListener("click", runOcr);
  $("#eDel")?.addEventListener("click", () => { $("#eDelC").innerHTML = ` <span class="small">정말 삭제할까요?</span> <button class="danger" id="eDelY">삭제</button> <button id="eDelN">취소</button>`;
    $("#eDelN").onclick = () => ($("#eDelC").innerHTML = "");
    $("#eDelY").onclick = async () => { try { await F.deleteDoc(F.doc(fs, "reports", E.orig.id)); S.editing = null; toast("삭제했어요"); render(); } catch (err) { toast(errMsg(err)); } }; });
}
// 사진은 긴 변 2200px JPEG 로 줄여서 올림 (Claude API 이미지 크기 제한·업로드 시간 고려)
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  } catch (e) { return file; }
}
async function uploadPhotos(files) {
  const E = S.editing; syncEditor(); $("#eOcrMsg") && ($("#eOcrMsg").textContent = "사진 올리는 중…");
  for (const f of files) {
    try {
      const blob = await shrink(f);
      const path = `photos/${E.d.presidiumId}/${E.d.no}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
      await F.uploadBytes(F.storageRef(st, path), blob, { contentType: blob.type || "image/jpeg" });
      E.d.photos.push({ path }); E.urls[path] = await F.getDownloadURL(F.storageRef(st, path));
    } catch (e) { toast("사진을 올리지 못했어요: " + errMsg(e)); }
  }
  E.sel = E.d.photos.length - 1; redraw(false);
  if (E.orig) saveReport(E.d.status || "draft", false, true); // 사진 목록을 바로 저장
}
async function runOcr() {
  const E = S.editing; syncEditor(); if (!E.d.photos.length) return;
  E.busy = true; redraw(false);
  try {
    const { result } = await call("ocrReport", { presidiumId: E.d.presidiumId, photoPaths: E.d.photos.map((x) => x.path) });
    applyOcr(result); toast("정리했어요. ?로 표시된 곳을 확인하세요.");
  } catch (e) { toast(errMsg(e)); }
  finally { E.busy = false; redraw(false); }
}
function applyOcr(res) {
  const d = S.editing.d; if (!res || typeof res !== "object") return;
  if (res.date && /^\d{4}-\d{2}-\d{2}$/.test(res.date) && !d.date) { d.date = res.date; d.month = res.date.slice(0, 7); }
  if (Array.isArray(res.groups) && res.groups.length) {
    d.groups = res.groups.map((g, i) => ({ group: g.group ?? i + 1, member: String(g.member || "?"),
      text: (g.activities || []).map((a) => `${canon(a.name, items())} ${a.count ?? "?"}${a.uncertain && a.count != null ? "?" : ""}`).join(", ") }));
    const mem = (pres()?.members || []).filter((m) => m.active !== false).map(memberKey);
    const absent = (res.absent || []).map((x) => x.replace(/\?/g, "").trim());
    d.attendance.present = mem.filter((m) => d.groups.some((g) => g.member.replace(/\?/g, "").trim() === m) && !absent.some((a) => m.startsWith(a.split(" ")[0])));
  }
  const a = res.acct;
  if (a) {
    if (a.carry != null) d.acct.carry = num(a.carry); if (a.offering != null) d.acct.offering = num(a.offering);
    if (Array.isArray(a.expenses) && a.expenses.length) d.acct.expenses = a.expenses.map((e) => ({ label: e.label || "", amount: e.amount == null ? "" : num(e.amount) }));
    if (a.balance != null) d.acct.balance = num(a.balance);
  }
}
async function saveReport(status, unconfirm = false, quiet = false) {
  const E = S.editing; syncEditor(); const d = E.d;
  if (!d.month) return toast("보고 월을 넣으세요");
  if (status === "confirmed") {
    const bad = reportIssues(d, prevOf(d), items());
    if (!d.groups.length) return toast("활동 보고가 비어 있어요");
    if (bad.some((i) => i.lv === "bad") && !confirm(`${bad.map((i) => i.t).join("\n")}\n\n그래도 확정할까요?`)) return;
  }
  const id = `${d.presidiumId}-${d.no}`;
  const doc = {
    presidiumId: d.presidiumId, no: +d.no, month: d.month, date: d.date || "", status,
    groups: d.groups.map((g) => ({ group: g.group === "" ? "" : +g.group, member: (g.member || "").trim(), text: (g.text || "").trim() })).filter((g) => g.member || g.text),
    attendance: { present: d.attendance.present || [] }, roster: d.roster && E.orig?.status === "confirmed" ? d.roster : rosterOf(pres()),
    acct: { carry: num(d.acct.carry), offering: num(d.acct.offering), expenses: (d.acct.expenses || []).filter((e) => e.label || e.amount).map((e) => ({ label: e.label || "", amount: num(e.amount) })),
      balance: d.acct.balance === "" || d.acct.balance == null ? null : num(d.acct.balance) },
    photos: d.photos, updatedAt: F.serverTimestamp(), updatedBy: S.user.email,
    ...(status === "confirmed" ? { confirmedAt: F.serverTimestamp(), confirmedBy: S.user.email } : {}),
  };
  try {
    await F.setDoc(F.doc(fs, "reports", id), doc);
    if (quiet) { E.orig = { ...doc, id }; return; }
    toast(status === "confirmed" ? `제${doc.no}차를 확정했어요. ${monthLabel(doc.month)} 합산에 들어갔어요.` : unconfirm ? "확정을 취소했어요" : "임시 저장했어요");
    if (unconfirm) { d.status = "draft"; E.orig = { ...doc, id }; redraw(false); } else { S.editing = null; render(); }
  } catch (e) { toast("저장하지 못했어요: " + errMsg(e)); }
}

/* ---------- 월 합산·보고서 ---------- */
let monthSel = null;
function renderMonth(app) {
  const p = pWithId(); const ms = [...new Set([thisMonth(), ...presReports(S.pid).map((r) => r.month)])].sort().reverse();
  const m = monthSel || ms.find((x) => presReports(S.pid, x).length) || thisMonth(); monthSel = m;
  const sm = summarizeMonth({ presidium: p, reports: S.reports, month: m, items: items() });
  const c = closingOf(S.pid, m); const mode = p.mail?.autoSend || "monthEnd";
  const exp = sm.expectedNos || [];
  app.innerHTML = `<div class="stack">
   <div class="row between"><h1>${esc(p.name)} 월 합산</h1><select id="mSel">${ms.map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${monthLabel(x)}</option>`).join("")}</select></div>
   ${c ? `<div class="banner good">${monthLabel(m)} 마감 완료. ${c.mail?.status === "queued" ? `월례보고서를 ${esc((c.mail.to || []).join(", "))}에게 보냈어요.` : c.mail?.status === "no-recipient" ? "받는 사람이 설정되지 않아 메일은 보내지 않았어요." : ""}
       ${c.url ? ` <a href="${esc(c.url)}" target="_blank" rel="noopener">보고서 열기</a>` : ""}</div>`
     : `<div class="banner info">${sm.complete ? `모든 회차가 확정됐어요. ${mode === "off" ? "아래에서 마감하고 보내세요." : mode === "complete" ? "자동으로 마감·발송돼요." : `${sm.lastMeeting && sm.lastMeeting > todayISO() ? "마지막 회합 뒤" : ""} 매일 밤 9시 30분 확인 때 자동으로 마감·발송돼요.`}`
       : `확정 ${sm.confirmedNos.length}${exp.length ? ` / ${exp.length}` : ""}회차. ${sm.missingNos.length ? `남은 회차: ${sm.missingNos.map((n) => `제${n}차`).join(", ")}` : ""}`}</div>`}
   <section class="card stack" style="gap:10px"><h2>회차 현황</h2>
     <div class="row">${(exp.length ? exp : presReports(S.pid, m).map((r) => r.no)).map((no) => { const r = S.reports.find((x) => x.presidiumId === S.pid && x.no === no);
       return `<span class="chip ${r?.status === "confirmed" ? "good" : r ? "warn" : "plain"}">제${no}차 ${r?.status === "confirmed" ? "확정" : r ? "임시저장" : "미입력"}</span>`; }).join("") || '<span class="muted">회차가 없어요</span>'}</div></section>
   ${sm.acct ? `<section class="card stack" style="gap:10px"><h2>월 회계 (확정분)</h2>
     <div class="calc"><div><div class="k">전월 이월</div><div class="v">${won(sm.acct.carry)}</div></div><div><div class="k">수입</div><div class="v">${won(sm.acct.income)}</div></div><div><div class="k">지출</div><div class="v">${won(sm.acct.expense)}</div></div><div><div class="k">월말 잔액</div><div class="v">${won(sm.acct.balance)}</div></div></div>
     <div class="small">${Object.entries(sm.acct.expenseByLabel).map(([k, v]) => `${esc(k)} ${won(v)}`).join(", ")} · 출석 간부 ${sm.attendance.officer.present}/${sm.attendance.officer.total}, 단원 ${sm.attendance.member.present}/${sm.attendance.member.total}</div>
     ${sm.warnings.map((w) => `<span class="chip bad">${esc(w)}</span>`).join(" ")}</section>
   <section class="card stack" style="gap:10px"><h2>단원별 월 합계</h2>
     <div class="tbl"><table><thead><tr><th>단원</th><th class="num">보고</th><th>활동 합계</th></tr></thead><tbody>
     ${sm.members.map((x) => `<tr><td style="white-space:nowrap">${esc(x.member)}</td><td class="num">${x.rounds}</td><td>${esc(totalsText(x.totals, items()))}</td></tr>`).join("")}</tbody></table></div>
     <div><span class="small muted">쁘레시디움 총계</span><br>${esc(totalsText(sm.totals, items()))}</div></section>` : `<div class="card empty">${monthLabel(m)}에 확정된 회차가 아직 없어요.</div>`}
   <section class="card stack" style="gap:10px"><h2>월례보고서</h2>
     ${c ? "" : `<label class="f">기타(질의·건의, 간부 이동 등) — 보고서 8번에 들어가요<textarea id="mNote" rows="3">${esc(ls.get(`note-${S.pid}-${m}`) || "")}</textarea></label>`}
     <div class="row"><button id="mPrev" ${sm.confirmedNos.length ? "" : "disabled"}>미리보기</button>
       ${!canEdit() ? "" : c ? `<button id="mResend">메일 다시 보내기</button>${isAdmin() ? '<button class="danger" id="mReopen">마감 취소</button>' : ""}`
         : `<button class="primary" id="mClose" ${sm.confirmedNos.length ? "" : "disabled"}>마감하고 메일 보내기</button>${!sm.complete && isAdmin() ? '<label class="small"><input type="checkbox" id="mForce"> 미확정 회차가 있어도 마감</label>' : ""}`}
       <span class="small muted">받는 사람: ${esc((p.mail?.to || []).join(", ") || "설정에서 지정하세요")}</span></div>
     <div id="mOut"></div></section>
  </div>`;
  $("#mSel").onchange = (e) => { monthSel = e.target.value; render(); };
  $("#mNote")?.addEventListener("input", (e) => ls.set(`note-${S.pid}-${m}`, e.target.value));
  $("#mPrev")?.addEventListener("click", () => {
    const html = c?.html || renderMonthReportHtml(sm, p, { curiaName: curia(), items: items(), note: $("#mNote")?.value || "" });
    $("#mOut").innerHTML = `<iframe class="preview" title="월례보고서 미리보기"></iframe><div class="row" style="margin-top:8px"><button id="mPrint">인쇄 / PDF</button><button id="mDl">HTML 내려받기</button></div>`;
    const ifr = $("#mOut iframe"); ifr.srcdoc = html;
    $("#mPrint").onclick = () => ifr.contentWindow.print();
    $("#mDl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "text/html" })); a.download = `${p.name} 월례보고서 ${m}.html`; a.click(); };
  });
  $("#mClose")?.addEventListener("click", async (e) => {
    if (!confirm(`${monthLabel(m)}을 마감하고 월례보고서를 보낼까요? 마감하면 이 달 회차는 고칠 수 없어요.`)) return;
    e.target.disabled = true;
    try { const r = await call("closeMonth", { presidiumId: S.pid, month: m, note: $("#mNote")?.value || "", force: !!$("#mForce")?.checked }); toast(r.sent ? "마감하고 메일을 보냈어요" : "마감했어요. 받는 사람이 설정되지 않아 메일은 보내지 않았어요."); }
    catch (err) { toast(errMsg(err)); e.target.disabled = false; }
  });
  $("#mResend")?.addEventListener("click", async () => { try { await call("resendMonthReport", { presidiumId: S.pid, month: m }); toast("다시 보냈어요"); } catch (err) { toast(errMsg(err)); } });
  $("#mReopen")?.addEventListener("click", async () => { if (!confirm("마감을 취소할까요? 회차를 다시 고칠 수 있게 돼요.")) return; try { await call("reopenMonth", { presidiumId: S.pid, month: m }); toast("마감을 취소했어요"); } catch (err) { toast(errMsg(err)); } });
}

/* ---------- 꾸리아 집계 (마감된 것만) ---------- */
let curiaMonth = null;
function renderCuria(app) {
  const ms = [...new Set([thisMonth(), ...S.closings.map((c) => c.month)])].sort().reverse();
  const m = curiaMonth || [...new Set(S.closings.map((c) => c.month))].sort().reverse()[0] || thisMonth(); curiaMonth = m;
  const rows = S.presidia.map((p) => ({ p, c: closingOf(p.id, m) })); const closed = rows.filter((r) => r.c);
  const grand = {}; closed.forEach((r) => addTotals(grand, Object.entries(r.c.totals || {}).map(([name, count]) => ({ name, count }))));
  const cols = Object.keys(grand).sort((a, b) => (items().indexOf(a) + 1 || 99) - (items().indexOf(b) + 1 || 99));
  app.innerHTML = `<div class="stack"><div class="row between"><h1>${esc(curia())} 꾸리아 집계</h1><select id="qSel">${ms.map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${monthLabel(x)}</option>`).join("")}</select></div>
   <section class="card stack" style="gap:10px"><h2>${monthLabel(m)} <span class="chip">${closed.length}/${rows.length} 마감</span></h2>
   <div class="tbl"><table><thead><tr><th>쁘레시디움</th><th>상태</th><th class="num">회차</th><th class="num">이월</th><th class="num">수입</th><th class="num">지출</th><th class="num">잔액</th></tr></thead><tbody>
   ${rows.map(({ p, c }) => c ? `<tr><td>${esc(p.name)}</td><td><span class="chip good">마감</span></td><td class="num">${(c.reportNos || []).join(", ")}</td><td class="num">${won(c.acct?.carry)}</td><td class="num">${won(c.acct?.income)}</td><td class="num">${won(c.acct?.expense)}</td><td class="num">${won(c.acct?.balance)}</td></tr>`
     : `<tr><td>${esc(p.name)}</td><td><span class="chip plain">미마감</span></td><td colspan="5"></td></tr>`).join("")}</tbody></table></div></section>
   <section class="card stack" style="gap:10px"><h2>활동 항목별</h2>${closed.length ? `<div class="tbl"><table><thead><tr><th>항목</th>${closed.map((r) => `<th class="num">${esc(r.p.name)}</th>`).join("")}<th class="num">합계</th></tr></thead><tbody>
     ${cols.map((i) => `<tr><td>${esc(i)}</td>${closed.map((r) => `<td class="num">${r.c.totals?.[i] || ""}</td>`).join("")}<td class="num"><b>${grand[i]}</b></td></tr>`).join("")}</tbody></table></div>` : '<div class="empty">마감한 쁘레시디움이 없어요.</div>'}</section></div>`;
  $("#qSel").onchange = (e) => { curiaMonth = e.target.value; render(); };
}

/* ---------- 설정 ---------- */
async function renderSetup(app) {
  const p = pres(); const ro = !canEdit();
  const roleOpts = (v) => ["단원", ...OFFICER_ROLES].map((r) => `<option ${r === (v || "단원") ? "selected" : ""}>${r}</option>`).join("");
  const mail = p?.mail || {};
  app.innerHTML = `<div class="stack"><h1>설정</h1>
   ${p ? `<section class="card stack" style="gap:10px"><h2>${esc(p.name)} 쁘레시디움</h2>
     <div class="row" style="gap:12px"><label class="f">이름<input id="sName" value="${esc(p.name)}"></label><label class="f">장소<input id="sPlace" value="${esc(p.place || "")}" placeholder="제2회합실"></label>
       <label class="f">시간<input id="sTime" value="${esc(p.meetingTime || "20시 00분")}"></label><label class="f">영성지도신부<input id="sDir" value="${esc(p.spiritualDirector || "")}"></label></div>
     <h3>단원 명단</h3>
     <div class="tbl"><table class="mtable"><thead><tr><th>이름</th><th>세례명</th><th>직책</th><th>임명일</th><th>활동</th><th></th></tr></thead><tbody id="sMem">
     ${(p.members || []).map((m, i) => `<tr data-m="${i}"><td><input data-k="name" value="${esc(m.name)}"></td><td><input data-k="baptismal" value="${esc(m.baptismal || "")}"></td>
       <td><select data-k="role">${roleOpts(m.role)}</select></td><td><input data-k="appointed" value="${esc(m.appointed || "")}" placeholder="2026. 11. 26."></td>
       <td><input type="checkbox" data-k="active" ${m.active !== false ? "checked" : ""} aria-label="활동 중"></td><td><button class="ghost" data-mdel="${i}" aria-label="삭제">✕</button></td></tr>`).join("")}</tbody></table></div>
     <div><button class="ghost" id="sAddM" style="padding-left:0">+ 단원 추가</button></div>
     <h3>월례보고서 메일</h3>
     <label class="f">받는 사람 (쉼표로 구분)<input id="sTo" value="${esc((mail.to || []).join(", "))}" placeholder="담당자@example.com"></label>
     <label class="f">참조 (선택)<input id="sCc" value="${esc((mail.cc || []).join(", "))}"></label>
     <label class="f">미확정 회차 알림 받을 사람 (선택)<input id="sRemind" value="${esc((mail.remindTo || []).join(", "))}"></label>
     <label class="f">자동 발송<select id="sAuto">
       <option value="monthEnd" ${(mail.autoSend || "monthEnd") === "monthEnd" ? "selected" : ""}>월말: 그 달 회차가 모두 확정되면 그날 밤 9시 30분에 발송</option>
       <option value="complete" ${mail.autoSend === "complete" ? "selected" : ""}>즉시: 그 달 마지막 회차를 확정하는 순간 발송</option>
       <option value="off" ${mail.autoSend === "off" ? "selected" : ""}>끄기: 월 합산 화면에서 직접 마감·발송</option></select></label>
     <div><button class="primary" id="sSave" ${ro ? "disabled" : ""}>저장</button></div></section>` : ""}
   ${isAdmin() ? `<section class="card stack" style="gap:10px"><h2>꾸리아·집계 항목</h2>
     <label class="f">상위 기관 이름<input id="cCuria" value="${esc(curia())}"></label>
     <label class="f">집계 활동 항목 (쉼표로 구분, 이 순서로 보여요)<textarea id="cItems" rows="3">${esc(items().join(", "))}</textarea></label>
     <div><button class="primary" id="cSave">저장</button></div></section>
   <section class="card stack" style="gap:10px"><h2>쁘레시디움 추가</h2><div class="row"><input id="pNew" style="flex:1" placeholder="예: 평화의 모후"><button id="pAdd">추가</button></div></section>
   <section class="card stack" style="gap:10px"><h2>사용자</h2><p class="small muted" style="margin:0">Google 계정 이메일을 등록해야 앱을 쓸 수 있어요. 관리자: 전체 + 마감 취소, 편집자: 입력·확정·마감, 보기: 읽기만.</p>
     <div id="uList" class="small muted">불러오는 중…</div>
     <div class="row"><input id="uEmail" style="flex:1 1 200px" placeholder="이메일"><select id="uRole"><option value="editor">편집자</option><option value="viewer">보기</option><option value="admin">관리자</option></select><button id="uAdd">등록</button></div></section>` : ""}
  </div>`;
  S.formLock = false;
  app.querySelectorAll("input,textarea,select").forEach((i) => i.addEventListener("input", () => (S.formLock = true)));
  const csv = (s) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const readMembers = () => [...document.querySelectorAll("[data-m]")].map((tr) => { const o = {}; tr.querySelectorAll("[data-k]").forEach((i) => (o[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value.trim())); return o; }).filter((m) => m.name);
  $("#sAddM")?.addEventListener("click", () => { const tr = document.createElement("tr"); tr.dataset.m = "new"; tr.innerHTML = `<td><input data-k="name"></td><td><input data-k="baptismal"></td><td><select data-k="role">${roleOpts()}</select></td><td><input data-k="appointed"></td><td><input type="checkbox" data-k="active" checked></td><td></td>`; $("#sMem").append(tr); });
  document.querySelectorAll("[data-mdel]").forEach((b) => (b.onclick = () => b.closest("tr").remove()));
  $("#sSave")?.addEventListener("click", async () => {
    try { await F.updateDoc(F.doc(fs, "presidia", p.id), { name: $("#sName").value.trim() || p.name, place: $("#sPlace").value.trim(), meetingTime: $("#sTime").value.trim(), spiritualDirector: $("#sDir").value.trim(),
      members: readMembers(), mail: { to: csv($("#sTo").value), cc: csv($("#sCc").value), remindTo: csv($("#sRemind").value), autoSend: $("#sAuto").value } }); S.formLock = false; toast("저장했어요"); render(); }
    catch (e) { toast(errMsg(e)); } });
  $("#cSave")?.addEventListener("click", async () => { try { await F.setDoc(F.doc(fs, "config", "app"), { curiaName: $("#cCuria").value.trim(), items: $("#cItems").value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) }); toast("저장했어요"); } catch (e) { toast(errMsg(e)); } });
  $("#pAdd")?.addEventListener("click", async () => { const name = $("#pNew").value.trim(); if (!name) return; const id = "p" + Date.now().toString(36);
    try { await F.setDoc(F.doc(fs, "presidia", id), { name, members: [], order: S.presidia.length + 1, mail: { autoSend: "monthEnd", to: [] } }); toast("추가했어요"); } catch (e) { toast(errMsg(e)); } });
  if (isAdmin()) {
    const loadUsers = async () => { const q = await F.getDocs(F.collection(fs, "allowlist"));
      $("#uList").innerHTML = q.docs.map((d) => `<div class="row between" style="border-bottom:1px solid var(--line);padding:4px 0"><span>${esc(d.id)} · ${({ admin: "관리자", editor: "편집자", viewer: "보기" })[d.data().role] || esc(d.data().role)}</span>${d.id === S.user.email.toLowerCase() ? "" : `<button class="ghost" data-udel="${esc(d.id)}">삭제</button>`}</div>`).join("");
      document.querySelectorAll("[data-udel]").forEach((b) => (b.onclick = async () => { await F.deleteDoc(F.doc(fs, "allowlist", b.dataset.udel)); loadUsers(); })); };
    loadUsers().catch((e) => ($("#uList").textContent = errMsg(e)));
    $("#uAdd").onclick = async () => { const e = $("#uEmail").value.trim().toLowerCase(); if (!/@/.test(e)) return toast("이메일을 넣으세요");
      try { await F.setDoc(F.doc(fs, "allowlist", e), { role: $("#uRole").value, presidia: [] }); $("#uEmail").value = ""; loadUsers(); } catch (err) { toast(errMsg(err)); } };
  }
}

render();
