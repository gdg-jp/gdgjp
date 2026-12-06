interface TextFormProps {
  value: string;
  title: string;
  fromQuery: boolean;
  onChange: (next: string) => void;
  onTitleChange: (next: string) => void;
}

const QUICK_EXAMPLES: ReadonlyArray<{ label: string; value: string; title: string }> = [
  { label: "GDG Japan", value: "https://gdgs.jp", title: "GDG Japan" },
  { label: "TinyURL", value: "https://url.gdgs.jp", title: "GDG Japan TinyURL" },
];

export function TextForm({ value, title, fromQuery, onChange, onTitleChange }: TextFormProps) {
  return (
    <div className="m3-form-stack">
      {fromQuery ? (
        <output className="m3-info-banner">
          URL パラメータから読み込まれました。デザインを調整してそのまま PNG / SVG
          保存や印刷ができます。
        </output>
      ) : null}

      <div className="m3-field">
        <div className="m3-label-row">
          <label htmlFor="qr-text-input" className="m3-label">
            URL またはテキスト
          </label>
          <span className="m3-char-count">{value.length} 文字</span>
        </div>
        <textarea
          id="qr-text-input"
          className="m3-textarea"
          rows={4}
          placeholder="https://gdgs.jp/..."
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
        />
        <div className="m3-chip-row">
          {QUICK_EXAMPLES.map((item) => (
            <button
              key={item.label}
              type="button"
              className="m3-assist-chip"
              onClick={() => {
                onChange(item.value);
                onTitleChange(item.title);
              }}
            >
              {item.label}
            </button>
          ))}
          {value ? (
            <button
              id="clear-text-btn"
              type="button"
              className="m3-assist-chip"
              onClick={() => {
                onChange("");
                onTitleChange("");
              }}
            >
              クリア
            </button>
          ) : null}
        </div>
      </div>

      <div className="m3-field">
        <label htmlFor="qr-title-input" className="m3-label">
          カード見出し（任意・印刷用）
        </label>
        <input
          id="qr-title-input"
          type="text"
          className="m3-input"
          placeholder="例: イベントアンケート / スライド資料"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
        />
      </div>
    </div>
  );
}
