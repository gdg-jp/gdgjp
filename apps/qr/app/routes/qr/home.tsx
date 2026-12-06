import { useMediaQuery, useValueChange } from "@gdgjp/gdg-lib/react";
import { type CSSProperties, useMemo, useState } from "react";
import { AppearancePanel } from "~/features/qr/components/appearance-panel";
import { LinkIcon, ShieldIcon, WifiIcon } from "~/features/qr/components/icons";
import { MaterialQrCanvas } from "~/features/qr/components/material-qr-canvas";
import { PrintCard } from "~/features/qr/components/print-card";
import { TextForm } from "~/features/qr/components/text-form";
import { WifiForm } from "~/features/qr/components/wifi-form";
import { buildMaterialQrPlan, exportQrToSvg } from "~/features/qr/engine";
import { generateM3Theme } from "~/features/qr/m3-theme";
import { parseInitialQrQuery } from "~/features/qr/query-params";
import { useAppSettings } from "~/features/qr/settings";
import type { QrTab, WifiConfig } from "~/features/qr/types";
import { formatWifiQrPayload } from "~/features/qr/wifi-formatter";
import type { Route } from "./+types/home";

export function meta() {
  return [
    { title: "GDG Japan QR — URL & Wi-Fi QR コード" },
    {
      name: "description",
      content:
        "URL・テキストや Wi-Fi 共有の QR コードをブラウザ内だけで生成し、PNG / SVG 保存や印刷ができます。Android の Material Design 3 Expressive スタイルにも切り替えられます。",
    },
  ];
}

export function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  return parseInitialQrQuery(url.searchParams);
}

const INITIAL_WIFI: WifiConfig = {
  ssid: "GDG-Japan-Guest",
  password: "welcome-to-gdg",
  security: "WPA",
  hidden: false,
};

export default function Home({ loaderData }: Route.ComponentProps) {
  const { settings, updateSettings, resetSettings } = useAppSettings();
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)", false);
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)", false);

  const [tabOverride, setTabOverride] = useState<QrTab | null>(() => loaderData.tab);
  const [wifi, setWifi] = useState<WifiConfig>(INITIAL_WIFI);
  const [textContent, setTextContent] = useState<string>(() => loaderData.text);
  const [textTitle, setTextTitle] = useState<string>(() => loaderData.title);
  const [materialMode, setMaterialMode] = useState(false);
  const [patternSeed, setPatternSeed] = useState(202604);
  const [replayToken, setReplayToken] = useState(0);

  const activeTab: QrTab = tabOverride ?? settings.activeTab;

  const isDark = settings.themeMode === "dark" || (settings.themeMode === "system" && systemDark);

  const theme = useMemo(
    () =>
      generateM3Theme(settings.seedColor, isDark, settings.colorVariant, settings.highContrastQr),
    [settings.seedColor, isDark, settings.colorVariant, settings.highContrastQr],
  );

  useValueChange(theme.metaThemeColor, (nextColor) => {
    if (typeof document === "undefined") return;
    document.documentElement.style.backgroundColor = nextColor;
    const metaTag = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTag) {
      metaTag.content = nextColor;
    }
  });

  const payload = useMemo(() => {
    if (activeTab === "wifi") {
      return formatWifiQrPayload(wifi);
    }
    return textContent.trim();
  }, [activeTab, wifi, textContent]);

  const planResult = useMemo(
    () => buildMaterialQrPlan(payload, settings.ecLevel, patternSeed),
    [payload, settings.ecLevel, patternSeed],
  );
  const plan = planResult.status === "ready" ? planResult.plan : null;

  const printImageSrc = useMemo(() => {
    if (!plan) return "";
    const svg = exportQrToSvg(plan, theme.qrColors, !materialMode, 1000);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [plan, theme.qrColors, materialMode]);

  const shouldAnimate = settings.animateQr && !prefersReducedMotion;

  const handleTabSelect = (nextTab: QrTab) => {
    setTabOverride(null);
    updateSettings({ activeTab: nextTab });
    setReplayToken((n) => n + 1);
  };

  return (
    <div
      className="m3-app-shell"
      data-theme={isDark ? "dark" : "light"}
      data-printable={plan ? "true" : "false"}
      style={theme.cssVars as CSSProperties}
    >
      <div className="m3-screen-only">
        <header className="m3-topbar">
          <div className="m3-topbar-inner">
            <div className="m3-brand">
              <img src="/icon.svg" alt="" className="m3-brand-icon" width={36} height={36} />
              <div>
                <h1 className="m3-brand-title">Material QR</h1>
                <p className="m3-brand-subtitle">qr.gdgs.jp · URL &amp; Wi-Fi</p>
              </div>
            </div>
            <div className="m3-privacy-chip" title="すべての QR コード生成はブラウザ内で完結します">
              <ShieldIcon className="m3-icon-xs" />
              <span>完全ローカル生成</span>
            </div>
          </div>
        </header>

        <main className="m3-main">
          <div className="m3-workspace">
            <div className="m3-controls-column">
              <section className="m3-panel-card" aria-label="QRコード内容の入力">
                <div className="m3-tab-bar" role="tablist" aria-label="QRコード種別">
                  <button
                    id="tab-text"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "text"}
                    className={`m3-tab-btn ${activeTab === "text" ? "is-active" : ""}`}
                    onClick={() => handleTabSelect("text")}
                  >
                    <LinkIcon className="m3-icon-sm" />
                    <span>URL / テキスト</span>
                  </button>
                  <button
                    id="tab-wifi"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "wifi"}
                    className={`m3-tab-btn ${activeTab === "wifi" ? "is-active" : ""}`}
                    onClick={() => handleTabSelect("wifi")}
                  >
                    <WifiIcon className="m3-icon-sm" />
                    <span>Wi-Fi 共有</span>
                  </button>
                </div>

                {activeTab === "wifi" ? (
                  <WifiForm value={wifi} onChange={setWifi} />
                ) : (
                  <TextForm
                    value={textContent}
                    title={textTitle}
                    fromQuery={loaderData.fromQuery}
                    onChange={setTextContent}
                    onTitleChange={setTextTitle}
                  />
                )}
              </section>

              <AppearancePanel
                settings={settings}
                onUpdate={updateSettings}
                onReset={() => {
                  resetSettings();
                  setTabOverride(null);
                }}
              />
            </div>

            <div className="m3-preview-column">
              <MaterialQrCanvas
                result={planResult}
                palette={theme.qrColors}
                animate={shouldAnimate}
                materialMode={materialMode}
                replayToken={replayToken}
                patternSeed={patternSeed}
                activeTab={activeTab}
                wifi={wifi}
                textContent={textContent}
                textTitle={textTitle}
                showPasswordOnCard={settings.showPasswordOnCard}
                onToggleMaterialMode={() => setMaterialMode((prev) => !prev)}
                onReplay={() => setReplayToken((n) => n + 1)}
                onShuffle={() => {
                  setPatternSeed((s) => (s * 1664525 + 1013904223) >>> 0);
                  setReplayToken((n) => n + 1);
                }}
                onPrint={() => window.print()}
              />
            </div>
          </div>
        </main>

        <footer className="m3-footer">
          <p>
            GDG Japan ·{" "}
            <a href="https://gdgs.jp" target="_blank" rel="noopener noreferrer">
              gdgs.jp
            </a>{" "}
            ·{" "}
            <a href="https://url.gdgs.jp" target="_blank" rel="noopener noreferrer">
              url.gdgs.jp
            </a>
          </p>
        </footer>
      </div>

      <PrintCard
        qrImageSrc={printImageSrc}
        activeTab={activeTab}
        wifi={wifi}
        textContent={textContent}
        textTitle={textTitle}
        showPasswordOnCard={settings.showPasswordOnCard}
      />
    </div>
  );
}
