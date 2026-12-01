import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupRecycle, parseRecycleArgs } from '../handlers/recycle';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'recycle';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const lang = guild.generalSettings.language;
    const { query, quantity, type } = parseRecycleArgs(args);
    const result = lookupRecycle(lang, query, quantity, type);
    const text = typeof result === 'string' ? result :
        `${result.title} · ${lm.getIntl(lang, 'recycleExpected')}: ${result.expected.join(', ')}`;
    instance.sendPrefixCommandResponse(text, 'steamId' in message);
    return true;
}
