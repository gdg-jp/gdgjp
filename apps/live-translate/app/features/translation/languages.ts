export interface LanguageOption {
  code: string;
  label: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "ja", label: "日本語" },
  { code: "en", label: "英語" },
];

export const DEFAULT_TARGET_LANGUAGE = "ja";
export const DEFAULT_LIVE_TRANSLATE_MODEL = "gemini-4-live-translate";
export const MAX_SYSTEM_INSTRUCTION_LENGTH = 4000;
export const MAX_CUSTOM_VOCABULARY_ITEMS = 100;
export const MAX_CUSTOM_VOCABULARY_TERM_LENGTH = 100;

export function isSupportedTargetLanguage(code: string): boolean {
  return SUPPORTED_LANGUAGES.some((language) => language.code === code);
}

export function getLanguageLabel(code: string): string {
  return SUPPORTED_LANGUAGES.find((language) => language.code === code)?.label ?? code;
}
