import 'package:flutter_test/flutter_test.dart';
import 'package:legio/main.dart';

void main() {
  test('기본 앱 주소', () {
    expect(appUrl.startsWith('https://'), isTrue);
  });
}
