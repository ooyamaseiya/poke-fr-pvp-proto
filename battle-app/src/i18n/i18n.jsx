import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import jaLocale from "./locales/ja.json";
import enLocale from "./locales/en.json";

const LOCALES = { ja: jaLocale, en: enLocale };
// 永続化キー：初回（未設定）は ja をデフォルトとして E2E と文言を一致させる
const LANG_STORAGE_KEY = "pokemon_battle_lang";

const I18nContext = createContext(null);

function readStoredLang() {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "ja" || saved === "en") return saved;
  } catch (e) {
  }
  return "ja";
}

function lookupText(locale, key) {
  let node = locale;
  for (const part of key.split(".")) {
    if (node == null || typeof node !== "object") return null;
    node = node[part];
  }
  return typeof node === "string" ? node : null;
}

function interpolate(text, params) {
  if (!params) return text;
  let result = text;
  for (const [name, value] of Object.entries(params)) {
    result = result.split(`{${name}}`).join(String(value));
  }
  return result;
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(readStoredLang);

  const setLang = useCallback((nextLang) => {
    const value = nextLang === "en" ? "en" : "ja";
    setLangState(value);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, value);
    } catch (e) {
    }
  }, []);

  // 現在言語のテキスト → 見つからなければ ja にフォールバック → 最終的にキー自体
  const t = useCallback(
    (key, params) => {
      let text = lookupText(LOCALES[lang], key);
      if (text === null && lang !== "ja") text = lookupText(jaLocale, key);
      if (text === null) return key;
      return interpolate(text, params);
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

// プロバイダ外（SSR 単体テスト等）で呼ばれても ja 固定の t を返す
const fallbackI18n = {
  lang: "ja",
  setLang: () => {},
  t: (key, params) => {
    const text = lookupText(jaLocale, key);
    return text === null ? key : interpolate(text, params);
  },
};

export function useI18n() {
  return useContext(I18nContext) ?? fallbackI18n;
}
