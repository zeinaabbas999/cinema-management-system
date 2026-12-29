import { defineConfig } from "@playwright/test";
import process from "node:process";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  use: { browserName: "chromium", headless: true, channel: process.env.PLAYWRIGHT_CHANNEL },
});
