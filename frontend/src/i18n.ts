// ---------------------------------------------------------------------------
// Runtime translation helpers.
//
// Translations come from Django's JavaScriptCatalog (django domain), which is
// loaded from the current language's compiled locale catalog. The helpers are
// installed on globalThis so every bundled module can use t() and tHTML()
// without threading imports through the large UI modules.
// ---------------------------------------------------------------------------

type CatalogValue = string | string[];
interface DjangoI18n {
  catalog?: Record<string, CatalogValue>;
  gettext?: (message: string) => string;
  ngettext?: (singular: string, plural: string, count: number) => string;
}

function djangoI18n(): DjangoI18n | null {
  const value = (globalThis as unknown as { django?: DjangoI18n }).django;
  return value && typeof value === "object" ? value : null;
}

function lookup(message: string): string | null {
  const api = djangoI18n();
  if (!api) return null;
  const value = api.catalog?.[message];
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  if (typeof api.gettext === "function") {
    try {
      const translated = api.gettext(message);
      return translated === message ? null : translated;
    } catch {
      return null;
    }
  }
  return null;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : whole
  );
}

export function t(message: string, vars?: Record<string, string | number>): string {
  return interpolate(lookup(message) ?? message, vars);
}

export function tn(singular: string, plural: string, count: number): string {
  const api = djangoI18n();
  if (typeof api?.ngettext === "function") {
    try {
      const translated = api.ngettext(singular, plural, count);
      if (translated) return translated;
    } catch {
      // Fall through to local fallback.
    }
  }
  const key = count === 1 ? singular : plural;
  return lookup(key) ?? key;
}

const SENTINEL_START = "\uE000";
const SENTINEL_END = "\uE001";

function hasCatalog(): boolean {
  const catalog = djangoI18n()?.catalog;
  return Boolean(catalog && Object.keys(catalog).length > 0);
}

function translateCore(core: string, values: unknown[]): string {
  if (!core) return core;
  let key = core;
  let hasValue = false;
  for (let i = 0; i < values.length; i += 1) {
    const token = `${SENTINEL_START}${i}${SENTINEL_END}`;
    if (key.includes(token)) {
      key = key.split(token).join(`{${i}}`);
      hasValue = true;
    }
  }
  // Also allow catalog entries written with named placeholders by callers.
  const translated = lookup(key);
  if (translated === null) return core;
  if (!hasValue) return translated;
  return translated.replace(/\{(\d+)\}/g, (whole, index: string) => {
    const value = values[Number(index)];
    return value === undefined ? whole : String(value);
  });
}

function translateText(raw: string, values: unknown[]): string {
  if (!raw) return raw;
  const core = raw.trim();
  if (!core) return raw;
  const leading = raw.slice(0, raw.indexOf(core));
  const trailing = raw.slice(raw.indexOf(core) + core.length);
  return leading + translateCore(core, values) + trailing;
}

const TRANSLATABLE_ATTR = /\b(aria-label|title|placeholder|alt)="([^"]*)"/g;

function translateAttributes(tag: string, values: unknown[]): string {
  return tag.replace(TRANSLATABLE_ATTR, (whole, name: string, value: string) => {
    const translated = translateCore(value, values);
    return translated === value ? whole : `${name}="${translated}"`;
  });
}

function translateProtectedHtml(html: string, values: unknown[]): string {
  let out = "";
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf("<", index);
    if (open === -1) {
      out += translateText(html.slice(index), values);
      break;
    }
    if (open > index) out += translateText(html.slice(index, open), values);
    const close = html.indexOf(">", open + 1);
    if (close === -1) {
      out += html.slice(open);
      break;
    }
    const tag = html.slice(open, close + 1);
    if (/^<\s*[A-Za-z]/.test(tag)) out += translateAttributes(tag, values);
    else out += tag;
    index = close + 1;
  }
  return out;
}

export function tHTML(strings: TemplateStringsArray, ...values: unknown[]): string {
  if (!hasCatalog()) {
    let plain = "";
    for (let i = 0; i < strings.length; i += 1) {
      plain += strings[i];
      if (i < values.length) plain += String(values[i]);
    }
    return plain;
  }
  let protectedHtml = "";
  for (let i = 0; i < strings.length; i += 1) {
    protectedHtml += strings[i];
    if (i < values.length) protectedHtml += `${SENTINEL_START}${i}${SENTINEL_END}`;
  }
  let translated: string;
  try {
    translated = translateProtectedHtml(protectedHtml, values);
  } catch {
    translated = protectedHtml;
  }
  return translated.replace(/\uE000(\d+)\uE001/g, (whole, index: string) => {
    const value = values[Number(index)];
    return value === undefined ? whole : String(value);
  });
}

const globalScope = globalThis as unknown as Record<string, unknown>;
globalScope.t = t;
globalScope.tn = tn;
globalScope.tHTML = tHTML;

export {};
