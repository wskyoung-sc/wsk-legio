# 레지오 주회 관리 (Firebase)

주회 끝나고 보고서 사진을 찍어 올리면 → Claude가 활동 보고(13번)·회계 보고(12번)를 정리 → 틀린 곳을 고치고 **확정** → 확정한 회차가 그 달에 자동 합산 → 그 달 회차가 모두 확정되고 월말이 되면 **HTML 월례보고서를 만들어 담당자에게 자동 메일**.

> **처음 설정은 [docs/SETUP.md](docs/SETUP.md)** 를 따라 하세요. Firebase 프로젝트 만들기 → GitHub 비밀값 넣기 → Actions 실행이면 끝나요.

## 저장소 구성

| 폴더 | 내용 | 자동화 (GitHub Actions) |
|---|---|---|
| `public/`, `shared/`, `functions/`, `*.rules` | 웹 화면 + 서버(Functions) + 보안 규칙 | `main` 에 올리면 Firebase 에 자동 배포 (`deploy.yml`) |
| `app/` | Flutter 앱: Google 로그인·푸시 알림·카메라만 앱이 하고, 화면은 웹을 그대로 보여 줌 | 안드로이드 APK 자동 빌드 → Releases (`app-android.yml`), 아이폰은 수동 (`app-ios.yml`) |
| `seed/` | 처음 데이터. 실제 단원·회차 데이터(`data.json`)는 개인정보라 저장소에 올리지 않음 | 관리자 등록 (`seed.yml`, 수동) |
| `docs/` | 설정 순서 | |

앱 ↔ 웹 연결: 웹은 User-Agent 의 `LegioApp/` 으로 앱 안인지 알고, `window.flutter_inappwebview.callHandler("googleLogin" | "googleLogout" | "pushToken")` 으로 앱에 로그인·푸시 토큰을 요청해요. 앱이 준 Google ID 토큰으로 웹이 Firebase 에 로그인하고, 푸시 토큰은 Firestore `pushTokens/{토큰}` 에 저장돼 Functions 가 알림을 보내요.

## 무엇이 들어 있나

| 부분 | 파일 | 하는 일 |
|---|---|---|
| 웹 화면 (Hosting) | `public/` | Google 로그인, 연간 회차 표, 사진 올리기·AI 정리·수정·확정, 월 합산·보고서 미리보기·인쇄, 꾸리아 집계, 설정 |
| 공통 로직 | `shared/core.js` | 활동 텍스트 파싱("미사 2, 묵주 25, 주모 8?"), 회계 검산, 월 합산, 월례보고서 HTML. 웹과 Functions가 같은 파일을 씀 |
| Cloud Functions | `functions/index.js` | `ocrReport`(Claude API로 사진 읽기), `onReportWritten`(저장·확정 때마다 월 합산 다시 계산), `closeMonth`/`resendMonthReport`/`reopenMonth`, `monthEndCheck`(매일 21:30 서울 시각 자동 마감·발송) |
| 사진 읽기 | `functions/lib/ocr.js` | Claude Opus 5.5, 이미지 + JSON 형식 고정 출력. 활동 칸은 세로(열 단위 위→아래)로 읽고, 결과란 내용도 같은 칸에 넣고, 불확실하면 "?" |
| 보안 규칙 | `firestore.rules`, `storage.rules` | 등록된 이메일만 사용. 관리자/편집자/보기 권한. 마감한 달은 수정 불가 |
| 처음 데이터 | `seed/data.json`, `functions/tools/seed.js` | 관리자 등록 + 쁘레시디움 4곳 + 자비의 모후 명단·일정 + 10·11월 확정 회차(1135~1143) |

## 데이터 구조 (Firestore)

- `allowlist/{이메일}` — `{ role: "admin"|"editor"|"viewer", presidia: [] }` (비면 전체)
- `config/app` — 꾸리아 이름, 집계 활동 항목
- `presidia/{pid}` — 이름, 장소, 시간, 영성지도신부, `members[{name, baptismal, role(단장·부단장·서기·회계·단원), appointed, active}]`, `schedule{연도:{weekday, firstNo, skips}}`, `mail{to, cc, remindTo, autoSend}`
- `reports/{pid}-{회차}` — `status: draft|confirmed`, `groups[{group, member, text}]`, `attendance.present`, `roster`(저장 당시 간부·단원), `acct{carry, offering, expenses, balance}`, `photos[{path}]`
- `months/{pid}-{YYYY-MM}` — Functions가 계산한 월 합산 (확정분만)
- `closings/{pid}-{YYYY-MM}` — 마감 기록, 보고서 HTML, 메일 상태
- `mail/{id}` — Trigger Email 확장이 읽어서 실제로 보냄

## 자동 발송 시점 (설정 → 자동 발송)

- **월말(기본)**: 매일 밤 9시 30분에 확인. 그 달 회합 일정의 모든 회차가 확정됐고 마지막 회합이 지났으면 마감·발송. 말일까지 미확정 회차가 있으면 "알림 받을 사람"에게 알림 메일(다음 달 7일까지).
- **즉시**: 그 달 마지막 회차를 확정하는 순간 발송.
- **끄기**: 월 합산 화면의 "마감하고 메일 보내기"로 직접.

---

## 직접 배포 (GitHub Actions 대신 내 컴퓨터에서 할 때)

필요한 것: Google 계정, Node.js 22, 터미널. Functions·스케줄러를 쓰려면 Firebase **Blaze(종량제) 요금제**가 필요해요 (소규모 사용이면 대부분 무료 한도 안).

### 1. Firebase 프로젝트 만들기
1. https://console.firebase.google.com 에서 프로젝트 만들기
   - 프로젝트 이름: `legio`
   - 프로젝트 ID: `legio-app` (ID는 6자 이상이어야 해서 `legio`만으로는 안 돼요. 이미 누가 쓰고 있으면 콘솔이 `legio-app-1a2b3` 처럼 바꿔 주니, 그때는 `.firebaserc`의 `legio-app`을 그 ID로 고쳐 주세요)
   - Blaze 요금제로 업그레이드
2. **Authentication** → 로그인 방법 → **Google** 사용 설정
3. **Firestore Database** 만들기 (위치: `asia-northeast3 (서울)`)
4. **Storage** 시작하기 (같은 위치)

### 2. 코드 받고 프로젝트 연결
```bash
npm install -g firebase-tools
firebase login
cd legio-app
# .firebaserc 에 이미 legio-app 으로 맞춰져 있어요. ID가 다르면 고치거나:
# firebase use --add
cd functions && npm install && cd ..
```

### 3. Claude API 키 넣기 (사진 읽기용)
https://platform.claude.com 에서 API 키를 만든 뒤:
```bash
firebase functions:secrets:set ANTHROPIC_API_KEY
# 프롬프트에 sk-ant-... 키 붙여넣기
```
키는 Google Secret Manager에 저장되고 코드·화면에는 나오지 않아요. 사진 정리 한 번에 대략 100~300원 정도 들어요(사진 장수·글씨 양에 따라 다름).

### 4. 메일 발송 확장 설치 (Trigger Email)
```bash
firebase ext:install firebase/firestore-send-email
```
물어보는 값:
- Collection path: `mail`
- SMTP connection URI: 예) Gmail이면 앱 비밀번호를 만들어 `smtps://보내는주소@gmail.com:앱비밀번호@smtp.gmail.com:465`
- Default FROM address: 보내는 주소
- Firestore 위치: `asia-northeast3`

### 5. 배포
```bash
npm run deploy          # = core.js 복사 + firebase deploy (Hosting, Functions, 규칙)
```
처음 배포 때 `APP_URL`(메일에 넣을 앱 주소, 예: `https://legio-app.web.app`)을 물어봐요.

### 6. 관리자 등록 + 기존 데이터 넣기 (한 번만)
```bash
gcloud auth application-default login      # 또는 서비스 계정 키
cd functions
node tools/seed.js 내구글계정@gmail.com --project legio-app
# 데이터 없이 관리자만: --no-data
```

### 7. 사용 시작
1. `https://legio-app.web.app` 접속 → Google 로그인
2. 설정 → 단원 명단(직책·임명일), 장소, **받는 사람 메일**, 자동 발송 방식 확인
3. 설정 → 사용자에 다른 간부 이메일 등록 (편집자)
4. 주회 보고 → 회차 누르기 → 사진 올리기 → **사진 정리(AI)** → 고치기 → **확정**

## 로컬에서 시험 (에뮬레이터)
```bash
echo "ANTHROPIC_API_KEY=sk-ant-..." > functions/.secret.local
npm run emulators                                   # http://127.0.0.1:5000
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node functions/tools/seed.js admin@example.com --project demo-legio
```
로컬에서는 로그인 화면에 "테스트 로그인" 버튼이 따로 보여요(배포 화면에는 안 보임).

## 테스트
```bash
npm test     # 활동 파싱, 2026 회차 일정, 10월·11월 합산이 기존 월례보고서와 같은지(잔액 27,000 / 21,000, 출석, 주요 합계), 임시저장 제외
```

## 웹 SDK 다시 빌드 (보통 필요 없음)
`public/vendor/firebase.js`는 Firebase 웹 SDK를 묶은 파일이에요. 버전을 올릴 때만 `npm run build:web`.
