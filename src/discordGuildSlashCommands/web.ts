/*
    Copyright (C) 2026 Alexander Emanuelsson (alexemanuelol)

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.

    https://github.com/alexemanuelol/rustplusplus

*/

import * as discordjs from 'discord.js';

import { config, localeManager as lm, log, webAuth } from '../../index';
import * as discordMessages from '../discordUtils/discordMessages';
import { DiscordManager } from '../managers/discordManager';
import { Languages } from '../managers/LocaleManager';
import * as types from '../utils/types';
import { MAX_FAILED_ATTEMPTS, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../web/webAuth';

function loginUrl(guildId: types.GuildId): string {
    const base = (config.web.publicUrl || `http://localhost:${config.web.port}`).replace(/\/+$/, '');
    return `${base}/login?g=${guildId}`;
}

export default {
    name: 'web',

    getData(language: Languages) {
        return new discordjs.SlashCommandBuilder()
            .setName('web')
            .setDescription(lm.getIntl(language, 'slashCommandDescWeb'))
            .addSubcommand(subcommand => subcommand
                .setName('password')
                .setDescription(lm.getIntl(language, 'slashCommandDescWebPassword'))
                .addStringOption(option => option
                    .setName('password')
                    .setDescription(lm.getIntl(language, 'slashCommandDescWebPasswordPassword'))
                    .setMinLength(MIN_PASSWORD_LENGTH)
                    .setMaxLength(MAX_PASSWORD_LENGTH)
                    .setRequired(true)))
            .addSubcommand(subcommand => subcommand
                .setName('link')
                .setDescription(lm.getIntl(language, 'slashCommandDescWebLink')))
            .addSubcommand(subcommand => subcommand
                .setName('disable')
                .setDescription(lm.getIntl(language, 'slashCommandDescWebDisable')));
    },

    async execute(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
        const guildId = interaction.guildId as types.GuildId;
        const subcommand = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: discordjs.MessageFlags.Ephemeral });

        const fail = async (title: string, description: string) => {
            await discordMessages.sendDefaultMessage(dm, interaction, title, description);
            log.warn(`[SlashCommand: web: ${subcommand}] Interaction ID: ${interaction.id} - ` +
                lm.getIntl(config.general.language, description), { guildId });
            return false;
        };
        const succeed = async (title: string, description: string) => {
            const parameters = { link: loginUrl(guildId), attempts: `${MAX_FAILED_ATTEMPTS}` };
            await discordMessages.sendDefaultMessage(dm, interaction, title, description, parameters);
            log.info(`[SlashCommand: web: ${subcommand}] Interaction ID: ${interaction.id} - done.`, { guildId });
            return true;
        };

        /* Everyone who may use the bot can get the link. Changing access is for administrators. */
        if (!dm.validPermissions(interaction, subcommand !== 'link')) {
            return fail('errorTitleMissingPermission', 'errorDescMissingPermission');
        }
        if (!webAuth) return fail('errorTitleWebDisabled', 'errorDescWebDisabled');

        switch (subcommand) {
            case 'link': {
                if (!webAuth.passwordRecord(guildId)) return fail('errorTitleWebNoCode', 'errorDescWebNoCode');
                return succeed('slashCommandSuccessTitleWebLink', 'slashCommandSuccessDescWebLink');
            }
            case 'password': {
                const password = interaction.options.getString('password', true);
                if (!webAuth.setPassword(guildId, password, interaction.user.id)) {
                    return fail('errorTitleUnknownError', 'errorDescWebNotSaved');
                }
                return succeed('slashCommandSuccessTitleWebPassword', 'slashCommandSuccessDescWebPassword');
            }
            case 'disable': {
                if (!webAuth.clearPassword(guildId)) return fail('errorTitleUnknownError', 'errorDescWebNotSaved');
                return succeed('slashCommandSuccessTitleWebDisable', 'slashCommandSuccessDescWebDisable');
            }
            default: {
                return fail('errorTitleUnknownError', 'errorDescUnknownError');
            }
        }
    }
};
