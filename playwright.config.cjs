const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/design',
  timeout: 30000,
  retries: 0,
  workers: 1,
  projects: [
    { name:'chromium', use:{browserName:'chromium'} },
    { name:'webkit-mobile', testMatch:['**/mobile.spec.cjs','**/session.spec.cjs'], use:{browserName:'webkit',viewport:{width:390,height:844},isMobile:true,hasTouch:true} },
  ],
  use: { baseURL: 'http://127.0.0.1:8765', viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' },
  webServer: {
    command: 'python classroom_server.py --host 127.0.0.1 --port 8765 --directory _site',
    url: 'http://127.0.0.1:8765/api/health',
    reuseExistingServer: !process.env.CI,
  },
});
