import { pitfallRules } from "../pitfalls/index.js";
import type { SourceRule } from "../rule.js";
import { comfortRules } from "./comfort.js";
import { compatibilityRules } from "./compatibility.js";
import { inputRules } from "./input.js";
import { performanceRules } from "./performance.js";
import { sessionRules } from "./session.js";
import { visibilityRules } from "./visibility.js";

export const sourceRules: SourceRule[] = [
	...sessionRules,
	...pitfallRules,
	...compatibilityRules,
	...inputRules,
	...comfortRules,
	...visibilityRules,
	...performanceRules,
];
