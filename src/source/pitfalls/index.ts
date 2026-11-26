import type { SourceRule } from "../rule.js";
import { imageDecodeWait } from "./image-decode-wait.js";
import { pageAnimationFrame } from "./page-animation-frame.js";
import type { Pitfall } from "./pitfall.js";

/**
 * はまりどころの一覧。新しく足すときは、このフォルダーにファイルを作って、ここに並べる。
 * 並び順が、チェックリストと説明書きの順になる。
 */
export const pitfalls: Pitfall[] = [imageDecodeWait, pageAnimationFrame];

export const pitfallRules: SourceRule[] = pitfalls.map((pitfall) => pitfall.rule);
