/* global __dirname */
const path = require("path");

// Decides which app builds an over the air update can run on (the "fingerprint"
// runtime version policy in app.config.js).

// google-services.json is a secret that exists on the EAS builder but not where
// updates are published. Hashing it would make every update look incompatible.
const googleServicesFiles = [
  process.env.GOOGLE_SERVICES_JSON,
  process.env.GOOGLE_SERVICES_JSON_DEV,
  "google-services.json",
]
  .filter(Boolean)
  .map((file) =>
    path
      .relative(__dirname, path.resolve(__dirname, file))
      .split(path.sep)
      .join("/"),
  );

/** @type {import('expo/fingerprint').Config} */
const config = {
  ignorePaths: googleServicesFiles,
  // Neither of these affects the native app.
  sourceSkips: ["GitIgnore", "PackageJsonScriptsAll"],
};

module.exports = config;
