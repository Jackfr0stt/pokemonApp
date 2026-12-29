// mGBA sync talks plain HTTP to a PC on the local network. Release builds block
// that by default, so allow it.
const { withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

module.exports = function withLocalHttp(config) {
  config = withAndroidManifest(config, cfg => {
    cfg.modResults.manifest.application[0].$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
  return withInfoPlist(config, cfg => {
    cfg.modResults.NSAppTransportSecurity = { ...cfg.modResults.NSAppTransportSecurity, NSAllowsLocalNetworking: true };
    cfg.modResults.NSLocalNetworkUsageDescription = 'Connects to mGBA on your PC to update your box.';
    return cfg;
  });
};
