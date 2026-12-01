import type { ExpoConfig } from 'expo/config';

/**
 * app.config.ts - dynamic Expo config.
 *
 * Đọc các biến môi trường tại build-time:
 *  - APP_VARIANT: development | preview | staging | production (set bởi EAS)
 *  - EXPO_PUBLIC_API_BASE_URL: URL backend
 *  - EXPO_PUBLIC_SUPABASE_URL: Supabase project URL
 *
 * Lợi ích:
 *  - Cùng source code build cho nhiều môi trường chỉ bằng cách đổi env.
 *  - Bundle ID và tên app có thể khác nhau giữa dev/production.
 *  - Không cần sửa file JSON thủ công khi chuyển môi trường.
 */

const variant = process.env.APP_VARIANT ?? 'development';

const variantSettings: Record<
  string,
  { name: string; bundleSuffix: string; packageSuffix: string }
> = {
  development: { name: 'CareOnRoad (Dev)', bundleSuffix: '.dev', packageSuffix: '.dev' },
  preview: { name: 'CareOnRoad (Preview)', bundleSuffix: '.preview', packageSuffix: '.preview' },
  staging: { name: 'CareOnRoad (Staging)', bundleSuffix: '.staging', packageSuffix: '.staging' },
  production: { name: 'CareOnRoad', bundleSuffix: '', packageSuffix: '' },
};

const BASE_PACKAGE_ID = 'com.careonroad.app';

const settings = variantSettings[variant] ?? variantSettings.development;

/**
 * Google Maps SDK key.
 *
 * Ưu tiên `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` vì đó là biến mà Metro inline
 * vào JS bundle, nên `isMapConfigured()` trong `src/lib/config.ts` và
 * manifest luôn khớp nhau. `GOOGLE_MAPS_API_KEY` là EAS secret dự phòng cho
 * Gradle (`android/app/build.gradle` đọc cả hai).
 *
 * Vì Metro CHỈ inline biến `EXPO_PUBLIC_*`, nếu EAS chỉ có secret
 * `GOOGLE_MAPS_API_KEY` thì JS bundle sẽ không thấy key (Map tab hiện
 * "chưa cấu hình") dù Gradle vẫn nhúng được key vào manifest. Ta copy giá
 * trị sang biến `EXPO_PUBLIC_` ngay tại đây - `app.config.ts` được evaluate
 * trong cùng process với Metro lúc `expo export`/EAS Build, nên một secret
 * duy nhất là đủ cho CẢ manifest lẫn JS.
 *
 * Maps SDK key là key CLIENT-SIDE công khai (Google bắt buộc nhúng vào
 * app), bảo vệ bằng application restriction (package name + SHA-1).
 */
const googleMapsApiKey =
  process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ??
  process.env.GOOGLE_MAPS_API_KEY ??
  '';

if (
  googleMapsApiKey &&
  !process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY
) {
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = googleMapsApiKey;
}

/**
 * Goong Maptiles key (client-side).
 *
 * Key Maptiles KHÔNG phải secret: nó bị giới hạn theo domain / tầng sử dụng
 * và được phép xuất hiện trong JS bundle — giống hệt Google Maps SDK key cũ.
 * Ngược lại, `GOONG_API_KEY` (REST) là secret backend-only và KHÔNG BAO GIỜ
 * được đưa vào bundle mobile.
 *
 * Vì Metro CHỈ inline biến `EXPO_PUBLIC_*`, ta copy giá trị sang biến
 * `EXPO_PUBLIC_` ngay tại đây. `app.config.ts` được evaluate trong cùng
 * process với Metro lúc `expo export`/EAS Build, nên một secret duy nhất là
 * đủ cho JS bundle.
 *
 * Bản đồ Goong KHÔNG cần ghi key vào `AndroidManifest.xml`: style vector được
 * tải bằng URL có query `api_key`, nên toàn bộ cấu hình nằm ở tầng JS.
 */
const goongMapTilesKey =
  process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY ?? process.env.GOONG_MAPTILES_KEY ?? '';

if (goongMapTilesKey && !process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY) {
  process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = goongMapTilesKey;
}

const config: ExpoConfig = {
  name: settings.name,
  slug: 'careonroad-mobile',
  version: '1.0.3',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  // URL scheme cho deep-link (vd: careonroad://auth/callback).
  // Supabase OAuth redirect về scheme này sau khi user đăng nhập Google.
  scheme: ['careonroad'],
  icon: './assets/logo.png',
  ios: {
    supportsTablet: false,
    bundleIdentifier: `${BASE_PACKAGE_ID}${settings.bundleSuffix}`,
    infoPlist: {
      NSCameraUsageDescription:
        'CareOnRoad needs camera to take photos of motorcycle issues',
      NSLocationWhenInUseUsageDescription:
        'CareOnRoad needs location to find nearby mechanics',
      // Background location là optional; chỉ bật khi BE có opt-in flow
      // cho live tracking khi app ở background. Hiện tại FE chỉ dùng
      // foreground watch.
      NSLocationAlwaysAndWhenInUseUsageDescription:
        'CareOnRoad uses background location to keep your live tracking accurate when the app is not in the foreground.',
      NSPhotoLibraryUsageDescription:
        'CareOnRoad needs photo library to send issue photos',
      NSMicrophoneUsageDescription:
        'CareOnRoad uses the microphone so you can describe your motorcycle problem by voice instead of typing.',
    },
  },
  android: {
    adaptiveIcon: {
      foregroundImage: './assets/logo.png',
      backgroundColor: '#16202f',
    },
    // Lưu ý: Khi EAS build phát hiện folder `android/` tồn tại, nó sẽ bỏ qua
    // giá trị `package` ở đây và dùng `applicationId`/`namespace` trong
    // `android/app/build.gradle`. Giá trị dưới đây vẫn cần khớp để Expo Go
    // (chạy JS-only) hoạt động đúng.
    package: BASE_PACKAGE_ID,
    versionCode: 8,
    permissions: [
      'ACCESS_FINE_LOCATION',
      'ACCESS_COARSE_LOCATION',
      'POST_NOTIFICATIONS',
    ],
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
    // Intent filter để Android nhận deep-link scheme careonroad://
    // (vd: careonroad://auth/callback từ Google OAuth redirect).
    // Lưu ý Android 11+ (API 30+) yêu cầu cả scheme + host/pathPrefix rõ ràng
    // để intent filter hoạt động chính xác; chỉ khai báo scheme có thể bị
    // OS bỏ qua khi app không ở foreground.
    intentFilters: [
      {
        action: 'VIEW',
        category: ['DEFAULT', 'BROWSABLE'],
        data: [
          { scheme: 'careonroad', host: 'auth' },
          { scheme: 'careonroad', host: 'auth', pathPrefix: '/callback' },
        ],
      },
    ],
  },
  web: {
    bundler: 'metro',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-font',
    // MapLibre (Goong Maps). Plugin này KHÔNG cần `expo prebuild` để hoạt
    // động: MapLibre được autolink qua Gradle/ CocoaPods, và `android/` đã
    // được commit nên EAS Build KHÔNG chạy prebuild — autolinking vẫn chạy vì
    // nó nằm trong bước Gradle của chính project.
    //
    // Bản đồ Goong tải style vector bằng URL, nên KHÔNG cần ghi key vào
    // AndroidManifest.xml (khác với Google Maps SDK key).
    '@maplibre/maplibre-react-native',
    // `microphonePermission` KHÔNG được đặt `false` ở đây: Expo block
    // `android.permission.RECORD_AUDIO` khi option đó là `false`, và điều đó
    // cũng gỡ quyền mic mà voice chatbot (`expo-audio`) cần dùng. Truyền
    // chuỗi mô tả để KHÔNG block, còn `expo-audio` vẫn là nguồn khai báo
    // quyền thu âm.
    ['expo-image-picker', { microphonePermission: 'CareOnRoad does not record video.' }],
    ['expo-splash-screen', { image: './assets/logo.png', resizeMode: 'contain', backgroundColor: '#16202f' }],
    // Push notification: cần icon mặc định + kênh Android notification.
    ['expo-notifications', { defaultChannel: 'default' }],
    // Voice chatbot: cần micro để ghi WAV cho backend ASR.
    // `recordAudioAndroid: true` → thêm `android.permission.RECORD_AUDIO`.
    // `enableBackgroundPlayback: false` → KHÔNG thêm foreground service
    // media playback (app không phát nhạc nền).
    [
      'expo-audio',
      {
        microphonePermission:
          'CareOnRoad uses the microphone so you can describe your motorcycle problem by voice instead of typing.',
        recordAudioAndroid: true,
        enableBackgroundRecording: false,
        enableBackgroundPlayback: false,
      },
    ],
    // Bản đồ (Google Maps SDK cho Android + iOS).
    // Key này KHÔNG phải secret - Google bắt buộc nhúng nó vào
    // AndroidManifest.xml / Info.plist. Bảo vệ nó bằng application restriction
    // (package name + SHA-1).
    //
    // Vì `android/` được commit nên EAS Build KHÔNG chạy `expo prebuild`,
    // nên config plugin `react-native-maps` sẽ không được áp dụng lúc build.
    // Vì vậy Android dùng manifest placeholder `${googleMapsApiKey}`:
    // `android/app/build.gradle` điền giá trị thật lúc Gradle build từ
    // `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` / `GOOGLE_MAPS_API_KEY`.
    //
    // THỨ TỰ PLUGIN: Expo xây mod chain theo cơ chế `nextMod`, nên plugin
    // đăng ký SAU trong mảng sẽ chạy TRƯỚC (đã kiểm chứng bằng
    // `expo config --type introspect`). Plugin `react-native-maps` xoá thẻ
    // `com.google.android.geo.API_KEY` khi `androidGoogleMapsApiKey` rỗng, nên
    // nó phải chạy trước; plugin placeholder đăng ký trước sẽ chạy sau và ghi
    // lại thẻ. Đây là lý do placeholder nằm TRƯỚC `react-native-maps` trong
    // mảng. Test `src/lib/__tests__/map-config.test.mts` compile mod chain thật
    // để chốt hành vi này mà không đụng vào thư mục native.
    './plugins/with-android-maps-key-placeholder',
    [
      'react-native-maps',
      {
        // Android: để rỗng. Manifest đã commit nên không được ghi literal
        // key vào file; placeholder ở trên lo việc nhúng key cho Android.
        androidGoogleMapsApiKey: '',
        // iOS: chưa có thư mục `ios/` trong repo, key được ghi vào Info.plist
        // lúc prebuild nên dùng giá trị literal từ env.
        iosGoogleMapsApiKey: googleMapsApiKey,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
    reactCompiler: false,
  },
  // Extra chứa metadata runtime (chỉ là debug info).
  extra: {
    appVariant: variant,
    eas: {
      // EAS project ID — được generate khi chạy `eas init`.
      // Cần thiết để EAS Build, Submit, Update liên kết với project này.
      projectId: 'a7a3588d-8b5d-4e94-a8d5-f366695fdfd9',
    },
  },
};

export default config;
