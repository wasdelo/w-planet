import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BootLoaderController, computeBootTargetPercent } from "../src/boot_loader.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");

test("computeBootTargetPercent progresses monotonically across boot phases", () => {
  const p0 = computeBootTargetPercent({});
  const pScene = computeBootTargetPercent({ sceneReady: true });
  const pData = computeBootTargetPercent({ sceneReady: true, dataReady: true });
  const pHalfAssets = computeBootTargetPercent({
    sceneReady: true,
    dataReady: true,
    itemsLoaded: 5,
    itemsTotal: 10,
  });
  const pAllAssets = computeBootTargetPercent({
    sceneReady: true,
    dataReady: true,
    assetsSettled: true,
    itemsLoaded: 10,
    itemsTotal: 10,
  });
  const pWarm = computeBootTargetPercent({
    sceneReady: true,
    dataReady: true,
    assetsSettled: true,
    warmupFrames: 3,
  });

  assert.equal(p0, 18);
  assert.equal(pScene, 28);
  assert.equal(pData, 40);
  assert.equal(pHalfAssets, 66);
  assert.equal(pAllAssets, 92);
  assert.equal(pWarm, 100);
});

test("BootLoaderController updates DOM monotonically, handles growing total, and dismisses at 100%", async () => {
  const classes = new Set();
  const overlayEl = {
    hidden: false,
    classList: {
      add(c) {
        classes.add(c);
      },
      has(c) {
        return classes.has(c);
      },
    },
  };
  const barEl = { style: { width: "" } };
  const percentEl = { textContent: "" };
  const statusEl = { textContent: "" };

  const ctrl = new BootLoaderController({
    overlayEl,
    barEl,
    percentEl,
    statusEl,
    holdAt100Ms: 0,
    fadeMs: 20,
  });

  assert.equal(percentEl.textContent, "18%");
  ctrl.markSceneReady();
  ctrl.tick(0.1);
  const afterScene = ctrl.displayPercent;
  assert.ok(afterScene > 18);

  ctrl.markDataReady();
  ctrl.onAssetStart(5, 10);
  ctrl.tick(0.2);
  const beforeTotalGrew = ctrl.displayPercent;

  // When new assets register and total grows, displayPercent must NEVER decrease
  ctrl.onAssetProgress(5, 25);
  ctrl.tick(0.05);
  assert.ok(ctrl.displayPercent >= beforeTotalGrew, "Display percent must be strictly monotonic");

  // Complete all assets and run warmup frames
  ctrl.onAssetProgress(25, 25);
  for (let i = 0; i < 60; i++) {
    ctrl.tick(0.05);
    if (ctrl.isReady()) break;
  }

  assert.equal(percentEl.textContent, "100%");
  assert.equal(barEl.style.width, "100.0%");
  assert.equal(statusEl.textContent, "Pronto");
  assert.equal(ctrl.isReady(), true);
  assert.equal(classes.has("is-hidden"), true);

  await new Promise((r) => setTimeout(r, 35));
  assert.equal(overlayEl.hidden, true);
  ctrl.dispose();
});

test("BootLoaderController safety timeout prevents stalling when assets fail or hang", () => {
  const ctrl = new BootLoaderController({
    maxWaitSeconds: 2.0,
    holdAt100Ms: 0,
  });

  for (let i = 0; i < 80; i++) {
    ctrl.tick(0.05);
    if (ctrl.isReady()) break;
  }

  assert.equal(ctrl.isReady(), true);
  assert.equal(ctrl.displayPercent, 100);
  ctrl.dispose();
});

test("web/assets/logo.png exists and index.html includes boot-loader markup", () => {
  const logoPath = path.join(WEB_DIR, "assets", "logo.png");
  assert.ok(fs.existsSync(logoPath), "Expected offline web/assets/logo.png");
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  assert.ok(html.includes('id="boot-loader"'));
  assert.ok(html.includes('src="/assets/logo.png"'));
  assert.ok(html.includes('id="boot-bar"'));
  assert.ok(html.includes('id="boot-percent"'));
});
