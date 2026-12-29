// app.json holds the settings; this file only adds what cannot live in a public
// repository: Google's google-services.json, without which the Android app gets
// no notices (AUD-72). Expo keeps the file and gives its path to the build as
// GOOGLE_SERVICES_JSON. See docs/runbooks/avisos-no-telemovel.md.
module.exports = ({ config }) => {
  if (process.env.EAS_BUILD !== 'true') return config;
  const file = process.env.GOOGLE_SERVICES_JSON;
  const forStore = ['store', 'production'].includes(process.env.EAS_BUILD_PROFILE);
  if (!file && forStore && process.env.EAS_BUILD_PLATFORM === 'android') {
    throw new Error('GOOGLE_SERVICES_JSON is missing: this version would get no notices.');
  }
  return file ? { ...config, android: { ...config.android, googleServicesFile: file } } : config;
};
