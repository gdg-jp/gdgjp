import {
  Button,
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  Icons,
} from "@gdgjp/design-system";
import { useState } from "react";
import {
  FEATURED_LANGUAGES,
  type LanguageOption,
  OTHER_LANGUAGES,
  getLanguageLabel,
  getLanguageOption,
} from "~/features/translation/languages";

export interface LanguageComboboxProps {
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  buttonText?: string;
}

function matchesLanguageQuery(language: LanguageOption, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const searchable = `${language.code} ${language.label} ${language.nativeName} ${language.englishName}`;
  return searchable.toLowerCase().includes(normalizedQuery);
}

export function LanguageCombobox({
  value,
  onChange,
  disabled = false,
  ariaLabel = "翻訳先の言語",
  buttonText,
}: LanguageComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const canonicalValue = getLanguageOption(value)?.code ?? value;
  const selectedLabel = getLanguageLabel(canonicalValue);
  const resolvedButtonText = buttonText ?? `${selectedLabel}へ翻訳`;
  const normalizedQuery = query.trim().toLowerCase();
  const hasFeaturedMatch = FEATURED_LANGUAGES.some((lang) =>
    matchesLanguageQuery(lang, normalizedQuery),
  );
  const hasOtherMatch = OTHER_LANGUAGES.some((lang) => matchesLanguageQuery(lang, normalizedQuery));

  return (
    <Combobox
      open={disabled ? false : open}
      onOpenChange={(nextOpen) => {
        if (disabled) return;
        setOpen(nextOpen);
        if (!nextOpen) {
          setQuery("");
        }
      }}
      value={canonicalValue}
      onValueChange={(nextValue) => {
        if (nextValue) {
          onChange(nextValue);
        }
      }}
      query={query}
      onQueryChange={setQuery}
    >
      <ComboboxTrigger asChild>
        <Button
          variant="outline"
          size="md"
          className="lt-touch-target gap-1.5"
          disabled={disabled}
          aria-label={ariaLabel}
        >
          <Icons name="Globe" size={16} aria-hidden="true" />
          <span>{resolvedButtonText}</span>
          <Icons name="ChevronDown" size={14} aria-hidden="true" />
        </Button>
      </ComboboxTrigger>
      <ComboboxContent className="lt-lang-popover" align="start">
        <ComboboxInput
          aria-label="翻訳先の言語を検索"
          placeholder="言語を検索（例: 日本語, English, ko）"
          onBlur={(event) => {
            event.preventDefault();
          }}
        />
        <ComboboxList>
          <ComboboxGroup aria-label="よく使う言語">
            {hasFeaturedMatch && <div className="lt-lang-group-label">よく使う言語</div>}
            {FEATURED_LANGUAGES.map((lang) => (
              <ComboboxItem
                key={lang.code}
                value={lang.code}
                keywords={[lang.label, lang.nativeName, lang.englishName, lang.code]}
              >
                <span>{lang.label}</span>
                <span className="ml-2 text-xs text-muted">
                  {lang.nativeName} ({lang.code})
                </span>
              </ComboboxItem>
            ))}
          </ComboboxGroup>
          <ComboboxGroup aria-label="その他の対応言語">
            {hasOtherMatch && <div className="lt-lang-group-label">その他の対応言語</div>}
            {OTHER_LANGUAGES.map((lang) => (
              <ComboboxItem
                key={lang.code}
                value={lang.code}
                keywords={[lang.label, lang.nativeName, lang.englishName, lang.code]}
              >
                <span>{lang.label}</span>
                <span className="ml-2 text-xs text-muted">
                  {lang.nativeName} ({lang.code})
                </span>
              </ComboboxItem>
            ))}
          </ComboboxGroup>
          <ComboboxEmpty>一致する言語が見つかりません</ComboboxEmpty>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
