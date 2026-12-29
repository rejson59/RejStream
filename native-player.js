import { createProgress, position } from "./progress.js";
import { escapeHTML } from "./catalog.js";
import {
  createIcons,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  Volume1,
  VolumeX,
  Settings2,
  Maximize,
  Minimize,
  PictureInPicture2,
  Link2,
  ClipboardPaste,
  X,
  Film,
  Captions,
  Trash2,
  Radio,
  Repeat,
  Clock,
  ArrowUpRight,
  Copy,
  CirclePlay,
  Wand2,
  CircleAlert,
  FileText,
  Download,
  Activity,
  Bug,
  Link,
} from "lucide";
// Every icon below is rendered through lucide, so the player keeps one soft,
// rounded language even when it is mounted after the page-wide icon pass.
const ICONS = {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  Volume1,
  VolumeX,
  Settings2,
  Maximize,
  Minimize,
  PictureInPicture2,
  Link2,
  ClipboardPaste,
  X,
  Film,
  Captions,
  Trash2,
  Radio,
  Repeat,
  Clock,
  ArrowUpRight,
  Copy,
  CirclePlay,
  Wand2,
  CircleAlert,
  FileText,
  Download,
  Activity,
  Bug,
  Link,
};
const icon = (name, className = "") =>
  `<i data-lucide="${name}"${className ? ` class="${className}"` : ""} aria-hidden="true"></i>`;

export function srtToVtt(text) {
  return (
    "WEBVTT\n\n" +
    text
      .replace(/^\uFEFF/, "")
      .replace(/\r/g, "")
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
  );
}

const SOURCES_KEY = "rej-stream-sources-v1";
const SETTINGS_KEY = "rej-stream-settings-v1";
const LOG_KEY = "rej-stream-log-v1";
const PLAYER_REVISION = "2.1";
const MAX_SOURCES = 8;
const MAX_LOG = 200;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const DEFAULT_SETTINGS = {
  volume: 1,
  muted: false,
  rate: 1,
  autohide: true,
  loop: false,
  remember: true,
  cueSize: "100",
};
const DEFAULT_HINT =
  "Wklej bezpośredni link do strumienia HLS (.m3u8) albo pliku wideo. Nie obsługujemy stron ani linków do YouTube — źródło musi pozwalać na odtwarzanie z innej domeny (CORS).";

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const time = (n) => {
  if (!Number.isFinite(n) || n < 0) return "0:00";
  const total = Math.floor(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};
function readStore(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}
function readSessionLog() {
  try {
    const value = JSON.parse(sessionStorage.getItem(LOG_KEY) || "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (entry) =>
              entry &&
              typeof entry.t === "number" &&
              typeof entry.message === "string",
          )
          .slice(-MAX_LOG)
      : [];
  } catch {
    return [];
  }
}
function storeSessionLog(entries) {
  try {
    sessionStorage.setItem(LOG_KEY, JSON.stringify(entries.slice(-MAX_LOG)));
  } catch {}
}

/** Accepts bare hosts, protocol-relative links and full http(s) URLs only. */
export function normalizeSourceURL(raw) {
  let value = String(raw ?? "").trim();
  if (!value) return "";
  if (value.startsWith("//")) value = `https:${value}`;
  else if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(value))
    value = `http://${value}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    return url.href;
  } catch {
    return "";
  }
}
/** Best-effort format detection — links without an extension stay "unknown". */
export function sourceKind(url) {
  if (!url) return "";
  if (/(?:youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com)/i.test(url))
    return "page";
  if (
    /\.m3u8(?:$|[?#])/i.test(url) ||
    /[?&](?:format|type)=(?:m3u8|hls)\b/i.test(url) ||
    /\/hls\//i.test(url) ||
    /\/m3u8\//i.test(url)
  )
    return "hls";
  if (/\.(?:mp4|m4v|webm|ogv|ogg|mov|mkv|ts|m4s)(?:$|[?#])/i.test(url))
    return "video";
  return "unknown";
}
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
function sourceLabel(url) {
  try {
    const parsed = new URL(url);
    const segment = decodeURIComponent(
      parsed.pathname.split("/").filter(Boolean).pop() || "",
    );
    const readable = segment
      .replace(/\.(?:m3u8|mp4|m4v|webm|mkv|mov|ogg|ogv)$/i, "")
      .replace(/[_-]+/g, " ")
      .trim();
    // Signed CDN links often end in an opaque hash — the host reads better.
    if (
      !readable ||
      readable.length < 4 ||
      /^[0-9a-f-]{10,}$/i.test(readable) ||
      /^\d+$/.test(readable)
    )
      return hostOf(url);
    return readable.length <= 68 ? readable : `${readable.slice(0, 65)}…`;
  } catch {
    return url;
  }
}
const kindLabel = (kind, url = "") => {
  if (kind === "hls") return "HLS";
  if (kind === "file") return "PLIK";
  if (kind === "video") {
    const match = /\.(mp4|m4v|webm|mkv|mov|ogg|ogv)(?:$|[?#])/i.exec(url);
    return match ? match[1].toUpperCase() : "WIDEO";
  }
  return "LINK";
};

/**
 * Mounts the private player. Sources can be a local file, a pasted direct
 * video link, or an HLS (.m3u8) stream played through hls.js.
 */
export function mountNativePlayer(
  root,
  { src, title = "Twój odtwarzacz", key, credit = "", license = "", local = false } = {},
) {
  let objectURLs = [];
  let disposed = false;
  let hls = null;
  let hlsModule = null;
  let loadToken = 0;
  let resumeKey = null;
  let recentFor = "";
  let fallbackTimer = 0;
  let autoplayPending = false;
  let hlsVersion = "";
  let diagnosing = false;
  let autoDiagnosedFor = "";
  let bufferingLogged = false;
  let watchdogTimer = 0;
  let sourceReady = false;
  let failureKind = "network";
  const logs = readSessionLog();
  const settings = { ...DEFAULT_SETTINGS, ...readStore(SETTINGS_KEY, {}) };
  const volumeNumber = Number(settings.volume);
  settings.volume = Number.isFinite(volumeNumber)
    ? clamp(volumeNumber, 0, 1)
    : DEFAULT_SETTINGS.volume;
  settings.muted = settings.muted === true;
  settings.autohide = settings.autohide !== false;
  settings.loop = settings.loop === true;
  settings.remember = settings.remember !== false;
  settings.rate = SPEEDS.includes(Number(settings.rate))
    ? Number(settings.rate)
    : 1;
  settings.cueSize = ["100", "125", "150"].includes(String(settings.cueSize))
    ? String(settings.cueSize)
    : "100";

  let current = { url: "", kind: "", label: "", isLocal: false };
  let tracker = key ? createProgress(key, { label: title }) : null;
  const initialURL = normalizeSourceURL(src);

  root.innerHTML = `<section class="native-player" aria-label="Odtwarzacz RejStream">
    <div class="native-stage">
      <div class="native-screen">
        <video playsinline preload="metadata" aria-label="${escapeHTML(title)}"></video>
        <div class="native-vignette" aria-hidden="true"></div>
        <div class="native-top">
          <span class="native-now">${icon("film")}<span class="native-title">${escapeHTML(title)}</span></span>
          <span class="native-tags">
            <span class="native-badge kind" hidden></span>
            <span class="native-badge live" hidden>${icon("radio")} Na żywo</span>
            <span class="native-badge quality" hidden></span>
          </span>
        </div>
        <button class="big-play" aria-label="Odtwórz">${icon("play")}<span class="big-play-halo" aria-hidden="true"></span></button>
        <div class="native-spinner" hidden aria-hidden="true"><span></span><span></span><span></span></div>
        <div class="video-message" role="status">${local ? "Wklej link powyżej albo wybierz plik z urządzenia." : "Wklej link, aby zacząć seans."}</div>
        <div class="native-alert" hidden>
          <div class="alert-card" role="alert">
            <span class="alert-icon">${icon("circle-alert")}</span>
            <div class="alert-main">
              <strong class="alert-title">Nie udało się odtworzyć</strong>
              <p class="alert-text"></p>
              <p class="alert-diag" hidden></p>
              <div class="alert-actions">
                <button type="button" class="alert-btn primary alert-copy-log">${icon("copy")}<span>Kopiuj log</span></button>
                <button type="button" class="alert-btn alert-copy-url" hidden>${icon("link")}<span>Kopiuj link</span></button>
                <button type="button" class="alert-btn alert-check">${icon("activity")}<span>Sprawdź źródło</span></button>
                <button type="button" class="alert-btn alert-retry">${icon("rotate-cw")}<span>Spróbuj ponownie</span></button>
                <button type="button" class="alert-btn ghost alert-details" aria-expanded="false">${icon("file-text")}<span>Szczegóły</span></button>
                <a class="alert-btn ghost alert-open" target="_blank" rel="noopener noreferrer" hidden>${icon("arrow-up-right")}<span>Otwórz link</span></a>
              </div>
              <p class="alert-status" role="status"></p>
              <pre class="alert-log" hidden aria-label="Log diagnostyczny odtwarzacza"></pre>
              <p class="alert-foot">Log zawiera pełny adres źródła i zostaje w tej przeglądarce — nic nie wysyłamy.</p>
            </div>
          </div>
        </div>
        <div class="native-controls">
          <div class="native-seek-wrap">
            <div class="native-rail" aria-hidden="true">
              <span class="native-buffer"></span>
              <span class="native-played"></span>
              <span class="native-knob"></span>
            </div>
            <input class="native-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="Pozycja odtwarzania">
            <output class="seek-tip" hidden></output>
          </div>
          <div class="native-buttons">
            <button class="native-icon native-play-btn" data-action="play" aria-label="Odtwórz / pauza">${icon("play", "i-play")}${icon("pause", "i-pause")}</button>
            <button class="native-icon native-skip" data-action="back" aria-label="Cofnij 10 sekund">${icon("rotate-ccw")}<span>10</span></button>
            <button class="native-icon native-skip" data-action="forward" aria-label="Przewiń 10 sekund">${icon("rotate-cw")}<span>10</span></button>
            <div class="native-volume">
              <button class="native-icon native-mute" data-action="mute" data-audio="high" aria-label="Wycisz / włącz dźwięk">${icon("volume-2", "v-high")}${icon("volume-1", "v-low")}${icon("volume-x", "v-mute")}</button>
              <input class="native-volume-slider" type="range" min="0" max="1" step="0.02" value="1" aria-label="Głośność">
            </div>
            <output class="native-time">0:00 / 0:00</output>
            <span class="native-spacer"></span>
            <button class="native-icon" data-action="settings" aria-label="Ustawienia odtwarzacza" aria-expanded="false" aria-controls="native-settings">${icon("settings-2")}</button>
            <button class="native-icon" data-action="pip" aria-label="Obraz w obrazie" hidden>${icon("picture-in-picture-2")}</button>
            <button class="native-icon" data-action="fullscreen" aria-label="Pełny ekran">${icon("maximize", "i-max")}${icon("minimize", "i-min")}</button>
          </div>
        </div>
        <div class="native-sheet" id="native-settings" role="dialog" aria-label="Ustawienia odtwarzacza" hidden>
          <div class="sheet-head">
            <strong>${icon("settings-2")} Ustawienia</strong>
            <button class="sheet-close" type="button" aria-label="Zamknij ustawienia">${icon("x")}</button>
          </div>
          <div class="sheet-grid">
            <label class="sheet-field" data-field="quality" hidden><span>Jakość</span><select class="native-quality" aria-label="Jakość strumienia"><option value="-1">Automatyczna</option></select></label>
            <label class="sheet-field" data-field="audio" hidden><span>Ścieżka audio</span><select class="native-audio" aria-label="Ścieżka audio"></select></label>
            <label class="sheet-field"><span>Prędkość</span><select class="native-speed" aria-label="Prędkość odtwarzania">${SPEEDS.map((s) => `<option value="${s}"${s === 1 ? " selected" : ""}>${String(s).replace(".", ",")}×</option>`).join("")}</select></label>
            <label class="sheet-field"><span>Napisy</span><select class="native-captions" aria-label="Ścieżka napisów"><option value="off">Wyłączone</option></select></label>
            <label class="sheet-field"><span>Rozmiar napisów</span><select class="opt-cuesize" aria-label="Rozmiar napisów"><option value="100">Standardowy</option><option value="125">Większy</option><option value="150">Największy</option></select></label>
            <label class="sheet-row"><span>${icon("repeat")} Zapętlaj odtwarzanie</span><input type="checkbox" class="opt-loop"></label>
            <label class="sheet-row"><span>${icon("wand-2")} Ukrywaj sterowanie w trakcie</span><input type="checkbox" class="opt-autohide" checked></label>
            <label class="sheet-row"><span>${icon("clock")} Zapamiętuj pozycję</span><input type="checkbox" class="opt-remember" checked></label>
          </div>
          <div class="sheet-actions">
            <button type="button" class="sheet-action opt-copy">${icon("copy")} Kopiuj link do seansu</button>
            <div class="sheet-action-row">
              <button type="button" class="sheet-action opt-log">${icon("file-text")} Kopiuj log</button>
              <button type="button" class="sheet-action opt-log-download">${icon("download")} Pobierz log</button>
            </div>
            <button type="button" class="sheet-action danger opt-forget">${icon("trash-2")} Wyczyść ostatnie linki</button>
          </div>
          <p class="sheet-foot-note">${icon("bug")} <span>Log diagnostyczny (także pełny link źródła) zostaje na tym urządzeniu. <button type="button" class="sheet-log-clear">Wyczyść log</button></span></p>
          <p class="sheet-status" role="status"></p>
          <details class="sheet-help">
            <summary>Skróty klawiszowe</summary>
            <p>Spacja / K — pauza · ← / → — 10 s · J / L — 10 s · ↑ / ↓ — głośność · M — dźwięk · F — pełny ekran · C — napisy · P — obraz w obrazie · 0–9 — skok do procentu · , / . — tempo</p>
          </details>
        </div>
      </div>
    </div>
    <div class="native-panel">
      <form class="native-source" novalidate>
        <div class="source-head">
          <span class="source-eyebrow">${icon("link-2")} Odtwórz z linku</span>
          <span class="source-formats">${icon("radio")} HLS · M3U8 ${icon("film")} MP4 · WEBM · MKV</span>
        </div>
        <div class="native-source-row">
          <span class="source-glyph" aria-hidden="true">${icon("link-2")}</span>
          <input class="source-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/stream.m3u8" aria-label="Adres URL źródła wideo">
          <button type="button" class="source-btn ghost source-paste" title="Wklej link ze schowka">${icon("clipboard-paste")}<span>Wklej</span></button>
          <button type="submit" class="source-btn primary source-submit">${icon("circle-play")}<span>Odtwórz</span></button>
        </div>
        <p class="source-hint">${DEFAULT_HINT}</p>
      </form>
      <div class="native-panel-row">
        ${local ? `<label class="file-button">${icon("film")} <span>Otwórz plik</span><input type="file" class="local-video" accept="video/*,.mkv"></label>` : ""}
        <label class="file-button">${icon("captions")} <span>Dodaj napisy</span><input type="file" class="local-subs" accept=".vtt,.srt" multiple></label>
        <span class="resume-note"></span>
      </div>
      <div class="recent-sources" hidden>
        <div class="recent-head"><span>${icon("clock")} Ostatnie linki</span><button type="button" class="recent-clear">Wyczyść</button></div>
        <div class="recent-list"></div>
      </div>
    </div>
    <p class="player-note">${local ? "Pliki z urządzenia nie są wysyłane na serwer — linki i strumienie ładuje przeglądarka bezpośrednio ze źródła. Ostatnie linki i ustawienia zostają tylko w tej przeglądarce." : "Własny odtwarzacz HTML5 · oryginalna ścieżka audio. Napisy możesz dodać z urządzenia."} Skróty: spacja / K — pauza, ← / → — 10 s, M — dźwięk, F — pełny ekran.</p>
    ${credit ? `<p class="player-note">${escapeHTML(credit)} <a href="${escapeHTML(license)}" target="_blank" rel="noopener">Licencja i autorzy ${icon("arrow-up-right")}</a></p>` : ""}
  </section>`;

  const player = root.querySelector(".native-player");
  // The link box leads the layout, so pasting a source is the first thing a
  // viewer sees — no scrolling past an empty screen.
  player.insertBefore(
    root.querySelector(".native-panel"),
    player.firstElementChild,
  );
  // The settings sheet lives beside the screen, not inside it, so it can grow
  // past the video edge on short or mobile viewports instead of being clipped.
  player
    .querySelector(".native-stage")
    .append(player.querySelector(".native-sheet"));
  const video = root.querySelector("video");
  const message = root.querySelector(".video-message");
  const big = root.querySelector(".big-play");
  const spinner = root.querySelector(".native-spinner");
  const alertBox = root.querySelector(".native-alert");
  const alertTitle = root.querySelector(".alert-title");
  const alertText = root.querySelector(".alert-text");
  const alertDiag = root.querySelector(".alert-diag");
  const alertLog = root.querySelector(".alert-log");
  const alertDetails = root.querySelector(".alert-details");
  const alertOpen = root.querySelector(".alert-open");
  const alertRetry = root.querySelector(".alert-retry");
  const alertCheck = root.querySelector(".alert-check");
  const alertCopy = root.querySelector(".alert-copy-log");
  const alertCopyURL = root.querySelector(".alert-copy-url");
  const alertStatus = root.querySelector(".alert-status");
  const sheetStatus = root.querySelector(".sheet-status");
  const seek = root.querySelector(".native-seek");
  const seekWrap = root.querySelector(".native-seek-wrap");
  const seekTip = root.querySelector(".seek-tip");
  const played = root.querySelector(".native-played");
  const knob = root.querySelector(".native-knob");
  const buffered = root.querySelector(".native-buffer");
  const timeOutput = root.querySelector(".native-time");
  const volume = root.querySelector(".native-volume-slider");
  const mute = root.querySelector(".native-mute");
  const speed = root.querySelector(".native-speed");
  const quality = root.querySelector(".native-quality");
  const qualityField = root.querySelector('[data-field="quality"]');
  const audioField = root.querySelector('[data-field="audio"]');
  const audioSelect = root.querySelector(".native-audio");
  const captions = root.querySelector(".native-captions");
  const note = root.querySelector(".resume-note");
  const sheet = root.querySelector(".native-sheet");
  const settingsButton = root.querySelector('[data-action="settings"]');
  const pipButton = root.querySelector('[data-action="pip"]');
  const kindBadge = root.querySelector(".native-badge.kind");
  const liveBadge = root.querySelector(".native-badge.live");
  const qualityBadge = root.querySelector(".native-badge.quality");
  const nowTitle = root.querySelector(".native-title");
  const sourceInput = root.querySelector(".source-url");
  const sourceHint = root.querySelector(".source-hint");
  const recentsBox = root.querySelector(".recent-sources");
  const recentsList = root.querySelector(".recent-list");
  const localVideo = root.querySelector(".local-video");
  let hideTimer = 0;

  const on = (el, event, fn, options) =>
    el?.addEventListener(event, fn, { ...options, signal: controller.signal });
  const controller = new AbortController();

  player.tabIndex = 0;

  function refreshIcons() {
    try {
      createIcons({ icons: ICONS, attrs: { "stroke-width": 1.6 } });
    } catch {}
  }
  function status(text) {
    message.textContent = text;
    message.hidden = !text;
  }
  function setLoading(active) {
    spinner.hidden = !active;
    player.classList.toggle("is-loading", !!active);
  }
  function setHint(text, tone = "") {
    sourceHint.textContent = text || DEFAULT_HINT;
    sourceHint.classList.toggle("is-error", tone === "error");
    sourceHint.classList.toggle("is-ok", tone === "ok");
  }

  // --- diagnostics --------------------------------------------------------
  // A local, copyable log. It never leaves the device unless the viewer copies
  // it; every failure surface offers that button.
  function pushLog(level, message, extra) {
    if (!message) return;
    const now = Date.now();
    const last = logs[logs.length - 1];
    if (
      last &&
      last.level === level &&
      last.message === message &&
      now - last.t < 1500
    )
      return;
    const entry = { t: now, level, message };
    if (extra !== undefined) {
      try {
        entry.extra = JSON.parse(JSON.stringify(extra));
      } catch {
        entry.extra = String(extra);
      }
    }
    logs.push(entry);
    if (logs.length > MAX_LOG) logs.splice(0, logs.length - MAX_LOG);
    storeSessionLog(logs);
    if (!alertLog.hidden) alertLog.textContent = formatLog(120);
  }
  function formatLog(tail = 0) {
    const entries = tail ? logs.slice(-tail) : logs;
    let native = "?";
    try {
      native = video.canPlayType("application/vnd.apple.mpegurl") || "nie";
    } catch {}
    const lines = [
      "RejStream — log diagnostyczny odtwarzacza",
      `Wersja: ${PLAYER_REVISION} · ${new Date().toISOString()}`,
      `Strona: ${location.href}`,
      `Przeglądarka: ${navigator.userAgent || "-"}`,
      `Platforma: ${navigator.platform || "-"} · okno ${window.innerWidth || 0}x${window.innerHeight || 0} · DPR ${window.devicePixelRatio || 1}`,
      `Online: ${navigator.onLine !== false} · MSE: ${typeof MediaSource !== "undefined"} · HLS natywny: ${native} · PiP: ${typeof video.requestPictureInPicture === "function"} · FS: ${typeof player.requestFullscreen === "function"}`,
      `hls.js: ${hls ? hlsVersion || "załadowany (wersja nieznana)" : "niezaładowany"}`,
      `Źródło: ${current.url || (current.isLocal ? "plik lokalny" : "brak")}`,
      `Format: ${current.kind || "-"}${current.isLocal ? " (plik lokalny)" : ""} · tytuł: ${nowTitle.textContent || "-"}`,
      "",
      "— zdarzenia —",
      ...entries.map((entry) => {
        const stamp = new Date(entry.t).toISOString().slice(11, 23);
        const extra =
          entry.extra !== undefined
            ? ` · ${typeof entry.extra === "string" ? entry.extra : JSON.stringify(entry.extra)}`
            : "";
        return `[${stamp}] ${String(entry.level || "info").toUpperCase().padEnd(5)} ${entry.message}${extra}`;
      }),
    ];
    return lines.join("\n");
  }
  function fallbackCopy(text) {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      const ok = document.execCommand?.("copy");
      area.remove();
      return !!ok;
    } catch {
      return false;
    }
  }
  function setAlertStatus(text, tone = "") {
    alertStatus.textContent = text || "";
    alertStatus.classList.toggle("is-error", tone === "error");
    alertStatus.classList.toggle("is-ok", tone === "ok");
  }
  function setSheetStatus(text, tone = "") {
    sheetStatus.textContent = text || "";
    sheetStatus.classList.toggle("is-error", tone === "error");
    sheetStatus.classList.toggle("is-ok", tone === "ok");
  }
  async function copyText(text) {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {}
    if (!ok) ok = fallbackCopy(text);
    return ok;
  }
  async function copyLog() {
    const text = formatLog();
    const ok = await copyText(text);
    const noteText = ok
      ? "Skopiowano log diagnostyczny do schowka."
      : "Nie udało się skopiować. Otwórz „Szczegóły”, zaznacz log i skopiuj ręcznie.";
    pushLog(ok ? "info" : "warn", noteText);
    note.textContent = noteText;
    setSheetStatus(noteText, ok ? "ok" : "error");
    setAlertStatus(noteText, ok ? "ok" : "error");
    return ok;
  }
  function downloadLog() {
    try {
      const blob = new Blob([formatLog()], {
        type: "text/plain;charset=utf-8",
      });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `rejstream-log-${new Date()
        .toISOString()
        .replace(/[:.]/g, "-")}.txt`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      note.textContent = "Pobrano log diagnostyczny.";
      setSheetStatus("Pobrano log diagnostyczny.", "ok");
      pushLog("info", "log zapisany do pliku");
    } catch {
      note.textContent = "Nie udało się pobrać pliku — skopiuj log przyciskiem.";
      setSheetStatus("Nie udało się pobrać pliku — skopiuj log.", "error");
    }
  }
  function setAlertDiag(text, tone = "") {
    alertDiag.textContent = text || "";
    alertDiag.hidden = !text;
    alertDiag.classList.toggle("is-error", tone === "error");
    alertDiag.classList.toggle("is-ok", tone === "ok");
  }
  function showAlert({ title, text } = {}) {
    alertTitle.textContent = title || "Nie udało się odtworzyć";
    alertText.textContent = text || "";
    setAlertDiag("");
    setAlertStatus("");
    alertLog.hidden = true;
    alertLog.textContent = "";
    alertDetails.setAttribute("aria-expanded", "false");
    const url = current.isLocal ? "" : current.url;
    alertOpen.hidden = !url;
    alertCheck.hidden = !url;
    alertCopyURL.hidden = !url;
    if (url) alertOpen.href = url;
    alertBox.hidden = false;
    player.classList.add("has-alert");
    player.classList.remove("is-idle");
    status("");
    refreshIcons();
  }
  function hideAlert() {
    alertBox.hidden = true;
    player.classList.remove("has-alert");
    alertLog.hidden = true;
    alertDetails.setAttribute("aria-expanded", "false");
  }
  function describeMediaError() {
    const error = video.error;
    const code = Number(error?.code) || 0;
    const names = {
      0: "MEDIA_ERR_UNKNOWN",
      1: "MEDIA_ERR_ABORTED",
      2: "MEDIA_ERR_NETWORK",
      3: "MEDIA_ERR_DECODE",
      4: "MEDIA_ERR_SRC_NOT_SUPPORTED",
    };
    const messages = {
      1: ["Odtwarzanie przerwane", "Przeglądarka przerwała pobieranie. Spróbuj ponownie."],
      2: ["Błąd sieci", "Nie udało się pobrać materiału. Sprawdź połączenie, aktywność linku i CORS."],
      3: ["Błąd dekodowania", "Plik pobrano, ale kodek lub kontener nie jest obsługiwany przez tę przeglądarkę."],
      4: ["Źródło odrzucone", "Link mógł wygasnąć, blokować CORS/hotlinking, wymagać dodatkowych nagłówków albo mieć nieobsługiwany format."],
    };
    const [title, text] =
      messages[code] ||
      ["Nie udało się odtworzyć", "Przeglądarka zgłosiła nieznany błąd odtwarzania."];
    const detail = error?.message ? ` (${error.message})` : "";
    return {
      title,
      text: `${text} Kod: ${names[code] || "MEDIA_ERR_UNKNOWN"}${detail}.`,
      code: `${names[code] || "MEDIA_ERR_UNKNOWN"}${detail}`,
    };
  }
  function describeHlsError(data) {
    const type = data?.type || "?";
    const details = data?.details || "?";
    const http = Number(data?.response?.code) || 0;
    const responseText = data?.response?.text
      ? String(data.response.text).slice(0, 180)
      : "";
    const code = [type, details, http ? `HTTP ${http}` : "", responseText]
      .filter(Boolean)
      .join(" · ");
    if ([401, 403, 404, 410].includes(http))
      return {
        title: `Źródło odpowiedziało HTTP ${http}`,
        text:
          "Link mógł wygasnąć albo serwer blokuje odtwarzanie z innej strony. " +
          "Kliknij „Sprawdź źródło”, a jeśli link działa w nowej karcie, problemem jest CORS lub hotlinking.",
        code,
      };
    if (type === "networkError")
      return {
        title: "Brak dostępu do strumienia",
        text:
          "Playlisty nie udało się pobrać: serwer nie odpowiada albo blokuje odczyt z innej strony (CORS). Czasem winna jest blokada reklam, VPN lub antywirus, a czasem wygasły token. Sprawdź link w nowej karcie albo kliknij „Sprawdź źródło”.",
        code,
      };
    if (type === "mediaError")
      return {
        title: "Błąd dekodowania strumienia",
        text:
          "Strumień pobrano, ale przeglądarka nie potrafi zdekodować któregoś fragmentu. Spróbuj innej jakości lub innego źródła.",
        code,
      };
    if (type === "keySystemError")
      return {
        title: "Strumień chroniony DRM",
        text:
          "Ten materiał wymaga kluczy DRM, których odtwarzacz HTML5 nie obsługuje.",
        code,
      };
    return {
      title: "Nie udało się odtworzyć strumienia",
      text:
        "Sprawdź, czy link jest aktywny i czy źródło pozwala na odtwarzanie z innej domeny (CORS).",
      code,
    };
  }
  async function diagnoseSource({ auto = false } = {}) {
    const url = current.isLocal ? "" : current.url;
    if (!url || diagnosing) return;
    diagnosing = true;
    if (!auto) setAlertDiag("Sprawdzam źródło — HTTP, CORS i początek playlisty…");
    pushLog("info", "diagnostyka: sprawdzam źródło", { auto });
    let summary = "";
    let ok = false;
    try {
      let response;
      if (current.kind === "hls") {
        // GET so the playlist body can be verified for #EXTM3U.
        response = await fetch(url, {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
        });
      } else {
        try {
          response = await fetch(url, {
            method: "HEAD",
            cache: "no-store",
            credentials: "omit",
          });
        } catch (error) {
          pushLog("warn", `diagnostyka: HEAD nieudany (${error?.name || error})`);
          response = await fetch(url, {
            method: "GET",
            headers: { Range: "bytes=0-0" },
            cache: "no-store",
            credentials: "omit",
          });
        }
      }
      const type = response.headers.get("content-type") || "brak content-type";
      const length = response.headers.get("content-length");
      pushLog(
        response.ok ? "info" : "warn",
        `diagnostyka: HTTP ${response.status} ${response.statusText || ""} · ${type}${length ? ` · ${length} B` : ""}`,
        { url },
      );
      if (!response.ok) {
        summary = `Serwer odpowiedział HTTP ${response.status} ${response.statusText || ""}. To najczęściej wygasły token, brak dostępu lub blokada hotlinkingu.`;
      } else {
        ok = true;
        summary = `Serwer odpowiada: HTTP ${response.status}, ${type}. CORS pozwala przeczytać odpowiedź.`;
        if (failureKind === "media")
          summary += " Sam plik jest osiągalny — problemem jest kodek/format, nie link.";
      }
      if (current.kind === "hls" && response.ok) {
        let text = "";
        try {
          if (response.body?.getReader) {
            const reader = response.body.getReader();
            const chunk = await reader.read();
            text = new TextDecoder().decode(chunk.value || new Uint8Array());
            try {
              await reader.cancel();
            } catch {}
          } else {
            text = (await response.text()).slice(0, 400);
          }
        } catch (error) {
          pushLog("warn", `diagnostyka: nie udało się odczytać playlisty (${error?.name || error})`);
        }
        if (text) {
          const isPlaylist = text.trimStart().startsWith("#EXTM3U");
          pushLog(
            isPlaylist ? "info" : "warn",
            isPlaylist
              ? "diagnostyka: playlista wygląda poprawnie (#EXTM3U)"
              : "diagnostyka: odpowiedź nie zaczyna się od #EXTM3U",
            { preview: text.slice(0, 160) },
          );
          if (!isPlaylist) {
            ok = false;
            summary +=
              " Odpowiedź nie zaczyna się od #EXTM3U — to może być strona błędu lub inny format, nie playlista HLS.";
          } else {
            summary += " Playlista zaczyna się od #EXTM3U.";
          }
        }
      }
    } catch (error) {
      ok = false;
      pushLog(
        "warn",
        `diagnostyka: żądanie CORS nie doszło (${error?.name || "Error"}: ${error?.message || error})`,
        { url },
      );
      // A no-cors request still proves the host is reachable: opaque responses
      // resolve even without Access-Control-Allow-Origin. If this also fails,
      // the domain is blocked locally (adblock/VPN/DNS) or truly dead.
      let reachable = false;
      try {
        await fetch(url, {
          mode: "no-cors",
          cache: "no-store",
          credentials: "omit",
        });
        reachable = true;
        pushLog("info", "diagnostyka: serwer osiągalny, brak nagłówka CORS");
      } catch (probeError) {
        pushLog(
          "error",
          `diagnostyka: żądanie bez CORS też nie doszło (${probeError?.name || "Error"}: ${probeError?.message || probeError})`,
        );
      }
      if (reachable) {
        summary =
          failureKind === "media"
            ? "Serwer odpowiada, ale strona nie może odczytać pliku (CORS). Odtwarzacz wideo może jednak grać bez CORS, więc przyczyną jest raczej nieobsługiwany kodek lub kontener — sprawdź kod błędu powyżej."
            : "Serwer odpowiada, ale nie pozwala stronie odczytać playlisty (brak nagłówka CORS lub odmowa dostępu, np. wygasły token). Przeglądarka blokuje odtwarzanie i strona nie może tego obejść. Otwórz link w VLC — w przeglądarce zadziała tylko na stronie samego serwera.";
        pushLog(
          "error",
          failureKind === "media"
            ? "diagnostyka: brak CORS — plik nadal może działać w <video>, winny jest raczej kodek"
            : "diagnostyka: brak CORS — odtwarzanie w przeglądarce zablokowane",
        );
      } else {
        summary =
          "Przeglądarka nie może połączyć się z serwerem: domena jest zablokowana (blokada reklam, VPN, antywirus), brakuje DNS albo link jest martwy. Wyłącz blokadę/VPN dla tej strony i spróbuj w Chrome lub Edge. Jeśli link nie otwiera się też w nowej karcie, serwer nie działa.";
        pushLog("error", "diagnostyka: serwer nieosiągalny — blokada, DNS lub martwy link");
      }
    } finally {
      diagnosing = false;
      pushLog(ok ? "info" : "error", `diagnostyka: ${summary}`);
      if (url === current.url && !current.isLocal)
        setAlertDiag(summary, ok ? "ok" : "error");
    }
  }
  function saveSettings() {
    writeStore(SETTINGS_KEY, settings);
  }
  function saveProgress(force = false) {
    if (!settings.remember) return;
    tracker?.sample({
      time: video.currentTime,
      duration: video.duration,
      playing: !video.paused && !video.seeking && !video.ended,
      rate: video.playbackRate,
      ended: video.ended,
      force: force === true,
    });
  }
  function attemptPlay() {
    if (!video.currentSrc && !video.src && !hls) return;
    autoplayPending = false;
    let promise;
    try {
      promise = video.play();
    } catch {
      return;
    }
    if (promise?.catch)
      promise.catch((error) => {
        // An empty <video> rejects until media arrives — that is not a policy
        // block, so keep quiet and let the next ready event try again.
        if (!video.readyState) {
          autoplayPending = true;
          return;
        }
        big.hidden = false;
        status(
          error?.name === "NotAllowedError"
            ? "Przeglądarka wstrzymała automatyczne odtwarzanie. Naciśnij play."
            : "Naciśnij play, aby rozpocząć odtwarzanie.",
        );
      });
  }
  function toggle() {
    if (!video.currentSrc && !video.src && !hls) {
      sourceInput.focus();
      setHint("Najpierw wklej link do filmu albo wybierz plik.", "error");
      return;
    }
    if (video.paused) attemptPlay();
    else video.pause();
  }
  function skip(seconds) {
    if (Number.isFinite(video.duration))
      video.currentTime = clamp(video.currentTime + seconds, 0, video.duration);
  }
  function setVolume(value) {
    video.volume = clamp(value, 0, 1);
    video.muted = video.volume === 0;
  }
  function cycleCaptions() {
    const options = [...captions.options];
    if (options.length < 2) {
      status("Dodaj plik napisów (SRT / VTT), aby je włączyć.");
      return;
    }
    const index = captions.selectedIndex;
    captions.selectedIndex =
      index >= options.length - 1 ? 0 : index + 1;
    captions.dispatchEvent(new Event("change"));
  }
  function nudgeSpeed(direction) {
    const index = SPEEDS.indexOf(Number(video.playbackRate));
    const next = SPEEDS[clamp((index < 0 ? 2 : index) + direction, 0, SPEEDS.length - 1)];
    video.playbackRate = next;
    speed.value = String(next);
    settings.rate = next;
    saveSettings();
    status(`Tempo ${String(next).replace(".", ",")}×`);
    setTimeout(() => status(""), 1200);
  }
  function scheduleHide() {
    clearTimeout(hideTimer);
    if (!settings.autohide || video.paused || !sheet.hidden) return;
    hideTimer = setTimeout(() => {
      if (!video.paused && sheet.hidden) player.classList.add("is-idle");
    }, 2800);
  }
  function showControls() {
    player.classList.remove("is-idle");
    scheduleHide();
  }
  function setSheet(open) {
    if (open) player.classList.remove("is-idle");
    player.classList.toggle("sheet-open", !!open);
    sheet.hidden = !open;
    settingsButton.setAttribute("aria-expanded", open ? "true" : "false");
    settingsButton.classList.toggle("is-active", open);
    if (open) {
      refreshIcons();
      const first = sheet.querySelector("select, input, button");
      first?.focus?.({ preventScroll: true });
    } else {
      if (sheet.contains(document.activeElement))
        settingsButton.focus?.({ preventScroll: true });
      scheduleHide();
    }
  }
  function setBadge(element, text) {
    element.textContent = text || "";
    element.hidden = !text;
  }

  function destroyHls() {
    clearTimeout(fallbackTimer);
    fallbackTimer = 0;
    if (!hls) return;
    try {
      hls.destroy();
    } catch {}
    hls = null;
  }
  function buildQuality() {
    qualityField.hidden = false;
    const levels = hls?.levels || [];
    const entries = levels
      .map((level, index) => ({
        index,
        height: level.height || 0,
        bitrate: level.bitrate || 0,
      }))
      .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
    quality.innerHTML =
      '<option value="-1">Automatyczna</option>' +
      entries
        .map(
          (entry) =>
            `<option value="${entry.index}">${
              entry.height
                ? `${entry.height}p`
                : `${Math.round(entry.bitrate / 1000)} kb/s`
            }</option>`,
        )
        .join("");
    quality.value = "-1";
  }
  function buildAudio() {
    const tracks = hls?.audioTracks || [];
    audioField.hidden = tracks.length < 2;
    if (tracks.length < 2) return;
    audioSelect.innerHTML = tracks
      .map(
        (track, index) =>
          `<option value="${index}"${index === hls.audioTrack ? " selected" : ""}>${escapeHTML(
            track.name || track.lang || `Ścieżka ${index + 1}`,
          )}</option>`,
      )
      .join("");
  }
  function revealScreen() {
    const screen = player.querySelector(".native-screen");
    if (!screen?.scrollIntoView) return;
    const rect = screen.getBoundingClientRect();
    if (rect.top >= 0 && rect.bottom <= (window.innerHeight || 0)) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    screen.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "center",
    });
  }
  function markReady() {
    sourceReady = true;
    clearTimeout(watchdogTimer);
    watchdogTimer = 0;
    setLoading(false);
    hideAlert();
    player.classList.add("has-source");
    if (!video.error) status("");
    if (current.url && !current.isLocal && recentFor !== current.url) {
      recentFor = current.url;
      addRecent(current.url, current.label);
    }
    pushLog("info", "źródło gotowe do odtwarzania", {
      duration: Number.isFinite(video.duration) ? video.duration : "live/nieznany",
      size: `${video.videoWidth || 0}x${video.videoHeight || 0}`,
    });
    if (autoplayPending) attemptPlay();
    revealScreen();
  }
  function failSource(text, { title, code, kind = "network" } = {}) {
    failureKind = kind;
    clearTimeout(fallbackTimer);
    clearTimeout(watchdogTimer);
    watchdogTimer = 0;
    setLoading(false);
    autoplayPending = false;
    bufferingLogged = false;
    pushLog("error", `odtwarzanie nie powiodło się: ${title || text}`, {
      text,
      code,
    });
    showAlert({ title, text });
    if (current.url && !current.isLocal && autoDiagnosedFor !== current.url) {
      autoDiagnosedFor = current.url;
      setAlertDiag("Sprawdzam źródło — HTTP, CORS i początek playlisty…");
      diagnoseSource({ auto: true });
    }
  }
  function updateTime() {
    const duration = video.duration;
    const live = duration === Infinity;
    liveBadge.hidden = !live;
    if (live) {
      timeOutput.textContent = "Na żywo";
      seek.disabled = true;
      played.style.width = "100%";
      knob.style.left = "100%";
    } else {
      timeOutput.textContent = `${time(video.currentTime)} / ${
        Number.isFinite(duration) && duration > 0 ? time(duration) : "0:00"
      }`;
      const percent = duration ? clamp((video.currentTime / duration) * 100, 0, 100) : 0;
      played.style.width = `${percent}%`;
      knob.style.left = `${percent}%`;
      seek.value = String(Math.round(percent * 10));
    }
    let end = 0;
    try {
      for (let i = 0; i < video.buffered.length; i++)
        end = Math.max(end, video.buffered.end(i));
    } catch {}
    buffered.style.width =
      Number.isFinite(duration) && duration > 0
        ? `${clamp((end / duration) * 100, 0, 100)}%`
        : live
          ? "100%"
          : "0%";
  }
  function syncVolume() {
    const level = video.muted ? 0 : video.volume;
    volume.value = String(level);
    mute.dataset.audio = level === 0 ? "mute" : level < 0.5 ? "low" : "high";
    mute.classList.toggle("is-muted", level === 0);
  }
  function currentSourceURL() {
    return current.isLocal ? "" : current.url;
  }
  function addRecent(url, label) {
    const list = readStore(SOURCES_KEY, [])
      .filter((item) => item && typeof item.url === "string" && item.url !== url)
      .slice(0, MAX_SOURCES - 1);
    list.unshift({ url, label: label || sourceLabel(url), at: Date.now() });
    writeStore(SOURCES_KEY, list);
    renderRecents();
  }
  function renderRecents() {
    const list = readStore(SOURCES_KEY, []).filter(
      (item) => item && typeof item.url === "string",
    );
    recentsBox.hidden = list.length === 0;
    recentsList.innerHTML = list
      .map(
        (item, index) => `<div class="recent-item">
          <button type="button" class="recent-open" data-index="${index}" title="${escapeHTML(item.url)}">
            <span class="recent-icon">${icon("film")}</span>
            <span class="native-recent-copy"><b>${escapeHTML(item.label || sourceLabel(item.url))}</b><small>${escapeHTML(hostOf(item.url))}${sourceKind(item.url) === "hls" ? " · HLS" : ""}</small></span>
          </button>
          <button type="button" class="recent-remove" data-index="${index}" aria-label="Usuń ${escapeHTML(item.label || sourceLabel(item.url))} z listy">${icon("x")}</button>
        </div>`,
      )
      .join("");
    refreshIcons();
  }

  function setNative(url, autoplay) {
    video.src = url;
    video.load();
    status("Ładowanie filmu…");
    setLoading(true);
    hideAlert();
    pushLog("info", current.isLocal ? "ładuję plik lokalny natywnie" : "ładuję źródło natywnie", {
      kind: current.kind,
      autoplay: !!autoplay,
    });
    autoplayPending = !!autoplay;
    if (autoplay) attemptPlay();
  }

  async function attachHls(url, token, autoplay) {
    destroyHls();
    setLoading(true);
    status("Łączenie ze strumieniem HLS…");
    hideAlert();
    pushLog("info", "uruchamiam odtwarzanie HLS", { url });
    autoplayPending = !!autoplay;
    try {
      hlsModule ||= await import("hls.js");
    } catch {
      hlsModule = null;
    }
    if (disposed || token !== loadToken) return;
    const Hls = hlsModule?.default || hlsModule;
    hlsVersion = Hls?.version || "";
    pushLog("info", "hls.js gotowy", {
      version: hlsVersion || "?",
      supported: !!Hls?.isSupported?.(),
    });
    if (!Hls || !Hls.isSupported?.()) {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        setNative(url, autoplay);
        return;
      }
      failSource(
        "Ta przeglądarka nie potrafi odtworzyć HLS. Spróbuj w Safari lub Chrome z najnowszą wersją.",
      );
      return;
    }
    const instance = new Hls({
      enableWorker: true,
      backBufferLength: 90,
      maxBufferLength: 30,
    });
    hls = instance;
    instance.on(Hls.Events.MANIFEST_PARSED, () => {
      if (token !== loadToken) return;
      pushLog("info", "playlista HLS wczytana", {
        levels: instance.levels?.length || 0,
        heights: (instance.levels || []).map((level) => level.height || level.bitrate || "?"),
        audioTracks: instance.audioTracks?.length || 0,
      });
      buildQuality();
      buildAudio();
      markReady();
    });
    instance.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
      if (token !== loadToken) return;
      const level = hls?.levels?.[data?.level];
      const label = level
        ? level.height
          ? `${level.height}p`
          : `${Math.round(level.bitrate / 1000)} kb/s`
        : "";
      setBadge(qualityBadge, label);
      pushLog("info", `jakość strumienia: ${label || data?.level}`, {
        level: data?.level,
      });
    });
    instance.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
      if (token !== loadToken) return;
      pushLog("info", `ścieżki audio: ${instance.audioTracks?.length || 0}`, {
        selected: instance.audioTrack,
      });
      buildAudio();
    });
    let networkRetries = 0;
    let mediaRetries = 0;
    instance.on(Hls.Events.ERROR, (_event, data) => {
      if (token !== loadToken) return;
      pushLog(
        data?.fatal ? "error" : "warn",
        `HLS: ${data?.details || data?.type || "błąd"}`,
        {
          fatal: !!data?.fatal,
          type: data?.type,
          http: data?.response?.code || 0,
          reason: data?.reason || "",
          url: data?.url || data?.frag?.url || "",
          text: data?.response?.text ? String(data.response.text).slice(0, 180) : "",
        },
      );
      if (!data?.fatal) return;
      // A manifest/level failure is final: retrying cannot fix CORS, a blocked
      // host or an expired token, and it only delayed the alert by 15 s before.
      // Only fragment-level network errors get one cheap retry.
      const playlistFailure = /manifest|level/i.test(String(data?.details || ""));
      if (
        data.type === Hls.ErrorTypes.NETWORK_ERROR &&
        !playlistFailure &&
        networkRetries < 1
      ) {
        networkRetries += 1;
        status("Przerwano pobieranie fragmentu. Ponawiam…");
        try {
          instance.startLoad();
          return;
        } catch {}
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 1) {
        mediaRetries += 1;
        status("Problem z dekodowaniem — próbuję odzyskać obraz…");
        try {
          instance.recoverMediaError();
          return;
        } catch {}
      }
      const description = describeHlsError(data);
      failSource(description.text, {
        ...description,
        kind: data.type === Hls.ErrorTypes.MEDIA_ERROR ? "media" : "network",
      });
    });
    instance.attachMedia(video);
    instance.loadSource(url);
    if (autoplay) attemptPlay();
  }

  function armWatchdog(token) {
    sourceReady = false;
    clearTimeout(watchdogTimer);
    watchdogTimer = setTimeout(() => {
      if (disposed || token !== loadToken || sourceReady) return;
      pushLog(
        "warn",
        "źródło nie odpowiedziało w 15 s — uruchamiam diagnostykę",
      );
      failSource(
        "Źródło nie odpowiedziało w ciągu 15 sekund. To może być martwy link, blokada CORS, bardzo wolny serwer albo format, którego przeglądarka nie pobiera. Sprawdź adres w nowej karcie i skopiuj log.",
        { title: "Źródło nie odpowiada" },
      );
    }, 15000);
  }
  function commit(url, { autoplay = true, remember = true } = {}, kind) {
    saveProgress();
    destroyHls();
    clearTimeout(fallbackTimer);
    const token = ++loadToken;
    const resolvedKind = kind || sourceKind(url);
    current = {
      url,
      kind: resolvedKind,
      label: sourceLabel(url),
      isLocal: false,
    };
    video.pause();
    player.classList.remove("is-playing");
    if (resolvedKind !== "hls") {
      video.removeAttribute("src");
      video.load();
    }
    hideAlert();
    autoDiagnosedFor = "";
    bufferingLogged = false;
    resumeKey = null;
    recentFor = "";
    key = `url:${url}`;
    tracker = createProgress(key, { label: current.label, episode: key });
    pushLog("info", "ustawiono nowe źródło", {
      kind: resolvedKind,
      label: current.label,
      url,
    });
    armWatchdog(token);
    nowTitle.textContent = current.label;
    setBadge(kindBadge, kindLabel(resolvedKind, url));
    setBadge(qualityBadge, "");
    setBadge(liveBadge, "");
    note.textContent = "";
    seek.disabled = true;
    qualityField.hidden = true;
    audioField.hidden = true;
    quality.innerHTML = '<option value="-1">Automatyczna</option>';
    player.classList.add("has-source");
    if (resolvedKind === "hls") {
      attachHls(url, token, autoplay);
    } else {
      setNative(url, autoplay);
      if (resolvedKind === "unknown") {
        // Extension-less links are often HLS; give the native player a chance,
        // then fall back automatically instead of asking the viewer to guess.
        clearTimeout(fallbackTimer);
        fallbackTimer = setTimeout(() => {
          if (token !== loadToken || video.readyState >= 1) return;
          current.kind = "hls";
          setBadge(kindBadge, "HLS");
          attachHls(url, token, autoplayPending);
        }, 7000);
      }
    }
    if (remember) recentFor = "";
  }

  function openURL(raw, options = {}) {
    const url = normalizeSourceURL(raw);
    const kind = sourceKind(url);
    if (!url) {
      setHint("To nie wygląda na poprawny adres. Użyj pełnego linku http(s).", "error");
      pushLog("warn", "odrzucono niepoprawny adres źródła", {
        raw: String(raw ?? "").slice(0, 300),
      });
      sourceInput.focus();
      return false;
    }
    if (kind === "page") {
      setHint(
        "To link do serwisu, nie do pliku. Skopiuj bezpośredni adres strumienia .m3u8 albo pliku .mp4.",
        "error",
      );
      pushLog("warn", "odrzucono link do strony zamiast pliku", { url });
      return false;
    }
    sourceInput.value = url;
    setHint(
      url.startsWith("http:") && location.protocol === "https:"
        ? "Uwaga: strona działa po HTTPS, a link po HTTP — przeglądarka może zablokować taki materiał. Preferuj adresy https."
        : DEFAULT_HINT,
      url.startsWith("http:") && location.protocol === "https:" ? "error" : "",
    );
    commit(url, options, kind);
    return true;
  }

  // --- source panel -------------------------------------------------------
  on(root.querySelector(".native-source"), "submit", (event) => {
    event.preventDefault();
    openURL(sourceInput.value, { autoplay: true });
  });
  on(root.querySelector(".source-paste"), "click", async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error("no clipboard");
      const text = await navigator.clipboard.readText();
      if (!text?.trim()) throw new Error("empty");
      sourceInput.value = text.trim();
      pushLog("info", "wklejono link ze schowka");
      if (openURL(text.trim(), { autoplay: true }))
        setHint("Link wklejony — uruchamiam odtwarzanie.", "ok");
    } catch (error) {
      sourceInput.focus();
      pushLog("warn", `schowek niedostępny (${error?.name || error})`);
      setHint("Przeglądarka nie udostępniła schowka. Wklej link ręcznie (Ctrl / ⌘ + V).", "error");
    }
  });
  on(root.querySelector(".recent-list"), "click", (event) => {
    const open = event.target.closest(".recent-open");
    if (open) {
      const item = readStore(SOURCES_KEY, [])[Number(open.dataset.index)];
      if (item?.url) {
        sourceInput.value = item.url;
        openURL(item.url, { autoplay: true });
      }
      return;
    }
    const remove = event.target.closest(".recent-remove");
    if (remove) {
      const list = readStore(SOURCES_KEY, []);
      list.splice(Number(remove.dataset.index), 1);
      writeStore(SOURCES_KEY, list);
      renderRecents();
    }
  });
  on(root.querySelector(".recent-clear"), "click", () => {
    writeStore(SOURCES_KEY, []);
    renderRecents();
    note.textContent = "Usunięto zapisane linki.";
  });
  // --- transport & overlays ----------------------------------------------
  const actions = {
    play: toggle,
    back: () => skip(-10),
    forward: () => skip(10),
    mute: () => {
      video.muted = !video.muted;
      if (!video.muted && video.volume === 0) video.volume = 0.6;
    },
    settings: () => setSheet(sheet.hidden),
    fullscreen: fullscreen,
    pip: togglePip,
  };
  root.querySelectorAll("[data-action]").forEach((button) =>
    on(button, "click", () => actions[button.dataset.action]?.()),
  );
  on(big, "click", toggle);
  on(video, "pointerdown", () => player.focus({ preventScroll: true }));
  on(video, "click", toggle);
  on(video, "dblclick", fullscreen);
  on(alertRetry, "click", () => {
    hideAlert();
    if (current.url && !current.isLocal) openURL(current.url, { autoplay: true });
    else if (current.isLocal) setNative(current.url, false);
    else sourceInput.focus();
  });
  on(alertCopy, "click", () => copyLog());
  on(root.querySelector(".alert-copy-url"), "click", async () => {
    const url = current.url;
    if (!url || current.isLocal) return;
    const ok = await copyText(url);
    const message = ok
      ? "Skopiowano link źródła — możesz wkleić go w VLC."
      : "Nie udało się skopiować linku. Zaznacz go w szczegółach logu.";
    setAlertStatus(message, ok ? "ok" : "error");
    pushLog(ok ? "info" : "warn", "kopiowanie samego linku źródła", { ok });
  });
  on(alertCheck, "click", () => diagnoseSource());
  on(alertDetails, "click", () => {
    const open = alertLog.hidden;
    alertLog.hidden = !open;
    alertDetails.setAttribute("aria-expanded", open ? "true" : "false");
    alertLog.textContent = open ? formatLog(120) : "";
    if (open) alertLog.scrollTop = alertLog.scrollHeight;
  });
  on(root.querySelector(".opt-log"), "click", () => copyLog());
  on(root.querySelector(".opt-log-download"), "click", downloadLog);
  on(root.querySelector(".sheet-log-clear"), "click", () => {
    logs.splice(0, logs.length);
    storeSessionLog(logs);
    setSheetStatus("Wyczyszczono log diagnostyczny.", "ok");
    note.textContent = "Wyczyszczono log diagnostyczny.";
  });
  on(root.querySelector(".sheet-close"), "click", () => setSheet(false));
  on(document, "pointerdown", (event) => {
    if (sheet.hidden) return;
    if (sheet.contains(event.target) || settingsButton.contains(event.target)) return;
    setSheet(false);
  });
  on(document, "keydown", (event) => {
    if (event.key === "Escape" && !sheet.hidden) setSheet(false);
  });

  on(video, "play", () => {
    player.classList.add("is-playing");
    big.hidden = true;
    status("");
    scheduleHide();
    saveProgress();
    pushLog("info", "odtwarzanie", {
      at: Math.round(video.currentTime * 10) / 10,
      rate: video.playbackRate,
    });
  });
  on(video, "pause", () => {
    player.classList.remove("is-playing", "is-idle");
    if (!video.ended) big.hidden = false;
    clearTimeout(hideTimer);
    saveProgress();
    pushLog("info", "pauza", { at: Math.round(video.currentTime * 10) / 10 });
  });
  on(video, "ended", () => {
    player.classList.remove("is-playing");
    big.hidden = false;
    saveProgress(true);
    pushLog("info", "koniec materiału");
  });
  on(video, "timeupdate", () => {
    updateTime();
    saveProgress();
  });
  on(video, "durationchange", updateTime);
  on(video, "progress", updateTime);
  on(video, "loadedmetadata", () => {
    setLoading(false);
    status("");
    const duration = video.duration;
    seek.disabled = !Number.isFinite(duration) || duration <= 0;
    updateTime();
    pushLog("info", "metadane wideo", {
      duration: Number.isFinite(duration) ? duration : "live/Infinity",
      dimensions: `${video.videoWidth || 0}x${video.videoHeight || 0}`,
      readyState: video.readyState,
    });
    if (settings.remember && key && resumeKey !== key) {
      resumeKey = key;
      const saved = position(key);
      if (
        saved > 2 &&
        Number.isFinite(duration) &&
        duration > 0 &&
        saved < duration - 1
      ) {
        video.currentTime = saved;
        note.textContent = `Wznowiono od ${time(saved)} · zapisane na tym urządzeniu`;
      }
    }
    markReady();
  });
  on(video, "loadeddata", () => setLoading(false));
  on(video, "canplay", () => {
    setLoading(false);
    if (autoplayPending) attemptPlay();
  });
  on(video, "waiting", () => {
    setLoading(true);
    if (!video.paused) status("Buforowanie…");
    if (!bufferingLogged) {
      bufferingLogged = true;
      pushLog("warn", "buforowanie — czekam na dane", {
        at: Math.round(video.currentTime * 10) / 10,
        readyState: video.readyState,
        online: navigator.onLine !== false,
      });
    }
  });
  on(video, "playing", () => {
    setLoading(false);
    status("");
    bufferingLogged = false;
    hideAlert();
    pushLog("info", "obraz i dźwięk grają");
  });
  on(video, "stalled", () => pushLog("warn", "przerwany strumień danych (stalled)"));
  on(window, "offline", () => pushLog("warn", "przeglądarka zgłosiła brak internetu"));
  on(window, "online", () => pushLog("info", "przeglądarka zgłosiła powrót internetu"));
  on(video, "seeking", () => {
    tracker?.resetSampling();
    setLoading(true);
  });
  on(video, "seeked", () => {
    setLoading(false);
    updateTime();
    saveProgress(true);
  });
  on(video, "error", () => {
    setLoading(false);
    const error = video.error;
    pushLog("error", "błąd elementu video", {
      code: error?.code || 0,
      message: error?.message || "",
      src: current.isLocal ? "blob:plik lokalny" : current.url,
      networkState: video.networkState,
      readyState: video.readyState,
    });
    if (
      current.kind === "unknown" &&
      current.url &&
      !current.isLocal
    ) {
      const token = ++loadToken;
      current.kind = "hls";
      setBadge(kindBadge, "HLS");
      pushLog("info", "próbuję tego samego linku jako strumienia HLS");
      attachHls(current.url, token, autoplayPending);
      return;
    }
    const description = describeMediaError();
    failSource(description.text, { ...description, kind: "media" });
  });
  on(video, "volumechange", () => {
    syncVolume();
    settings.volume = video.volume;
    settings.muted = video.muted;
    saveSettings();
  });
  on(video, "ratechange", () => {
    speed.value = String(video.playbackRate);
    settings.rate = video.playbackRate;
    saveSettings();
  });
  on(window, "pagehide", () => saveProgress(true));

  on(seek, "input", () => {
    if (Number.isFinite(video.duration) && video.duration > 0)
      video.currentTime = (video.duration * Number(seek.value)) / 1000;
  });
  const showSeekTip = (event) => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    const rect = seekWrap.getBoundingClientRect();
    const percent = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    seekTip.hidden = false;
    seekTip.textContent = time(video.duration * percent);
    seekTip.style.left = `${percent * 100}%`;
  };
  on(seekWrap, "pointermove", showSeekTip);
  on(seekWrap, "pointerdown", showSeekTip);
  on(seekWrap, "pointerleave", () => {
    seekTip.hidden = true;
  });
  on(volume, "input", () => setVolume(Number(volume.value)));
  on(speed, "change", () => {
    video.playbackRate = Number(speed.value);
  });
  on(quality, "change", () => {
    if (!hls) return;
    if (quality.value === "-1") {
      hls.currentLevel = -1;
      setBadge(qualityBadge, "");
    } else {
      hls.currentLevel = Number(quality.value);
    }
  });
  on(audioSelect, "change", () => {
    if (hls) hls.audioTrack = Number(audioSelect.value);
  });
  on(captions, "change", () => {
    [...video.textTracks].forEach(
      (track, index) =>
        (track.mode = captions.value === String(index) ? "showing" : "disabled"),
    );
    note.textContent =
      captions.value === "off"
        ? ""
        : `Napisy: ${captions.options[captions.selectedIndex]?.textContent || ""}`;
  });
  on(root.querySelector(".local-subs"), "change", async (event) => {
    for (const file of event.target.files) {
      if (file.size > 5 * 1024 * 1024) {
        status("Plik napisów jest za duży (maks. 5 MB).");
        continue;
      }
      const text = await file.text();
      if (disposed) return;
      const vtt = file.name.toLowerCase().endsWith(".srt")
        ? srtToVtt(text)
        : text.replace(/^\uFEFF/, "");
      if (!vtt.startsWith("WEBVTT")) {
        status("Nieprawidłowy format napisów. Użyj VTT lub SRT.");
        continue;
      }
      const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      objectURLs.push(url);
      const track = document.createElement("track");
      track.kind = "subtitles";
      track.label = file.name;
      track.src = url;
      video.append(track);
      const index = video.querySelectorAll("track").length - 1;
      captions.add(new Option(file.name, String(index)));
      captions.value = String(index);
      [...video.textTracks].forEach(
        (item, i) => (item.mode = i === index ? "showing" : "disabled"),
      );
      on(track, "error", () =>
        status("Nie udało się odczytać napisów. Sprawdź zawartość pliku."),
      );
    }
    event.target.value = "";
  });

  // --- settings -----------------------------------------------------------
  root.querySelector(".opt-loop").checked = settings.loop;
  root.querySelector(".opt-autohide").checked = settings.autohide;
  root.querySelector(".opt-remember").checked = settings.remember;
  root.querySelector(".opt-cuesize").value = settings.cueSize;
  speed.value = String(settings.rate);
  video.loop = settings.loop;
  video.volume = settings.volume;
  video.muted = settings.muted;
  video.playbackRate = settings.rate;
  video.dataset.cue = settings.cueSize;
  syncVolume();
  on(root.querySelector(".opt-loop"), "change", (event) => {
    settings.loop = event.target.checked;
    video.loop = settings.loop;
    saveSettings();
  });
  on(root.querySelector(".opt-autohide"), "change", (event) => {
    settings.autohide = event.target.checked;
    saveSettings();
    if (!settings.autohide) {
      clearTimeout(hideTimer);
      player.classList.remove("is-idle");
    } else scheduleHide();
  });
  on(root.querySelector(".opt-remember"), "change", (event) => {
    settings.remember = event.target.checked;
    saveSettings();
    note.textContent = settings.remember
      ? "Pozycja będzie zapisywana na tym urządzeniu."
      : "Zapamiętywanie pozycji wyłączone.";
  });
  on(root.querySelector(".opt-cuesize"), "change", (event) => {
    settings.cueSize = event.target.value;
    video.dataset.cue = settings.cueSize;
    saveSettings();
  });
  on(root.querySelector(".opt-copy"), "click", async () => {
    const url = currentSourceURL();
    if (!url) {
      note.textContent = "Najpierw otwórz link — wtedy skopiujesz gotowy adres seansu.";
      return;
    }
    try {
      const share = new URL(location.href);
      share.hash = "local";
      share.search = "";
      share.searchParams.set("src", url);
      await navigator.clipboard.writeText(share.href);
      note.textContent = "Skopiowano link do tego seansu.";
    } catch {
      sourceInput.value = url;
      sourceInput.select?.();
      note.textContent = "Skopiuj zaznaczony link ręcznie (Ctrl / ⌘ + C).";
    }
  });
  on(root.querySelector(".opt-forget"), "click", () => {
    writeStore(SOURCES_KEY, []);
    renderRecents();
    note.textContent = "Usunięto listę ostatnich linków.";
  });

  // --- fullscreen / picture in picture / keyboard -------------------------
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (player.requestFullscreen) await player.requestFullscreen();
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else status("Pełny ekran nie jest obsługiwany w tej przeglądarce.");
    } catch {
      status("Nie udało się włączyć pełnego ekranu.");
    }
  }
  async function togglePip() {
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      status("Obraz w obrazie nie jest dostępny dla tego źródła.");
    }
  }
  const pipAvailable =
    typeof video.requestPictureInPicture === "function" &&
    document.pictureInPictureEnabled !== false;
  pipButton.hidden = !pipAvailable;
  on(document, "fullscreenchange", () => {
    const active = !!document.fullscreenElement;
    player.classList.toggle("is-fullscreen", active);
    showControls();
  });

  on(player, "pointermove", showControls);
  on(player, "pointerdown", showControls);
  on(player, "keydown", (event) => {
    const tag = event.target.tagName;
    if (["INPUT", "SELECT", "TEXTAREA"].includes(tag)) return;
    if (tag === "BUTTON" && (event.key === " " || event.key === "Enter")) return;
    const key = event.key;
    let handled = true;
    if (key === " " || key.toLowerCase() === "k") toggle();
    else if (key === "ArrowLeft" || key.toLowerCase() === "j") skip(-10);
    else if (key === "ArrowRight" || key.toLowerCase() === "l") skip(10);
    else if (key === "ArrowUp") setVolume(video.volume + 0.05);
    else if (key === "ArrowDown") setVolume(video.volume - 0.05);
    else if (key.toLowerCase() === "m") actions.mute();
    else if (key.toLowerCase() === "f") fullscreen();
    else if (key.toLowerCase() === "c") cycleCaptions();
    else if (key.toLowerCase() === "p" && pipAvailable) togglePip();
    else if (/^[0-9]$/.test(key) && Number.isFinite(video.duration))
      video.currentTime = (video.duration * Number(key)) / 10;
    else if (key === ",") nudgeSpeed(-1);
    else if (key === ".") nudgeSpeed(1);
    else if (key === "Escape" && !sheet.hidden) setSheet(false);
    else handled = false;
    if (handled) {
      event.preventDefault();
      showControls();
    }
  });
  on(player, "focus", refreshIcons);

  if (localVideo)
    on(localVideo, "change", (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      saveProgress();
      destroyHls();
      clearTimeout(fallbackTimer);
      ++loadToken;
      key = `local:${encodeURIComponent(file.name)}:${file.size}:${file.lastModified}`;
      tracker = createProgress(key, { label: file.name, episode: key });
      current = { url: "", kind: "file", label: file.name, isLocal: true };
      hideAlert();
      autoDiagnosedFor = "";
      bufferingLogged = false;
      video.pause();
      video.removeAttribute("src");
      video.load();
      player.classList.remove("is-playing");
      resumeKey = null;
      pushLog("info", "wybrano plik lokalny", {
        name: file.name,
        size: file.size,
        type: file.type || "?",
        lastModified: file.lastModified,
      });
      armWatchdog(loadToken);
      recentFor = "";
      note.textContent = file.name;
      nowTitle.textContent = file.name;
      setBadge(kindBadge, "PLIK");
      setBadge(qualityBadge, "");
      setBadge(liveBadge, "");
      qualityField.hidden = true;
      audioField.hidden = true;
      sourceInput.value = "";
      setHint(DEFAULT_HINT);
      video.querySelectorAll("track").forEach((track) => track.remove());
      captions.innerHTML = '<option value="off">Wyłączone</option>';
      const url = URL.createObjectURL(file);
      objectURLs.push(url);
      current.url = url;
      player.classList.add("has-source");
      setNative(url, false);
      event.target.value = "";
    });

  renderRecents();
  refreshIcons();
  seek.disabled = true;
  pushLog("info", "— start odtwarzacza —");
  pushLog("info", "środowisko", {
    player: PLAYER_REVISION,
    ua: navigator.userAgent || "",
    mse: typeof MediaSource !== "undefined",
    online: navigator.onLine !== false,
    screen: `${window.innerWidth || 0}x${window.innerHeight || 0}`,
    dpr: window.devicePixelRatio || 1,
  });
  if (initialURL) {
    const kind = sourceKind(initialURL);
    if (kind !== "page") {
      sourceInput.value = initialURL;
      commit(initialURL, { autoplay: true }, kind);
    }
  }

  return () => {
    saveProgress(true);
    pushLog("info", "— koniec sesji odtwarzacza —");
    disposed = true;
    destroyHls();
    controller.abort();
    clearTimeout(hideTimer);
    clearTimeout(fallbackTimer);
    clearTimeout(watchdogTimer);
    video.pause();
    video.removeAttribute("src");
    video.load();
    objectURLs.forEach((url) => URL.revokeObjectURL?.(url));
    objectURLs = [];
  };
}
