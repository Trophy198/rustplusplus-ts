import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim } from '../../index';
import { lookupDespawn } from '../handlers/despawn';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'despawn';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const response = lookupDespawn(guild.generalSettings.language, args.join(' '));
    instance.sendPrefixCommandResponse(response, 'steamId' in message);
    return true;
}
