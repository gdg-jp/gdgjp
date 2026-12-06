import {
  type AppSettings,
  type ColorVariant,
  DEFAULT_SEED_COLORS,
  type ErrorCorrectionLevel,
  type ThemeMode,
} from "../types";
import { AutoThemeIcon, CheckIcon, MoonIcon, PaletteIcon, ResetIcon, SunIcon } from "./icons";

interface AppearancePanelProps {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onReset: () => void;
}

const VARIANT_OPTIONS: ReadonlyArray<{ value: ColorVariant; label: string }> = [
  { value: "expressive", label: "Expressive" },
  { value: "tonalSpot", label: "Tonal" },
  { value: "vibrant", label: "Vibrant" },
];

const EC_OPTIONS: ReadonlyArray<{ value: ErrorCorrectionLevel; label: string }> = [
  { value: "L", label: "L (7%)" },
  { value: "M", label: "M (15%)" },
  { value: "Q", label: "Q (25%)" },
  { value: "H", label: "H (30%)" },
];

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: "system", label: "自動" },
  { value: "light", label: "ライト" },
  { value: "dark", label: "ダーク" },
];

export function AppearancePanel({ settings, onUpdate, onReset }: AppearancePanelProps) {
  return (
    <section className="m3-panel-card" aria-labelledby="appearance-heading">
      <div className="m3-panel-header">
        <div className="m3-panel-title-wrap">
          <PaletteIcon className="m3-icon-md" />
          <h2 id="appearance-heading" className="m3-panel-title">
            テーマ &amp; 表示設定
          </h2>
        </div>
        <button
          id="reset-settings-btn"
          type="button"
          className="m3-text-btn"
          onClick={onReset}
          title="設定を初期値に戻す"
        >
          <ResetIcon className="m3-icon-xs" />
          <span>リセット</span>
        </button>
      </div>

      <div className="m3-form-stack">
        <div className="m3-field">
          <div className="m3-label-row">
            <span className="m3-label">ダイナミックカラー</span>
            <label className="m3-custom-color-label" htmlFor="custom-seed-color">
              <span>カスタム</span>
              <input
                id="custom-seed-color"
                type="color"
                className="m3-color-input"
                value={settings.seedColor}
                onChange={(e) => onUpdate({ seedColor: e.target.value.toUpperCase() })}
                aria-label="カスタムシードカラーを選択"
              />
            </label>
          </div>
          <div className="m3-swatch-grid">
            {DEFAULT_SEED_COLORS.map((swatch) => {
              const selected = settings.seedColor.toUpperCase() === swatch.hex.toUpperCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  className={`m3-swatch ${selected ? "is-selected" : ""}`}
                  style={{ backgroundColor: swatch.hex }}
                  onClick={() => onUpdate({ seedColor: swatch.hex })}
                  aria-label={swatch.name}
                  aria-pressed={selected}
                  title={swatch.name}
                >
                  {selected ? <CheckIcon className="m3-swatch-check" /> : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="m3-inline-controls">
          <fieldset className="m3-field m3-fieldset">
            <legend className="m3-label">配色スタイル</legend>
            <div className="m3-segmented-group">
              {VARIANT_OPTIONS.map((opt) => {
                const active = settings.colorVariant === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    className={`m3-segment-btn ${active ? "is-active" : ""}`}
                    onClick={() => onUpdate({ colorVariant: opt.value })}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="m3-field m3-fieldset">
            <legend className="m3-label">外観テーマ</legend>
            <div className="m3-segmented-group">
              {THEME_OPTIONS.map((opt) => {
                const active = settings.themeMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    id={`theme-${opt.value}`}
                    type="button"
                    aria-pressed={active}
                    className={`m3-segment-btn ${active ? "is-active" : ""}`}
                    onClick={() => onUpdate({ themeMode: opt.value })}
                  >
                    {opt.value === "system" ? (
                      <AutoThemeIcon className="m3-icon-xs" />
                    ) : opt.value === "light" ? (
                      <SunIcon className="m3-icon-xs" />
                    ) : (
                      <MoonIcon className="m3-icon-xs" />
                    )}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <fieldset className="m3-field m3-fieldset">
          <legend className="m3-label">誤り訂正レベル</legend>
          <div className="m3-segmented-group">
            {EC_OPTIONS.map((opt) => {
              const active = settings.ecLevel === opt.value;
              return (
                <button
                  key={opt.value}
                  id={`ec-${opt.value}`}
                  type="button"
                  aria-pressed={active}
                  className={`m3-segment-btn ${active ? "is-active" : ""}`}
                  onClick={() => onUpdate({ ecLevel: opt.value })}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="m3-toggles-list">
          <label className="m3-switch-row" htmlFor="high-contrast-qr-switch">
            <div>
              <span className="m3-switch-title">高コントラスト QR モード</span>
              <span className="m3-switch-desc">白背景＋濃色ドットでカメラ認識率を優先</span>
            </div>
            <input
              id="high-contrast-qr-switch"
              type="checkbox"
              className="m3-switch"
              checked={settings.highContrastQr}
              onChange={(e) => onUpdate({ highContrastQr: e.target.checked })}
            />
          </label>

          <label className="m3-switch-row" htmlFor="animate-qr-switch">
            <div>
              <span className="m3-switch-title">M3 アニメーション</span>
              <span className="m3-switch-desc">出現バウンスとファインダーの回転モーション</span>
            </div>
            <input
              id="animate-qr-switch"
              type="checkbox"
              className="m3-switch"
              checked={settings.animateQr}
              onChange={(e) => onUpdate({ animateQr: e.target.checked })}
            />
          </label>

          <label className="m3-switch-row" htmlFor="show-password-card-switch">
            <div>
              <span className="m3-switch-title">カード・印刷にパスワードを表示</span>
              <span className="m3-switch-desc">QR 下部と印刷カードに文字列を併記</span>
            </div>
            <input
              id="show-password-card-switch"
              type="checkbox"
              className="m3-switch"
              checked={settings.showPasswordOnCard}
              onChange={(e) => onUpdate({ showPasswordOnCard: e.target.checked })}
            />
          </label>
        </div>

        <p className="m3-storage-note">
          テーマ・表示設定はブラウザ（localStorage）に自動保存されます。Wi-Fi
          認証情報は保存・外部送信されません。
        </p>
      </div>
    </section>
  );
}
