import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupResearch } from '../handlers/research';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'research';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const lang = guild.generalSettings.language;
    const result = lookupResearch(lang, args.join(' '));
    const response = typeof result === 'string' ? result :
        `${result.name} (${lm.getIntl(lang, 'scrap')}) · ${result.lines.join(', ')}`;
    instance.sendPrefixCommandResponse(response, 'steamId' in message);
    return true;
}
