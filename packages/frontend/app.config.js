// App variant — lets a development build sit next to the production app on the
// SAME device by giving it a distinct applicationId/bundleId + name. Build the
// dev variant with `APP_VARIANT=development` (e.g.
// `APP_VARIANT=development npx expo run:android`); production is the default.
// One public client id for the web bundle, this binary's OTA manifest and the OTA
// publish: `oxy-client.json` is read by constants/oxy.ts and publish-update.yml too.
const { clientId: OXY_CLIENT_ID } = require('./oxy-client.json');

const IS_DEV_VARIANT = process.env.APP_VARIANT === 'development';
const APP_ID = IS_DEV_VARIANT ? 'sh.inbo.app.dev' : 'sh.inbo.app';
const APP_NAME = IS_DEV_VARIANT ? 'Inbosh (Dev)' : 'Inbosh by Oxy';

module.exports = {
  expo: {
    name: APP_NAME,
    slug: 'inbox',
    // The OTA compatibility boundary (withOxyUpdates, runtime policy
    // `appVersion`) and the source of the derived store build number
    // (@oxy.so/app-preset: 1.2.3 → 1002003). Bump it for any native change: the
    // next push to main releases a new Android binary (`android-release.yml`).
    version: '1.2.0',
    orientation: 'portrait',
    icon: './assets/images/icon.png',
    scheme: 'inbox',
    userInterfaceStyle: 'automatic',
    android: {
      adaptiveIcon: {
        backgroundColor: '#FFFFFF',
        foregroundImage: './assets/images/adaptive-icon-foreground.png',
        backgroundImage: './assets/images/adaptive-icon-background.png',
      },
      softwareKeyboardLayoutMode: 'resize',
      package: APP_ID,
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: APP_ID,
    },
    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },
    plugins: [
      ['expo-router', { asyncRoutes: { web: false } }],
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#ffffff',
          dark: {
            backgroundColor: '#000000',
          },
        },
      ],
      [
        'expo-build-properties',
        {
          android: {
            enableProguardInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            useLegacyPackaging: true,
            gifEnabled: false,
            webpEnabled: false,
          },
        },
      ],
      'expo-font',
      'expo-image',
      'expo-secure-store',
      'expo-sharing',
      'expo-web-browser',
      ['expo-audio', { enableBackgroundPlayback: false }],
      [
        'react-native-audio-api',
        {
          iosMicrophonePermission: 'Allow Inbosh to hear what you dictate and say to Gemies.',
          iosBackgroundMode: false,
          androidForegroundService: false,
          androidPermissions: ['android.permission.RECORD_AUDIO'],
        },
      ],
      'expo-status-bar',
      '@oxy.so/services/plugins/withOxySharedPermissions',
      ['@oxy.so/app-preset/plugin/withOxyUpdates', { clientId: OXY_CLIENT_ID }],
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },
    extra: {
      router: {},
      eas: {
        projectId: '',
      },
    },
    owner: 'oxyhq',
  },
};
