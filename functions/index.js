// 레지오 주회 관리 — Cloud Functions (2세대, 서울 리전)
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage, getDownloadURL } from "firebase-admin/storage";
import { getMessaging } from "firebase-admin/messaging";
import { setGlobalOptions } from "firebase-functions/v2";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret, defineString } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { DEFAULT_ITEMS, summarizeMonth, renderMonthReportHtml, monthLabel, memberKey, isoDate, lastDayOfMonth, prevMonth, yearSlots } from "./lib/core.js";
import { readReportPhotos } from "./lib/ocr.js";

initializeApp();
const db = getFirestore();
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const APP_URL = defineString("APP_URL", { default: "", description: "배포된 앱 주소 (메일에 링크로 넣음). 예: https://my-legio.web.app" });
setGlobalOptions({ region: "asia-northeast3", maxInstances: 5 });

const TZ = "Asia/Seoul";
const todaySeoul = () => isoDate(new Date(new Date().toLocaleString("en-US", { timeZone: TZ })));

/* ---------- 푸시 알림 (앱에서 로그인하면 pushTokens/{토큰} = { email, platform } 이 저장됨) ---------- */
// 그 쁘레시디움을 볼 수 있는 관리자·편집자 이메일
async function staffOf(pid, roles = ["admin", "editor"]) {
  const q = await db.collection("allowlist").get();
  return q.docs.filter((d) => { const a = d.data(); return roles.includes(a.role) && (!(a.presidia || []).length || a.presidia.includes(pid)); }).map((d) => d.id);
}
async function pushTo(emails, { title, body, link = "" }) {
  emails = [...new Set(emails.map((e) => String(e).toLowerCase()).filter(Boolean))];
  const tokens = [];
  for (let i = 0; i < emails.length; i += 30) {
    const q = await db.collection("pushTokens").where("email", "in", emails.slice(i, i + 30)).get();
    q.docs.forEach((d) => tokens.push(d.id));
  }
  if (!tokens.length) return 0;
  const res = await getMessaging().sendEachForMulticast({
    tokens, notification: { title, body }, data: { link },
    android: { priority: "high", notification: { channelId: "legio" } },
    apns: { payload: { aps: { sound: "default" } } },
  });
  // 앱을 지웠거나 토큰이 바뀐 기기는 목록에서 뺌
  await Promise.all(res.responses.map((r, i) => (!r.success && ["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"].includes(r.error?.code)
    ? db.doc(`pushTokens/${tokens[i]}`).delete() : null)));
  return res.successCount;
}
const pushSafe = (...a) => pushTo(...a).catch((e) => logger.warn("push", e.message));

/* ---------- 권한: allowlist/{이메일} = { role: admin|editor|viewer, presidia: [] (비면 전체) } ---------- */
async function requireRole(req, pid, roles) {
  const email = req.auth?.token?.email?.toLowerCase();
  if (!email || req.auth.token.email_verified === false) throw new HttpsError("unauthenticated", "로그인이 필요해요.");
  const snap = await db.doc(`allowlist/${email}`).get();
  const acl = snap.data();
  if (!acl || !roles.includes(acl.role)) throw new HttpsError("permission-denied", "권한이 없어요.");
  if (pid && acl.role !== "admin" && acl.presidia?.length && !acl.presidia.includes(pid)) throw new HttpsError("permission-denied", "이 쁘레시디움 권한이 없어요.");
  return { email, ...acl };
}

async function loadConfig() { const s = await db.doc("config/app").get(); return { curiaName: "모든 성인의 모후", items: DEFAULT_ITEMS, ...(s.data() || {}) }; }
async function loadPresidium(pid) { const s = await db.doc(`presidia/${pid}`).get(); if (!s.exists) throw new HttpsError("not-found", "쁘레시디움이 없어요."); return { id: s.id, ...s.data() }; }
async function loadReports(pid) { const q = await db.collection("reports").where("presidiumId", "==", pid).get(); return q.docs.map((d) => ({ id: d.id, ...d.data() })); }

async function recomputeMonth(pid, month) {
  const [cfg, p, reports] = await Promise.all([loadConfig(), loadPresidium(pid), loadReports(pid)]);
  const sm = summarizeMonth({ presidium: p, reports, month, items: cfg.items, today: todaySeoul() });
  await db.doc(`months/${pid}-${month}`).set({ ...sm, updatedAt: FieldValue.serverTimestamp() });
  return { sm, p, cfg };
}

/* ---------- 월마감: HTML 생성 → Storage 저장 → closings 기록 → 메일 ---------- */
async function closeMonthInternal(pid, month, { note = "", by = "system", send = true, force = false } = {}) {
  const { sm, p, cfg } = await recomputeMonth(pid, month);
  if (!force && !sm.complete) throw new HttpsError("failed-precondition", `아직 확정 안 된 회차가 있어요: ${[...sm.missingNos].join(", ") || "없음"}`);
  if (!sm.confirmedNos.length) throw new HttpsError("failed-precondition", "확정된 회차가 없어요.");
  const html = renderMonthReportHtml(sm, p, { curiaName: cfg.curiaName, items: cfg.items, note, generatedAt: new Date() });
  const file = getStorage().bucket().file(`monthly-reports/${pid}/${month}.html`);
  await file.save(html, { contentType: "text/html; charset=utf-8", resumable: false });
  let url = ""; try { url = await getDownloadURL(file); } catch (e) { logger.warn("download url", e); }
  const closingRef = db.doc(`closings/${pid}-${month}`);
  await closingRef.set({
    presidiumId: pid, presidiumName: p.name, month, note, closedBy: by, closedAt: FieldValue.serverTimestamp(),
    reportNos: sm.confirmedNos, totals: sm.totals, acct: sm.acct, attendance: sm.attendance, members: sm.members,
    warnings: sm.warnings, html, url, storagePath: file.name, mail: null,
  });
  const mailId = send ? await sendReportMail(pid, month, { p, html, url }) : null;
  await pushSafe(await staffOf(pid), { title: `${p.name} ${monthLabel(month)} 마감`, body: mailId ? "월례보고서를 담당자에게 메일로 보냈어요." : "월례보고서를 만들었어요. 받는 사람 메일이 설정되지 않아 메일은 안 보냈어요.", link: "#month" });
  return { url, html, sent: !!mailId };
}

async function sendReportMail(pid, month, { p, html, url }) {
  const to = (p.mail?.to || []).filter(Boolean);
  const closingRef = db.doc(`closings/${pid}-${month}`);
  if (!to.length) { await closingRef.update({ mail: { status: "no-recipient" } }); return null; }
  const subject = `[레지오] ${p.name} 쁘레시디움 ${monthLabel(month)} 월례보고서`;
  const link = url ? `<p style="font-family:sans-serif;font-size:13px">원본 보기: <a href="${url}">${url}</a>${APP_URL.value() ? ` · 앱: <a href="${APP_URL.value()}">${APP_URL.value()}</a>` : ""}</p>` : "";
  const ref = await db.collection("mail").add({
    to, cc: (p.mail?.cc || []).filter(Boolean),
    message: { subject, html: link + html, text: `${subject}\n${url}` },
    meta: { presidiumId: pid, month },
  });
  await closingRef.update({ mail: { status: "queued", id: ref.id, to, at: new Date().toISOString() } });
  return ref.id;
}

/* ---------- 호출 함수 ---------- */
export const ocrReport = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: "1GiB" }, async (req) => {
  const { presidiumId, photoPaths } = req.data || {};
  await requireRole(req, presidiumId, ["admin", "editor"]);
  if (!Array.isArray(photoPaths) || !photoPaths.length) throw new HttpsError("invalid-argument", "사진이 없어요.");
  const [cfg, p] = await Promise.all([loadConfig(), loadPresidium(presidiumId)]);
  const bucket = getStorage().bucket();
  const images = [];
  for (const path of photoPaths.slice(0, 8)) {
    if (!path.startsWith(`photos/${presidiumId}/`)) throw new HttpsError("permission-denied", "잘못된 사진 경로예요.");
    const f = bucket.file(path);
    const [[buf], [meta]] = await Promise.all([f.download(), f.getMetadata()]);
    images.push({ data: buf.toString("base64"), mediaType: /png$/.test(meta.contentType) ? "image/png" : /webp$/.test(meta.contentType) ? "image/webp" : "image/jpeg" });
  }
  try {
    const out = await readReportPhotos({ apiKey: ANTHROPIC_API_KEY.value(), images, presidiumName: p.name,
      members: (p.members || []).filter((m) => m.active !== false).map(memberKey), items: cfg.items });
    logger.info("ocr ok", { presidiumId, usage: out.usage });
    return { result: out.result, model: out.model };
  } catch (e) {
    logger.error("ocr fail", e);
    throw new HttpsError("internal", e?.status === 429 ? "요청이 많아요. 잠시 뒤 다시 눌러 주세요." : e?.status === 401 ? "Claude API 키가 잘못됐어요. 관리자가 키를 다시 설정해야 해요." : `사진 인식 실패: ${e.message}`);
  }
});

export const closeMonth = onCall({ timeoutSeconds: 120 }, async (req) => {
  const { presidiumId, month, note, send = true, force = false } = req.data || {};
  const u = await requireRole(req, presidiumId, ["admin", "editor"]);
  if (!/^\d{4}-\d{2}$/.test(month || "")) throw new HttpsError("invalid-argument", "월 형식이 잘못됐어요.");
  const ex = await db.doc(`closings/${presidiumId}-${month}`).get();
  if (ex.exists) throw new HttpsError("already-exists", "이미 마감했어요. 다시 보내려면 '메일 다시 보내기'를 쓰세요.");
  const r = await closeMonthInternal(presidiumId, month, { note: String(note || ""), by: u.email, send, force: force && u.role === "admin" });
  return { url: r.url, sent: r.sent };
});

export const resendMonthReport = onCall(async (req) => {
  const { presidiumId, month } = req.data || {};
  await requireRole(req, presidiumId, ["admin", "editor"]);
  const c = await db.doc(`closings/${presidiumId}-${month}`).get();
  if (!c.exists) throw new HttpsError("not-found", "마감 기록이 없어요.");
  const id = await sendReportMail(presidiumId, month, { p: await loadPresidium(presidiumId), html: c.data().html, url: c.data().url });
  return { mailId: id };
});

export const reopenMonth = onCall(async (req) => {
  const { presidiumId, month } = req.data || {};
  await requireRole(req, presidiumId, ["admin"]);
  await db.doc(`closings/${presidiumId}-${month}`).delete();
  return { ok: true };
});

/* ---------- 주회가 저장·확정될 때마다 그 달 합산을 다시 계산 ---------- */
export const onReportWritten = onDocumentWritten("reports/{id}", async (event) => {
  const before = event.data?.before?.data(); const after = event.data?.after?.data();
  const keys = new Set();
  for (const r of [before, after]) if (r?.presidiumId && r?.month) keys.add(`${r.presidiumId}|${r.month}`);
  for (const k of keys) {
    const [pid, month] = k.split("|");
    const { sm, p } = await recomputeMonth(pid, month);
    // 설정이 "모든 회차 확정 즉시"면 마지막 회차 확정 순간 마감·발송
    if (p.mail?.autoSend === "complete" && sm.readyToClose && after?.status === "confirmed") {
      const ex = await db.doc(`closings/${pid}-${month}`).get();
      if (!ex.exists) await closeMonthInternal(pid, month, { by: "auto:complete" }).catch((e) => logger.warn("auto close", e.message));
    }
  }
});

/* ---------- 매일 21:30(서울) 월말 확인: 끝난 달 자동 마감·발송, 말일에 미확정이면 알림 ---------- */
export const monthEndCheck = onSchedule({ schedule: "30 21 * * *", timeZone: TZ }, async () => {
  const today = todaySeoul(); const thisMonth = today.slice(0, 7);
  const ps = await db.collection("presidia").get();
  for (const d of ps.docs) {
    const p = { id: d.id, ...d.data() };
    const mode = p.mail?.autoSend || "monthEnd";
    // 오늘이 회합 날인데 보고가 아직 없거나 임시저장이면 앱으로 알림 (자동 발송 설정과 상관없이)
    const slot = (yearSlots(p.schedule, +today.slice(0, 4)) || []).find((s) => s.date === today && !s.skip);
    if (slot) {
      const r = (await db.doc(`reports/${p.id}-${slot.no}`).get()).data();
      if (r?.status !== "confirmed") await pushSafe(await staffOf(p.id), { title: `오늘 제${slot.no}차 주회`, body: r ? "임시 저장된 보고가 있어요. 확인하고 확정해 주세요." : "보고서 사진을 찍어 올려 주세요.", link: "#reports" });
    }
    if (mode === "off") continue;
    // 지난달(아직 안 끝난 경우)과, 오늘이 말일이면 이번 달
    const months = [prevMonth(thisMonth)]; if (today === lastDayOfMonth(thisMonth)) months.push(thisMonth);
    for (const month of months) {
      if ((await db.doc(`closings/${p.id}-${month}`).get()).exists) continue;
      const { sm } = await recomputeMonth(p.id, month);
      if (!sm.confirmedNos.length && !sm.draftNos.length) continue;
      if (sm.readyToClose) {
        await closeMonthInternal(p.id, month, { by: "auto:monthEnd" }).catch((e) => logger.warn("auto close", e.message));
      } else if (month === thisMonth || +today.slice(8) <= 7) {
        const mref = db.doc(`reminders/${p.id}-${month}`);
        if ((await mref.get()).data()?.reminderSentOn === today) continue;
        const nos = [...sm.missingNos].map((n) => `제${n}차`).join(", ");
        await pushSafe(await staffOf(p.id), { title: `${p.name} ${monthLabel(month)} 미확정 회차`, body: `월례보고서를 보내려면 확정해 주세요: ${nos}`, link: "#reports" });
        if ((p.mail?.remindTo || []).length) await db.collection("mail").add({ to: p.mail.remindTo, message: {
          subject: `[레지오] ${p.name} ${monthLabel(month)} 미확정 회차 알림`,
          html: `<p>${p.name} 쁘레시디움 ${monthLabel(month)} 월례보고서를 보내려면 다음 회차를 확정해 주세요: <b>${[...sm.missingNos].map((n) => `제${n}차`).join(", ")}</b></p>${APP_URL.value() ? `<p><a href="${APP_URL.value()}">앱 열기</a></p>` : ""}`,
        } });
        await mref.set({ reminderSentOn: today }, { merge: true });
      }
    }
  }
});
