import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.quotexbert.app',
  appName: 'QuoteXbert',
  webDir: 'mobile-shell',
  server: {
    // Existing remote-web preview; not a production-ready Capacitor deployment.
    url: 'https://www.quotexbert.com',
    cleartext: false,
    errorPath: 'index.html'
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      backgroundColor: "#f87171",
      showSpinner: false
    }
  }
};

export default config;
