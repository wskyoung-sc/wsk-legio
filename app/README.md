# 레지오 앱 (Flutter)

화면은 모두 웹(`APP_URL`, 기본 https://legio-app.web.app)을 보여 주고, 앱은 다음만 맡아요.

- Google 로그인 → ID 토큰을 웹에 넘김 (웹뷰 안에서는 Google 로그인 팝업이 막혀 있어서)
- 푸시 알림(FCM) 토큰 → 웹이 Firestore `pushTokens` 에 저장
- 카메라·앨범 → 웹의 사진 올리기 버튼

Firebase 설정은 빌드할 때 `--dart-define` 으로 넣어요 (`lib/main.dart` 맨 위 목록). GitHub Actions 가 비밀값 `GOOGLE_SERVICES_JSON` / `GOOGLE_SERVICE_INFO_PLIST` 에서 꺼내 넣어 줘요.

로컬 실행 예:
```bash
flutter run --dart-define=APP_URL=https://legio-app.web.app --dart-define=FB_API_KEY=... --dart-define=FB_APP_ID=... \
  --dart-define=FB_SENDER_ID=... --dart-define=FB_PROJECT_ID=legio-app --dart-define=GOOGLE_SERVER_CLIENT_ID=....apps.googleusercontent.com
```
