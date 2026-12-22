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
  let dataBlobUrl;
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
      const url = new URL("./build-info.json", document.baseURI);
      buildInfoPromise = fetch(url, { cache: "no-store" }).then((response) => {
        if (!response.ok) throw new Error(`构建清单读取失败（${response.status}）`);
        return response.json();
      });
    }
    return buildInfoPromise;
  }

  async function readChunkedData(info) {
    const parts = [];
    const root = new URL("./", document.baseURI);
    let received = 0;
    for (let index = 0; index < info.data.parts.length; index += 1) {
      const part = info.data.parts[index];
      const url = new URL(part, root);
      setStatus("正在接收作战数据", `数据分片 ${index + 1} / ${info.data.parts.length}`, 0.04 + 0.4 * received / info.data.size, false);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`数据分片 ${index + 1} 下载失败（${response.status}）`);
      const blob = await response.blob();
      if (blob.size !== info.data.partSizes[index]) throw new Error(`数据分片 ${index + 1} 长度不完整，请重新连接`);
      received += blob.size;
      parts.push(blob);
    }
    if (received !== info.data.size) throw new Error("作战数据长度校验失败");

    // Keep the compressed bytes assembled as a blob first; Unity fallback builds
    // name the original payload .unityweb, while this object URL cannot carry that suffix.
    const compressedBlob = new Blob(parts, { type: "application/octet-stream" });
    if (info.data.gzip) {
      if (typeof DecompressionStream !== "function") throw new Error("此浏览器缺少 gzip 解压支持，请使用新版桌面浏览器");
      try {
        const stream = compressedBlob.stream().pipeThrough(new DecompressionStream("gzip"));
        return URL.createObjectURL(await new Response(stream).blob());
      } catch (error) {
        throw new Error(`gzip 作战数据解压失败：${error.message || error}`);
      }
    }
    return URL.createObjectURL(compressedBlob);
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
      const loaderUrl = new URL(info.loader, buildRoot);
      setStatus("正在建立战术链路", "载入 Unity 运行组件…", 0.03, false);
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = loaderUrl.href;
        script.onload = resolve;
        script.onerror = () => reject(new Error("Unity loader 下载失败，请检查网页构建文件"));
        document.head.appendChild(script);
      });

      const dataUrl = info.data.parts
        ? (dataBlobUrl = await readChunkedData(info))
        : new URL(info.data.file, buildRoot).href;
      const config = {
        dataUrl,
        frameworkUrl: new URL(info.framework, buildRoot).href,
        codeUrl: new URL(info.code, buildRoot).href,
        streamingAssetsUrl: new URL("StreamingAssets", buildRoot).href,
        companyName: "SnowbreakFan",
        productName: "潮汐防线",
        productVersion: info.version || "1.0",
        matchWebGLToCanvasSize: false,
        devicePixelRatio: 1,
        showBanner(message, type) {
          const level = type === "error" ? "错误" : type === "warning" ? "提示" : "信息";
          setStatus(`Unity ${level}`, String(message), NaN, type === "error");
          if (type === "error") loading.hidden = false;
        }
      };

      setStatus("正在载入战场", "下载并初始化游戏…", 0.45, false);
      unityInstance = await window.createUnityInstance(canvas, config, (progress) => {
        const overall = 0.45 + progress * 0.55;
        setStatus("正在载入战场", `载入进度 ${Math.round(overall * 100)}%`, overall, false);
      });
      if (dataBlobUrl) {
        URL.revokeObjectURL(dataBlobUrl);
        dataBlobUrl = undefined;
      }
      loading.hidden = true;
      gameTools.hidden = fullButton.hidden;
      scheduleViewportLayout();
      setStatus("战术链路已建立", "第一章准备就绪", 1, false);
      retryButton.hidden = true;
    } catch (error) {
      console.error(error);
      buildInfoPromise = undefined;
      setStatus("连接中断", error && error.message ? error.message : "载入失败，请稍后重试", NaN, true);
      if (dataBlobUrl) URL.revokeObjectURL(dataBlobUrl);
      dataBlobUrl = undefined;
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
  window.addEventListener("pagehide", () => { if (dataBlobUrl) URL.revokeObjectURL(dataBlobUrl); });
})();
