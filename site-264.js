(() => {
  "use strict";

  const shell = document.getElementById("gameShell");
  const canvas = document.getElementById("unityCanvas");
  const intro = document.getElementById("intro");
  const loading = document.getElementById("loading");
  const gameTools = document.getElementById("gameTools");
  const startButton = document.getElementById("startButton");
  const retryButton = document.getElementById("retryButton");
  const fullButton = document.getElementById("fullButton");
  const statusTitle = document.getElementById("statusTitle");
  const statusText = document.getElementById("statusText");
  const progressBar = document.getElementById("progressBar");
  const stage = document.querySelector(".stage");
  let buildInfoPromise;
  let unityInstance;
  let loadingNow = false;
  let progressValue = 0;
  let viewportFrame = 0;
  let activeTouchId = null;
  let ignoreTouchSequence = false;
  let lastTouchPoint = null;

  const safeAreaProbe = document.createElement("div");
  safeAreaProbe.setAttribute("aria-hidden", "true");
  safeAreaProbe.style.cssText = "position:fixed;left:-10000px;top:-10000px;width:0;height:0;visibility:hidden;padding:env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)";
  document.body.appendChild(safeAreaProbe);

  function numericCssValue(value) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function updateViewportLayout() {
    viewportFrame = 0;
    const visualViewport = window.visualViewport;
    const width = Math.max(0, visualViewport ? visualViewport.width : window.innerWidth);
    const height = Math.max(0, visualViewport ? visualViewport.height : window.innerHeight);
    const safe = getComputedStyle(safeAreaProbe);
    const left = Math.max(8, numericCssValue(safe.paddingLeft));
    const right = Math.max(8, numericCssValue(safe.paddingRight));
    const top = Math.max(8, numericCssValue(safe.paddingTop));
    const bottom = Math.max(8, numericCssValue(safe.paddingBottom));
    const availableWidth = Math.max(0, width - left - right);
    const availableHeight = Math.max(0, height - top - bottom);
    const fullscreen = document.fullscreenElement === stage;
    const unrestrictedWidth = Math.min(availableWidth, availableHeight * (16 / 9));
    const toolsOnSide = availableWidth - unrestrictedWidth >= 160;
    const showFullscreenTools = fullscreen && !desktopPointerQuery.matches && !fullButton.hidden;
    const reserveToolRow = !fullButton.hidden && !toolsOnSide && (!fullscreen || showFullscreenTools);
    const gameHeight = Math.max(0, availableHeight - (reserveToolRow ? 38 : 0));
    const gameWidth = Math.max(0, Math.min(availableWidth, gameHeight * (16 / 9)));

    document.documentElement.style.setProperty("--app-viewport-width", `${width}px`);
    document.documentElement.style.setProperty("--app-viewport-height", `${height}px`);
    document.documentElement.style.setProperty("--game-max-width", `${gameWidth}px`);
    document.documentElement.classList.toggle("portrait-layout", height > width);
    stage.classList.toggle("tools-on-side", toolsOnSide);
    stage.classList.toggle("fullscreen-tools", showFullscreenTools);
  }

  function scheduleViewportLayout() {
    if (viewportFrame) return;
    viewportFrame = window.requestAnimationFrame(updateViewportLayout);
  }

  const desktopPointerQuery = window.matchMedia("(pointer: fine) and (hover: hover)");
  const fullscreenTarget = shell.parentElement;
  const fullscreenAvailable = document.fullscreenEnabled !== false && typeof fullscreenTarget.requestFullscreen === "function";
  fullButton.hidden = !fullscreenAvailable;
  updateViewportLayout();
  window.addEventListener("resize", scheduleViewportLayout, { passive: true });
  window.addEventListener("orientationchange", scheduleViewportLayout, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", scheduleViewportLayout, { passive: true });
    window.visualViewport.addEventListener("scroll", scheduleViewportLayout, { passive: true });
  }
  if (screen.orientation && typeof screen.orientation.addEventListener === "function") {
    screen.orientation.addEventListener("change", scheduleViewportLayout);
  }
  function touchById(touches, identifier) {
    for (let index = 0; index < touches.length; index += 1) {
      if (touches[index].identifier === identifier) return touches[index];
    }
    return null;
  }

  function rememberTouchPoint(touch) {
    lastTouchPoint = {
      clientX: touch.clientX,
      clientY: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY
    };
    return lastTouchPoint;
  }

  function dispatchTouchMouse(type, point) {
    if (!point) return;
    // Target the canvas once; bubbling carries the same event to Unity's document listeners.
    canvas.dispatchEvent(new MouseEvent(type, {
      view: window,
      bubbles: true,
      cancelable: true,
      composed: true,
      detail: type === "mousedown" ? 1 : 0,
      screenX: point.screenX,
      screenY: point.screenY,
      clientX: point.clientX,
      clientY: point.clientY,
      button: type === "mousemove" ? -1 : 0,
      buttons: type === "mouseup" ? 0 : 1
    }));
  }

  function releaseTouchMouse(point) {
    if (activeTouchId === null) return;
    dispatchTouchMouse("mouseup", point || lastTouchPoint);
    activeTouchId = null;
    lastTouchPoint = null;
  }

  function preventCanvasTouchDefault(event) {
    if (event.cancelable) event.preventDefault();
  }

  canvas.addEventListener("touchstart", (event) => {
    preventCanvasTouchDefault(event);
    if (activeTouchId !== null || ignoreTouchSequence || event.touches.length !== 1 || event.changedTouches.length !== 1) {
      releaseTouchMouse(touchById(event.touches, activeTouchId));
      ignoreTouchSequence = event.touches.length > 0;
      return;
    }

    const touch = event.changedTouches[0];
    activeTouchId = touch.identifier;
    dispatchTouchMouse("mousedown", rememberTouchPoint(touch));
  }, { passive: false });

  canvas.addEventListener("touchmove", (event) => {
    preventCanvasTouchDefault(event);
    if (ignoreTouchSequence || activeTouchId === null) return;
    if (event.touches.length !== 1) {
      releaseTouchMouse(touchById(event.touches, activeTouchId));
      ignoreTouchSequence = event.touches.length > 0;
      return;
    }

    const touch = touchById(event.touches, activeTouchId);
    if (!touch) {
      releaseTouchMouse(lastTouchPoint);
      return;
    }
    dispatchTouchMouse("mousemove", rememberTouchPoint(touch));
  }, { passive: false });

  canvas.addEventListener("touchend", (event) => {
    preventCanvasTouchDefault(event);
    if (activeTouchId !== null) {
      const touch = touchById(event.changedTouches, activeTouchId);
      if (touch) releaseTouchMouse(rememberTouchPoint(touch));
    }
    if (event.touches.length === 0) ignoreTouchSequence = false;
  }, { passive: false });

  canvas.addEventListener("touchcancel", (event) => {
    preventCanvasTouchDefault(event);
    releaseTouchMouse(lastTouchPoint);
    ignoreTouchSequence = event.touches.length > 0;
  }, { passive: false });

  function cancelActiveTouch() {
    releaseTouchMouse(lastTouchPoint);
    ignoreTouchSequence = false;
  }

  window.addEventListener("blur", cancelActiveTouch);
  window.addEventListener("pagehide", cancelActiveTouch);
  window.addEventListener("orientationchange", cancelActiveTouch, { passive: true });

  function setStatus(title, detail, progress, failed) {
    statusTitle.textContent = title;
    statusText.textContent = detail;
    if (Number.isFinite(progress)) {
      progressValue = Math.max(progressValue, Math.max(0, Math.min(1, progress)));
      progressBar.style.width = `${progressValue * 100}%`;
    }
    retryButton.hidden = !failed;
    startButton.disabled = loadingNow;
  }

  async function readBuildInfo() {
    if (!buildInfoPromise) {
      const url = new URL("./build-info-264.json?v=264", document.baseURI);
      buildInfoPromise = fetch(url, { cache: "no-store" }).then((response) => {
        if (!response.ok) throw new Error(`构建清单读取失败（${response.status}）`);
        return response.json();
      });
    }
    return buildInfoPromise;
  }

  // Persist only immutable, hash-verified resources. Private browsing and quota
  // failures must never prevent a network-only launch.
  const network = window.fetch.bind(window);
  const storage = Promise.resolve().then(() => caches.open("tide-assets-v1")).catch(() => null);
  const verified = new Map();
  async function getBytes(url, hash, size, options) {
    const cache = await storage;
    const key = new URL("./.tide-cache/" + hash, document.baseURI).href;
    let cached;
    try { cached = cache && await cache.match(key); } catch {}
    let lastError;
    for (let attempt = cached ? -1 : 0; attempt < 2; attempt++) {
      try {
        const response = attempt < 0 ? cached : await network(url,
          attempt ? { ...options, cache: "no-store" } : options);
        if (!response.ok) throw new Error(`下载失败（${response.status}）`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (size && bytes.length !== size) throw new Error("长度不完整");
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        if (Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("") !== hash)
          throw new Error("数据校验失败");
        if (cache && attempt >= 0) {
          try { await cache.put(key, new Response(bytes)); } catch {}
        }
        return { bytes, cached: attempt < 0 };
      } catch (error) {
        if (options?.signal?.aborted) throw error;
        if (attempt < 0) { try { await cache.delete(key); } catch {} }
        lastError = error;
      }
    }
    throw lastError;
  }

  // Unity WebRequest and the WebGL loader use fetch. Restrict interception
  // to the exact versioned files listed in the release manifest.
  window.fetch = async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input, document.baseURI);
    if (url.search === "?retry=1" && url.pathname.endsWith(".bundle")) url.search = "";
    const hash = verified.get(url.href);
    if (!hash || (options?.method || input.method || "GET") !== "GET")
      return network(input, options);
    const { bytes } = await getBytes(input, hash, 0, options);
    return new Response(bytes, { headers: {
      "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length)
    }});
  };

  async function readChunkedData(info) {
    const dataInfo = info.data;
    const parts = dataInfo.parts;
    const partSizes = dataInfo.partSizes;
    const partHashes = dataInfo.partHashes;
    if (!Array.isArray(parts) || !Array.isArray(partSizes) || !Array.isArray(partHashes) ||
        parts.length === 0 || partSizes.length !== parts.length || partHashes.length !== parts.length ||
        !Number.isSafeInteger(dataInfo.size) || dataInfo.size <= 0 || dataInfo.gzip !== false) {
      throw new Error("作战数据清单格式无效，请重新连接");
    }
    if (!window.crypto || !window.crypto.subtle || typeof window.crypto.subtle.digest !== "function") {
      throw new Error("此浏览器无法校验作战数据，请使用新版安全浏览器");
    }

    let expectedTotal = 0;
    for (let index = 0; index < partSizes.length; index += 1) {
      if (!Number.isSafeInteger(partSizes[index]) || partSizes[index] <= 0) {
        throw new Error(`数据分片 ${index + 1} 的长度信息无效`);
      }
      expectedTotal += partSizes[index];
    }
    if (expectedTotal !== dataInfo.size) throw new Error("作战数据分片长度合计无效");

    const data = new Uint8Array(dataInfo.size);
    const root = new URL("./", document.baseURI);
    let received = 0, next = 0, local = 0;
    const offsets = [0];
    for (const size of partSizes) offsets.push(offsets[offsets.length - 1] + size);
    async function worker() {
      while (next < parts.length) {
        const index = next++;
        const hash = partHashes[index];
        if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("分片校验信息无效");
        const { bytes, cached } = await getBytes(new URL(parts[index], root), hash, partSizes[index]);
        data.set(bytes, offsets[index]);
        received += bytes.length;
        if (cached) local += bytes.length;
        setStatus(cached ? "正在读取本地作战数据" : "正在接收作战数据",
          `已就绪 ${Math.round(received / 1048576)} MB · 本地复用 ${Math.round(local / 1048576)} MB`,
          0.04 + 0.4 * received / dataInfo.size, false);
      }
    }
    setStatus("正在检查本地作战数据", "准备战场资源…", 0.04, false);
    await Promise.all([worker(), worker()]);
    if (received !== dataInfo.size) throw new Error("作战数据长度校验失败，请重新连接");
    return data;
  }

  async function loadGame() {
    if (loadingNow) return;
    loadingNow = true;
    progressValue = 0;
    intro.hidden = true;
    loading.hidden = false;
    retryButton.hidden = true;
    progressBar.style.width = "0%";
    setStatus("正在建立战术链路", "读取网页构建清单…", 0.01, false);

    try {
      const info = await readBuildInfo();
      const buildRoot = new URL(`./Build/`, document.baseURI);
      for (const [file, hash] of Object.entries(info.verified)) verified.set(new URL(file, buildRoot).href, hash);
      const loaderUrl = new URL(info.loader, buildRoot);
      setStatus("正在建立战术链路", "载入 Unity 运行组件…", 0.03, false);
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = loaderUrl.href;
        script.onload = resolve;
        script.onerror = () => reject(new Error("Unity loader 下载失败，请检查网页构建文件"));
        document.head.appendChild(script);
      });

      // Unity's patched loader uses tideData; dataUrl stays populated as its normal fallback setting.
      const dataUrl = new URL(info.data.file || info.data.sourceName, buildRoot).href;
      let tideData = info.data.parts ? await readChunkedData(info) : null;
      const config = {
        dataUrl,
        tideData,
        frameworkUrl: new URL(info.framework, buildRoot).href,
        codeUrl: new URL(info.code, buildRoot).href,
        streamingAssetsUrl: new URL("StreamingAssets/264", buildRoot).href,
        companyName: "SnowbreakFan",
        productName: "潮汐防线",
        productVersion: info.version || "1.0",
        autoSyncPersistentDataPath: true,
        matchWebGLToCanvasSize: false,
        devicePixelRatio: 1,
        showBanner(message, type) {
          const level = type === "error" ? "错误" : type === "warning" ? "提示" : "信息";
          setStatus(`Unity ${level}`, String(message), NaN, type === "error");
          if (type === "error") loading.hidden = false;
        }
      };

      setStatus("正在载入战场", "下载并初始化游戏…", 0.45, false);
      let instancePromise;
      try {
        instancePromise = window.createUnityInstance(canvas, config, (progress) => {
          const overall = 0.45 + progress * 0.55;
          setStatus("正在载入战场", `载入进度 ${Math.round(overall * 100)}%`, overall, false);
        });
      } finally {
        config.tideData = null;
        tideData = null;
      }
      unityInstance = await instancePromise;
      loading.hidden = true;
      gameTools.hidden = fullButton.hidden;
      scheduleViewportLayout();
      setStatus("战术链路已建立", "第一章准备就绪", 1, false);
      retryButton.hidden = true;
    } catch (error) {
      console.error(error);
      buildInfoPromise = undefined;
      setStatus("连接中断", error && error.message ? error.message : "载入失败，请稍后重试", NaN, true);
    } finally {
      loadingNow = false;
      startButton.disabled = false;
    }
  }

  startButton.addEventListener("click", loadGame);
  retryButton.addEventListener("click", () => {
    if (unityInstance && typeof unityInstance.Quit === "function") {
      unityInstance.Quit().catch(() => {}).finally(() => { unityInstance = undefined; loadGame(); });
    } else {
      loadGame();
    }
  });
  fullButton.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await fullscreenTarget.requestFullscreen();
    } catch (error) {
      fullButton.hidden = true;
      gameTools.hidden = fullButton.hidden;
      scheduleViewportLayout();
      console.warn("此浏览器无法切换全屏", error);
    }
  });
  document.addEventListener("fullscreenchange", () => {
    fullButton.textContent = document.fullscreenElement ? "退出全屏" : "全屏";
    scheduleViewportLayout();
  });
})();
