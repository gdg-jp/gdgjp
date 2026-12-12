import { useState } from "react";
import type { WifiConfig, WifiSecurity } from "../types";
import { EyeIcon, EyeOffIcon } from "./icons";

interface WifiFormProps {
  value: WifiConfig;
  onChange: (next: WifiConfig) => void;
}

const SECURITY_OPTIONS: ReadonlyArray<{ value: WifiSecurity; label: string }> = [
  { value: "WPA", label: "WPA / WPA2" },
  { value: "SAE", label: "WPA3 (SAE)" },
  { value: "WEP", label: "WEP" },
  { value: "nopass", label: "なし" },
];

export function WifiForm({ value, onChange }: WifiFormProps) {
  const [revealPassword, setRevealPassword] = useState(false);

  return (
    <div className="m3-form-stack">
      <div className="m3-field">
        <label htmlFor="wifi-ssid-input" className="m3-label">
          ネットワーク名 (SSID)
        </label>
        <input
          id="wifi-ssid-input"
          type="text"
          className="m3-input"
          placeholder="例: GDG-Japan-Guest"
          value={value.ssid}
          onChange={(e) => onChange({ ...value, ssid: e.target.value })}
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <fieldset className="m3-field m3-fieldset">
        <legend className="m3-label">セキュリティ方式</legend>
        <div className="m3-segmented-group">
          {SECURITY_OPTIONS.map((opt) => {
            const active = value.security === opt.value;
            return (
              <button
                key={opt.value}
                id={`security-${opt.value}`}
                type="button"
                aria-pressed={active}
                className={`m3-segment-btn ${active ? "is-active" : ""}`}
                onClick={() => onChange({ ...value, security: opt.value })}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {value.security === "SAE" ? (
          <p className="m3-helper-text">
            WPA3 専用 (T:SAE)。一部旧機種で繋がりにくい場合は「WPA / WPA2」もお試しください。
          </p>
        ) : null}
      </fieldset>

      {value.security !== "nopass" ? (
        <div className="m3-field">
          <label htmlFor="wifi-password-input" className="m3-label">
            パスワード
          </label>
          <div className="m3-input-adorned">
            <input
              id="wifi-password-input"
              type={revealPassword ? "text" : "password"}
              className="m3-input m3-input-mono"
              placeholder="Wi-Fi パスワードを入力"
              value={value.password}
              onChange={(e) => onChange({ ...value, password: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              id="toggle-password-visibility-btn"
              type="button"
              className="m3-input-trailing-btn"
              onClick={() => setRevealPassword((prev) => !prev)}
              aria-label={revealPassword ? "パスワードを隠す" : "パスワードを表示"}
            >
              {revealPassword ? (
                <EyeOffIcon className="m3-icon-sm" />
              ) : (
                <EyeIcon className="m3-icon-sm" />
              )}
            </button>
          </div>
        </div>
      ) : null}

      <label className="m3-switch-row" htmlFor="wifi-hidden-switch">
        <div>
          <span className="m3-switch-title">非公開ネットワーク (ステルス SSID)</span>
          <span className="m3-switch-desc">SSID をブロードキャストしていない場合のみオン</span>
        </div>
        <input
          id="wifi-hidden-switch"
          type="checkbox"
          className="m3-switch"
          checked={value.hidden}
          onChange={(e) => onChange({ ...value, hidden: e.target.checked })}
        />
      </label>
    </div>
  );
}
