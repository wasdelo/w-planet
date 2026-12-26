/**
 * Pure monotonic target percentage calculator for the w planet boot loader.
 */
export function computeBootTargetPercent(state = {}) {
  const sceneReady = Boolean(state.sceneReady);
  const dataReady = Boolean(state.dataReady);
  const assetsSettled = Boolean(state.assetsSettled);
  const itemsLoaded = Math.max(0, Number(state.itemsLoaded) || 0);
  const itemsTotal = Math.max(0, Number(state.itemsTotal) || 0);
  const warmupFrames = Math.max(0, Number(state.warmupFrames) || 0);

  let pct = 18;
  if (sceneReady) pct = 28;
  if (dataReady) pct = 40;

  if (dataReady) {
    if (assetsSettled) {
      pct = 92;
    } else if (itemsTotal > 0) {
      const ratio = Math.min(1, Math.max(0, itemsLoaded / itemsTotal));
      pct = 40 + ratio * 52;
    }
  }

  if (dataReady && assetsSettled) {
    const warmRatio = Math.min(1, warmupFrames / 3);
    pct = 92 + warmRatio * 8;
  }

  return Math.min(100, Math.max(12, pct));
}

export class BootLoaderController {
  constructor(options = {}) {
    this.overlayEl = options.overlayEl || null;
    this.barEl = options.barEl || null;
    this.percentEl = options.percentEl || null;
    this.statusEl = options.statusEl || null;

    this.displayPercent = Number.isFinite(options.initialPercent) ? options.initialPercent : 18;
    this.maxWaitSeconds = Number.isFinite(options.maxWaitSeconds) ? options.maxWaitSeconds : 12;
    this.holdAt100Ms = Number.isFinite(options.holdAt100Ms) ? options.holdAt100Ms : 220;
    this.fadeMs = Number.isFinite(options.fadeMs) ? options.fadeMs : 450;

    this.sceneReady = false;
    this.dataReady = false;
    this.assetsSettled = false;
    this.itemsLoaded = 0;
    this.itemsTotal = 0;
    this.warmupFrames = 0;

    this.elapsed = 0;
    this._elapsedSinceDataReady = 0;
    this._completed = false;
    this._dismissed = false;
    this._holdTimer = null;
    this._hideTimer = null;

    this._renderDom();
  }

  markSceneReady() {
    this.sceneReady = true;
  }

  markDataReady() {
    this.dataReady = true;
  }

  onAssetStart(loaded = 0, total = 0) {
    this.itemsLoaded = Math.max(this.itemsLoaded, Number(loaded) || 0);
    this.itemsTotal = Math.max(this.itemsTotal, Number(total) || 0);
  }

  onAssetProgress(loaded = 0, total = 0) {
    this.itemsLoaded = Math.max(this.itemsLoaded, Number(loaded) || 0);
    this.itemsTotal = Math.max(this.itemsTotal, Number(total) || 0);
    if (this.itemsTotal > 0 && this.itemsLoaded >= this.itemsTotal) {
      this.assetsSettled = true;
    }
  }

  onAssetError() {
    // Do not stall boot if an optional asset fails to load
    if (this.itemsTotal > 0 && this.itemsLoaded >= this.itemsTotal) {
      this.assetsSettled = true;
    }
  }

  attachLoadingManager(manager) {
    if (!manager) return;
    const prevStart = manager.onStart;
    const prevProgress = manager.onProgress;
    const prevLoad = manager.onLoad;
    const prevError = manager.onError;

    manager.onStart = (url, loaded, total) => {
      this.onAssetStart(loaded, total);
      if (typeof prevStart === "function") prevStart(url, loaded, total);
    };
    manager.onProgress = (url, loaded, total) => {
      this.onAssetProgress(loaded, total);
      if (typeof prevProgress === "function") prevProgress(url, loaded, total);
    };
    manager.onLoad = () => {
      this.assetsSettled = true;
      if (typeof prevLoad === "function") prevLoad();
    };
    manager.onError = (url) => {
      this.onAssetError();
      if (typeof prevError === "function") prevError(url);
    };
  }

  _currentStatusLabel() {
    if (this._completed) return "Pronto";
    if (this.dataReady && this.assetsSettled) return "Ottimizzazione grafica…";
    if (this.dataReady) return "Caricamento ecosistemi…";
    return "Preparazione pianeta…";
  }

  _renderDom() {
    const rounded = Math.min(100, Math.max(0, Math.round(this.displayPercent)));
    if (this.barEl) {
      this.barEl.style.width = `${this.displayPercent.toFixed(1)}%`;
    }
    if (this.percentEl) {
      this.percentEl.textContent = `${rounded}%`;
    }
    if (this.statusEl) {
      this.statusEl.textContent = this._currentStatusLabel();
    }
  }

  _dismiss() {
    if (this._dismissed) return;
    this._dismissed = true;
    if (this.overlayEl) {
      if (this.overlayEl.classList) {
        this.overlayEl.classList.add("is-hidden");
      }
      this._hideTimer = setTimeout(() => {
        if (this.overlayEl) {
          this.overlayEl.hidden = true;
        }
      }, this.fadeMs);
    }
  }

  tick(dt = 0.016) {
    if (this._completed) return;
    const safeDt = Math.min(0.1, Math.max(0, Number(dt) || 0));
    this.elapsed += safeDt;

    if (this.dataReady) {
      this._elapsedSinceDataReady += safeDt;
      if (!this.assetsSettled && this.itemsTotal === 0 && this._elapsedSinceDataReady >= 0.35) {
        this.assetsSettled = true;
      }
    }

    if (this.elapsed >= this.maxWaitSeconds) {
      this.sceneReady = true;
      this.dataReady = true;
      this.assetsSettled = true;
    }

    if (this.dataReady && this.assetsSettled) {
      this.warmupFrames = Math.min(3, this.warmupFrames + 1);
    }

    const target = computeBootTargetPercent({
      sceneReady: this.sceneReady,
      dataReady: this.dataReady,
      assetsSettled: this.assetsSettled,
      itemsLoaded: this.itemsLoaded,
      itemsTotal: this.itemsTotal,
      warmupFrames: this.warmupFrames,
    });

    // Smooth monotonic approach (never goes backwards)
    if (target > this.displayPercent) {
      const alpha = safeDt > 0 ? 1 - Math.exp(-9.0 * safeDt) : 1;
      const step = Math.max(target - this.displayPercent > 0.4 ? (target - this.displayPercent) * alpha : target - this.displayPercent, 0);
      this.displayPercent = Math.min(100, Math.max(this.displayPercent, this.displayPercent + step));
    }

    if (this.displayPercent >= 99.6 && this.warmupFrames >= 3) {
      this.displayPercent = 100;
      this._completed = true;
      this._renderDom();
      if (this.holdAt100Ms <= 0) {
        this._dismiss();
      } else {
        this._holdTimer = setTimeout(() => this._dismiss(), this.holdAt100Ms);
      }
      return;
    }

    this._renderDom();
  }

  isReady() {
    return this._dismissed;
  }

  dispose() {
    if (this._holdTimer) clearTimeout(this._holdTimer);
    if (this._hideTimer) clearTimeout(this._hideTimer);
    this._holdTimer = null;
    this._hideTimer = null;
  }
}
