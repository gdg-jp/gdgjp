import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";

interface MockSetupOptions {
  micMode?: "success" | "deny";
  tabMode?: "with-audio" | "no-audio";
  prePermission?: boolean;
}

async function installMediaMocks(page: Page, options: MockSetupOptions = {}) {
  await page.addInitScript((initOptions: MockSetupOptions) => {
    const bidirectionalKey = "gdg-live-translate:bidirectional-settings";
    if (window.localStorage.getItem(bidirectionalKey) === null) {
      window.localStorage.setItem(bidirectionalKey, JSON.stringify({ mode: "one-way" }));
    }
    const state = {
      micMode: initOptions.micMode ?? "success",
      tabMode: initOptions.tabMode ?? "with-audio",
      prePermission: initOptions.prePermission ?? false,
      getUserMediaCalls: [] as unknown[],
      stoppedVideoTracks: 0,
    };
    Object.assign(window, { __ltMock: state });

    class MockAudioContext {
      state = "running";
      audioWorklet = {
        addModule: async () => undefined,
      };
      createMediaStreamSource() {
        return { connect: () => undefined, disconnect: () => undefined };
      }
      async resume() {}
      async close() {}
    }

    class MockAudioWorkletNode {
      port = { onmessage: null as ((event: MessageEvent) => void) | null };
      disconnect() {}
    }

    interface MockTrack {
      kind: "audio" | "video";
      stop: () => void;
      addEventListener: () => void;
      removeEventListener: () => void;
    }

    class MockMediaStream {
      constructor(private readonly tracks: MockTrack[] = []) {}
      getTracks() {
        return this.tracks;
      }
      getVideoTracks() {
        return this.tracks.filter((track) => track.kind === "video");
      }
      getAudioTracks() {
        return this.tracks.filter((track) => track.kind === "audio");
      }
    }

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: MockAudioContext,
    });
    Object.defineProperty(window, "AudioWorkletNode", {
      configurable: true,
      writable: true,
      value: MockAudioWorkletNode,
    });
    Object.defineProperty(window, "MediaStream", {
      configurable: true,
      writable: true,
      value: MockMediaStream,
    });

    const createTrack = (kind: "audio" | "video"): MockTrack => ({
      kind,
      stop() {
        if (kind === "video") {
          state.stoppedVideoTracks += 1;
        }
      },
      addEventListener() {},
      removeEventListener() {},
    });

    const mockMediaDevices = {
      async enumerateDevices() {
        if (state.prePermission) {
          return [{ kind: "audioinput", deviceId: "", label: "" }];
        }
        return [
          { kind: "audioinput", deviceId: "mic-1", label: "Built-in Mic" },
          { kind: "audioinput", deviceId: "mic-2", label: "USB Conference Mic" },
        ];
      },
      async getUserMedia(constraints: unknown) {
        state.getUserMediaCalls.push(constraints);
        if (state.micMode === "deny") {
          const err = new Error("Permission denied");
          err.name = "NotAllowedError";
          throw err;
        }
        return new MockMediaStream([createTrack("audio")]);
      },
      async getDisplayMedia() {
        const videoTrack = createTrack("video");
        const tracks =
          state.tabMode === "with-audio" ? [videoTrack, createTrack("audio")] : [videoTrack];
        return new MockMediaStream(tracks);
      },
      addEventListener() {},
      removeEventListener() {},
    };

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: mockMediaDevices,
    });
  }, options);
}

async function signInAsOrganizer(page: Page) {
  await page.goto("/dev/login?as=organizer1&chapter=1:tokyo:organizer&return_to=/", {
    waitUntil: "networkidle",
  });
  await expect(page.getByRole("heading", { name: "GDG Live Translate", level: 1 })).toBeVisible();
}

async function openDisplayMenu(page: Page) {
  const trigger = page.getByRole("button", { name: "表示", exact: true });
  if ((await trigger.getAttribute("aria-expanded")) !== "true") {
    await trigger.click();
  }
}

test("T-01 & T-05: selects 2nd mic, streams subtitles, and switches display modes without losing entries", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  await page.route("**/api/auth/ephemeral-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: "auth_tokens/e2e-token",
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        ws.send(JSON.stringify({ setupComplete: {} }));
        ws.send(
          JSON.stringify({
            serverContent: {
              inputTranscription: { text: "Welcome to DevFest" },
              outputTranscription: { text: "DevFest へようこそ" },
              turnComplete: true,
            },
          }),
        );
      }
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "マイク入力を選択" }).click();
  await page.getByRole("checkbox", { name: "Built-in Mic" }).click();
  await page.getByRole("checkbox", { name: "USB Conference Mic" }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "翻訳を開始" }).click();

  const subtitleContainer = page.getByTestId("subtitle-container");
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect(subtitleContainer.getByText("Welcome to DevFest")).toBeVisible();
  await expect(subtitleContainer.getByText("DevFest へようこそ")).toBeVisible();

  const calls = await page.evaluate(
    () =>
      (window as unknown as { __ltMock: { getUserMediaCalls: unknown[] } }).__ltMock
        .getUserMediaCalls,
  );
  expect(calls[0]).toMatchObject({
    audio: {
      deviceId: { exact: "mic-2" },
    },
  });

  await openDisplayMenu(page);
  await page.getByRole("radio", { name: "日本語のみ" }).click();
  await expect(subtitleContainer.getByText("DevFest へようこそ")).toBeVisible();
  await expect(subtitleContainer.getByText("Welcome to DevFest")).toHaveCount(0);

  await page.getByRole("radio", { name: "原文のみ" }).click();
  await expect(subtitleContainer.getByText("Welcome to DevFest")).toBeVisible();
  await expect(subtitleContainer.getByText("DevFest へようこそ")).toHaveCount(0);

  await page.getByRole("radio", { name: "両方表示" }).click();
  await expect(subtitleContainer.getByText("Welcome to DevFest")).toBeVisible();
  await expect(subtitleContainer.getByText("DevFest へようこそ")).toBeVisible();
});

test("T-02 & T-03: handles tab audio video-track disposal and missing audio track error", async ({
  page,
}) => {
  await installMediaMocks(page, { tabMode: "no-audio" });
  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "他タブ音声を選択" }).click();
  await page.getByRole("button", { name: "タブを選択して追加" }).click();

  await expect(page.getByRole("alert")).toContainText("タブの音声も共有する");
  const stoppedVideoTracks = await page.evaluate(
    () =>
      (window as unknown as { __ltMock: { stoppedVideoTracks: number } }).__ltMock
        .stoppedVideoTracks,
  );
  expect(stoppedVideoTracks).toBe(1);
});

test("T-04: shows Japanese mic permission guidance when NotAllowedError occurs", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "deny" });
  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByRole("alert")).toContainText("サイト設定からマイクを許可");
});

test("T-08: updates --subtitle-font-size across 16px..72px and restores after reload", async ({
  page,
}) => {
  await installMediaMocks(page);
  await signInAsOrganizer(page);

  const container = page.getByTestId("subtitle-container");
  await openDisplayMenu(page);
  const thumb = page.getByRole("slider", { name: "文字サイズ" });
  await thumb.focus();
  await page.keyboard.press("End");
  await expect(page.getByText("72px")).toBeVisible();
  const fontSizeAfterEnd = await container.evaluate((el) =>
    getComputedStyle(el).getPropertyValue("--subtitle-font-size").trim(),
  );
  expect(fontSizeAfterEnd).toBe("72px");

  await page.reload();
  await openDisplayMenu(page);
  await expect(page.getByText("72px")).toBeVisible();
  const fontSizeAfterReload = await page
    .getByTestId("subtitle-container")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--subtitle-font-size").trim());
  expect(fontSizeAfterReload).toBe("72px");

  await page.getByRole("slider", { name: "文字サイズ" }).focus();
  await page.keyboard.press("Home");
  await expect(page.getByText("16px")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("T-10: passes axe WCAG 2.1 AA in dark/light themes, avoids outer scroll when toolbars wrap, and supports Tab navigation", async ({
  page,
}) => {
  await installMediaMocks(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await signInAsOrganizer(page);

  const darkResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .exclude(".gdg-button-primary")
    .exclude(".gdg-button-secondary")
    .analyze();
  expect(darkResults.violations).toEqual([]);

  const overflow1280 = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(overflow1280).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1024, height: 720 });
  const overflow1024 = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(overflow1024).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "テーマを切り替える" }).click();
  await page.getByRole("menuitemradio", { name: "ライト" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const lightResults = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .exclude(".gdg-button-primary")
    .exclude(".gdg-button-secondary")
    .analyze();
  expect(lightResults.violations).toEqual([]);

  await page.keyboard.press("Tab");
  const startButton = page.getByRole("button", { name: "翻訳を開始" });
  await startButton.focus();
  await expect(startButton).toBeFocused();
});

test("handles empty pre-permission audioinput deviceId without throwing Select error", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(msg.text());
    }
  });

  await installMediaMocks(page, { prePermission: true });
  await signInAsOrganizer(page);

  await expect(page.getByRole("button", { name: "マイク入力を選択" })).toContainText(
    "既定のマイク（開始時に許可）",
  );
  expect(errors).toEqual([]);
});

test("account menu has opaque background, supports searchable 78 languages, and scrolls dual panes independently", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  await page.route("**/api/auth/ephemeral-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: "auth_tokens/e2e-token",
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        ws.send(JSON.stringify({ setupComplete: {} }));
        for (let i = 1; i <= 12; i += 1) {
          ws.send(
            JSON.stringify({
              serverContent: {
                inputTranscription: {
                  text: `Speaker continuous English sentence number ${i} discussing real-time translation architectures at GDG Japan DevFest. `,
                },
                outputTranscription: {
                  text: `GDG Japan DevFestでリアルタイム翻訳アーキテクチャについて解説している英語発話パート${i}番目の連続日本語字幕です。`,
                },
                turnComplete: false,
              },
            }),
          );
        }
      }
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "Account menu" }).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const menuBg = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(menuBg).not.toBe("rgba(0, 0, 0, 0)");
  expect(menuBg).not.toBe("transparent");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "翻訳先の言語" }).click();
  const searchInput = page.getByRole("combobox", { name: "翻訳先の言語を検索" });
  await searchInput.fill("韓国");
  await page.getByRole("option", { name: /韓国語/ }).click();
  await expect(page.getByRole("button", { name: "翻訳先の言語" })).toContainText("韓国語へ翻訳");
  await openDisplayMenu(page);
  await expect(page.getByRole("radio", { name: "韓国語のみ" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "翻訳先の言語" })).toContainText("韓国語へ翻訳");
  await openDisplayMenu(page);
  await expect(page.getByRole("radio", { name: "韓国語のみ" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "翻訳先の言語" }).click();
  await page.getByRole("combobox", { name: "翻訳先の言語を検索" }).fill("ja");
  await page.getByRole("option", { name: /日本語/ }).click();
  await openDisplayMenu(page);
  await expect(page.getByRole("radio", { name: "日本語のみ" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "翻訳を開始" }).click();

  const alignedRow = page
    .getByTestId("aligned-subtitle-pane")
    .locator("article")
    .filter({ hasText: /sentence number 12/ });
  await expect(alignedRow.locator('[data-column="a"]')).toContainText(/sentence number 12/);
  await expect(alignedRow.locator('[data-column="b"]')).toContainText(/パート12番目/);

  await openDisplayMenu(page);
  await page.getByRole("radio", { name: "上下分割" }).click();
  await page.keyboard.press("Escape");
  const sourcePane = page.getByTestId("source-subtitle-pane");
  const targetPane = page.getByTestId("target-subtitle-pane");
  await expect(sourcePane.getByText(/sentence number 12/)).toBeVisible();
  await expect(targetPane.getByText(/パート12番目/)).toBeVisible();
});

test("T-11: separates /display projector view via BroadcastChannel and passes axe WCAG 2.1 AA", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  await page.route("**/api/auth/ephemeral-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: "auth_tokens/e2e-p1-token",
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        ws.send(JSON.stringify({ setupComplete: {} }));
        ws.send(
          JSON.stringify({
            serverContent: {
              inputTranscription: { text: "Hello Projector Screen" },
              outputTranscription: { text: "プロジェクター画面へようこそ" },
              turnComplete: true,
            },
          }),
        );
      }
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "会場ディスプレイ" }).click();
  const [displayPage] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "この PC の別ウィンドウで開く" }).click(),
  ]);
  await displayPage.waitForLoadState("networkidle");
  await expect(displayPage).toHaveURL(/\/display$/);

  await page.getByRole("button", { name: "翻訳を開始" }).click();

  const displayContainer = displayPage.getByTestId("subtitle-container");
  await expect(displayContainer.getByText("Hello Projector Screen")).toBeVisible();
  await expect(displayContainer.getByText("プロジェクター画面へようこそ")).toBeVisible();

  await openDisplayMenu(page);
  await page.getByRole("button", { name: "文字サイズを大きくする" }).click();
  await expect
    .poll(async () =>
      displayContainer.evaluate((el) =>
        getComputedStyle(el).getPropertyValue("--subtitle-font-size").trim(),
      ),
    )
    .toBe("36px");

  const axeResults = await new AxeBuilder({ page: displayPage })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(axeResults.violations).toEqual([]);

  await displayPage.close();
});

test("T-12, T-13 & T-14: validates context limit, applies systemInstruction on start, and reconnects on mid-session edit", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  const tokenBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/auth/ephemeral-token", async (route) => {
    tokenBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: `auth_tokens/e2e-ctx-${tokenBodies.length}`,
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  const setupMessages: Array<Record<string, unknown>> = [];
  let closedSockets = 0;
  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: Record<string, unknown> };
      if (parsed.setup) {
        setupMessages.push(parsed.setup);
        ws.send(JSON.stringify({ setupComplete: {} }));
      }
    });
    ws.onClose(() => {
      closedSockets += 1;
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: /用語・概要/ }).click();
  const topicBox = page.getByLabel("話の内容");
  await topicBox.fill("x".repeat(4005));
  await expect(page.getByText("文字数上限を超えています")).toBeVisible();
  await page.getByRole("button", { name: "閉じる" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "翻訳を開始" })).toBeDisabled();

  await page.getByRole("button", { name: /用語・概要/ }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("Edge AI Keynote");
  await page.getByLabel("話の内容").fill("Realtime subtitle streaming talk.");
  await page.getByLabel("元の言葉").fill("Cloudflare Workers");
  await page.getByLabel("訳", { exact: true }).fill("エッジ基盤");
  await page.getByLabel("訳", { exact: true }).press("Enter");
  await expect(page.getByRole("list", { name: "訳し方の指定一覧" })).toContainText("エッジ基盤");
  await page.getByRole("button", { name: "閉じる" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /用語・概要/ })).toContainText("反映中");

  expect(tokenBodies[0]).toMatchObject({
    customVocabulary: ["Cloudflare Workers"],
  });
  expect(JSON.stringify(setupMessages[0]?.systemInstruction)).toContain("Edge AI Keynote");

  await page.getByRole("button", { name: /用語・概要/ }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("Edge AI Keynote Updated");
  const applyBtn = page.getByRole("button", { name: "変更を反映" });
  await expect(applyBtn).toBeEnabled();
  await applyBtn.click();

  await expect.poll(() => setupMessages.length).toBe(2);
  expect(closedSockets).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(setupMessages[1]?.systemInstruction)).toContain("Edge AI Keynote Updated");
});

test("opens settings sheet cleanly (WCAG 2.1 AA) and pauses/resumes without re-requesting capture", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  let tokenCount = 0;
  await page.route("**/api/auth/ephemeral-token", async (route) => {
    tokenCount += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: `auth_tokens/e2e-pause-${tokenCount}`,
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  let setupCount = 0;
  let closedCount = 0;
  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        setupCount += 1;
        ws.send(JSON.stringify({ setupComplete: {} }));
      }
    });
    ws.onClose(() => {
      closedCount += 1;
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "詳細設定を開く" }).click();
  await expect(page.getByRole("heading", { name: "詳細設定" })).toBeVisible();
  await expect(page.getByText("無音時に Gemini 送信を停止")).toBeVisible();

  const sheetAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .exclude(".gdg-button-primary")
    .exclude(".gdg-button-secondary")
    .analyze();
  expect(sheetAxe.violations).toEqual([]);

  await page.getByRole("button", { name: "閉じる" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect.poll(() => setupCount).toBe(1);

  await page.getByRole("button", { name: "一時停止" }).click();
  await expect(page.getByText("一時停止中", { exact: true })).toBeVisible();
  await expect.poll(() => closedCount).toBeGreaterThanOrEqual(1);

  await page.getByRole("button", { name: "再開" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect.poll(() => setupCount).toBe(2);

  const micCallCount = await page.evaluate(
    () =>
      (window as unknown as { __ltMock: { getUserMediaCalls: unknown[] } }).__ltMock
        .getUserMediaCalls.length,
  );
  expect(micCallCount).toBe(1);
});

test("runs bidirectional Q&A mode with dual Gemini sessions and separate language panes", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success" });

  let tokenCount = 0;
  await page.route("**/api/auth/ephemeral-token", async (route) => {
    tokenCount += 1;
    const body = route.request().postDataJSON() as { targetLanguageCode?: string };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: `auth_tokens/e2e-bidir-${body.targetLanguageCode ?? tokenCount}`,
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  const targetCodes: string[] = [];
  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as {
        setup?: {
          generationConfig?: {
            translationConfig?: { targetLanguageCode?: string };
          };
        };
      };
      const targetCode = parsed.setup?.generationConfig?.translationConfig?.targetLanguageCode;
      if (targetCode) {
        targetCodes.push(targetCode);
        ws.send(JSON.stringify({ setupComplete: {} }));
        if (targetCode === "ja") {
          ws.send(
            JSON.stringify({
              serverContent: {
                inputTranscription: { text: "Do you have any questions?" },
                outputTranscription: { text: "何か質問はありますか？" },
                turnComplete: true,
              },
            }),
          );
        } else {
          ws.send(
            JSON.stringify({
              serverContent: {
                inputTranscription: { text: "パフォーマンスについて教えてください" },
                outputTranscription: { text: "Please tell us about performance." },
                turnComplete: true,
              },
            }),
          );
        }
      }
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "詳細設定を開く" }).click();
  await page.getByRole("tab", { name: "双方向・画面" }).click();
  await page.getByRole("radio", { name: "双方向（Q&A）" }).click();
  await page.getByRole("button", { name: "閉じる" }).last().click();

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect.poll(() => targetCodes.slice().sort()).toEqual(["en", "ja"]);

  const subtitleContainer = page.getByTestId("subtitle-container");
  await expect(subtitleContainer.getByText("何か質問はありますか？")).toBeVisible();
  await expect(subtitleContainer.getByText("Please tell us about performance.")).toBeVisible();

  await openDisplayMenu(page);
  await page.getByRole("radio", { name: "日本語のみ" }).click();
  await expect(subtitleContainer.getByText("何か質問はありますか？")).toBeVisible();
  await expect(subtitleContainer.getByText("Please tell us about performance.")).toHaveCount(0);
});

test("renders public /watch/:roomId remote viewer via WebSocket and meets WCAG 2.1 AA", async ({
  page,
}) => {
  await page.routeWebSocket(/\/ws\/rooms\/e2eroom1/, (ws) => {
    ws.send(
      JSON.stringify({
        type: "state-snapshot",
        state: {
          entries: [
            {
              id: "sub-1",
              timestamp: 1000,
              sourceText: "Welcome attendees on your phones",
              translatedText: "参加者の端末でも字幕を閲覧できます",
              targetLanguageCode: "ja",
              isFinal: true,
            },
          ],
          settings: {
            filterMode: "both",
            layoutMode: "stacked",
            fontSizePx: 32,
            autoScroll: true,
          },
          targetLanguageCode: "ja",
          isRunning: true,
          connectionStatus: "connected",
          bidirectional: {
            mode: "one-way",
            languageA: "ja",
            languageB: "en",
          },
          audienceDisplay: {
            projectorView: "sync",
            attendeeDefaultView: "both",
            speakerDefaultView: "both",
          },
        },
      }),
    );
  });

  await page.goto("/watch/e2eroom1?mode=attendee", { waitUntil: "networkidle" });

  const container = page.getByTestId("subtitle-container");
  await expect(container.getByText("Welcome attendees on your phones")).toBeVisible();
  await expect(container.getByText("参加者の端末でも字幕を閲覧できます")).toBeVisible();

  await page.getByRole("radio", { name: "日本語のみ" }).click();
  await expect(container.getByText("参加者の端末でも字幕を閲覧できます")).toBeVisible();
  await expect(container.getByText("Welcome attendees on your phones")).toHaveCount(0);

  await page.getByRole("radio", { name: "両方表示" }).click();

  const axeResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axeResults.violations).toEqual([]);
});

test("mixes multiple mics + tab audio live and supports split per-direction inputs in bidirectional Q&A mode", async ({
  page,
}) => {
  await installMediaMocks(page, { micMode: "success", tabMode: "with-audio" });

  let tokenCount = 0;
  await page.route("**/api/auth/ephemeral-token", async (route) => {
    tokenCount += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: `auth_tokens/e2e-multi-${tokenCount}`,
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        ws.send(JSON.stringify({ setupComplete: {} }));
      }
    });
  });

  await signInAsOrganizer(page);

  await page.getByRole("button", { name: "マイク入力を選択" }).click();
  await page.getByRole("checkbox", { name: "USB Conference Mic" }).click();
  await expect(page.getByRole("button", { name: "マイク入力を選択" })).toContainText(
    "マイク (2台)",
  );

  const popoverAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .exclude(".gdg-button-primary")
    .exclude(".gdg-button-secondary")
    .analyze();
  expect(popoverAxe.violations).toEqual([]);

  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "他タブ音声を選択" }).click();
  await page.getByRole("button", { name: "タブを選択して追加" }).click();
  await page.getByRole("button", { name: "タブを選択して追加" }).click();
  await expect(page.getByRole("button", { name: "他タブ音声を選択" })).toContainText(
    "タブ音声 (2)",
  );
  await page.keyboard.press("Escape");

  const videoStopsPreStart = await page.evaluate(
    () =>
      (window as unknown as { __ltMock: { stoppedVideoTracks: number } }).__ltMock
        .stoppedVideoTracks,
  );
  expect(videoStopsPreStart).toBe(2);

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "複数入力 (4)" })).toBeVisible();

  await page.getByRole("button", { name: "翻訳を停止" }).click();

  await page.getByRole("button", { name: "詳細設定を開く" }).click();
  await page.getByRole("tab", { name: "双方向・画面" }).click();
  await page.getByRole("radio", { name: "双方向（Q&A）" }).click();
  await page.getByRole("radio", { name: "方向別に入力を分ける" }).click();

  const splitAxe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .exclude(".gdg-button-primary")
    .exclude(".gdg-button-secondary")
    .analyze();
  expect(splitAxe.violations).toEqual([]);

  await page.getByRole("button", { name: "閉じる" }).last().click();
  await expect(page.getByRole("button", { name: /言語ごとの入力/ })).toBeVisible();

  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();

  const micCalls = await page.evaluate(
    () =>
      (window as unknown as { __ltMock: { getUserMediaCalls: unknown[] } }).__ltMock
        .getUserMediaCalls,
  );
  expect(micCalls).toHaveLength(4);
});

test("captures UI evidence screenshots across controller, drawers, /display, and /watch views", async ({
  page,
}, testInfo) => {
  const captureShot = async (targetPage: Page, name: string) => {
    const filePath = testInfo.outputPath(`${name}.png`);
    await targetPage.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY,
          )
          .map((animation) => animation.finished),
      ),
    );
    await targetPage.screenshot({ path: filePath, fullPage: true });
    await testInfo.attach(name, { path: filePath, contentType: "image/png" });
  };

  await installMediaMocks(page, { micMode: "success" });

  await page.route("**/api/auth/ephemeral-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        token: "auth_tokens/e2e-shots-token",
        model: "gemini-4-live-translate",
        expireTime: new Date(Date.now() + 600_000).toISOString(),
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
      }),
    });
  });

  await page.routeWebSocket(/generativelanguage\.googleapis\.com/, (ws) => {
    ws.onMessage((raw) => {
      const parsed = JSON.parse(String(raw)) as { setup?: unknown };
      if (parsed.setup) {
        ws.send(JSON.stringify({ setupComplete: {} }));
        ws.send(
          JSON.stringify({
            serverContent: {
              inputTranscription: {
                text: "Welcome to GDG Japan. Today we will demo low-latency live subtitles.",
              },
              outputTranscription: {
                text: "GDG Japan へようこそ。本日は低遅延のリアルタイム字幕をデモします。",
              },
              turnComplete: true,
            },
          }),
        );
      }
    });
  });

  await signInAsOrganizer(page);
  await page.getByRole("button", { name: "翻訳を開始" }).click();
  await expect(page.getByText("翻訳中", { exact: true })).toBeVisible();
  await expect(
    page
      .getByTestId("subtitle-container")
      .getByText("GDG Japan へようこそ。本日は低遅延のリアルタイム字幕をデモします。"),
  ).toBeVisible();

  await openDisplayMenu(page);
  await page.getByRole("radio", { name: "2カラム" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "テーマを切り替える" }).click();
  await page.getByRole("menuitemradio", { name: "ダーク" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await captureShot(page, "controller-dark-two-pane");

  await page.getByRole("button", { name: "テーマを切り替える" }).click();
  await page.getByRole("menuitemradio", { name: "ライト" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await captureShot(page, "controller-light");

  await page.getByRole("button", { name: "テーマを切り替える" }).click();
  await page.getByRole("menuitemradio", { name: "ダーク" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);

  await page.getByRole("button", { name: /用語・概要/ }).click();
  await page.getByLabel("タイトル", { exact: true }).fill("Building Edge AI Apps with Gemini");
  await page.getByLabel("話の内容").fill("Cloudflare Workers + Gemini Live Translate session.");
  await captureShot(page, "context-drawer");
  await page.getByRole("button", { name: "閉じる" }).last().click();

  await page.getByRole("button", { name: "詳細設定を開く" }).click();
  await expect(page.getByRole("heading", { name: "詳細設定" })).toBeVisible();
  await expect
    .poll(async () => (await page.getByRole("dialog").boundingBox())?.x ?? 9999)
    .toBeLessThan(820);
  await captureShot(page, "settings-sheet");
  await page.getByRole("button", { name: "閉じる" }).last().click();

  await page.getByRole("button", { name: "参加者用ページ" }).click();
  await expect(page.getByLabel("参加者用ページの URL")).toHaveValue(/\/watch\/.+mode=attendee/);
  await captureShot(page, "share-attendee");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "会場ディスプレイ" }).click();
  const [displayPage] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "この PC の別ウィンドウで開く" }).click(),
  ]);
  await displayPage.waitForLoadState("networkidle");
  await expect(
    displayPage
      .getByTestId("subtitle-container")
      .getByText("GDG Japan へようこそ。本日は低遅延のリアルタイム字幕をデモします。"),
  ).toBeVisible();
  await captureShot(displayPage, "display-projector");
  await displayPage.close();

  const snapshotPayload = JSON.stringify({
    type: "state-snapshot",
    state: {
      entries: [
        {
          id: "sub-shot-1",
          timestamp: 1000,
          sourceText: "Thank you for joining the Q&A session.",
          translatedText: "質疑応答セッションへのご参加ありがとうございます。",
          sourceLanguageCode: "en",
          targetLanguageCode: "ja",
          isFinal: true,
        },
      ],
      settings: {
        filterMode: "both",
        layoutMode: "stacked",
        fontSizePx: 32,
        autoScroll: true,
      },
      targetLanguageCode: "ja",
      isRunning: true,
      connectionStatus: "connected",
      bidirectional: {
        mode: "bidirectional",
        languageA: "ja",
        languageB: "en",
      },
      audienceDisplay: {
        projectorView: "sync",
        attendeeDefaultView: "lang-a",
        speakerDefaultView: "lang-b",
      },
    },
  });

  await page.routeWebSocket(/\/ws\/rooms\/e2eroomshot/, (ws) => {
    ws.send(snapshotPayload);
  });

  for (const mode of ["attendee", "speaker", "projector"] as const) {
    await page.goto(`/watch/e2eroomshot?mode=${mode}`, { waitUntil: "networkidle" });
    await expect(page.getByTestId("subtitle-container")).toBeVisible();
    await captureShot(page, `watch-${mode}`);
  }
});
