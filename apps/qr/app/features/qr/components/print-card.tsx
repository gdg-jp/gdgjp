import type { QrTab, WifiConfig } from "../types";
import { getSecurityLabel } from "../wifi-formatter";
import { LinkIcon, WifiIcon } from "./icons";

interface PrintCardProps {
  qrImageSrc: string;
  activeTab: QrTab;
  wifi: WifiConfig;
  textContent: string;
  textTitle: string;
  showPasswordOnCard: boolean;
}

export function PrintCard({
  qrImageSrc,
  activeTab,
  wifi,
  textContent,
  textTitle,
  showPasswordOnCard,
}: PrintCardProps) {
  if (!qrImageSrc) return null;

  return (
    <div className="m3-print-only" aria-hidden="true">
      <div className="m3-print-card">
        <div className="m3-print-header">
          <div className="m3-print-badge">
            {activeTab === "wifi" ? (
              <WifiIcon className="m3-print-icon" />
            ) : (
              <LinkIcon className="m3-print-icon" />
            )}
          </div>
          <h2 className="m3-print-title">
            {activeTab === "wifi" ? "Wi-Fi ネットワーク" : textTitle || "QR コード"}
          </h2>
          <p className="m3-print-subtitle">
            {activeTab === "wifi"
              ? "スマートフォンのカメラで読み取って接続できます"
              : "スマートフォンのカメラで読み取って開けます"}
          </p>
        </div>

        <div className="m3-print-qr-wrap">
          <img src={qrImageSrc} alt="" className="m3-print-qr-img" />
        </div>

        {activeTab === "wifi" ? (
          <dl className="m3-print-meta">
            <div className="m3-print-meta-row">
              <dt>SSID</dt>
              <dd className="m3-preserve-space">{wifi.ssid}</dd>
            </div>
            <div className="m3-print-meta-row">
              <dt>セキュリティ</dt>
              <dd>{getSecurityLabel(wifi.security)}</dd>
            </div>
            {wifi.security !== "nopass" && wifi.password && showPasswordOnCard ? (
              <div className="m3-print-meta-row">
                <dt>パスワード</dt>
                <dd className="m3-print-mono">{wifi.password}</dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <p className="m3-print-url">{textContent.trim()}</p>
        )}

        <p className="m3-print-footer">qr.gdgs.jp</p>
      </div>
    </div>
  );
}
