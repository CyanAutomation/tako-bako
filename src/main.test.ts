import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { restoreStubbedGlobals, stubGlobal } from "../test-utils.js";

import { mountApp } from "./app";
import { routeFromUrl } from "./app-routing";
import { puzzleCacheKey } from "./puzzle-cache/core";
import { PROGRESS_STORAGE_KEY } from "./progress-storage";

afterEach(restoreStubbedGlobals);

interface FakeButton {
  id: string;
  disabled: boolean;
  dataset: Record<string, string>;
}

const puzzleResponse = (id: string, token: string, clues: { id: string; text: string; constraint?: { kind: string } }[] = [], additionalCategories: { id: string; label: string; values: string[] }[] = []) => ({
  id,
  seed: id,
  puzzleToken: token,
  clues,
  difficulty: { level: 1, label: "Very easy", modelVersion: "test" },
  spec: {
    id: "tournament-order-v2",
    title: "Tournament Order",
    baseCategory: "judoka",
    categories: [
      { id: "judoka", label: "Judoka", values: ["Aki", "Ben"] },
      { id: "club", label: "Club", values: ["Lions", "Wolves"] },
      ...additionalCategories,
    ],
  },
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
  await new Promise<void>(resolve => setImmediate(resolve));
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
};

function mountTestPuzzle(
  seed: string,
  fetchImplementation: (input: string | URL | Request, init?: RequestInit) => Promise<unknown>,
  initialStorage: Readonly<Record<string, string>> = {},
) {
  const listeners = new Map<string, (event: never) => void>();
  let href = `https://example.test/?seed=${seed}&mode=challenge&tier=beginner&level=1`;
  let focusedSelector: string | undefined;
  let markup = "";
  let redrawCount = 0;
  const historyWrites: string[] = [];
  const challengeMenuButton = { focus: () => { focusedSelector = "#challenge-menu"; } };
  const root = {
    get innerHTML() { return markup; },
    set innerHTML(value: string) { markup = value; redrawCount += 1; },
    get redrawCount() { return redrawCount; },
    addEventListener: (name: string, listener: (event: never) => void) => listeners.set(name, listener),
    querySelector: (selector: string) => {
      if (selector === "#challenge-menu") return challengeMenuButton;
      if (selector.startsWith('[data-clue-id="')) return { focus: () => { focusedSelector = selector; } };
      if (selector === ".snackbar") {
        const id = /<div class="snackbar [^"]+"[^>]*data-snackbar-id="(\d+)"[^>]*>[\s\S]*?<\/div>/.exec(markup)?.[1];
        if (!id) return null;
        return {
          dataset: { snackbarId: id },
          remove: () => { markup = markup.replace(/<div class="snackbar [^"]+"[^>]*data-snackbar-id="\d+"[^>]*>[\s\S]*?<\/div>/, ""); },
        };
      }
      return null;
    },
  };
  const storage = new Map<string, string>(Object.entries(initialStorage));
  const sessionStorage = new Map<string, string>();
  const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
  const sessionStorageApi = { getItem: (key: string) => sessionStorage.get(key) ?? null, setItem: (key: string, value: string) => sessionStorage.set(key, value), removeItem: (key: string) => sessionStorage.delete(key) };
  stubGlobal("document", { querySelector: () => root, activeElement: null });
  stubGlobal("window", {
    get location() { return new URL(href); },
    matchMedia: () => ({ matches: false }),
    addEventListener: () => undefined,
    history: {
      pushState: (_state: unknown, _unused: string, url: URL | string) => { historyWrites.push("push"); href = String(url); },
      replaceState: (_state: unknown, _unused: string, url: URL | string) => { historyWrites.push("replace"); href = String(url); },
    },
  });
  stubGlobal("localStorage", storageApi);
  stubGlobal("sessionStorage", sessionStorageApi);
  stubGlobal("CSS", { escape: (value: string) => value });
  stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
  const fetchMock = mock.fn(fetchImplementation);
  stubGlobal("fetch", fetchMock);
  mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });

  const click = (button: Partial<FakeButton>) => listeners.get("click")!({
    target: { closest: () => ({ id: "", disabled: false, dataset: {}, ...button }) },
  } as never);
  return {
    root, listeners, storage, sessionStorage, fetchMock, click, historyWrites,
    get focusedSelector() { return focusedSelector; },
  };
}

function mountTestLanding(fetchImplementation: (input: string | URL | Request, init?: RequestInit) => Promise<unknown>) {
  const listeners = new Map<string, (event: never) => void>();
  const windowListeners = new Map<string, () => void>();
  const seedInput = { value: "https://example.test/?seed=shared-seed&template=tournament-order-v2&difficulty=2", focus: () => undefined };
  let href = "https://example.test/";
  const root = {
    innerHTML: "",
    addEventListener: (name: string, listener: (event: never) => void) => listeners.set(name, listener),
    querySelector: (selector: string) => selector === "#landing-seed-input" ? seedInput : null,
  };
  const storage = new Map<string, string>();
  const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
  stubGlobal("document", { querySelector: () => root, activeElement: null });
  stubGlobal("window", {
    get location() { return new URL(href); },
    matchMedia: () => ({ matches: false }),
    addEventListener: (name: string, listener: () => void) => windowListeners.set(name, listener),
    history: {
      pushState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
      replaceState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
    },
  });
  stubGlobal("localStorage", storageApi);
  stubGlobal("sessionStorage", storageApi);
  stubGlobal("CSS", { escape: (value: string) => value });
  stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
  stubGlobal("crypto", { randomUUID: () => "reproducible-seed" });
  const fetchMock = mock.fn(fetchImplementation);
  stubGlobal("fetch", fetchMock);
  mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });

  const click = (button: Partial<FakeButton>) => listeners.get("click")!({
    target: { closest: () => ({ id: "", disabled: false, dataset: {}, ...button }) },
  } as never);
  return {
    root, listeners, windowListeners, storage, fetchMock, click,
    get href() { return href; },
    set href(value: string) { href = value; },
  };
}

async function mountShareTestPuzzle(seed: string) {
  const app = mountTestPuzzle(seed, async input => {
    if (String(input) === "/api/events") return new Response("{}", { status: 202 });
    return new Response(JSON.stringify(puzzleResponse(seed, "signed-token")), { status: 200, headers: { "content-type": "application/json" } });
  });
  await flush();
  return app;
}

describe("answer verification navigation", () => {
  beforeEach(() => {
    mock.restoreAll();
  });

  it("does not let a response from the previous course complete or alter the new course UI", async () => {
    const listeners = new Map<string, (event: { target: { closest: () => FakeButton | null } }) => void>();
    const windowListeners = new Map<string, () => void>();
    const root = {
      innerHTML: "",
      addEventListener: (name: string, listener: (event: { target: { closest: () => FakeButton | null } }) => void) => listeners.set(name, listener),
      querySelector: () => null,
    };
    let href = "https://example.test/?seed=course-one&mode=challenge&tier=beginner&level=1";
    const storage = new Map<string, string>();
    const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
    stubGlobal("document", { querySelector: () => root, activeElement: null });
    stubGlobal("window", {
      get location() { return new URL(href); },
      matchMedia: () => ({ matches: false }),
      addEventListener: (name: string, listener: () => void) => windowListeners.set(name, listener),
      history: {
        pushState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
        replaceState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
      },
    });
    stubGlobal("localStorage", storageApi);
    stubGlobal("sessionStorage", storageApi);
    stubGlobal("CSS", { escape: (value: string) => value });
    stubGlobal("requestAnimationFrame", (callback: () => void) => callback());

    const verification = deferred<{ ok: boolean; json: () => Promise<{ correct: boolean }> }>();
    const fetchMock = mock.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/events") return { ok: true, json: async () => ({}) };
      if (url === "/api/puzzle" && init?.method === "POST") return verification.promise;
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      return { ok: true, status: 200, json: async () => puzzleResponse(seed, `${seed}-token`) };
    });
    stubGlobal("fetch", fetchMock);

    mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });
    await flush();

    const click = (button: Partial<FakeButton>) => listeners.get("click")!({
      target: { closest: () => ({ id: "", disabled: false, dataset: {}, ...button }) },
    });
    click({ dataset: { square: "club|Aki|Lions" } });
    click({ dataset: { square: "club|Ben|Wolves" } });
    click({ id: "check-solution" });
    await flush();
    assert.ok((root.innerHTML).includes("Tako is checking your solution"));

    click({ dataset: { course: "beginner-2" } });
    await flush();
    assert.ok((root.innerHTML).includes("Beginner · Level 2"));
    const newCourseUi = root.innerHTML;

    verification.resolve({ ok: true, json: async () => ({ correct: true }) });
    await flush();
    await flush();

    assert.strictEqual(storage.get(PROGRESS_STORAGE_KEY), undefined);
    assert.strictEqual(root.innerHTML, newCourseUi);
    assert.ok(!(root.innerHTML).includes("Level complete!"));
  });

  it("discards a hint response after navigating to another puzzle", async () => {
    const listeners = new Map<string, (event: { target: { closest: () => FakeButton | null } }) => void>();
    const root = {
      innerHTML: "",
      addEventListener: (name: string, listener: (event: { target: { closest: () => FakeButton | null } }) => void) => listeners.set(name, listener),
      querySelector: () => null,
    };
    let href = "https://example.test/?seed=puzzle-a&mode=challenge&tier=beginner&level=1";
    const storage = new Map<string, string>();
    const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
    stubGlobal("document", { querySelector: () => root, activeElement: null });
    stubGlobal("window", {
      get location() { return new URL(href); },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      history: {
        pushState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
        replaceState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); },
      },
    });
    stubGlobal("localStorage", storageApi);
    stubGlobal("sessionStorage", storageApi);
    stubGlobal("CSS", { escape: (value: string) => value });
    stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
    stubGlobal("crypto", { randomUUID: () => "puzzle-b" });

    const hint = deferred<{ ok: boolean; json: () => Promise<{ kind: string; clue: { id: string; text: string } }> }>();
    const fetchMock = mock.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      void init;
      if (url === "/api/events") return { ok: true, json: async () => ({}) };
      if (url === "/api/hint") return hint.promise;
      if (url === "/api/clue-strategies") return { ok: true, json: async () => ({ strategies: [{ clueId: "adjacent", strategy: "adjacency", confidence: 0.91 }] }) };
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      const clues = seed === "puzzle-a" ? [
        { id: "direct", text: "Aki trains at Lions.", constraint: { kind: "matches" } },
        { id: "adjacent", text: "Hana lives next to the fish keeper." },
      ] : [];
      return { ok: true, status: 200, json: async () => puzzleResponse(seed, `${seed}-token`, clues) };
    });
    stubGlobal("fetch", fetchMock);

    mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });
    await flush();
    assert.ok((root.innerHTML).includes('<details class="clue-strategy-disclosure"><summary>Reasoning</summary><span class="clue-strategy-fallback"><span class="clue-strategy" title="Reasoning strategy">Neighbours</span>'));
    assert.ok((root.innerHTML).includes('class="clue-strategy-a2ui" data-a2ui-strategy data-clue-index="1" hidden'));

    const click = (button: Partial<FakeButton>) => listeners.get("click")!({
      target: { closest: () => ({ id: "", disabled: false, dataset: {}, ...button }) },
    });
    click({ dataset: { square: "club|Aki|Lions" } });
    click({ id: "hint" });
    await flush();
    assert.ok((root.innerHTML).includes("Tako is finding the next helpful nudge"));
    const hintRequest = fetchMock.mock.calls.find(({ arguments: [input] }) => String(input) === "/api/hint");
    assert.ok(hintRequest);
    const hintBody = JSON.parse(String(hintRequest.arguments[1]?.body));
    assert.deepStrictEqual(hintBody.clues, [
      { id: "direct", text: "Aki trains at Lions.", strategy: "direct_match" },
      { id: "adjacent", text: "Hana lives next to the fish keeper.", strategy: "adjacency" },
    ]);
    assert.deepStrictEqual(hintBody.board, [{ category: "Club", subject: "Aki", value: "Lions", mark: "yes" }]);

    click({ dataset: { course: "beginner-2" } });
    await flush();
    assert.ok((root.innerHTML).includes("Beginner · Level 2"));
    const puzzleBUi = root.innerHTML;

    hint.resolve({ ok: true, json: async () => ({ kind: "clue", clue: { id: "old-clue", text: "An old hint" } }) });
    await flush();
    await flush();

    assert.strictEqual(root.innerHTML, puzzleBUi);
    assert.strictEqual(storage.get("tako-bako.board.puzzle-b"), undefined);
    assert.strictEqual(storage.get("tako-bako.clues.puzzle-b"), undefined);
    assert.ok(!(root.innerHTML).includes("An old hint"));
  });

  it("[TB-URL-04] restores the landing page when a started puzzle receives popstate", async () => {
    const app = mountTestLanding(async input => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      return new Response(JSON.stringify(puzzleResponse(seed, `${seed}-token`)), { status: 200 });
    });

    app.click({ id: "start-puzzle" });
    await flush();
    assert.equal(new URL(app.href).searchParams.get("seed"), "reproducible-seed");
    assert.match(app.root.innerHTML, /id="share-puzzle"/);

    app.href = "https://example.test/";
    app.windowListeners.get("popstate")!();
    await flush();

    assert.equal(new URL(app.href).search, "");
    assert.match(app.root.innerHTML, /<h1>One small grid\.<br>One satisfying deduction\.<\/h1>/);
    assert.doesNotMatch(app.root.innerHTML, /id="share-puzzle"/);
  });

  it("[TB-URL-01] opens a shared puzzle from the landing dialog with its template and difficulty", async () => {
    const app = mountTestLanding(async input => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      return new Response(JSON.stringify(puzzleResponse(seed, `${seed}-token`)), { status: 200 });
    });

    app.click({ id: "open-shared-puzzle" });
    assert.match(app.root.innerHTML, /id="shared-puzzle"/);
    app.click({ id: "open-landing-seed" });
    await flush();

    const sharedRequest = app.fetchMock.mock.calls.find(({ arguments: [input] }) => String(input).includes("seed=shared-seed"));
    assert.ok(sharedRequest);
    const sharedUrl = new URL(String(sharedRequest.arguments[0]), "https://example.test");
    assert.equal(sharedUrl.searchParams.get("templateId"), "tournament-order-v2");
    assert.equal(sharedUrl.searchParams.get("difficultyLevel"), "2");
    assert.equal(new URL(app.href).searchParams.get("mode"), "shared");
  });

  it("records an incorrect answer without completing course progress", async () => {
    const app = mountTestPuzzle("incorrect-answer", async (input, init) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/puzzle" && init?.method === "POST") return new Response(JSON.stringify({ correct: false }), { status: 200 });
      return new Response(JSON.stringify(puzzleResponse("incorrect-answer", "signed-token")), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ dataset: { square: "club|Aki|Lions" } });
    app.click({ dataset: { square: "club|Ben|Wolves" } });
    app.click({ id: "check-solution" });
    await flush();

    assert.ok(app.root.innerHTML.includes("Not quite yet. Your notes are saved"));
    assert.strictEqual(app.storage.get(PROGRESS_STORAGE_KEY), undefined);
  });

  it("requests one post-puzzle learning strategy and upgrades the completion card", async () => {
    const recommendationRequests: Record<string, unknown>[] = [];
    const app = mountTestPuzzle("learning-recommendation", async (input, init) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/puzzle" && init?.method === "POST") return new Response(JSON.stringify({ correct: true }), { status: 200 });
      if (url === "/api/learning-recommendation") {
        recommendationRequests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ strategy: "adjacency" }), { status: 200 });
      }
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      return new Response(JSON.stringify(puzzleResponse(seed, `${seed}-token`)), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ dataset: { square: "club|Aki|Lions" } });
    app.click({ dataset: { square: "club|Ben|Wolves" } });
    app.click({ id: "check-solution" });
    await flush();

    assert.match(app.root.innerHTML, /Neighbours: Uses next-to or adjacent positions/);
    assert.equal(recommendationRequests.length, 1);
    const request = recommendationRequests[0]!;
    assert.equal(request.puzzleToken, "learning-recommendation-token");
    assert.equal(request.hintsUsed, 0);
    assert.equal(request.mistakes, 0);
    assert.equal(Number.isSafeInteger(request.elapsedMs), true);
    assert.deepEqual(request.strategyUsageCounts, {});
    assert.equal(Object.hasOwn(request, "board"), false);
    assert.equal(Object.hasOwn(request, "clues"), false);

    app.click({ dataset: { feedbackRating: "just_right" } });
    assert.equal(recommendationRequests.length, 1);
  });

  it("opens the matching clue from the reusable hint coach panel", async () => {
    const app = mountTestPuzzle("review-hint-clue", async input => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/clue-strategies") return new Response(JSON.stringify({ strategies: [] }), { status: 200 });
      if (url === "/api/hint") return new Response(JSON.stringify({ kind: "clue", clue: { id: "review-me", text: "Aki is next to the Lions coach." } }), { status: 200 });
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      return new Response(JSON.stringify(puzzleResponse(seed, `${seed}-token`, [{ id: "review-me", text: "Aki is next to the Lions coach." }])), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ id: "hint" });
    await flush();
    assert.match(app.root.innerHTML, /data-review-hint-clue="true"/);

    app.click({ dataset: { reviewHintClue: "true" } });

    assert.equal(app.focusedSelector, '[data-clue-id="review-me"]');
  });

  it("[TB-PROGRESS-RESET-01] clears Challenge progress while preserving saved puzzle state", async () => {
    const savedBoard = JSON.stringify({ "club|Aki|Lions": "yes" });
    const savedClues = JSON.stringify(["clue-1"]);
    const app = mountTestPuzzle("progress-reset", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify(puzzleResponse("progress-reset", "signed-token")), { status: 200, headers: { "content-type": "application/json" } });
    }, {
      [PROGRESS_STORAGE_KEY]: JSON.stringify({ version: 1, completed: ["beginner-1"] }),
      "tako-bako.board.saved-shared-puzzle": savedBoard,
      "tako-bako.clues.saved-shared-puzzle": savedClues,
    });
    await flush();

    app.click({ id: "open-progress-reset" });
    assert.match(app.root.innerHTML, /id="reset-progress"/);
    app.click({ id: "confirm-progress-reset" });

    assert.deepStrictEqual(JSON.parse(app.storage.get(PROGRESS_STORAGE_KEY)!), { version: 1, completed: [] });
    assert.strictEqual(app.storage.get("tako-bako.board.saved-shared-puzzle"), savedBoard);
    assert.strictEqual(app.storage.get("tako-bako.clues.saved-shared-puzzle"), savedClues);
    assert.match(app.root.innerHTML, /Puzzle Challenge progress reset\. Beginner Level 1 is ready\./);
  });

  it("clears a puzzle-load failure when progress is reset", async () => {
    const app = mountTestPuzzle("progress-reset-after-load-failure", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify({ error: "Puzzle service is unavailable." }), { status: 502 });
    });
    await flush();

    assert.match(app.root.innerHTML, /Retry Beginner Level 1/);
    app.click({ id: "open-progress-reset" });
    app.click({ id: "confirm-progress-reset" });

    assert.match(app.root.innerHTML, /Start Beginner Level 1/);
    assert.doesNotMatch(app.root.innerHTML, /Retry Beginner Level 1/);
    assert.doesNotMatch(app.root.innerHTML, /class="status status--error"/);
  });

  it("shows verification failures as errors", async () => {
    const app = mountTestPuzzle("verification-error", async (input, init) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/puzzle" && init?.method === "POST") return new Response("{}", { status: 502 });
      return new Response(JSON.stringify(puzzleResponse("verification-error", "signed-token")), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ dataset: { square: "club|Aki|Lions" } });
    app.click({ dataset: { square: "club|Ben|Wolves" } });
    app.click({ id: "check-solution" });
    await flush();

    assert.ok(app.root.innerHTML.includes('class="status status--error"'));
    assert.ok(app.root.innerHTML.includes("Tako can’t check your solution just now"));
    assert.match(app.root.innerHTML, /<p[^>]*role="status"[^>]*>Tako can’t check your solution just now/);

    app.click({ id: "reset-board" });
    app.click({ id: "confirm-board-reset" });
    assert.match(app.root.innerHTML, /class="status status--error"[^>]*>Tako can’t check your solution just now/);
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Board cleared\. Your previous marks are available with Undo\./);
  });

  it("resets one grid or the full board with Undo restoring the previous marks", async () => {
    const app = mountTestPuzzle("board-reset", async (input) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify(puzzleResponse("board-reset", "signed-token", [], [{ id: "weight", label: "Weight", values: ["light", "heavy"] }])), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();
    const key = "tako-bako.board.board-reset";
    const savedBoard = () => JSON.parse(app.storage.get(key) ?? "{}");

    app.click({ dataset: { square: "club|Aki|Lions" } });
    app.click({ dataset: { square: "weight|Aki|light" } });
    app.click({ dataset: { gridReset: "club" } });
    app.click({ id: "confirm-grid-reset" });

    assert.deepStrictEqual(savedBoard(), { "weight|Aki|light": "yes" });
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Grid cleared\. Your previous marks are available with Undo\./);
    app.click({ id: "undo" });
    assert.deepStrictEqual(savedBoard(), { "club|Aki|Lions": "yes", "weight|Aki|light": "yes" });
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Board restored\.<\/div>/);

    app.click({ id: "reset-board" });
    app.click({ id: "confirm-board-reset" });
    assert.deepStrictEqual(savedBoard(), {});
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Board cleared\. Your previous marks are available with Undo\./);
    app.click({ id: "undo" });
    assert.deepStrictEqual(savedBoard(), { "club|Aki|Lions": "yes", "weight|Aki|light": "yes" });
  });

  it("[TB-URL-05] shows and dismisses a snackbar after successfully copying a puzzle link", async context => {
    context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const app = await mountShareTestPuzzle("share-snackbar");
    stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });

    app.click({ id: "share-puzzle" });
    await flush();

    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Puzzle link copied\./);
    assert.doesNotMatch(app.root.innerHTML, /class="status status--success"/);
    const redrawCount = app.root.redrawCount;
    context.mock.timers.tick(5500);
    assert.equal(app.root.redrawCount, redrawCount);
    assert.doesNotMatch(app.root.innerHTML, /class="snackbar/);
  });

  it("[TB-URL-05] clears a clipboard failure warning after a successful retry", async () => {
    const app = await mountShareTestPuzzle("share-retry");
    stubGlobal("navigator", { clipboard: { writeText: async () => { throw new Error("clipboard blocked"); } } });
    app.click({ id: "share-puzzle" });
    await flush();
    assert.match(app.root.innerHTML, /class="status status--warning"[^>]*>Your browser blocked copying\./);
    assert.doesNotMatch(app.root.innerHTML, /class="snackbar/);

    stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
    app.click({ id: "share-puzzle" });
    await flush();
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Puzzle link copied\./);
    assert.doesNotMatch(app.root.innerHTML, /class="status status--warning"/);
  });

  it("shows a successful clue hint without marking the clue as reviewed", async () => {
    const app = mountTestPuzzle("hint-success", async (input) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/clue-strategies") return new Response(JSON.stringify({ strategies: [] }), { status: 200 });
      if (url === "/api/hint") return new Response(JSON.stringify({ kind: "clue", clue: { id: "first", text: "Start with the order clue." } }), { status: 200 });
      return new Response(JSON.stringify(puzzleResponse("hint-success", "signed-token", [{ id: "first", text: "Start with the order clue." }])), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ id: "hint" });
    await flush();

    assert.ok(app.root.innerHTML.includes("Hint: Start with the order clue."));
    assert.ok(app.root.innerHTML.includes("Reason with Tako"));
    assert.ok(app.root.innerHTML.includes('data-a2ui-hint-coach hidden'));
    assert.strictEqual(app.storage.get("tako-bako.clues.hint-success"), undefined);
    assert.match(app.root.innerHTML, /Mark clue 1 as reviewed/);
    assert.doesNotMatch(app.root.innerHTML, /Mark clue 1 as not reviewed/);

    app.click({ dataset: { dismissHint: "true" } });
    assert.doesNotMatch(app.root.innerHTML, /Reason with Tako/);
    assert.match(app.root.innerHTML, /Hint: Start with the order clue\./);

    app.click({ dataset: { square: "club|Aki|Lions" } });
    app.click({ id: "undo" });
    assert.match(app.root.innerHTML, /Hint: Start with the order clue\./);
    assert.match(app.root.innerHTML, /class="snackbar snackbar--success"[^>]*>Board restored\.<\/div>/);
  });

});

describe("puzzle loading error feedback", () => {
  beforeEach(() => {
    mock.restoreAll();
  });

  it("shows a connection-specific message when the puzzle API is unreachable", async () => {
    const app = mountTestPuzzle("offline-puzzle", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      throw new TypeError("Failed to fetch");
    });

    await flush();

    assert.ok(app.root.innerHTML.includes('class="status status--error"'));
    assert.ok(app.root.innerHTML.includes("We couldn’t reach the puzzle service. Check your connection and try again."));
  });

  it("shows the API's timeout message when Yokaiba is slow", async () => {
    const app = mountTestPuzzle("slow-puzzle", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify({ error: "Yokaiba took too long to respond. Please try again." }), { status: 504 });
    });

    await flush();

    assert.ok(app.root.innerHTML.includes('class="status status--error"'));
    assert.ok(app.root.innerHTML.includes("Yokaiba took too long to respond. Please try again."));
  });
});

describe("puzzle difficulty feedback submission", () => {
  beforeEach(() => {
    mock.restoreAll();
    stubGlobal("crypto", { randomUUID: () => "123e4567-e89b-42d3-a456-426614174000" });
  });

  it("retries with the same snapshot and idempotency key, then confirms success", async () => {
    const submissions: Record<string, unknown>[] = [];
    const app = mountTestPuzzle("feedback-submit", async (input, init) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/feedback") {
        submissions.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return submissions.length === 1
          ? new Response(JSON.stringify({ error: "private upstream detail" }), { status: 503 })
          : new Response(JSON.stringify({ accepted: true, duplicate: false }), { status: 202 });
      }
      if (url === "/api/clue-strategies") return new Response(JSON.stringify({ strategies: [] }), { status: 200 });
      return new Response(JSON.stringify({
        ...puzzleResponse("feedback-submit", "signed-token"),
        puzzleFingerprint: "a".repeat(64),
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ dataset: { feedbackRating: "too_hard" } });
    app.click({ dataset: { feedbackReason: "confusing_clues" } });
    app.click({ dataset: { submitPuzzleFeedback: "true" } });
    await flush();
    assert.match(app.root.innerHTML, /Feedback could not be sent\. Please try again\./);

    app.click({ dataset: { submitPuzzleFeedback: "true" } });
    await flush();

    assert.equal(submissions.length, 2);
    assert.deepEqual(submissions[1], submissions[0]);
    assert.equal(submissions[0]?.rating, "too_hard");
    assert.equal(submissions[0]?.reason, "confusing_clues");
    assert.equal(submissions[0]?.puzzleToken, "signed-token");
    assert.equal(submissions[0]?.idempotencyKey, "123e4567-e89b-42d3-a456-426614174000");
    assert.match(app.root.innerHTML, /Thanks for helping us tune these puzzles\./);
  });
});

describe("app feedback submission", () => {
  beforeEach(() => {
    mock.restoreAll();
  });

  it("submits one feedback request per puzzle fingerprint and shows the saved state", async () => {
    const fingerprint = "a".repeat(64);
    const app = mountTestPuzzle("feedback-controller", async input => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      if (url === "/api/feedback") return new Response(JSON.stringify({ accepted: true, duplicate: false }), { status: 202 });
      return new Response(JSON.stringify({
        ...puzzleResponse("feedback-controller", "signed-token"),
        puzzleFingerprint: fingerprint,
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    await flush();

    app.click({ dataset: { feedbackRating: "just_right" } });
    app.click({ dataset: { submitPuzzleFeedback: "true" } });
    await flush();
    app.click({ dataset: { submitPuzzleFeedback: "true" } });
    await flush();

    const feedbackCalls = app.fetchMock.mock.calls.filter(({ arguments: [input] }) => String(input) === "/api/feedback");
    assert.equal(feedbackCalls.length, 1);
    const body = JSON.parse(String(feedbackCalls[0]?.arguments[1]?.body));
    assert.equal(body.rating, "just_right");
    assert.equal(body.outcome, "in_progress");
    assert.equal(app.storage.get(`tako-bako.feedback.v1:${fingerprint}`), "submitted");
    assert.match(app.root.innerHTML, /Thanks for helping us tune these puzzles/);
  });
});

describe("cross-tab puzzle cache", () => {
  beforeEach(() => {
    mock.restoreAll();
  });

  it("reuses a fresh puzzle from persistent storage in another tab", async () => {
    const seed = "cross-tab-cache";
    const firstTab = mountTestPuzzle(seed, async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify(puzzleResponse(seed, "signed-token")), {
        status: 200,
        headers: { "content-type": "application/json", "x-tako-bako-generated-at": String(Date.now()) },
      });
    });
    await flush();

    const route = routeFromUrl(new URL(`https://example.test/?seed=${seed}&mode=challenge&tier=beginner&level=1`), []);
    const cacheKey = puzzleCacheKey(seed, route.difficultyLevel, route.templateId, route.difficultyModel);
    assert.ok(firstTab.storage.has(cacheKey));
    assert.equal(firstTab.sessionStorage.has(cacheKey), false);

    const secondTab = mountTestPuzzle(seed, async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      throw new Error("a second tab should reuse the persistent puzzle cache");
    }, Object.fromEntries(firstTab.storage));
    await flush();

    assert.equal(secondTab.fetchMock.mock.calls.filter(({ arguments: [input] }) => String(input).startsWith("/api/puzzle?")).length, 0);
    assert.match(secondTab.root.innerHTML, /Tournament Order/);
  });
});

describe("dialog keyboard navigation", () => {
  it("routes Tab and Shift+Tab through the active dialog focus trap", () => {
    const listeners = new Map<string, (event: { target: { closest: () => FakeButton | null } }) => void>();
    let activeElement: HTMLElement | null = null;
    const first = { focus: () => { activeElement = first; } } as HTMLElement;
    const last = { focus: () => { activeElement = last; } } as HTMLElement;
    const dialog = { querySelectorAll: () => [first, last] };
    const root = {
      innerHTML: "",
      addEventListener: (name: string, listener: (event: { target: { closest: () => FakeButton | null } }) => void) => listeners.set(name, listener),
      querySelector: (selector: string) => selector === "#challenge-menu-dialog" ? dialog : null,
    };
    stubGlobal("document", { querySelector: () => root, get activeElement() { return activeElement; } });
    stubGlobal("window", {
      location: new URL("https://example.test/"),
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      history: { pushState: () => undefined, replaceState: () => undefined },
    });
    const storage = new Map<string, string>();
    const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
    stubGlobal("localStorage", storageApi);
    stubGlobal("sessionStorage", storageApi);
    stubGlobal("CSS", { escape: (value: string) => value });
    stubGlobal("requestAnimationFrame", (callback: () => void) => callback());

    mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });
    listeners.get("click")!({ target: { closest: () => ({ id: "challenge-menu", disabled: false, dataset: {} }) } });
    activeElement = first;
    let prevented = false;
    const keydown = (shiftKey: boolean) => listeners.get("keydown")!({
      target: { closest: () => null },
      key: "Tab",
      shiftKey,
      preventDefault: () => { prevented = true; },
    } as never);

    keydown(false);
    assert.strictEqual(activeElement, last);
    keydown(true);
    assert.strictEqual(activeElement, first);
    assert.strictEqual(prevented, true);
  });

  it("routes grid-cell and tab arrow keys to the next focus target", async () => {
    const listeners = new Map<string, (event: never) => void>();
    let activeElement: unknown = null;
    let href = "https://example.test/?seed=keyboard&mode=challenge&tier=beginner&level=1";
    const cells = new Map<string, { dataset: Record<string, string>; disabled: boolean; className: string; focus: () => void; setAttribute: (name: string, value: string) => void; querySelector: () => { textContent: string } }>();
    const tabs = new Map<string, { dataset: Record<string, string>; focus: () => void }>();
    const getCell = (key: string) => {
      if (!cells.has(key)) {
        const symbol = { textContent: "" };
        const cell = { dataset: { square: key }, disabled: false, className: "mark mark-unknown", focus: () => { activeElement = cell; }, setAttribute: () => undefined, querySelector: () => symbol };
        cells.set(key, cell);
      }
      return cells.get(key)!;
    };
    const getTab = (id: string) => {
      if (!tabs.has(id)) {
        const tab = { dataset: { gridTab: id }, focus: () => { activeElement = tab; } };
        tabs.set(id, tab);
      }
      return tabs.get(id)!;
    };
    const root = {
      innerHTML: "",
      addEventListener: (name: string, listener: (event: never) => void) => listeners.set(name, listener),
      querySelector: (selector: string) => {
        const cellMatch = /^\[data-square="(.*)"\]$/.exec(selector);
        if (cellMatch) return getCell(cellMatch[1]!);
        const tabMatch = /^\[data-grid-tab="(.*)"\]$/.exec(selector);
        if (tabMatch) return getTab(tabMatch[1]!);
        return null;
      },
    };
    const storage = new Map<string, string>();
    const storageApi = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) };
    stubGlobal("document", { querySelector: () => root, get activeElement() { return activeElement; } });
    stubGlobal("window", {
      get location() { return new URL(href); },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      history: { pushState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); }, replaceState: (_state: unknown, _unused: string, url: URL | string) => { href = String(url); } },
    });
    stubGlobal("localStorage", storageApi);
    stubGlobal("sessionStorage", storageApi);
    stubGlobal("CSS", { escape: (value: string) => value });
    stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
    stubGlobal("fetch", mock.fn(async (input: string | URL) => {
      const url = String(input);
      if (url === "/api/events") return new Response("{}", { status: 202 });
      const seed = new URL(url, "https://example.test").searchParams.get("seed")!;
      const data = puzzleResponse(seed, `${seed}-token`);
      data.spec.categories.push({ id: "weight", label: "Weight", values: ["-60 kg", "-66 kg"] });
      return new Response(JSON.stringify(data), { status: 200, headers: { "content-type": "application/json" } });
    }));

    mountApp({ mascotUrl: "/mascot.png", markUrl: "/mark.png" });
    await flush();
    let prevented = false;
    const keydown = (target: { closest: (selector: string) => unknown }, key: string) => listeners.get("keydown")!({ target, key, shiftKey: false, preventDefault: () => { prevented = true; } } as never);

    const firstCell = getCell("club|Aki|Lions");
    keydown({ closest: selector => selector === "button[data-square]" ? firstCell : null }, "ArrowRight");
    assert.strictEqual(activeElement, getCell("club|Aki|Wolves"));
    assert.strictEqual(prevented, true);

    const firstTab = getTab("club");
    keydown({ closest: selector => selector === "button[data-grid-tab]" ? firstTab : null }, "ArrowRight");
    assert.strictEqual(activeElement, getTab("weight"));

  });

  it("closes the challenge dialog on Escape and restores focus to its trigger", async () => {
    const app = mountTestPuzzle("keyboard-dialog", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify(puzzleResponse("keyboard-dialog", "signed-token")), { status: 200 });
    });
    await flush();
    app.click({ id: "challenge-menu" });
    assert.ok(app.root.innerHTML.includes("challenge-menu-dialog"));

    let prevented = false;
    app.listeners.get("keydown")!({
      target: { closest: () => null },
      key: "Escape",
      shiftKey: false,
      preventDefault: () => { prevented = true; },
    } as never);

    assert.ok(!app.root.innerHTML.includes("challenge-menu-dialog"));
    assert.strictEqual(app.focusedSelector, "#challenge-menu");
    assert.strictEqual(prevented, true);
  });
});

describe("browser history", () => {
  it("[TB-URL-03] loads an existing puzzle URL without adding a history entry", async () => {
    const app = mountTestPuzzle("history-route", async input => {
      if (String(input) === "/api/events") return new Response("{}", { status: 202 });
      return new Response(JSON.stringify(puzzleResponse("history-route", "signed-token")), { status: 200 });
    });

    await flush();

    assert.deepStrictEqual(app.historyWrites, []);
    assert.strictEqual(app.fetchMock.mock.calls.filter(({ arguments: [input] }) => String(input).startsWith("/api/puzzle?")).length, 1);
  });
});
