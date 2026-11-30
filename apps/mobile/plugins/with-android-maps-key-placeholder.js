const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * withAndroidMapsKeyPlaceholder
 *
 * Ghi Google Maps SDK key vào `AndroidManifest.xml` dưới dạng **manifest
 * placeholder** (`${googleMapsApiKey}`) thay vì ghi literal giá trị key.
 *
 * Vì sao không ghi literal?
 *  - Key client-side của Maps SDK không phải secret, nhưng repo này không
 *    commit giá trị thật của bất kỳ key nào (`.env` bị gitignore).
 *  - `android/` được commit, nên EAS Build KHÔNG chạy `expo prebuild`.
 *    Nếu chỉ dựa vào config plugin `react-native-maps`, manifest sẽ không
 *    có `com.google.android.geo.API_KEY` và bản đồ sẽ trắng.
 *  - Placeholder giải quyết cả hai: Gradle điền giá trị thật lúc build từ
 *    biến môi trường, và manifest trong git không chứa key.
 *
 * Giá trị thật do `android/app/build.gradle` nạp từ (theo thứ tự ưu tiên):
 *   1. `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` - cùng biến mà JS bundle dùng, để
 *      `isMapConfigured()` trong `src/lib/config.ts` khớp với manifest.
 *   2. `GOOGLE_MAPS_API_KEY` - EAS secret dự phòng.
 *
 * Plugin này giữ cho `prebuild` (chạy tay) và native đã commit luôn cho ra
 * cùng một kết quả, nên gate `check:mobile-native-sync` không báo lệch.
 */

const API_KEY_METADATA_NAME = 'com.google.android.geo.API_KEY';
const API_KEY_PLACEHOLDER = '${googleMapsApiKey}';

function withAndroidMapsKeyPlaceholder(config) {
  return withAndroidManifest(config, (config) => {
    const application = config.modResults?.manifest?.application?.[0];
    if (!application) {
      return config;
    }

    const existingMetaData = Array.isArray(application['meta-data'])
      ? application['meta-data']
      : [];

    // Bỏ mọi bản ghi cũ (kể cả bản literal do plugin `react-native-maps`
    // ghi ra) rồi ghi lại placeholder.
    application['meta-data'] = existingMetaData
      .filter((item) => item?.$?.['android:name'] !== API_KEY_METADATA_NAME)
      .concat([
        {
          $: {
            'android:name': API_KEY_METADATA_NAME,
            'android:value': API_KEY_PLACEHOLDER,
          },
        },
      ]);

    return config;
  });
}

module.exports = withAndroidMapsKeyPlaceholder;
