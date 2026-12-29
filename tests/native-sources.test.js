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
    constructor(config) {
      this.config = config;
      this.handlers = {};
      this.levels = [
        { height: 720, bitrate: 2000000 },
        { height: 1080, bitrate: 4000000 },
      ];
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
    destroy() {
      this.destroyed = true;
    }
  }
  return { default: FakeHls };
});

import {
  mountNativePlayer,
  normalizeSourceURL,
  sourceKind,
  srtToVtt,
} from "../native-player.js";

let root;
beforeEach(() => {
  localStorage.clear();
  instances.length = 0;
  root = document.createElement("div");
  document.body.append(root);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  root.remove();
});

function submit(input, value) {
  input.value = value;
  root
    .querySelector(".native-source")
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

it("normalizes only playable http(s) addresses", () => {
  expect(normalizeSourceURL("cdn.example.com/a.mp4")).toBe(
    "https://cdn.example.com/a.mp4",
  );
  expect(normalizeSourceURL("localhost:8000/live.m3u8")).toBe(
    "http://localhost:8000/live.m3u8",
  );
  expect(normalizeSourceURL("//cdn.example.com/a.mp4")).toBe(
    "https://cdn.example.com/a.mp4",
  );
  expect(normalizeSourceURL("  https://cdn.example.com/a.m3u8?token=1  ")).toBe(
    "https://cdn.example.com/a.m3u8?token=1",
  );
  expect(normalizeSourceURL("javascript:alert(1)")).toBe("");
  expect(normalizeSourceURL("data:text/plain,hi")).toBe("");
  expect(normalizeSourceURL("")).toBe("");
});

it("detects HLS links even when the address has no .m3u8 suffix", () => {
  expect(sourceKind("https://example.com/live/stream.m3u8?x=1")).toBe("hls");
  expect(
    sourceKind(
      "https://m3u8-play-9str.ppzj-youtube.cfd/hls/1080/642bce/6f183e4cf6",
    ),
  ).toBe("hls");
  expect(sourceKind("https://example.com/play?format=hls&id=2")).toBe("hls");
  expect(sourceKind("https://example.com/movie.mp4")).toBe("video");
  expect(sourceKind("https://example.com/movie.webm?x=1")).toBe("video");
  expect(sourceKind("https://youtu.be/abc123")).toBe("page");
  expect(sourceKind("https://example.com/opaque-token/abc")).toBe("unknown");
  expect(srtToVtt("1\n00:00:01,000 --> 00:00:02,500\nCześć\n")).toContain(
    "00:00:01.000 --> 00:00:02.500",
  );
});

it("plays a pasted direct video link and keeps it in the recent list", () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  const input = root.querySelector(".source-url");
  submit(input, "cdn.example.com/movie.mp4");
  const video = root.querySelector("video");
  expect(video.src).toBe("https://cdn.example.com/movie.mp4");
  expect(root.querySelector(".native-badge.kind").textContent).toBe("MP4");
  expect(input.value).toBe("https://cdn.example.com/movie.mp4");

  Object.defineProperty(video, "duration", {
    value: 120,
    configurable: true,
  });
  video.dispatchEvent(new Event("loadedmetadata"));
  const stored = JSON.parse(localStorage.getItem("rej-stream-sources-v1"));
  expect(stored[0].url).toBe("https://cdn.example.com/movie.mp4");
  expect(root.querySelector(".recent-sources").hidden).toBe(false);
  expect(root.querySelector(".native-recent-copy b").textContent).toContain("movie");
  stop();
});

it("rejects service pages and unsafe schemes without touching the source", () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  const input = root.querySelector(".source-url");
  submit(input, "https://www.youtube.com/watch?v=abc");
  expect(root.querySelector("video").src).toBe("");
  expect(root.querySelector(".source-hint").classList).toContain("is-error");

  submit(input, "javascript:alert(1)");
  expect(root.querySelector("video").src).toBe("");
  expect(root.querySelector(".source-hint").textContent).toContain("poprawny");
  stop();
});

it("routes HLS links through hls.js, exposes quality and audio tracks", async () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit(
    root.querySelector(".source-url"),
    "https://example.com/hls/1080/642bce/6f183e4cf6",
  );
  await vi.waitFor(() => expect(instances.length).toBe(1));
  const hls = instances[0];
  expect(hls.url).toBe("https://example.com/hls/1080/642bce/6f183e4cf6");
  expect(hls.video).toBe(root.querySelector("video"));

  hls.emit("manifestParsed");
  const quality = root.querySelector(".native-quality");
  expect([...quality.options].map((option) => option.value)).toEqual([
    "-1",
    "1",
    "0",
  ]);
  expect([...quality.options].map((option) => option.textContent)).toEqual([
    "Automatyczna",
    "1080p",
    "720p",
  ]);
  expect(root.querySelector('[data-field="quality"]').hidden).toBe(false);

  hls.audioTracks = [{ name: "Polski" }, { name: "English" }];
  hls.emit("audioTracksUpdated");
  const audio = root.querySelector(".native-audio");
  expect([...audio.options].map((option) => option.textContent)).toEqual([
    "Polski",
    "English",
  ]);
  expect(root.querySelector('[data-field="audio"]').hidden).toBe(false);

  hls.emit("levelSwitched", { level: 1 });
  expect(root.querySelector(".native-badge.quality").textContent).toBe("1080p");
  stop();
  expect(hls.destroyed).toBe(true);
});

it("resumes a shared ?src= style link from the saved second", () => {
  const url = "https://cdn.example.com/show.mp4";
  localStorage.setItem(
    "rej-playback-v1",
    JSON.stringify({
      [`url:${url}`]: {
        episode: `url:${url}`,
        label: "show",
        position: 42.5,
        seconds: 42.5,
        duration: 300,
        updated: Date.now(),
      },
    }),
  );
  const stop = mountNativePlayer(root, { title: "Shared", src: url });
  const video = root.querySelector("video");
  expect(video.src).toBe(url);
  Object.defineProperty(video, "duration", {
    value: 300,
    configurable: true,
  });
  video.dispatchEvent(new Event("loadedmetadata"));
  expect(video.currentTime).toBe(42.5);
  expect(root.querySelector(".resume-note").textContent).toContain("0:42");
  stop();
});

it("leads with the link box, renders soft lucide icons and persists settings", () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  const panel = root.querySelector(".native-panel");
  expect(panel.nextElementSibling.classList.contains("native-stage")).toBe(
    true,
  );
  expect(root.querySelectorAll("svg.lucide").length).toBeGreaterThan(8);
  expect(root.querySelectorAll("svg.lucide-play").length).toBeGreaterThan(0);
  const sheet = root.querySelector(".native-sheet");
  expect(sheet.parentElement.classList.contains("native-stage")).toBe(true);
  expect(sheet.hidden).toBe(true);
  root.querySelector('[data-action="settings"]').click();
  expect(sheet.hidden).toBe(false);
  const loop = root.querySelector(".opt-loop");
  loop.checked = true;
  loop.dispatchEvent(new Event("change"));
  expect(JSON.parse(localStorage.getItem("rej-stream-settings-v1")).loop).toBe(
    true,
  );
  root.querySelector(".opt-cuesize").value = "150";
  root.querySelector(".opt-cuesize").dispatchEvent(new Event("change"));
  expect(
    JSON.parse(localStorage.getItem("rej-stream-settings-v1")).cueSize,
  ).toBe("150");
  expect(root.querySelector("video").dataset.cue).toBe("150");
  stop();
});

it("labels signed CDN links with their host instead of an opaque hash", () => {
  const stop = mountNativePlayer(root, { title: "Test", local: true });
  submit(
    root.querySelector(".source-url"),
    "https://m3u8-play-9str.ppzj-youtube.cfd/hls/1080/642bce856edd7cab511931a2/6b2e1934a2767232585981cc/1798586106/6f183e4cf6",
  );
  expect(root.querySelector(".native-title").textContent).toBe(
    "m3u8-play-9str.ppzj-youtube.cfd",
  );
  stop();
});
