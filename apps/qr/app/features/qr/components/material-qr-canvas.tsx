import { useAnimationFrame, useTransientValue, useValueChange } from "@gdgjp/gdg-lib/react";
import { useCallback, useRef } from "react";
import {
  type QrPlanResult,
  exportQrToPngDataUrl,
  exportQrToSvg,
  renderMaterialQrFrame,
} from "../engine";
import type { QrColorPalette } from "../m3-theme";
import type { QrTab, WifiConfig } from "../types";
import { getSecurityLabel } from "../wifi-formatter";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  PrintIcon,
  QrCodeIcon,
  ReplayIcon,
  ShuffleIcon,
  SparkleIcon,
} from "./icons";

interface MaterialQrCanvasProps {
  result: QrPlanResult;
  palette: QrColorPalette;
  animate: boolean;
  materialMode: boolean;
  replayToken: number;
  patternSeed: number;
  activeTab: QrTab;
  wifi: WifiConfig;
  textContent: string;
  textTitle: string;
  showPasswordOnCard: boolean;
  onToggleMaterialMode: () => void;
  onReplay: () => void;
  onShuffle: () => void;
  onPrint: () => void;
}

const LOGICAL_SIZE = 440;

export function MaterialQrCanvas({
  result,
  palette,
  animate: animatePreference,
  materialMode,
  replayToken,
  patternSeed,
  activeTab,
  wifi,
  textContent,
  textTitle,
  showPasswordOnCard,
  onToggleMaterialMode,
  onReplay,
  onShuffle,
  onPrint,
}: MaterialQrCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const [copiedField, showCopied] = useTransientValue<string>(1800);
  const plan = result.status === "ready" ? result.plan : null;
  const standardMode = !materialMode;
  const animate = animatePreference && materialMode;

  const drawAtElapsed = useCallback(
    (canvas: HTMLCanvasElement | null, elapsedMs: number) => {
      if (!canvas || !plan) return;
      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2.5) : 2;
      const pixelSize = Math.round(LOGICAL_SIZE * dpr);
      if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
        canvas.width = pixelSize;
        canvas.height = pixelSize;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      renderMaterialQrFrame(ctx, plan, LOGICAL_SIZE, elapsedMs, palette, {
        animate,
        standardMode,
      });
      ctx.restore();
    },
    [plan, palette, animate, standardMode],
  );

  const animationIdentity = `${plan?.content ?? ""}|${plan?.ecLevel ?? ""}|${patternSeed}|${replayToken}|${standardMode}|${animate}`;
  const visualIdentity = `${animationIdentity}|${palette.primaryForeground}|${palette.backgroundSurface}|${palette.secondaryForeground}|${palette.accentForeground}`;

  useValueChange(animationIdentity, () => {
    startTimeRef.current = null;
  });

  useValueChange(visualIdentity, () => {
    if (!animate) {
      drawAtElapsed(canvasRef.current, 4000);
    }
  });

  const handleCanvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      canvasRef.current = node;
      if (node && plan) {
        drawAtElapsed(node, animate ? 0 : 4000);
      }
    },
    [drawAtElapsed, plan, animate],
  );

  useAnimationFrame(
    (time) => {
      if (!plan) return;
      if (startTimeRef.current === null) {
        startTimeRef.current = time;
      }
      drawAtElapsed(canvasRef.current, Math.max(0, time - startTimeRef.current));
    },
    Boolean(plan && animate),
  );

  const fileStem =
    activeTab === "wifi"
      ? `wifi-${(wifi.ssid.trim() || "network").replace(/[^a-zA-Z0-9_-]+/g, "-")}`
      : `qr-${(textTitle || "code").replace(/[^a-zA-Z0-9_-]+/g, "-")}`;
  const fileName = `${fileStem}${materialMode ? "-m3" : ""}`;

  const handleDownloadPng = () => {
    if (!plan) return;
    const dataUrl = exportQrToPngDataUrl(plan, palette, standardMode, 1200);
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${fileName}.png`;
    a.click();
  };

  const handleDownloadSvg = () => {
    if (!plan) return;
    const svg = exportQrToSvg(plan, palette, standardMode, 1000);
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      showCopied(label);
    } catch {
      return;
    }
  };

  const wifiLabel = wifi.ssid.trim() ? wifi.ssid : "Wi-Fi ネットワーク";
  const primaryLabel = activeTab === "wifi" ? wifiLabel : textTitle || "URL / テキスト QR";

  return (
    <section className="m3-stage-card" aria-label="QRコードプレビュー">
      <div className="m3-stage-header">
        <div className="m3-stage-title-group">
          <span className="m3-stage-eyebrow">
            {activeTab === "wifi" ? "Wi-Fi を共有" : "QR コードを共有"}
          </span>
          <h2 className="m3-stage-title">{primaryLabel}</h2>
        </div>
        {plan ? (
          <button
            id="toggle-qr-style-btn"
            type="button"
            className="m3-mode-chip"
            onClick={onToggleMaterialMode}
            aria-pressed={materialMode}
          >
            <SparkleIcon className="m3-icon-sm" />
            <span>Material 3</span>
          </button>
        ) : null}
      </div>

      <div className="m3-canvas-frame">
        {plan ? (
          <button
            id="qr-canvas-button"
            type="button"
            className="m3-canvas-button"
            onClick={onToggleMaterialMode}
            aria-label={
              materialMode
                ? "Material 3 デザインの QR コードを表示中。クリックすると標準の QR コードに戻します"
                : "標準の QR コードを表示中。クリックすると Material 3 デザインに切り替えます"
            }
          >
            <canvas
              ref={handleCanvasRef}
              className="m3-qr-canvas"
              width={LOGICAL_SIZE}
              height={LOGICAL_SIZE}
            />
          </button>
        ) : result.status === "tooLarge" ? (
          <div id="qr-too-large" className="m3-empty-stage is-error" role="alert">
            <QrCodeIcon className="m3-empty-icon" />
            <p className="m3-empty-title">内容が長すぎて QR コードに収まりません</p>
            <p className="m3-empty-sub">
              {result.ecLevel === "L"
                ? "内容を短くしてください。入力はそのまま残っています。"
                : `内容を短くするか、外観設定で誤り訂正レベル (現在 ${result.ecLevel}) を下げてください。入力はそのまま残っています。`}
            </p>
          </div>
        ) : (
          <output className="m3-empty-stage">
            <QrCodeIcon className="m3-empty-icon" />
            <p className="m3-empty-title">
              {activeTab === "wifi"
                ? "SSID を入力すると QR コードが表示されます"
                : "URL やテキストを入力すると QR コードが表示されます"}
            </p>
            <p className="m3-empty-sub">すべての処理はお使いのブラウザ内で完結します</p>
          </output>
        )}
      </div>

      {plan ? (
        <p className="m3-tap-hint">
          {materialMode
            ? "カメラで読み取りにくい場合は、QR コードをタップすると標準の QR コードに戻ります"
            : "QR コードをタップすると Material 3 デザインに切り替わります"}
        </p>
      ) : null}

      {plan && activeTab === "wifi" ? (
        <div className="m3-credentials-box">
          <div className="m3-credential-row">
            <span className="m3-credential-label">ネットワーク</span>
            <span className="m3-credential-value">
              <span className="m3-preserve-space">{wifi.ssid}</span>
              <span className="m3-security-tag">{getSecurityLabel(wifi.security)}</span>
            </span>
          </div>
          {wifi.security !== "nopass" && wifi.password && showPasswordOnCard ? (
            <div className="m3-credential-row">
              <span className="m3-credential-label">パスワード</span>
              <div className="m3-credential-copy-wrap">
                <code className="m3-password-code">{wifi.password}</code>
                <button
                  id="copy-password-btn"
                  type="button"
                  className="m3-icon-btn"
                  onClick={() => handleCopy("password", wifi.password)}
                  aria-label="パスワードをコピー"
                  title="パスワードをコピー"
                >
                  {copiedField === "password" ? (
                    <CheckIcon className="m3-icon-sm" />
                  ) : (
                    <CopyIcon className="m3-icon-sm" />
                  )}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {plan && activeTab === "text" && textContent.trim() ? (
        <div className="m3-credentials-box">
          <div className="m3-credential-row">
            <span className="m3-credential-label">内容</span>
            <div className="m3-credential-copy-wrap">
              <code className="m3-url-code">{textContent.trim()}</code>
              <button
                id="copy-text-btn"
                type="button"
                className="m3-icon-btn"
                onClick={() => handleCopy("text", textContent.trim())}
                aria-label="内容をコピー"
                title="内容をコピー"
              >
                {copiedField === "text" ? (
                  <CheckIcon className="m3-icon-sm" />
                ) : (
                  <CopyIcon className="m3-icon-sm" />
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="m3-action-bar">
        <div className="m3-action-group">
          <button
            id="replay-animation-btn"
            type="button"
            className="m3-btn m3-btn-tonal"
            onClick={onReplay}
            disabled={!plan || !animate}
          >
            <ReplayIcon className="m3-icon-sm" />
            <span>再生</span>
          </button>
          <button
            id="shuffle-pattern-btn"
            type="button"
            className="m3-btn m3-btn-tonal"
            onClick={onShuffle}
            disabled={!plan || !materialMode}
          >
            <ShuffleIcon className="m3-icon-sm" />
            <span>模様変更</span>
          </button>
        </div>

        <div className="m3-action-group">
          <button
            id="download-png-btn"
            type="button"
            className="m3-btn m3-btn-filled"
            onClick={handleDownloadPng}
            disabled={!plan}
          >
            <DownloadIcon className="m3-icon-sm" />
            <span>PNG</span>
          </button>
          <button
            id="download-svg-btn"
            type="button"
            className="m3-btn m3-btn-outlined"
            onClick={handleDownloadSvg}
            disabled={!plan}
          >
            <DownloadIcon className="m3-icon-sm" />
            <span>SVG</span>
          </button>
          <button
            id="print-card-btn"
            type="button"
            className="m3-btn m3-btn-outlined"
            onClick={onPrint}
            disabled={!plan}
          >
            <PrintIcon className="m3-icon-sm" />
            <span>印刷</span>
          </button>
        </div>
      </div>
    </section>
  );
}
