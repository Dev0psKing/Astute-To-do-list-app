declare function t(message: string, vars?: Record<string, string | number>): string;
declare function tn(singular: string, plural: string, count: number): string;
declare function tHTML(strings: TemplateStringsArray, ...values: unknown[]): string;
