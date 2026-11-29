import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: "http://127.0.0.1:4187/Extsafe/", trace: "retain-on-failure" },
  workers: 3,
  webServer: {
    command: "npm run preview -w @extsafe/web -- --base /Extsafe/ --port 4187 --strictPort",
    url: "http://127.0.0.1:4187/Extsafe/",
    reuseExistingServer: false,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "mobile-webkit", use: { ...devices["iPhone 15"], defaultBrowserType: "webkit" } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" } },
  ],
});
