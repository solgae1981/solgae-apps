(function (global) {
  "use strict";

  var DEFAULT_BASE_URL = "https://solgae1981.github.io/solgae-apps/";
  var CACHE_KEY = "solgae_apps_catalog_cache_v1";
  var STYLE_ID = "solgae-apps-shared-styles";
  var HEADING_ID = "solgae-apps-heading";

  function isIOSDevice() {
    var nav = global.navigator || {};
    var ua = nav.userAgent || "";
    if (/iPad|iPhone|iPod/i.test(ua)) return true;
    if (nav.platform === "MacIntel" && nav.maxTouchPoints > 1) return true;
    return false;
  }

  function isStandaloneMode() {
    var nav = global.navigator || {};
    if (nav.standalone === true) return true;
    if (global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) {
      return true;
    }
    return false;
  }

  function isIOSStandalone() {
    return isIOSDevice() && isStandaloneMode();
  }

  function toSafariExternalUrl(url) {
    if (!url || typeof url !== "string") return url;
    if (/^https?:\/\//i.test(url)) {
      return "x-safari-" + url;
    }
    return url;
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function parseColor(str) {
    if (!str || typeof str !== "string") return null;
    var s = str.trim();
    if (!s || s === "transparent" || s === "none") return null;

    var hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) {
      var h = hexMatch[1];
      if (h.length === 3) {
        return {
          r: parseInt(h[0] + h[0], 16),
          g: parseInt(h[1] + h[1], 16),
          b: parseInt(h[2] + h[2], 16),
          a: 1,
        };
      }
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }

    var rgbMatch = s.match(
      /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+))?\s*\)$/i
    );
    if (rgbMatch) {
      var alpha = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
      if (isNaN(alpha) || alpha <= 0.05) return null;
      return {
        r: clamp(Math.round(parseFloat(rgbMatch[1])), 0, 255),
        g: clamp(Math.round(parseFloat(rgbMatch[2])), 0, 255),
        b: clamp(Math.round(parseFloat(rgbMatch[3])), 0, 255),
        a: clamp(alpha, 0, 1),
      };
    }

    return null;
  }

  function rgbToCss(c, alpha) {
    if (alpha !== undefined && alpha < 1) {
      return "rgba(" + c.r + ", " + c.g + ", " + c.b + ", " + alpha + ")";
    }
    return "rgb(" + c.r + ", " + c.g + ", " + c.b + ")";
  }

  function mixColor(c1, c2, ratio) {
    var t = clamp(ratio, 0, 1);
    return {
      r: Math.round(c1.r + (c2.r - c1.r) * t),
      g: Math.round(c1.g + (c2.g - c1.g) * t),
      b: Math.round(c1.b + (c2.b - c1.b) * t),
      a: 1,
    };
  }

  function relativeLuminance(c) {
    function lin(channel) {
      var s = channel / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  }

  function contrastRatio(c1, c2) {
    var l1 = relativeLuminance(c1);
    var l2 = relativeLuminance(c2);
    var lighter = Math.max(l1, l2);
    var darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function ensureContrast(fg, bg, minRatio, isDarkBg) {
    if (contrastRatio(fg, bg) >= minRatio) return fg;
    var target = isDarkBg ? { r: 255, g: 255, b: 255, a: 1 } : { r: 15, g: 23, b: 42, a: 1 };
    var best = fg;
    for (var i = 1; i <= 20; i += 1) {
      var candidate = mixColor(fg, target, i / 20);
      best = candidate;
      if (contrastRatio(candidate, bg) >= minRatio) {
        return candidate;
      }
    }
    return best;
  }

  function readCssVar(rootStyle, names) {
    for (var i = 0; i < names.length; i += 1) {
      var val = rootStyle.getPropertyValue(names[i]);
      if (val && val.trim()) {
        var parsed = parseColor(val);
        if (parsed) return parsed;
      }
    }
    return null;
  }

  function findSurfaceBackground(container) {
    var el = container;
    while (el && el !== document.documentElement) {
      var bg = parseColor(global.getComputedStyle(el).backgroundColor);
      if (bg) return bg;
      el = el.parentElement;
    }
    return (
      parseColor(global.getComputedStyle(document.body).backgroundColor) ||
      { r: 24, g: 28, b: 38, a: 1 }
    );
  }

  function deriveTheme(container) {
    var rootStyle = global.getComputedStyle(document.documentElement);
    var bodyStyle = global.getComputedStyle(document.body);

    var hostSurface =
      readCssVar(rootStyle, ["--card-bg", "--surface", "--bg-surface"]) ||
      findSurfaceBackground(container);
    var isDark = relativeLuminance(hostSurface) < 0.35;

    var cardBg =
      readCssVar(rootStyle, ["--surface-soft", "--surface-alt", "--surface-hover"]) ||
      (isDark
        ? mixColor(hostSurface, { r: 255, g: 255, b: 255, a: 1 }, 0.06)
        : mixColor(hostSurface, { r: 0, g: 0, b: 0, a: 1 }, 0.03));

    var hostAccent =
      readCssVar(rootStyle, ["--primary", "--accent-strong", "--accent", "--focus"]) ||
      (isDark ? { r: 251, g: 191, b: 36, a: 1 } : { r: 36, g: 71, b: 122, a: 1 });

    var hostBorder =
      readCssVar(rootStyle, ["--border", "--border-soft", "--border-mid"]) ||
      (isDark
        ? mixColor(cardBg, { r: 255, g: 255, b: 255, a: 1 }, 0.16)
        : mixColor(cardBg, { r: 0, g: 0, b: 0, a: 1 }, 0.14));

    var focusColor =
      readCssVar(rootStyle, ["--focus", "--primary", "--accent"]) ||
      (isDark ? { r: 96, g: 165, b: 250, a: 1 } : { r: 36, g: 71, b: 122, a: 1 });

    // 원본 소개페이지가 모체 배경의 밝기 특성에 따라 글자/링크/배지 색상을 자동 결정
    var textPrimary = isDark
      ? { r: 245, g: 248, b: 252, a: 1 }
      : { r: 21, g: 27, b: 38, a: 1 };
    textPrimary = ensureContrast(textPrimary, cardBg, 7.0, isDark);

    var textSecondary = isDark
      ? { r: 194, g: 205, b: 222, a: 1 }
      : { r: 71, g: 82, b: 99, a: 1 };
    textSecondary = ensureContrast(textSecondary, cardBg, 4.8, isDark);

    var linkColor = ensureContrast(hostAccent, cardBg, 4.8, isDark);
    var linkHover = ensureContrast(
      mixColor(linkColor, isDark ? { r: 255, g: 255, b: 255, a: 1 } : { r: 0, g: 0, b: 0, a: 1 }, 0.2),
      cardBg,
      5.5,
      isDark
    );

    var badgeBg = isDark
      ? mixColor(cardBg, { r: 255, g: 255, b: 255, a: 1 }, 0.1)
      : mixColor(cardBg, hostAccent, 0.08);
    var badgeText = ensureContrast(textSecondary, badgeBg, 4.8, isDark);

    var currentBg = isDark
      ? mixColor(cardBg, hostAccent, 0.22)
      : mixColor(cardBg, hostAccent, 0.14);
    var currentText = ensureContrast(linkColor, currentBg, 4.8, isDark);

    var btnBg = hostAccent;
    var btnTextDark = { r: 17, g: 19, b: 24, a: 1 };
    var btnTextLight = { r: 255, g: 255, b: 255, a: 1 };
    var btnText =
      contrastRatio(btnTextLight, btnBg) >= contrastRatio(btnTextDark, btnBg)
        ? btnTextLight
        : btnTextDark;

    return {
      isDark: isDark,
      fontFamily: bodyStyle.fontFamily || "sans-serif",
      hostSurface: rgbToCss(hostSurface),
      cardBg: rgbToCss(cardBg),
      border: rgbToCss(hostBorder),
      textPrimary: rgbToCss(textPrimary),
      textSecondary: rgbToCss(textSecondary),
      linkColor: rgbToCss(linkColor),
      linkHover: rgbToCss(linkHover),
      badgeBg: rgbToCss(badgeBg),
      badgeText: rgbToCss(badgeText),
      currentBg: rgbToCss(currentBg),
      currentText: rgbToCss(currentText),
      btnBg: rgbToCss(btnBg),
      btnText: rgbToCss(btnText),
      focus: rgbToCss(ensureContrast(focusColor, hostSurface, 3.0, isDark)),
    };
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".solgae-apps-root {",
      "  color: var(--sa-text-primary);",
      "  font-family: var(--sa-font-family);",
      "  line-height: 1.65;",
      "  text-align: left;",
      "  padding-bottom: max(8px, env(safe-area-inset-bottom));",
      "}",
      ".solgae-apps-root *, .solgae-apps-root *::before, .solgae-apps-root *::after {",
      "  box-sizing: border-box;",
      "}",
      ".solgae-apps-heading {",
      "  margin: 0 0 12px;",
      "  font-size: 1.38rem;",
      "  font-weight: 800;",
      "  line-height: 1.35;",
      "  color: var(--sa-text-primary);",
      "  outline: none;",
      "}",
      ".solgae-apps-heading:focus-visible {",
      "  outline: 3px solid var(--sa-focus);",
      "  outline-offset: 4px;",
      "  border-radius: 6px;",
      "}",
      ".solgae-apps-intro {",
      "  margin: 0 0 18px;",
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 8px;",
      "  color: var(--sa-text-secondary);",
      "  font-size: 0.96rem;",
      "}",
      ".solgae-apps-intro p {",
      "  margin: 0;",
      "}",
      ".solgae-apps-status {",
      "  margin: 0 0 16px;",
      "  padding: 12px 14px;",
      "  border-radius: 12px;",
      "  border: 1px solid var(--sa-border);",
      "  background: var(--sa-card-bg);",
      "  color: var(--sa-text-secondary);",
      "  font-size: 0.95rem;",
      "}",
      ".solgae-apps-list {",
      "  list-style: none;",
      "  margin: 0;",
      "  padding: 0;",
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 14px;",
      "}",
      ".solgae-app-card {",
      "  background: var(--sa-card-bg);",
      "  border: 1px solid var(--sa-border);",
      "  border-radius: 16px;",
      "  padding: 18px 18px 16px;",
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 10px;",
      "}",
      ".solgae-app-heading {",
      "  margin: 0;",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 8px 10px;",
      "  font-size: 1.14rem;",
      "  font-weight: 800;",
      "  line-height: 1.35;",
      "  color: var(--sa-text-primary);",
      "}",
      ".solgae-app-icon {",
      "  width: 28px;",
      "  height: 28px;",
      "  border-radius: 7px;",
      "  object-fit: contain;",
      "  flex-shrink: 0;",
      "  display: block;",
      "}",
      ".solgae-app-link {",
      "  display: inline-flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 6px 8px;",
      "  color: var(--sa-link);",
      "  text-decoration: none;",
      "  border-radius: 6px;",
      "}",
      ".solgae-app-link-title {",
      "  text-decoration: underline;",
      "  text-underline-offset: 3px;",
      "  text-decoration-thickness: 1.5px;",
      "}",
      ".solgae-app-link:hover {",
      "  color: var(--sa-link-hover);",
      "}",
      ".solgae-app-link:focus-visible {",
      "  outline: 3px solid var(--sa-focus);",
      "  outline-offset: 2px;",
      "}",
      ".solgae-app-heading-inner {",
      "  display: inline-flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 6px 8px;",
      "}",
      ".solgae-app-title-text {",
      "  color: var(--sa-text-primary);",
      "}",
      ".solgae-app-type {",
      "  font-size: 0.84rem;",
      "  font-weight: 700;",
      "  padding: 2px 8px;",
      "  border-radius: 999px;",
      "  background: var(--sa-badge-bg);",
      "  color: var(--sa-badge-text);",
      "}",
      ".solgae-app-badge-status {",
      "  display: inline;",
      "  font-size: 0.84rem;",
      "  font-weight: 700;",
      "  padding: 2px 8px;",
      "  margin-right: 6px;",
      "  border-radius: 999px;",
      "  background: var(--sa-current-bg);",
      "  color: var(--sa-current-text);",
      "}",
      ".solgae-app-status-note {",
      "  margin: 0;",
      "  align-self: flex-start;",
      "  font-size: 0.88rem;",
      "  font-weight: 700;",
      "  padding: 3px 10px;",
      "  border-radius: 999px;",
      "  background: var(--sa-current-bg);",
      "  color: var(--sa-current-text);",
      "}",
      ".solgae-app-meta {",
      "  margin: 0;",
      "  font-size: 0.88rem;",
      "  line-height: 1.6;",
      "  color: var(--sa-text-secondary);",
      "}",
      ".solgae-app-features {",
      "  margin: 0;",
      "  padding-left: 20px;",
      "  display: flex;",
      "  flex-direction: column;",
      "  gap: 5px;",
      "  font-size: 0.95rem;",
      "  color: var(--sa-text-primary);",
      "}",
      ".solgae-apps-actions {",
      "  margin-top: 20px;",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  gap: 10px;",
      "}",
      ".solgae-apps-actions--top {",
      "  margin-top: 0;",
      "  margin-bottom: 16px;",
      "}",
      ".solgae-apps-btn {",
      "  appearance: none;",
      "  border: 1px solid var(--sa-border);",
      "  border-radius: 12px;",
      "  padding: 12px 18px;",
      "  font: inherit;",
      "  font-size: 0.98rem;",
      "  font-weight: 700;",
      "  cursor: pointer;",
      "  width: 100%;",
      "  min-height: 48px;",
      "  background: var(--sa-btn-bg);",
      "  color: var(--sa-btn-text);",
      "  transition: opacity 0.15s ease;",
      "}",
      ".solgae-apps-btn:hover {",
      "  opacity: 0.92;",
      "}",
      ".solgae-apps-btn:focus-visible {",
      "  outline: 3px solid var(--sa-focus);",
      "  outline-offset: 2px;",
      "}",
      ".solgae-apps-btn-secondary {",
      "  background: var(--sa-card-bg);",
      "  color: var(--sa-text-primary);",
      "}",
    ].join("\n");
    document.head.appendChild(style);
  }

  function applyThemeVars(el, theme) {
    el.style.setProperty("--sa-font-family", theme.fontFamily);
    el.style.setProperty("--sa-card-bg", theme.cardBg);
    el.style.setProperty("--sa-border", theme.border);
    el.style.setProperty("--sa-text-primary", theme.textPrimary);
    el.style.setProperty("--sa-text-secondary", theme.textSecondary);
    el.style.setProperty("--sa-link", theme.linkColor);
    el.style.setProperty("--sa-link-hover", theme.linkHover);
    el.style.setProperty("--sa-badge-bg", theme.badgeBg);
    el.style.setProperty("--sa-badge-text", theme.badgeText);
    el.style.setProperty("--sa-current-bg", theme.currentBg);
    el.style.setProperty("--sa-current-text", theme.currentText);
    el.style.setProperty("--sa-btn-bg", theme.btnBg);
    el.style.setProperty("--sa-btn-text", theme.btnText);
    el.style.setProperty("--sa-focus", theme.focus);
  }

  function readCache() {
    try {
      var raw = global.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function writeCache(data) {
    try {
      global.localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch (e) {
      // ignore storage quota errors
    }
  }

  function fetchCatalog(dataUrl) {
    return global
      .fetch(dataUrl, { cache: "no-cache" })
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error("HTTP " + resp.status);
        }
        return resp.json();
      })
      .then(function (data) {
        writeCache(data);
        return { data: data, fromCache: false };
      })
      .catch(function (err) {
        var cached = readCache();
        if (cached && Array.isArray(cached.programs)) {
          return { data: cached, fromCache: true };
        }
        throw err;
      });
  }

  function resolveAssetUrl(baseUrl, relPath) {
    if (!relPath) return "";
    if (/^https?:\/\//i.test(relPath)) return relPath;
    return baseUrl.replace(/\/+$/, "") + "/" + relPath.replace(/^\/+/, "");
  }

  function createCloseActions(options, isTop) {
    var actions = document.createElement("div");
    actions.className = isTop
      ? "solgae-apps-actions solgae-apps-actions--top"
      : "solgae-apps-actions";
    actions.setAttribute("role", "presentation");

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = isTop
      ? "solgae-apps-btn solgae-apps-btn-secondary"
      : "solgae-apps-btn";
    closeBtn.textContent = (options && options.closeLabel) || "닫기";
    closeBtn.addEventListener("click", function () {
      options.onClose();
    });
    actions.appendChild(closeBtn);
    return actions;
  }

  function buildCatalogDom(root, catalog, options, fromCache) {
    root.innerHTML = "";
    var baseUrl = (options && options.baseUrl) || catalog.baseUrl || DEFAULT_BASE_URL;
    var currentAppId = (options && options.appId) || "";
    var useSafariScheme = isIOSStandalone();

    var heading = document.createElement("h2");
    heading.id = HEADING_ID;
    heading.className = "solgae-apps-heading";
    heading.tabIndex = -1;
    heading.textContent = catalog.title || "'솔개의 공방' 소개 페이지";
    root.appendChild(heading);

    if (options && typeof options.onClose === "function") {
      root.appendChild(createCloseActions(options, true));
    }

    if (Array.isArray(catalog.intro) && catalog.intro.length > 0) {
      var introWrap = document.createElement("div");
      introWrap.className = "solgae-apps-intro";
      introWrap.setAttribute("role", "presentation");
      catalog.intro.forEach(function (line) {
        var p = document.createElement("p");
        p.textContent = line;
        introWrap.appendChild(p);
      });
      root.appendChild(introWrap);
    }

    if (fromCache) {
      var cacheNote = document.createElement("p");
      cacheNote.className = "solgae-apps-status";
      cacheNote.textContent =
        "오프라인 상태여서 이전에 불러온 최신 목록을 표시하고 있습니다.";
      root.appendChild(cacheNote);
    }

    var list = document.createElement("ul");
    list.className = "solgae-apps-list";

    (catalog.programs || []).forEach(function (prog) {
      var li = document.createElement("li");
      var card = document.createElement("article");
      card.className = "solgae-app-card";

      var h3 = document.createElement("h3");
      h3.className = "solgae-app-heading";

      if (prog.icon) {
        var img = document.createElement("img");
        img.className = "solgae-app-icon";
        img.src = resolveAssetUrl(baseUrl, prog.icon);
        img.alt = "";
        img.width = 28;
        img.height = 28;
        img.setAttribute("aria-hidden", "true");
        img.decoding = "async";
        h3.appendChild(img);
      }

      var isCurrent = Boolean(currentAppId && prog.id === currentAppId);
      var isComingSoon = prog.status === "coming_soon" || !prog.url;
      var headingLabel = prog.type ? prog.name + ", " + prog.type : prog.name;

      if (!isCurrent && !isComingSoon && prog.url) {
        var a = document.createElement("a");
        a.className = "solgae-app-link";
        a.rel = "noopener noreferrer";
        a.setAttribute("aria-label", headingLabel);
        if (options && typeof options.onOpenExternal === "function") {
          a.href = prog.url;
          a.target = "_blank";
          a.addEventListener("click", function (evt) {
            evt.preventDefault();
            options.onOpenExternal(prog.url);
          });
        } else if (useSafariScheme) {
          a.href = toSafariExternalUrl(prog.url);
        } else {
          a.href = prog.url;
          a.target = "_blank";
        }

        var linkTitleSpan = document.createElement("span");
        linkTitleSpan.className = "solgae-app-link-title";
        linkTitleSpan.setAttribute("aria-hidden", "true");
        linkTitleSpan.textContent = prog.name;
        a.appendChild(linkTitleSpan);

        if (prog.type) {
          var linkTypeSpan = document.createElement("span");
          linkTypeSpan.className = "solgae-app-type";
          linkTypeSpan.setAttribute("aria-hidden", "true");
          linkTypeSpan.textContent = "[" + prog.type + "]";
          a.appendChild(linkTypeSpan);
        }
        h3.appendChild(a);
      } else {
        h3.setAttribute("aria-label", headingLabel);
        var headingInner = document.createElement("span");
        headingInner.className = "solgae-app-heading-inner";
        headingInner.setAttribute("aria-hidden", "true");

        var titleSpan = document.createElement("span");
        titleSpan.className = "solgae-app-title-text";
        titleSpan.textContent = prog.name;
        headingInner.appendChild(titleSpan);

        if (prog.type) {
          var typeSpan = document.createElement("span");
          typeSpan.className = "solgae-app-type";
          typeSpan.textContent = "[" + prog.type + "]";
          headingInner.appendChild(typeSpan);
        }
        h3.appendChild(headingInner);
      }

      card.appendChild(h3);

      var updatedText = prog.updatedDisplay ? "최종 갱신: " + prog.updatedDisplay : "";
      if (isComingSoon) {
        var comingNote = document.createElement("p");
        comingNote.className = "solgae-app-status-note";
        comingNote.textContent =
          prog.statusLabel && prog.statusLabel !== "준비중"
            ? prog.statusLabel
            : "현재 준비중입니다.";
        card.appendChild(comingNote);

        if (updatedText) {
          var comingMeta = document.createElement("p");
          comingMeta.className = "solgae-app-meta";
          comingMeta.textContent = updatedText;
          card.appendChild(comingMeta);
        }
      } else {
        var statusText = isCurrent ? "현재 사용 중" : prog.statusLabel || "";
        if (statusText || updatedText) {
          var meta = document.createElement("p");
          meta.className = "solgae-app-meta";
          meta.setAttribute("role", "text");
          if (statusText) {
            var stBadge = document.createElement("span");
            stBadge.className = "solgae-app-badge-status";
            stBadge.textContent = "(" + statusText + ")";
            meta.appendChild(stBadge);
          }
          if (statusText && updatedText) {
            meta.appendChild(document.createTextNode(" "));
          }
          if (updatedText) {
            meta.appendChild(document.createTextNode(updatedText));
          }
          card.appendChild(meta);
        }
      }

      if (Array.isArray(prog.features) && prog.features.length > 0) {
        var featList = document.createElement("ul");
        featList.className = "solgae-app-features";
        prog.features.forEach(function (feat) {
          var fli = document.createElement("li");
          fli.textContent = feat;
          featList.appendChild(fli);
        });
        card.appendChild(featList);
      }

      li.appendChild(card);
      list.appendChild(li);
    });

    root.appendChild(list);

    if (options && typeof options.onClose === "function") {
      root.appendChild(createCloseActions(options, false));
    }

    // 동적 목록 렌더링 직후 iOS WebKit 접근성 트리가 전체 문서 끝 위치를 다시 계산하도록 레이아웃 확정
    void root.offsetHeight;

    return heading;
  }

  function render(container, options) {
    if (!container) return Promise.resolve(null);
    options = options || {};
    ensureStyles();

    var baseUrl = options.baseUrl || DEFAULT_BASE_URL;
    var dataUrl = options.dataUrl || resolveAssetUrl(baseUrl, "data/apps.json");

    var root = container.querySelector(".solgae-apps-root");
    if (!root || root.tagName.toLowerCase() !== "section") {
      container.innerHTML = "";
      root = document.createElement("section");
      root.className = "solgae-apps-root";
      root.setAttribute("aria-labelledby", HEADING_ID);
      container.appendChild(root);
    }

    var theme = deriveTheme(container);
    applyThemeVars(root, theme);

    root.innerHTML = "";
    var loadingHeading = document.createElement("h2");
    loadingHeading.id = HEADING_ID;
    loadingHeading.className = "solgae-apps-heading";
    loadingHeading.tabIndex = -1;
    loadingHeading.textContent = "'솔개의 공방' 소개 페이지";
    root.appendChild(loadingHeading);

    if (typeof options.onClose === "function") {
      root.appendChild(createCloseActions(options, true));
    }

    var loadingMsg = document.createElement("p");
    loadingMsg.className = "solgae-apps-status";
    loadingMsg.textContent = "솔개의 공방 프로그램 목록을 불러오는 중입니다.";
    root.appendChild(loadingMsg);

    return fetchCatalog(dataUrl)
      .then(function (result) {
        var latestTheme = deriveTheme(container);
        applyThemeVars(root, latestTheme);
        var heading = buildCatalogDom(root, result.data, options, result.fromCache);
        return heading;
      })
      .catch(function () {
        root.innerHTML = "";
        var errHeading = document.createElement("h2");
        errHeading.id = HEADING_ID;
        errHeading.className = "solgae-apps-heading";
        errHeading.tabIndex = -1;
        errHeading.textContent = "'솔개의 공방' 소개 페이지";
        root.appendChild(errHeading);

        if (typeof options.onClose === "function") {
          root.appendChild(createCloseActions(options, true));
        }

        var errMsg = document.createElement("p");
        errMsg.className = "solgae-apps-status";
        errMsg.textContent =
          "프로그램 목록을 불러오지 못했습니다. 인터넷 연결 상태를 확인한 뒤 다시 시도해 주세요.";
        root.appendChild(errMsg);

        var actions = document.createElement("div");
        actions.className = "solgae-apps-actions";
        actions.setAttribute("role", "presentation");

        var retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "solgae-apps-btn solgae-apps-btn-secondary";
        retryBtn.textContent = "다시 불러오기";
        retryBtn.addEventListener("click", function () {
          render(container, options).then(function (h) {
            if (h && typeof h.focus === "function") {
              h.focus();
            }
          });
        });
        actions.appendChild(retryBtn);

        if (typeof options.onClose === "function") {
          var closeBtn = document.createElement("button");
          closeBtn.type = "button";
          closeBtn.className = "solgae-apps-btn";
          closeBtn.textContent = options.closeLabel || "닫기";
          closeBtn.addEventListener("click", function () {
            options.onClose();
          });
          actions.appendChild(closeBtn);
        }

        root.appendChild(actions);
        void root.offsetHeight;
        return errHeading;
      });
  }

  global.SolgaeApps = {
    version: "1.3.0",
    DEFAULT_BASE_URL: DEFAULT_BASE_URL,
    render: render,
    deriveTheme: deriveTheme,
    isIOSStandalone: isIOSStandalone,
    toSafariExternalUrl: toSafariExternalUrl,
  };
})(window);
