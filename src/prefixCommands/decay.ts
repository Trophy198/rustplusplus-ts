import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { guildInstanceManager as gim } from '../../index';
import { decayTargets, lookupDecay } from '../handlers/decay';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'decay';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const { query, value: hp } = decayTargets.parseArgs(args);
    const response = lookupDecay(guild.generalSettings.language, query, hp);
    instance.sendPrefixCommandResponse(response, 'steamId' in message);
    return true;
}
