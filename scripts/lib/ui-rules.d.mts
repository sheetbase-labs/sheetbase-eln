export type UiRule = {
  id: string
  use: string
  why: string
  scope: 'all' | 'pages' | 'css' | 'structural'
  pastCases: string[]
}

export declare const SHARED: string[]
export declare const SHELLS: string[]
export declare const INDEX: [need: string, component: string, path: string][]
export declare const TYPE_SCALE: string
export declare const RULES: UiRule[]

export declare function openingTags(
  text: string,
): { tag: string; attrs: string; line: number }[]
export declare function classTokens(attrs: string): string[]
export declare function ruleApplies(rule: UiRule, file: string): boolean
export declare function findings(rule: UiRule, text: string): { line: number }[]
