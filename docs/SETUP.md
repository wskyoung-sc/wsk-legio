# Firebase · GitHub 연결 순서

처음 한 번만 하면 돼요. 그다음부터는 `main` 에 올리기만 하면 웹·서버가 자동 배포되고, 안드로이드 APK 도 자동으로 만들어져요.

- 앱 패키지 이름(안드로이드·아이폰 공통): **`kr.wsk.legio`**
- Firebase 프로젝트 ID: **`legio-app`** (다르게 만들어졌으면 6번의 변수 `FIREBASE_PROJECT_ID` 에 넣기)

---

## 1. Firebase 프로젝트 만들기 (https://console.firebase.google.com)

1. **프로젝트 추가** → 이름 `legio`, 프로젝트 ID `legio-app` (ID는 6자 이상이라 `legio` 만으로는 안 돼요)
2. 왼쪽 아래 **요금제 → Blaze(종량제)** 로 업그레이드 (서버 기능·예약 실행에 필요. 이 정도 사용량은 대부분 무료 한도 안)
3. **Authentication → 시작하기 → 로그인 방법 → Google → 사용 설정** (지원 이메일 선택)
4. **Firestore Database → 데이터베이스 만들기** → 위치 `asia-northeast3 (서울)` → 프로덕션 모드
5. **Storage → 시작하기** → 같은 위치

## 2. Firebase 에 앱 3개 등록 (프로젝트 설정 ⚙ → 일반 → 내 앱 → 앱 추가)

| 종류 | 입력할 값 | 받는 파일 |
|---|---|---|
| 웹 `</>` | 앱 닉네임 `legio-web`, **Firebase 호스팅도 설정** 체크 | 없음 (다음만 누르기) |
| Android | 패키지 이름 `kr.wsk.legio`, SHA-1 은 7번에서 나중에 추가 | `google-services.json` |
| Apple(iOS) | 번들 ID `kr.wsk.legio` | `GoogleService-Info.plist` |

> 받는 파일은 4번에서 GitHub 비밀값에 **내용 그대로** 붙여넣어요. SHA-1 을 추가하거나 Google 로그인을 켠 뒤에는 파일을 **다시 받아** 비밀값을 바꿔 주세요.

## 3. 배포용 서비스 계정 키 만들기 (https://console.cloud.google.com → 프로젝트 `legio-app` 선택)

1. **IAM 및 관리자 → 서비스 계정 → 서비스 계정 만들기** → 이름 `github-deploy`
2. 역할 추가:
   - Firebase 관리자 (Firebase Admin)
   - Cloud Functions 관리자
   - 서비스 계정 사용자
   - Secret Manager 관리자
   - 편집자 (Editor)
3. 만든 계정 → **키 → 키 추가 → 새 키 만들기 → JSON** → 파일이 내려받아져요 (이 파일은 다른 곳에 올리지 마세요)

## 4. GitHub 비밀값 넣기

저장소 **Settings → Secrets and variables → Actions → New repository secret**

| 이름 | 넣는 내용 | 필수 |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | 3번 JSON 파일 내용 전체 | 필수 |
| `ANTHROPIC_API_KEY` | Claude API 키 (`sk-ant-…`, https://platform.claude.com) | 사진 정리용 |
| `GOOGLE_SERVICES_JSON` | `google-services.json` 내용 전체 | 안드로이드 |
| `GOOGLE_SERVICE_INFO_PLIST` | `GoogleService-Info.plist` 내용 전체 | 아이폰 |
| `ANDROID_KEYSTORE_BASE64` / `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_ALIAS` | 안드로이드 서명 키 (아래 참고) | 안드로이드 로그인 |

**Variables 탭** (필요할 때만)

| 이름 | 값 |
|---|---|
| `FIREBASE_PROJECT_ID` | 프로젝트 ID 가 `legio-app` 이 아닐 때 |
| `GOOGLE_WEB_CLIENT_ID` | 보통 필요 없음 (안드로이드에서 "웹 클라이언트 ID 를 찾지 못했어요" 경고가 날 때만). Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → "Web client (auto created by Google Service)" 의 클라이언트 ID |
| `APP_URL` | 앱 주소를 바꿀 때만 (기본 `https://legio-app.web.app`) |

**안드로이드 서명 키**: Google 로그인은 서명 키 지문(SHA-1)을 Firebase 에 등록해야 동작해서, 매번 같은 키로 서명해야 해요. 키 파일(.jks)을 base64 로 바꾼 값을 `ANDROID_KEYSTORE_BASE64` 에 넣어요.

```bash
keytool -genkeypair -v -keystore legio.jks -alias legio -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 legio.jks      # 이 출력이 ANDROID_KEYSTORE_BASE64
```

## 5. 메일 보내기 확장 설치 (Firebase 콘솔 → Extensions → Trigger Email from Firestore)

- Firestore 위치 `asia-northeast3`, 컬렉션 경로 `mail`
- SMTP: Gmail 이면 앱 비밀번호를 만들어 `smtps://보내는주소@gmail.com@smtp.gmail.com:465` 형식, 비밀번호 칸에 앱 비밀번호
- 기본 보낸 사람: 보내는 주소

## 6. 첫 배포

1. GitHub 저장소 **Actions → 웹·Functions 배포 → Run workflow** → **"ANTHROPIC_API_KEY 를 Firebase 에 넣기"** 체크 → 실행
   (처음엔 반드시 이렇게. 그다음부터는 `main` 에 올릴 때마다 자동)
2. **Actions → 관리자 등록·기본 데이터 → Run workflow** → 내 Google 이메일 입력, 데이터 선택
3. `https://legio-app.web.app` 접속 → Google 로그인 → 설정에서 명단·받는 사람 메일 확인

## 7. 안드로이드 앱 (APK)

1. **Actions → 안드로이드 APK → Run workflow** (그다음부터는 `app/` 이 바뀌면 자동)
2. 실행 결과 화면(Summary)에 나오는 **SHA1, SHA256** 을 Firebase → 프로젝트 설정 → Android 앱 → **디지털 지문 추가**
3. `google-services.json` 을 다시 받아 비밀값 `GOOGLE_SERVICES_JSON` 을 바꾸고 한 번 더 실행
4. 저장소 **Releases → "레지오 안드로이드 앱 (최신)"** 에서 휴대폰으로 `legio.apk` 를 받아 설치

## 8. 아이폰 앱

아이폰 앱은 Apple 개발자 계정(연 129,000원)이 있어야 설치할 수 있어요.

1. https://developer.apple.com → **Identifiers** 에 `kr.wsk.legio` 등록 (Push Notifications 켜기)
2. **Keys → APNs 키(.p8)** 만들기 → Firebase → 프로젝트 설정 → 클라우드 메시징 → Apple 앱 구성 → **APNs 인증 키 업로드** (키 ID, 팀 ID 같이 입력)
3. 배포 인증서(.p12)와 App Store 프로비저닝 프로필을 만들어 비밀값에 넣기
   - `IOS_DIST_CERT_P12_BASE64`, `IOS_DIST_CERT_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID`
   - TestFlight 자동 업로드까지 하려면 App Store Connect API 키: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`
4. **Actions → 아이폰 앱 → Run workflow** → TestFlight 로 단원들에게 배포
   (서명 비밀값이 없으면 컴파일 확인만 해요)

## 푸시 알림이 가는 때

| 언제 | 누구에게 | 내용 |
|---|---|---|
| 회합 날 밤 9시 30분, 그날 보고가 아직 없거나 임시저장 | 그 쁘레시디움 관리자·편집자 | "오늘 제N차 주회 — 보고서 사진을 찍어 올려 주세요" |
| 말일~다음 달 7일, 확정 안 된 회차가 있을 때 (하루 한 번) | 같음 | "N월 미확정 회차 — 확정해 주세요" |
| 월 마감·월례보고서 메일 발송 | 같음 | "N월 마감 — 월례보고서를 보냈어요" |

알림을 누르면 앱의 해당 화면이 열려요. 앱에서 로그인한 기기만 받아요(웹 브라우저는 안 받음).
