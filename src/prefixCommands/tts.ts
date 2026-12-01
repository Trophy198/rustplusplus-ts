import type { Message } from 'discord.js';
import type { AppTeamMessage } from 'rustplus-ts';
import { discordManager as dm, guildInstanceManager as gim, localeManager as lm } from '../../index';
import type { RustPlusInstance } from '../managers/rustPlusManager';

export const name = 'tts';

export async function execute(instance: RustPlusInstance, args: string[], message: AppTeamMessage | Message) {
    const guild = gim.getGuildInstance(instance.guildId);
    if (!guild) return false;
    const { language, inGameChatCommandPrefix } = guild.generalSettings;
    const inGame = 'steamId' in message;
    if (!args.length) {
        const usage = lm.getIntl(language, 'ttsUsage', { prefix: inGameChatCommandPrefix });
        instance.sendPrefixCommandResponse(usage, inGame);
        return true;
    }

    const user = inGame ? message.name : message.author.username;
    const content = lm.getIntl(language, 'userSaid', { user, text: args.join(' ') });
    if (content.length > 2000) {
        instance.sendPrefixCommandResponse(lm.getIntl(language, 'ttsTooLong'), inGame);
        return true;
    }
    const session = instance.sessionId;
    const sent = await dm.sendUpdateMessage(instance.guildId, {
        content, tts: true, allowedMentions: { parse: [] }
    }, guild.guildChannelIds.teamchat);
    if (!inGame || session === instance.sessionId) {
        instance.sendPrefixCommandResponse(lm.getIntl(language, sent ? 'sentTextToSpeech' : 'ttsSendFailed'), inGame);
    }
    return true;
}
