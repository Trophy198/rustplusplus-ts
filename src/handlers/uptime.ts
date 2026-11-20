import { localeManager as lm } from '../../index';
import type { Languages } from '../managers/LocaleManager';
import { secondsToFullScale } from '../utils/timer';

export function formatUptime(lang: Languages, label: 'bot' | 'uptimeConnection', sinceMs: number | null) {
    const duration = sinceMs === null ? lm.getIntl(lang, 'offline') :
        secondsToFullScale((performance.now() - sinceMs) / 1000);
    return lm.getIntl(lang, label) + ' ' + duration;
}
