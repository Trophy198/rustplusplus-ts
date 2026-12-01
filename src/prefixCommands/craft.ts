import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim } from '../../index';
import { lookupCraft, parseCraftArgs } from '../handlers/craft';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'craft';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const { query, quantity } = parseCraftArgs(args);
    const result = lookupCraft(guild.generalSettings.language, query, quantity);
    const text = typeof result === 'string' ? result :
        `${result.title} (${result.time}): ${result.ingredients.join(', ')}`;
    instance.sendPrefixCommandResponse(text, 'steamId' in message);
    return true;
}
