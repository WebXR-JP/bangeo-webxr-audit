import type { L10n, Lang } from "./types.js";

/** 対訳を1行で書くための短縮形。 */
export function l(ja: string, en: string): L10n {
	return { ja, en };
}

export function pick(text: L10n, lang: Lang): string {
	return text[lang];
}

/** 実行環境の言語設定から出力言語を決める。日本語環境以外は英語にする。 */
export function detectLang(hints: Array<string | undefined> = []): Lang {
	const candidates = [...hints];
	try {
		candidates.push(Intl.DateTimeFormat().resolvedOptions().locale);
	} catch {
		// Intlが使えない環境では英語にする
	}
	for (const candidate of candidates) {
		if (!candidate) continue;
		return /^ja\b/i.test(candidate) ? "ja" : "en";
	}
	return "en";
}

export function parseLang(value: string | undefined): Lang | undefined {
	if (value === "ja" || value === "en") return value;
	return undefined;
}
