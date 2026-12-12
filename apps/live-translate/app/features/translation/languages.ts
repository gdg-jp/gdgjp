export interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
  englishName: string;
  featured?: boolean;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: "ja", label: "日本語", nativeName: "日本語", englishName: "Japanese", featured: true },
  { code: "en", label: "英語", nativeName: "English", englishName: "English", featured: true },
  { code: "ko", label: "韓国語", nativeName: "한국어", englishName: "Korean", featured: true },
  {
    code: "zh-Hans",
    label: "中国語（簡体字）",
    nativeName: "中文（简体）",
    englishName: "Chinese Simplified",
    featured: true,
  },
  {
    code: "zh-Hant",
    label: "中国語（繁体字）",
    nativeName: "中文（繁體）",
    englishName: "Chinese Traditional",
    featured: true,
  },
  { code: "af", label: "アフリカーンス語", nativeName: "Afrikaans", englishName: "Afrikaans" },
  { code: "ak", label: "アカン語", nativeName: "Akan", englishName: "Akan" },
  { code: "sq", label: "アルバニア語", nativeName: "Shqip", englishName: "Albanian" },
  { code: "am", label: "アムハラ語", nativeName: "አማርኛ", englishName: "Amharic" },
  { code: "ar", label: "アラビア語", nativeName: "العربية", englishName: "Arabic" },
  { code: "hy", label: "アルメニア語", nativeName: "Հայերեն", englishName: "Armenian" },
  { code: "az", label: "アゼルバイジャン語", nativeName: "Azərbaycan", englishName: "Azerbaijani" },
  { code: "eu", label: "バスク語", nativeName: "Euskara", englishName: "Basque" },
  { code: "be", label: "ベラルーシ語", nativeName: "Беларуская", englishName: "Belarusian" },
  { code: "bn", label: "ベンガル語", nativeName: "বাংলা", englishName: "Bengali" },
  { code: "bg", label: "ブルガリア語", nativeName: "Български", englishName: "Bulgarian" },
  { code: "my", label: "ビルマ語", nativeName: "မြန်မာဘာသာ", englishName: "Burmese Myanmar" },
  { code: "ca", label: "カタルーニャ語", nativeName: "Català", englishName: "Catalan" },
  { code: "hr", label: "クロアチア語", nativeName: "Hrvatski", englishName: "Croatian" },
  { code: "cs", label: "チェコ語", nativeName: "Čeština", englishName: "Czech" },
  { code: "da", label: "デンマーク語", nativeName: "Dansk", englishName: "Danish" },
  { code: "nl", label: "オランダ語", nativeName: "Nederlands", englishName: "Dutch" },
  { code: "et", label: "エストニア語", nativeName: "Eesti", englishName: "Estonian" },
  { code: "fil", label: "フィリピン語", nativeName: "Filipino", englishName: "Filipino" },
  { code: "fi", label: "フィンランド語", nativeName: "Suomi", englishName: "Finnish" },
  { code: "fr", label: "フランス語", nativeName: "Français", englishName: "French" },
  { code: "gl", label: "ガリシア語", nativeName: "Galego", englishName: "Galician" },
  { code: "ka", label: "ジョージア語", nativeName: "ქართული", englishName: "Georgian" },
  { code: "de", label: "ドイツ語", nativeName: "Deutsch", englishName: "German" },
  { code: "el", label: "ギリシャ語", nativeName: "Ελληνικά", englishName: "Greek" },
  { code: "gu", label: "グジャラート語", nativeName: "ગુજરાતી", englishName: "Gujarati" },
  { code: "ha", label: "ハウサ語", nativeName: "Hausa", englishName: "Hausa" },
  { code: "he", label: "ヘブライ語", nativeName: "עברית", englishName: "Hebrew" },
  { code: "hi", label: "ヒンディー語", nativeName: "हिन्दी", englishName: "Hindi" },
  { code: "hu", label: "ハンガリー語", nativeName: "Magyar", englishName: "Hungarian" },
  { code: "is", label: "アイスランド語", nativeName: "Íslenska", englishName: "Icelandic" },
  {
    code: "id",
    label: "インドネシア語",
    nativeName: "Bahasa Indonesia",
    englishName: "Indonesian",
  },
  { code: "it", label: "イタリア語", nativeName: "Italiano", englishName: "Italian" },
  { code: "jv", label: "ジャワ語", nativeName: "Basa Jawa", englishName: "Javanese" },
  { code: "kn", label: "カンナダ語", nativeName: "ಕನ್ನಡ", englishName: "Kannada" },
  { code: "kk", label: "カザフ語", nativeName: "Қазақ тілі", englishName: "Kazakh" },
  { code: "km", label: "クメール語", nativeName: "ភាសាខ្មែរ", englishName: "Khmer" },
  { code: "rw", label: "ルワンダ語", nativeName: "Ikinyarwanda", englishName: "Kinyarwanda" },
  { code: "lo", label: "ラオス語", nativeName: "ລາວ", englishName: "Lao" },
  { code: "lv", label: "ラトビア語", nativeName: "Latviešu", englishName: "Latvian" },
  { code: "lt", label: "リトアニア語", nativeName: "Lietuvių", englishName: "Lithuanian" },
  { code: "mk", label: "マケドニア語", nativeName: "Македонски", englishName: "Macedonian" },
  { code: "ms", label: "マレー語", nativeName: "Bahasa Melayu", englishName: "Malay" },
  { code: "ml", label: "マラヤーラム語", nativeName: "മലയാളം", englishName: "Malayalam" },
  { code: "mr", label: "マラーティー語", nativeName: "मराठी", englishName: "Marathi" },
  { code: "mn", label: "モンゴル語", nativeName: "Монгол", englishName: "Mongolian" },
  { code: "ne", label: "ネパール語", nativeName: "नेपाली", englishName: "Nepali" },
  { code: "no", label: "ノルウェー語", nativeName: "Norsk", englishName: "Norwegian" },
  { code: "fa", label: "ペルシャ語", nativeName: "فارسی", englishName: "Persian" },
  { code: "pl", label: "ポーランド語", nativeName: "Polski", englishName: "Polish" },
  {
    code: "pt-BR",
    label: "ポルトガル語（ブラジル）",
    nativeName: "Português (Brasil)",
    englishName: "Portuguese Brazil",
  },
  {
    code: "pt-PT",
    label: "ポルトガル語（ポルトガル）",
    nativeName: "Português (Portugal)",
    englishName: "Portuguese Portugal",
  },
  { code: "pa", label: "パンジャーブ語", nativeName: "ਪੰਜਾਬੀ", englishName: "Punjabi" },
  { code: "ro", label: "ルーマニア語", nativeName: "Română", englishName: "Romanian" },
  { code: "ru", label: "ロシア語", nativeName: "Русский", englishName: "Russian" },
  { code: "sr", label: "セルビア語", nativeName: "Српски", englishName: "Serbian" },
  { code: "sd", label: "シンド語", nativeName: "سنڌي", englishName: "Sindhi" },
  { code: "si", label: "シンハラ語", nativeName: "සිංහල", englishName: "Sinhala" },
  { code: "sk", label: "スロバキア語", nativeName: "Slovenčina", englishName: "Slovak" },
  { code: "sl", label: "スロベニア語", nativeName: "Slovenščina", englishName: "Slovenian" },
  { code: "es", label: "スペイン語", nativeName: "Español", englishName: "Spanish" },
  { code: "su", label: "スンダ語", nativeName: "Basa Sunda", englishName: "Sundanese" },
  { code: "sw", label: "スワヒリ語", nativeName: "Kiswahili", englishName: "Swahili" },
  { code: "sv", label: "スウェーデン語", nativeName: "Svenska", englishName: "Swedish" },
  { code: "ta", label: "タミル語", nativeName: "தமிழ்", englishName: "Tamil" },
  { code: "te", label: "テルグ語", nativeName: "తెలుగు", englishName: "Telugu" },
  { code: "th", label: "タイ語", nativeName: "ไทย", englishName: "Thai" },
  { code: "tr", label: "トルコ語", nativeName: "Türkçe", englishName: "Turkish" },
  { code: "uk", label: "ウクライナ語", nativeName: "Українська", englishName: "Ukrainian" },
  { code: "ur", label: "ウルドゥー語", nativeName: "اردو", englishName: "Urdu" },
  { code: "uz", label: "ウズベク語", nativeName: "Oʻzbek", englishName: "Uzbek" },
  { code: "vi", label: "ベトナム語", nativeName: "Tiếng Việt", englishName: "Vietnamese" },
  { code: "zu", label: "ズールー語", nativeName: "isiZulu", englishName: "Zulu" },
];

export const FEATURED_LANGUAGES: readonly LanguageOption[] = SUPPORTED_LANGUAGES.filter(
  (language) => language.featured === true,
);

export const OTHER_LANGUAGES: readonly LanguageOption[] = SUPPORTED_LANGUAGES.filter(
  (language) => !language.featured,
);

const LANGUAGE_ALIASES: Record<string, string> = {
  nb: "no",
};

const SUPPORTED_LANGUAGE_MAP = new Map<string, LanguageOption>(
  SUPPORTED_LANGUAGES.map((language) => [language.code, language]),
);

export const DEFAULT_TARGET_LANGUAGE = "ja";
export const DEFAULT_LIVE_TRANSLATE_MODEL = "gemini-4-live-translate";
export const MAX_SYSTEM_INSTRUCTION_LENGTH = 4000;
export const MAX_CUSTOM_VOCABULARY_ITEMS = 100;
export const MAX_CUSTOM_VOCABULARY_TERM_LENGTH = 100;

export function getLanguageOption(code: string): LanguageOption | undefined {
  const canonical = LANGUAGE_ALIASES[code] ?? code;
  return SUPPORTED_LANGUAGE_MAP.get(canonical);
}

export function isSupportedTargetLanguage(code: string): boolean {
  const canonical = LANGUAGE_ALIASES[code] ?? code;
  return SUPPORTED_LANGUAGE_MAP.has(canonical);
}

export function getLanguageLabel(code: string): string {
  return getLanguageOption(code)?.label ?? code;
}
