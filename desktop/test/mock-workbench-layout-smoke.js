const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const devUrl = process.env.CREATE_CANVAS_DEV_URL || "http://127.0.0.1:3003";

async function loginIfNeeded(page) {
  await page.waitForLoadState("domcontentloaded");
  await page.getByTestId("create-login-form").waitFor({ timeout: 15000 });
  await page.locator("input[type=text]").click();
  await page.keyboard.type("mock@example.com");
  await page.locator("input[type=password]").click();
  await page.keyboard.type("test");
  await page.locator("button[type=submit]").click();
  await page.getByTestId("image-workbench").waitFor({ timeout: 30000 });
}

async function assertLeftColumn(page, label) {
  const panels = page.locator('main section.workbench-split-grid > div:not([role="separator"])');
  await panels.nth(1).waitFor({ state: "visible", timeout: 15000 });
  const form = await panels.nth(0).boundingBox();
  const results = await panels.nth(1).boundingBox();
  if (!form || !results) throw new Error(`${label}: missing panel bounds`);
  if (form.x >= results.x) throw new Error(`${label}: left column is not first: ${JSON.stringify({ form, results })}`);
  if (Math.abs(form.y - results.y) > 20) throw new Error(`${label}: panels are not in the same row: ${JSON.stringify({ form, results })}`);
  if (results.x - form.x < 300) throw new Error(`${label}: columns are not visibly separated: ${JSON.stringify({ form, results })}`);
  console.log(`${label}_LEFT_COLUMN_OK`, JSON.stringify({ formX: form.x, resultsX: results.x, formY: form.y, resultsY: results.y }));
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "create-workbench-layout-"));
  const userData = path.join(root, "user-data");
  fs.mkdirSync(userData, { recursive: true });
  const app = await electron.launch({
    args: ["."],
    cwd: path.resolve(__dirname, ".."),
    executablePath: require("electron"),
    env: {
      ...process.env,
      CREATE_CANVAS_SMOKE: "1",
      CREATE_CANVAS_DEV_URL: devUrl,
      CREATE_CANVAS_USER_DATA_PATH: userData,
    },
  });
  try {
    const page = await app.firstWindow();
    const initialBounds = await app.evaluate(({ BrowserWindow, screen }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (!win) throw new Error("missing BrowserWindow");
      return { bounds: win.getBounds(), workArea: screen.getPrimaryDisplay().workArea };
    });
    if (initialBounds.bounds.x !== initialBounds.workArea.x || initialBounds.bounds.y !== initialBounds.workArea.y) {
      throw new Error(`window is not at the work-area origin: ${JSON.stringify(initialBounds)}`);
    }
    console.log("WORKBENCH_WINDOW_POSITION_OK", JSON.stringify(initialBounds));
    const consoleErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1100, 800));
    await loginIfNeeded(page);
    await page.waitForTimeout(300);
    await assertLeftColumn(page, "IMAGE_WORKBENCH");

    await page.goto(`${devUrl}/video`);
    await page.waitForFunction(() => location.pathname === "/video" && document.body.innerText.includes("视频工作台"), null, { timeout: 15000 });
    await page.waitForTimeout(300);
    await assertLeftColumn(page, "VIDEO_WORKBENCH");

    if (consoleErrors.length) throw new Error(`console errors: ${JSON.stringify(consoleErrors)}`);
    console.log("MOCK_WORKBENCH_LEFT_COLUMN_OK");
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
