// 처음 한 번: 관리자 계정 등록 + 쁘레시디움·10·11월 확정 회차(1135~1143) 넣기
// 사용: node tools/seed.js 관리자@gmail.com [--project 프로젝트ID] [--no-data] [--data 파일.json]
//  - 실제 프로젝트: 먼저 `gcloud auth application-default login` (또는 서비스 계정 키 GOOGLE_APPLICATION_CREDENTIALS)
//  - 에뮬레이터: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/seed.js 나@gmail.com --project demo-legio
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { readFileSync, existsSync } from "node:fs";

const args = process.argv.slice(2);
const email = args.find((a) => a.includes("@"));
const pi = args.indexOf("--project"); const projectId = pi >= 0 ? args[pi + 1] : process.env.GCLOUD_PROJECT;
if (!email) { console.error("관리자 이메일을 넣으세요: node tools/seed.js you@gmail.com --project <id>"); process.exit(1); }
initializeApp(projectId ? { projectId } : undefined);
const db = getFirestore();
await db.doc(`allowlist/${email.toLowerCase()}`).set({ role: "admin", presidia: [] });
console.log("관리자 등록:", email);
if (!args.includes("--no-data")) {
  // --data 파일 > seed/data.json(개인정보라 저장소에는 없음) > seed/data.example.json(명단 없는 예시)
  const di = args.indexOf("--data");
  const cands = di >= 0 ? [new URL(args[di + 1], `file://${process.cwd()}/`)] : [new URL("../../seed/data.json", import.meta.url), new URL("../../seed/data.example.json", import.meta.url)];
  const file = cands.find((u) => existsSync(u));
  if (!file) { console.error("데이터 파일이 없어요:", cands.map(String).join(", ")); process.exit(1); }
  console.log("데이터 파일:", file.pathname);
  const data = JSON.parse(readFileSync(file, "utf8"));
  const batch = db.batch();
  for (const [col, docs] of Object.entries(data)) for (const [id, d] of Object.entries(docs)) {
    const ref = db.doc(`${col}/${id}`);
    if (col === "reports") batch.set(ref, d); else batch.set(ref, d, { merge: true });
  }
  await batch.commit();
  console.log("기본 데이터:", Object.entries(data).map(([k, v]) => `${k} ${Object.keys(v).length}`).join(", "));
}
process.exit(0);
