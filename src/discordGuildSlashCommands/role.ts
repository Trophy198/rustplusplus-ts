/*
	Copyright (C) 2025 Alexander Emanuelsson (alexemanuelol)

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

import { config, guildInstanceManager as gim, localeManager as lm, log } from '../../index';
import * as discordMessages from '../discordUtils/discordMessages';
import { DiscordManager } from '../managers/discordManager';
import { ROLE_CHANNELS, RoleChannel } from '../managers/guildInstanceManager';
import { Languages } from '../managers/LocaleManager';
import * as types from '../utils/types';

type RoleList = 'roleIds' | 'adminIds';

export default {
    name: 'role',

    getData(language: Languages) {
        const text = (key: string) => lm.getIntl(language, key);
        const type = (description: string) => (option: discordjs.SlashCommandStringOption) => option
            .setName('type').setDescription(text(description)).setRequired(true)
            .addChoices({ name: text('roles'), value: 'roleIds' }, { name: text('admins'), value: 'adminIds' });
        const role = (description: string) => (option: discordjs.SlashCommandRoleOption) => option
            .setName('role').setDescription(text(description)).setRequired(true);
        const channel = (option: discordjs.SlashCommandStringOption) => option
            .setName('channel').setDescription(text('slashCommandDescRoleChannelName')).setRequired(true)
            .addChoices(ROLE_CHANNELS.map(name => ({ name: text(`guildChannelDisplayName-${name}`), value: name })));

        return new discordjs.SlashCommandBuilder().setName('role').setDescription(text('slashCommandDescRole'))
            .addSubcommand(subcommand => subcommand.setName('add').setDescription(text('slashCommandDescRoleAdd'))
                .addStringOption(type('slashCommandDescRoleAddType'))
                .addRoleOption(role('slashCommandDescRoleAddRole')))
            .addSubcommand(subcommand => subcommand.setName('remove').setDescription(text('slashCommandDescRoleRemove'))
                .addStringOption(type('slashCommandDescRoleRemoveType'))
                .addRoleOption(role('slashCommandDescRoleRemoveRole')))
            .addSubcommand(subcommand => subcommand.setName('clear').setDescription(text('slashCommandDescRoleClear'))
                .addStringOption(type('slashCommandDescRoleClearType')))
            .addSubcommand(subcommand => subcommand.setName('list').setDescription(text('slashCommandDescRoleList')))
            .addSubcommandGroup(group => group
                .setName('channel').setDescription(text('slashCommandDescRoleChannel'))
                .addSubcommand(subcommand => subcommand
                    .setName('add').setDescription(text('slashCommandDescRoleChannelAdd'))
                    .addStringOption(channel).addRoleOption(role('slashCommandDescRoleAddRole')))
                .addSubcommand(subcommand => subcommand
                    .setName('remove').setDescription(text('slashCommandDescRoleChannelRemove'))
                    .addStringOption(channel).addRoleOption(role('slashCommandDescRoleRemoveRole')))
                .addSubcommand(subcommand => subcommand
                    .setName('clear').setDescription(text('slashCommandDescRoleChannelClear'))
                    .addStringOption(channel)));
    },

    async execute(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
        await interaction.deferReply({ flags: discordjs.MessageFlags.Ephemeral });

        const guildId = interaction.guildId as types.GuildId;
        const subcommand = interaction.options.getSubcommand();
        const logged = `[SlashCommand: role: ${subcommand}] Interaction ID: ${interaction.id} -`;
        const fail = async (key: string, descriptionKey = key, parameters: { [key: string]: string } = {}) => {
            await discordMessages.sendDefaultMessage(dm, interaction, `errorTitle${key}`,
                `errorDesc${descriptionKey}`, parameters);
            log.warn(`${logged} ` + lm.getIntl(config.general.language, `errorDesc${descriptionKey}`, parameters),
                { guildId });
            return false;
        };

        const gInstance = gim.getGuildInstance(guildId);
        if (!interaction.guild || !gInstance) return fail('UnknownError');
        if (!dm.validPermissions(interaction, true)) return fail('MissingPermission');

        if (subcommand === 'list') {
            await discordMessages.sendRoleListMessage(dm, interaction);
            log.info(`${logged} Successfully listing all configured roles.`, { guildId });
            return true;
        }

        const channel = interaction.options.getSubcommandGroup(false) === 'channel' ?
            interaction.options.getString('channel', true) as RoleChannel : null;
        const type = channel ? null : interaction.options.getString('type', true) as RoleList;
        let roleIds = (channel ? gInstance.channelRoleIds?.[channel] : gInstance[type as RoleList]) ?? [];
        const parameters: { [key: string]: string } = {};

        if (subcommand === 'clear') {
            roleIds = [];
        }
        else {
            const role = interaction.options.getRole('role', true);
            parameters.role = `<@&${role.id}>` + (channel ?
                ` (#${lm.getIntl(gInstance.generalSettings.language, `guildChannelDisplayName-${channel}`)})` : '');

            if (subcommand === 'add') {
                /* The @everyone role has the id of the guild. As administrator it would open the bot to everyone. */
                if (role.id === guildId) return fail('RoleDoesNotExist', 'RoleEveryone');
                if (roleIds.includes(role.id)) {
                    return fail('RoleAlreadyConfigured', 'RoleAlreadyConfigured', parameters);
                }
                roleIds = [...roleIds, role.id];
            }
            else {
                if (!roleIds.includes(role.id)) return fail('RoleNotConfigured', 'RoleNotConfigured', parameters);
                roleIds = roleIds.filter(roleId => roleId !== role.id);
            }
        }

        if (channel) {
            gInstance.channelRoleIds ??= {};
            if (roleIds.length > 0) gInstance.channelRoleIds[channel] = roleIds;
            else delete gInstance.channelRoleIds[channel];
        }
        else {
            gInstance[type as RoleList] = roleIds;
        }
        gim.updateGuildInstance(guildId);

        /* Apply the new permissions to the channels that already exist. */
        await dm.setupGuild(interaction.guild, true);

        const result = `Role${subcommand[0].toUpperCase()}${subcommand.slice(1)}`;
        await discordMessages.sendDefaultMessage(dm, interaction, `slashCommandSuccessTitle${result}`,
            `slashCommandSuccessDesc${result}`, parameters);
        log.info(`${logged} ` +
            lm.getIntl(config.general.language, `slashCommandSuccessDesc${result}`, parameters), { guildId });
        return true;
    }
};
