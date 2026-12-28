// The panel's two languages. Every text names both, side by side; which one shows is decided as it is drawn.
import type { EngineInterface } from 'claude-code'

export type Language = 'en' | 'de'
export type Both = readonly [en: string, de: string]

/** The computer's language, where it is one of the two; else English. */
const found = (): Language => {
  try {
    return /^de\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'de' : 'en'
  } catch {
    return 'en'
  }
}

const KEY = 'language'
let language: Language = found()

/** `wanted` as a person writes it, or nothing where it names no language: then the computer's is taken. */
export const languageIn = (wanted: unknown): Language | undefined => {
  const word = String(wanted ?? '').trim().toLowerCase()
  return /^(de|deutsch|german)$/.test(word) ? 'de' : /^(en|englisch|english)$/.test(word) ? 'en' : undefined
}

export const setLanguage = (wanted?: Language): void => {
  language = wanted ?? found()
}

export const tr = (en: string, de: string): string => (language === 'de' ? de : en)
export const percentText = (n: number): string => tr(`${n}%`, `${n} %`)

/** What the person chose before, for every session. */
export async function loadLanguage($: EngineInterface): Promise<void> {
  setLanguage(languageIn(await $.store.get(KEY)))
}

/** Chooses for this and every later session; `auto` follows the computer again. Tells whether the word was one of these. */
export async function chooseLanguage($: EngineInterface, word: string): Promise<boolean> {
  const wanted = languageIn(word)
  if (!wanted && word.trim().toLowerCase() !== 'auto') return false
  setLanguage(wanted)
  await $.store.set(KEY, wanted ?? 'auto')
  $.ui.invalidate('ui.render')
  return true
}
