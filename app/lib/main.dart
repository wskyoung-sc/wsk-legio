// 레지오 주회 관리 — 앱 껍데기
//
// 화면(콘텐츠)은 모두 웹(Firebase Hosting)을 그대로 보여 주고,
// 앱은 웹에서 하기 어려운 것만 맡아요.
//   1. Google 로그인: 앱이 로그인해서 Google ID 토큰을 웹에 넘기면, 웹이 Firebase 에 로그인
//   2. 푸시 알림(FCM): 토큰을 웹에 넘기면 웹이 Firestore pushTokens 에 저장 → Functions 가 발송
//   3. 카메라: 웹의 <input type=file capture> 를 앱의 카메라·앨범으로 연결
//
// 웹 ↔ 앱 통신: window.flutter_inappwebview.callHandler("googleLogin" | "googleLogout" | "pushToken")
// 웹은 User-Agent 의 "LegioApp/" 으로 앱 안인지 알아요.
//
// 빌드할 때 --dart-define 으로 받는 값 (GitHub Actions 가 Firebase 설정 파일에서 꺼내 넣음)
import 'dart:async';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:permission_handler/permission_handler.dart';

const appUrl = String.fromEnvironment('APP_URL', defaultValue: 'https://legio-app.web.app');
const fbApiKey = String.fromEnvironment('FB_API_KEY');
const fbAppId = String.fromEnvironment('FB_APP_ID');
const fbSenderId = String.fromEnvironment('FB_SENDER_ID');
const fbProjectId = String.fromEnvironment('FB_PROJECT_ID');
const fbStorageBucket = String.fromEnvironment('FB_STORAGE_BUCKET');
const fbIosBundleId = String.fromEnvironment('FB_IOS_BUNDLE_ID');
// iOS 용 OAuth 클라이언트 ID (GoogleService-Info.plist 의 CLIENT_ID)
const googleIosClientId = String.fromEnvironment('GOOGLE_IOS_CLIENT_ID');
// 웹 OAuth 클라이언트 ID (google-services.json 의 client_type 3). 이 값이 있어야 ID 토큰이 나와요.
const googleServerClientId = String.fromEnvironment('GOOGLE_SERVER_CLIENT_ID');

const _channel = AndroidNotificationChannel('legio', '레지오 알림',
    description: '주회 보고·월례보고서 알림', importance: Importance.high);
final _local = FlutterLocalNotificationsPlugin();

// 알림을 눌렀을 때 열 화면(#reports 같은 해시)
final _openLink = StreamController<String>.broadcast();
String? _pendingLink;

@pragma('vm:entry-point')
Future<void> _onBackgroundMessage(RemoteMessage m) async {
  // 백그라운드 알림은 시스템이 표시해요. 여기서는 할 일 없음.
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  var firebaseOk = false;
  try {
    if (fbApiKey.isNotEmpty) {
      await Firebase.initializeApp(
        options: const FirebaseOptions(
          apiKey: fbApiKey,
          appId: fbAppId,
          messagingSenderId: fbSenderId,
          projectId: fbProjectId,
          storageBucket: fbStorageBucket == '' ? null : fbStorageBucket,
          iosBundleId: fbIosBundleId == '' ? null : fbIosBundleId,
        ),
      );
      firebaseOk = true;
    }
  } catch (e) {
    debugPrint('Firebase init: $e');
  }
  if (firebaseOk) {
    FirebaseMessaging.onBackgroundMessage(_onBackgroundMessage);
    await _setupNotifications();
  }
  try {
    await GoogleSignIn.instance.initialize(
      clientId: googleIosClientId == '' ? null : googleIosClientId,
      serverClientId: googleServerClientId == '' ? null : googleServerClientId,
    );
  } catch (e) {
    debugPrint('GoogleSignIn init: $e');
  }
  runApp(LegioApp(pushReady: firebaseOk));
}

Future<void> _setupNotifications() async {
  await _local.initialize(
    settings: const InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: DarwinInitializationSettings(
          requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
    ),
    onDidReceiveNotificationResponse: (r) {
      if ((r.payload ?? '').isNotEmpty) _openLink.add(r.payload!);
    },
  );
  await _local
      .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
      ?.createNotificationChannel(_channel);
  // iOS: 앱을 보고 있을 때도 배너 표시
  await FirebaseMessaging.instance
      .setForegroundNotificationPresentationOptions(alert: true, badge: true, sound: true);
  // Android: 앱을 보고 있을 때 온 알림은 직접 띄움
  FirebaseMessaging.onMessage.listen((m) {
    final n = m.notification;
    if (n == null || !Platform.isAndroid) return;
    _local.show(
      id: m.hashCode,
      title: n.title,
      body: n.body,
      notificationDetails: NotificationDetails(
        android: AndroidNotificationDetails(_channel.id, _channel.name,
            channelDescription: _channel.description, importance: Importance.high, priority: Priority.high),
      ),
      payload: m.data['link'] as String?,
    );
  });
  FirebaseMessaging.onMessageOpenedApp.listen((m) => _openLink.add((m.data['link'] as String?) ?? ''));
  final first = await FirebaseMessaging.instance.getInitialMessage();
  if (first != null) _pendingLink = (first.data['link'] as String?) ?? '';
}

class LegioApp extends StatelessWidget {
  const LegioApp({super.key, required this.pushReady});
  final bool pushReady;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '레지오',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: const Color(0xFF0A0A0A), useMaterial3: true),
      home: WebShell(pushReady: pushReady),
    );
  }
}

class WebShell extends StatefulWidget {
  const WebShell({super.key, required this.pushReady});
  final bool pushReady;
  @override
  State<WebShell> createState() => _WebShellState();
}

class _WebShellState extends State<WebShell> {
  InAppWebViewController? _web;
  StreamSubscription<String>? _linkSub;
  bool _loading = true;
  String? _error;

  Uri _urlFor(String link) {
    final base = Uri.parse(appUrl);
    final hash = link.startsWith('#') ? link.substring(1) : link;
    return hash.isEmpty ? base : base.replace(fragment: hash);
  }

  @override
  void initState() {
    super.initState();
    _linkSub = _openLink.stream.listen((l) => _web?.loadUrl(urlRequest: URLRequest(url: WebUri(_urlFor(l).toString()))));
    _askPermissions();
  }

  Future<void> _askPermissions() async {
    // 처음 한 번: 카메라(보고서 사진), 알림
    if (Platform.isAndroid) await Permission.camera.request();
    if (widget.pushReady) await FirebaseMessaging.instance.requestPermission();
  }

  @override
  void dispose() {
    _linkSub?.cancel();
    super.dispose();
  }

  Future<Map<String, dynamic>> _googleLogin() async {
    try {
      final acct = await GoogleSignIn.instance.authenticate();
      final idToken = acct.authentication.idToken;
      if (idToken == null) return {'error': 'Google ID 토큰을 받지 못했어요. 앱 설정(웹 클라이언트 ID)을 확인해 주세요.'};
      return {'idToken': idToken, 'email': acct.email};
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled) return {'error': 'cancelled'};
      return {'error': '로그인하지 못했어요 (${e.code.name}). ${e.description ?? ''}'.trim()};
    } catch (e) {
      return {'error': '로그인하지 못했어요. $e'};
    }
  }

  Future<Map<String, dynamic>> _pushToken() async {
    if (!widget.pushReady) return {};
    try {
      if (Platform.isIOS) {
        // iOS 는 APNs 토큰이 먼저 있어야 FCM 토큰이 나와요
        for (var i = 0; i < 10 && await FirebaseMessaging.instance.getAPNSToken() == null; i++) {
          await Future.delayed(const Duration(milliseconds: 500));
        }
      }
      final t = await FirebaseMessaging.instance.getToken();
      return {'token': t, 'platform': Platform.isIOS ? 'ios' : 'android'};
    } catch (e) {
      return {'error': '$e'};
    }
  }

  @override
  Widget build(BuildContext context) {
    final start = _pendingLink != null ? _urlFor(_pendingLink!) : Uri.parse(appUrl);
    _pendingLink = null;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop) return;
          if (await _web?.canGoBack() ?? false) {
            _web!.goBack();
          } else {
            SystemNavigator.pop();
          }
        },
        child: Scaffold(
          backgroundColor: const Color(0xFFF0F0F0),
          body: SafeArea(
            bottom: false,
            child: Stack(children: [
              InAppWebView(
                initialUrlRequest: URLRequest(url: WebUri(start.toString())),
                initialSettings: InAppWebViewSettings(
                  applicationNameForUserAgent: 'LegioApp/1.0',
                  javaScriptEnabled: true,
                  mediaPlaybackRequiresUserGesture: false,
                  allowsInlineMediaPlayback: true,
                  supportZoom: false,
                  transparentBackground: true,
                ),
                onWebViewCreated: (c) {
                  _web = c;
                  c.addJavaScriptHandler(handlerName: 'googleLogin', callback: (_) => _googleLogin());
                  c.addJavaScriptHandler(
                      handlerName: 'googleLogout',
                      callback: (_) async {
                        try {
                          await GoogleSignIn.instance.signOut();
                        } catch (_) {}
                        return {'ok': true};
                      });
                  c.addJavaScriptHandler(handlerName: 'pushToken', callback: (_) => _pushToken());
                },
                onPermissionRequest: (c, req) async =>
                    PermissionResponse(resources: req.resources, action: PermissionResponseAction.GRANT),
                onLoadStop: (c, url) => setState(() {
                  _loading = false;
                  _error = null;
                }),
                onReceivedError: (c, req, err) {
                  if (req.isForMainFrame ?? true) setState(() => _error = err.description);
                },
              ),
              if (_loading) const Center(child: CircularProgressIndicator()),
              if (_error != null)
                Container(
                  color: const Color(0xFFF0F0F0),
                  alignment: Alignment.center,
                  padding: const EdgeInsets.all(32),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    const Text('연결할 수 없어요', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 8),
                    const Text('인터넷 연결을 확인하고 다시 시도해 주세요.', textAlign: TextAlign.center),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: () {
                        setState(() => _error = null);
                        _web?.reload();
                      },
                      child: const Text('다시 시도'),
                    ),
                  ]),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}
