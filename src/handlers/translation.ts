import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { languageCode, translateText } from '../api/translation';
import type { Languages } from '../managers/LocaleManager';
import type { RustPlusInstance } from '../managers/rustPlusManager';

async function translationReply(command: 'tr' | 'trf', args: string[], lang: Languages, prefix: string) {
    const lookup = lm.getIntl(lang, 'commandSyntaxLanguage');
    if (command === 'tr' && ['language', lookup].includes(args[0]?.toLowerCase())) {
        const language = args.slice(1).join(' ');
        if (!language) return `${prefix}tr ${lookup} <English name>`;
        const code = languageCode(language);
        return code ? lm.getIntl(lang, 'languageCode', { code }) :
            lm.getIntl(lang, 'couldNotFindLanguage', { language });
    }

    const explicit = command === 'trf';
    const source = explicit ? args[0] : 'en';
    const target = args[explicit ? 1 : 0];
    const text = args.slice(explicit ? 2 : 1).join(' ');
    if (!text) return explicit ? `${prefix}trf <from> <to> <text>` : `${prefix}tr <to> <text>`;
    const from = languageCode(source);
    const to = languageCode(target);
    if (!from || !to) return lm.getIntl(lang, 'languageLangNotSupported', { language: !from ? source : target });
    try {
        return await translateText(from, to, text);
    } catch {
        return lm.getIntl(lang, 'translationUnavailable');
    }
}

export function translationCommand(command: 'tr' | 'trf') {
    return async (instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) => {
        const guild = gim.getGuildInstance(instance.guildId);
        if (!guild) return false;
        const { language, inGameChatCommandPrefix } = guild.generalSettings;
        const session = instance.sessionId;
        const result = await translationReply(command, args, language, inGameChatCommandPrefix);
        if (instance.sessionId === session) instance.sendPrefixCommandResponse(result, 'steamId' in message);
        return true;
    };
}
