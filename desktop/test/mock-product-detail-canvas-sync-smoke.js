const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const devUrl = process.env.CREATE_CANVAS_DEV_URL || "http://127.0.0.1:3004";
const imagePath = path.resolve(__dirname, "..", "assets", "icon.png");

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "create-product-detail-canvas-sync-"));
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
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.waitForLoadState("domcontentloaded");
    await page.getByTestId("create-login-form").waitFor({ timeout: 15000 });
    await page.locator("input[type=text]").click();
    await page.keyboard.type("mock@example.com");
    await page.locator("input[type=password]").click();
    await page.keyboard.type("test");
    await page.locator("button[type=submit]").click();
    await page.getByTestId("image-workbench").waitFor({ timeout: 30000 });

    await page.locator('a[href="/product-detail"]').first().click();
    await page.waitForFunction(() => location.pathname === "/product-detail", null, { timeout: 15000 });
    const workbench = page.getByTestId("product-detail-workbench");
    await workbench.waitFor({ timeout: 15000 });
    await workbench.getByRole("main").getByRole("button", { name: "新建详情页", exact: true }).click();

    const buffer = fs.readFileSync(imagePath);
    await workbench.locator('input[type=file][accept="image/*"]').first().setInputFiles([
      { name: "01-main.png", mimeType: "image/png", buffer },
      { name: "02-detail.png", mimeType: "image/png", buffer },
      { name: "03-scene.png", mimeType: "image/png", buffer },
    ]);
    await workbench.locator("[data-composer-attachments]").waitFor({ state: "visible", timeout: 15000 });
    const attachmentCount = await workbench.locator("[data-composer-attachments] [data-remove-attachment]").count();
    if (attachmentCount < 3) throw new Error(`expected 3 selected images, got ${attachmentCount}`);

    await workbench.getByRole("button", { name: "项目工作区", exact: true }).click();

    await workbench.getByRole("button", { name: "按图片顺序生成", exact: true }).click();
    await page.getByText("已按 3 张图片顺序生成详情页分镜", { exact: true }).waitFor({ timeout: 15000 });
    await workbench.getByRole("button", { name: "在画布中打开", exact: true }).click();
    await page.waitForURL(/\/canvas\/[^/]+/, { timeout: 20000 });
    await page.getByText(/商品详情页/).first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    const canvasNodes = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open("infinite-canvas");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const value = await new Promise((resolve, reject) => {
        const tx = db.transaction("app_state", "readonly");
        const request = tx.objectStore("app_state").get("scope:legacy-user-1001:infinite-canvas:canvas_store");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const persisted = typeof value === "string" ? JSON.parse(value) : value;
      const projects = persisted?.state?.projects || [];
      return projects.flatMap((project) => project.nodes || []).filter((node) => node.metadata?.productDetailProjectId);
    });
    const pageNodes = canvasNodes.filter((node) => node.type === "image" && node.metadata?.productDetailPageId);
    const copyNodes = canvasNodes.filter((node) => node.type === "text" && node.metadata?.productDetailPageId);
    if (pageNodes.length !== 3 || copyNodes.length !== 3) throw new Error(`expected 3 image nodes and 3 copy nodes, got ${pageNodes.length}/${copyNodes.length}`);
    console.log("MOCK_PRODUCT_DETAIL_TO_CANVAS_SYNC_OK");
  } finally {
    if (errors.length) console.error("PAGE_ERRORS", errors.join(" | "));
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

