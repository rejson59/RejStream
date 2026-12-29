// @vitest-environment jsdom
import { it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../account.js", () => ({
  account: {
    state: () => ({ username: "Test viewer", error: "" }),
    storage: () => localStorage,
    subscribe: () => () => {},
    init: async () => {},
    flush: async () => {},
  },
}));

const instances = [];
vi.mock("hls.js", () => {
  class FakeHls {
    static Events = {
      MANIFEST_PARSED: "manifestParsed",
      LEVEL_SWITCHED: "levelSwitched",
      AUDIO_TRACKS_UPDATED: "audioTracksUpdated",
      ERROR: "error",
    };
    static ErrorTypes = {
      NETWORK_ERROR: "networkError",
      MEDIA_ERROR: "mediaError",
    };
    static isSupported() {
      return true;
    }
    constructor() {
      this.handlers = {};
      this.levels = [{ height: 1080, bitrate: 4000000 }];
      this.audioTracks = [];
      this.audioTrack = 0;
      this.currentLevel = -1;
      instances.push(this);
    }
    on(event, handler) {
      (this.handlers[event] ||= []).push(handler);
    }
    emit(event, data) {
      (this.handlers[event] || []).forEach((handler) => handler(event, data));
    }
    attachMedia(video) {
      this.video = video;
    }
    loadSource(url) {
      this.url = url;
    }
    startLoad() {
      this.starts = (this.starts || 0) + 1;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { default: FakeHls };
});

import { mountNativePlayer } from "../native-player.js";

let root;
let clipboard;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  instances.length = 0;
  root = document.createElement("div");
  document.body.append(root);
  clipboard = {
    writeText: vi.fn().mockResolvedValue(),
    readText: vi.fn().mockResolvedValue(""),
  };
  Object.defineProperty(navigator, "clipboard", {
    value: clipboard,
    configurable: true,
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  root.remove();
});

function submit(value) {
  const input = root.querySelector(".source-url");
  input.value = value;
  root
    .querySelector(".native-source")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

function failVideo(code, message) {
  const video = root.querySelector("video");
  Object.defineProperty(video, "error", {
    value: { code, message },
    configurable: true,
  });
  Object.defineProperty(video, "networkState", {
    value: 3,
    configurable: true,
  });
  video.dispatchEvent(new Event("error"));
}

it("turns a media failure into a readable alert with a copyable log", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  );
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit("https://cdn.example.com/show.mp4");
  failVideo(4, "MEDIA_ELEMENT_ERROR: Format error");

  const alert = root.querySelector(".native-alert");
  expect(alert.hidden).toBe(false);
  expect(root.querySelector(".alert-title").textContent).toContain(
    "Źródło odrzucone",
  );
  expect(root.querySelector(".alert-text").textContent).toContain(
    "MEDIA_ERR_SRC_NOT_SUPPORTED",
  );

  await vi.waitFor(() =>
    expect(root.querySelector(".alert-diag").textContent).toContain(
      "domena jest zablokowana",
    ),
  );
  expect(root.querySelector(".alert-diag").textContent).not.toContain(
    "Sprawdzam źródło",
  );

  const log = root.querySelector(".alert-log");
  expect(log.hidden).toBe(true);
  root.querySelector(".alert-details").click();
  expect(log.hidden).toBe(false);
  expect(log.textContent).toContain("błąd elementu video");
  expect(log.textContent).toContain("https://cdn.example.com/show.mp4");
  expect(log.textContent).toContain("RejStream — log diagnostyczny");
  expect(root.querySelector(".alert-details").getAttribute("aria-expanded")).toBe(
    "true",
  );

  root.querySelector(".alert-copy-log").click();
  await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled());
  const copied = clipboard.writeText.mock.calls[0][0];
  expect(copied).toContain("MEDIA_ERR_SRC_NOT_SUPPORTED");
  expect(copied).toContain("https://cdn.example.com/show.mp4");
  await vi.waitFor(() =>
    expect(root.querySelector(".alert-status").textContent).toContain(
      "Skopiowano log",
    ),
  );

  root.querySelector(".alert-copy-url").click();
  await vi.waitFor(() =>
    expect(clipboard.writeText).toHaveBeenLastCalledWith(
      "https://cdn.example.com/show.mp4",
    ),
  );
  await vi.waitFor(() =>
    expect(root.querySelector(".alert-status").textContent).toContain("VLC"),
  );
  stop();
});

it("explains an HLS HTTP 403 and logs the hls.js error details", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: "Forbidden",
      headers: { get: () => "text/html" },
      body: null,
    }),
  );
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit("https://example.com/hls/1080/abc/token");
  await vi.waitFor(() => expect(instances.length).toBe(1));
  instances[0].emit("error", {
    fatal: true,
    type: "networkError",
    details: "manifestLoadError",
    response: { code: 403, text: "Forbidden" },
    url: "https://example.com/hls/1080/abc/token",
  });

  expect(root.querySelector(".native-alert").hidden).toBe(false);
  expect(root.querySelector(".alert-title").textContent).toContain("HTTP 403");
  await vi.waitFor(() =>
    expect(root.querySelector(".alert-diag").textContent).toContain(
      "HTTP 403",
    ),
  );

  root.querySelector(".alert-details").click();
  const log = root.querySelector(".alert-log").textContent;
  expect(log).toContain("HLS: manifestLoadError");
  expect(log).toContain("HTTP 403");
  expect(log).toContain("diagnostyka: Serwer odpowiedział HTTP 403");
  stop();
});

it("distinguishes a CORS refusal from a blocked or dead host", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url, options) =>
      options?.mode === "no-cors"
        ? Promise.resolve({ type: "opaque", status: 0 })
        : Promise.reject(new TypeError("Failed to fetch")),
    ),
  );
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit("https://cdn.example.com/hls/1080/token");
  await vi.waitFor(() => expect(instances.length).toBe(1));
  instances[0].emit("error", {
    fatal: true,
    type: "networkError",
    details: "manifestLoadError",
    response: { code: 0, text: "" },
    url: "https://cdn.example.com/hls/1080/token",
  });

  await vi.waitFor(() =>
    expect(root.querySelector(".alert-diag").textContent).toContain(
      "nie pozwala stronie odczytać playlisty",
    ),
  );
  expect(root.querySelector(".alert-diag").textContent).toContain("VLC");
  root.querySelector(".alert-details").click();
  await vi.waitFor(() =>
    expect(root.querySelector(".alert-log").textContent).toContain(
      "serwer osiągalny, brak nagłówka CORS",
    ),
  );
  const calls = fetch.mock.calls.map((call) => call[1]?.mode);
  expect(calls).toContain("no-cors");
  stop();
});

it("shows the manifest network failure immediately instead of waiting 15 s", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((url, options) =>
      options?.mode === "no-cors"
        ? Promise.resolve({ type: "opaque", status: 0 })
        : Promise.reject(new TypeError("Failed to fetch")),
    ),
  );
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit("https://example.com/hls/1080/token");
  await vi.waitFor(() => expect(instances.length).toBe(1));
  instances[0].emit("error", {
    fatal: true,
    type: "networkError",
    details: "manifestLoadError",
    response: { code: 0, text: "" },
    url: "https://example.com/hls/1080/token",
  });

  expect(root.querySelector(".native-alert").hidden).toBe(false);
  expect(root.querySelector(".alert-title").textContent).toBe(
    "Brak dostępu do strumienia",
  );
  expect(instances[0].starts || 0).toBe(0);
  await vi.waitFor(() =>
    expect(root.querySelector(".alert-diag").textContent).toContain("CORS"),
  );
  stop();
});

it("keeps a successful source clear of the alert and exposes log tools in settings", async () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit("https://cdn.example.com/show.mp4");
  failVideo(4, "Format error");
  expect(root.querySelector(".native-alert").hidden).toBe(false);

  const video = root.querySelector("video");
  Object.defineProperty(video, "duration", {
    value: 300,
    configurable: true,
  });
  video.dispatchEvent(new Event("loadedmetadata"));
  expect(root.querySelector(".native-alert").hidden).toBe(true);

  root.querySelector('[data-action="settings"]').click();
  expect(root.querySelector(".opt-log")).not.toBeNull();
  expect(root.querySelector(".opt-log-download")).not.toBeNull();
  root.querySelector(".opt-log").click();
  await vi.waitFor(() => expect(clipboard.writeText).toHaveBeenCalled());
  expect(clipboard.writeText.mock.calls[0][0]).toContain(
    "RejStream — log diagnostyczny",
  );
  stop();
});

it("keeps the log across reloads of the player for the same session", () => {
  const first = mountNativePlayer(root, { title: "First", local: true });
  failVideo(2, "Network error");
  first();
  const second = mountNativePlayer(root, { title: "Second", local: true });
  root.querySelector('[data-action="settings"]').click();
  root.querySelector(".opt-log").click();
  return Promise.resolve().then(() => {
    const copied = clipboard.writeText.mock.calls[0]?.[0] || "";
    expect(copied).toContain("koniec sesji odtwarzacza");
    second();
  });
});
