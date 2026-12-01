import translate from 'translate';
import { languageCodes } from '../utils/languages';

const isoCodes = new Set(Object.values(languageCodes));

export function languageCode(input: string): string | undefined {
    const name = input.toLowerCase();
    if (Object.hasOwn(languageCodes, name)) return languageCodes[name];
    if (isoCodes.has(name)) return name;
    if (/^[a-z]{3}$/.test(name)) {
        const iso = new Intl.Locale(name).language;
        if (isoCodes.has(iso)) return iso;
    }
    return undefined;
}

export async function translateText(from: string, to: string, text: string): Promise<string> {
    if (from === to) return text;
    // Use the package's Google adapter directly so chat text is never retained in its default cache.
    const engine = translate.engines!.google;
    const [url, init] = engine.fetch({ key: '', from, to, text });
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`Translation HTTP ${response.status}`);
    const result = await engine.parse(response);
    if (!result.trim()) throw new Error('Empty translation');
    return result;
}
