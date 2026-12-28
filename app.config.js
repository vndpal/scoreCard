const APP_ENVIRONMENT = process.env.APP_ENV;
let AndroidGoogleServicesFile;

if (APP_ENVIRONMENT === "development") {
  AndroidGoogleServicesFile = process.env.GOOGLE_SERVICES_JSON_DEV;
} else if (APP_ENVIRONMENT === "preview") {
  AndroidGoogleServicesFile = process.env.GOOGLE_SERVICES_JSON;
} else if (APP_ENVIRONMENT === "testing") {
  AndroidGoogleServicesFile = process.env.GOOGLE_SERVICES_JSON;
} else {
  AndroidGoogleServicesFile =
    process.env.GOOGLE_SERVICES_JSON || "./google-services.json";
}

module.exports = {
  expo: {
    name: "ScoreCard",
    slug: "ScoreCard",
    version: "1.0.0",
    // Over the air updates only reach builds whose native code matches. The
    // fingerprint changes by itself whenever native code or permissions change.
    runtimeVersion: {
      policy: "fingerprint",
    },
    updates: {
      url: "https://u.expo.dev/a1bad669-b66a-4e6d-98e4-e9efd3472523",
    },
    orientation: "portrait",
    icon: "./assets/images/logo.png",
    scheme: "myapp",
    userInterfaceStyle: "automatic",
    splash: {
      image: "./assets/images/logo.png",
      resizeMode: "contain",
      backgroundColor: "#ffffff",
    },
    ios: {
      supportsTablet: true,
    },
    android: {
      adaptiveIcon: {
        foregroundImage: "./assets/images/logo.png",
        backgroundColor: "#ffffff",
      },
      googleServicesFile: AndroidGoogleServicesFile,
      package: "com.vndpal.ScoreCard",
    },
    web: {
      bundler: "metro",
      output: "static",
      favicon: "./assets/images/logo.png",
    },
    plugins: [
      "expo-router",
      ["expo-build-properties"],
      "@react-native-firebase/app",
      "@react-native-firebase/crashlytics",
      "expo-web-browser",
      [
        "expo-speech-recognition",
        {
          microphonePermission: "Allow ScoreCard to use the microphone so you can speak your questions.",
          speechRecognitionPermission: "Allow ScoreCard to turn your speech into text.",
          androidSpeechServicePackages: ["com.google.android.googlequicksearchbox"],
        },
      ],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      router: {
        origin: false,
      },
      eas: {
        projectId: "a1bad669-b66a-4e6d-98e4-e9efd3472523",
      },
    },
  },
};
