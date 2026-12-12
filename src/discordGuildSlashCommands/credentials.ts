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

import { getNewsCandidates, selectNewsReceiver } from '../handlers/newsReceiver';
import { normalizeRelayToken } from '../utils/rustRelay';
import * as discordjs from 'discord.js';

import { log, config, localeManager as lm, credentialsManager as cm, fcmListenerManager as flm,
	guildInstanceManager as gim } from '../../index';
import * as discordMessages from '../discordUtils/discordMessages';
import { DiscordManager } from '../managers/discordManager';
import { getCredentialGuildIds } from '../utils/credentialGuilds';
import { removePairings } from '../handlers/pairings';
import * as types from '../utils/types';
import * as constants from '../utils/constants';
import { Credentials, VERSION } from '../managers/credentialsManager';
import { Languages } from '../managers/LocaleManager';

export default {
	name: 'credentials',

	getData(language: Languages) {
		return new discordjs.SlashCommandBuilder()
			.setName('credentials')
			.setDescription(lm.getIntl(language, 'slashCommandDescCredentials'))
			.addSubcommand(subcommand => subcommand
				.setName('add')
				.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsAdd'))
				.addStringOption(option => option
					.setName('gcm_android_id')
					.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsAddGcmAndroidId'))
					.setRequired(true))
				.addStringOption(option => option
					.setName('gcm_security_token')
					.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsAddGcmSecurityToken'))
					.setRequired(true))
				.addStringOption(option => option
					.setName('steam_id')
					.setDescription(lm.getIntl(language, 'steamId'))
					.setRequired(true))
				.addNumberOption(option => option
					.setName('issued_date') // TODO! Change to issue_date
					.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsAddIssueDate'))
					.setRequired(true))
				.addNumberOption(option => option
					.setName('expire_date')
					.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsAddExpireDate'))
					.setRequired(true))
				.addStringOption(option => option
					.setName('rustplus_auth_token')
					.setDescription('Rust+ login token for the Facepunch relay')))
			.addSubcommand(subcommand => subcommand
				.setName('remove')
				.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsRemove'))
				.addStringOption(option => option
					.setName('steam_id')
					.setDescription(lm.getIntl(language, 'steamId'))
					.setRequired(true)
					.setAutocomplete(true)))
			.addSubcommand(subcommand => subcommand
				.setName('info')
				.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsInfo')))
			.addSubcommand(subcommand => subcommand
				.setName('news')
				.setDescription(lm.getIntl(language, 'credentialsNewsCommand'))
				.addStringOption(option => option.setName('steam_id')
					.setDescription(lm.getIntl(language, 'credentialsNewsOption'))
					.setAutocomplete(true)))
			.addSubcommand(subcommand => subcommand
				.setName('list')
				.setDescription(lm.getIntl(language, 'slashCommandDescCredentialsList')));
	},

	async execute(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
		const fn = '[SlashCommand: credentials]';
		const logParam = {
			guildId: interaction.guildId
		};

		const id = `Interaction ID: ${interaction.id} -`
		await interaction.deferReply({ flags: discordjs.MessageFlags.Ephemeral });

		if (!interaction.guild) {
			await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleUnknownError',
				'errorDescUnknownError');
			log.warn(`${fn} ${id} Unknown Error: interaction.guild is not valid.`, logParam);
			return false;
		}

		switch (interaction.options.getSubcommand()) {
			case 'add': {
				return await executeAdd(dm, interaction);
			} break;

			case 'remove': {
				return await executeRemove(dm, interaction);
			} break;

			case 'info': {
				return await executeInfo(dm, interaction);
			} break;

			case 'news':
				return executeNews(dm, interaction);

			case 'list': {
				return await executeList(dm, interaction);
			} break;

			default: {
				const parameters = {
					subcommand: interaction.options.getSubcommand()
				}
				await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleInvalidSubcommand',
					'errorDescInvalidSubcommand', parameters);
				log.info(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescInvalidSubcommand')}`,
					logParam);
				return false;
			} break;
		}
	}
};

async function executeAdd(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
	const fn = '[SlashCommand: credentials: add]';
	const guildId = interaction.guildId as types.GuildId;
	const logParam = {
		guildId: guildId
	};

	const id = `Interaction ID: ${interaction.id} -`
	const discordUserId = interaction.user.id;

	const gcmAndroidId = interaction.options.getString('gcm_android_id', true);
	const gcmSecurityToken = interaction.options.getString('gcm_security_token', true);
	const steamId = interaction.options.getString('steam_id', true);
	const issueDate = interaction.options.getNumber('issued_date', true);
	const expireDate = interaction.options.getNumber('expire_date', true);

	if (!dm.validPermissions(interaction)) {
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
			'errorDescMissingPermission');
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`, logParam);
		return false;
	}

	const oldCredentials = cm.getCredentials(steamId);
	const rawToken = interaction.options.getString('rustplus_auth_token');
	const token = rawToken === null ? oldCredentials?.rustplusAuthToken : normalizeRelayToken(rawToken, steamId);
	if (token === null) {
		await interaction.editReply('Invalid Rust+ relay token or Steam ID mismatch.');
		return false;
	}
	const newCredentials: Credentials = {
		...(token && { rustplusAuthToken: token }),
		version: VERSION,
		steamId: steamId,
		gcm: {
			androidId: gcmAndroidId,
			securityToken: gcmSecurityToken
		},
		discordUserId: discordUserId,
		guildIds: [...new Set([...(oldCredentials?.guildIds ?? []), guildId])],
		issueDate: issueDate,
		expireDate: expireDate,
		expirationNotified: false
	}

	if (oldCredentials) {
		if (oldCredentials.discordUserId !== newCredentials.discordUserId) {
			await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
				'errorDescMissingPermission');
			log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`,
				logParam);
			return false;
		}
	}

	if (!cm.addCredentials(steamId, newCredentials)) {
		await interaction.editReply('Could not save credentials.');
		return false;
	}
	cm.scheduleExpireTimeout(steamId, dm);
	flm.startListener(steamId);

	const guildNames: string[] = [];
	for (const guildId of await getCredentialGuildIds(dm, newCredentials)) {
		const guild = await dm.getGuild(guildId);
		if (guild) guildNames.push(`[${guild.name}](https://discord.com/channels/${guild.id})`);
	}

	const parameters = {
		steamId: steamId,
		issueDate: discordjs.time(issueDate, 'R'),
		expireDate: discordjs.time(expireDate, 'R'),
		guilds: `${guildNames.join(', ')}`
	};
	await discordMessages.sendDefaultMessage(dm, interaction, 'slashCommandSuccessTitleCredentialsAdd',
		'slashCommandSuccessDescCredentialsAdd', parameters);
	log.info(`${fn} ${id} ${lm.getIntl(config.general.language, 'slashCommandSuccessDescCredentialsAdd',
		parameters)}`, logParam);

	return true;
}

async function executeRemove(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
	const fn = '[SlashCommand: credentials: remove]';
	const guildId = interaction.guildId as types.GuildId;
	const logParam = {
		guildId: guildId
	};

	const id = `Interaction ID: ${interaction.id} -`
	const discordUserId = interaction.user.id;

	const steamId = interaction.options.getString('steam_id', true);

	if (!dm.validPermissions(interaction)) {
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
			'errorDescMissingPermission');
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`,
			logParam);
		return false;
	}

	const credentials = cm.getCredentials(steamId);
	const associatedGuilds = credentials ? await getCredentialGuildIds(dm, credentials) : [];
	if (!credentials || (associatedGuilds.length > 0 && !associatedGuilds.includes(guildId))) {
		const parameters = {
			steamId: `${constants.GET_STEAM_PROFILE_LINK_STEAMID(steamId)}`
		};
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleCredentialsForSteamIdNotFound',
			'errorDescCredentialsForSteamIdNotFound', parameters);
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language,
			'errorDescCredentialsForSteamIdNotFound', parameters)}`, logParam);
		return false
	}

	if (discordUserId !== credentials.discordUserId) {
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
			'errorDescMissingPermission');
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`,
			logParam);
		return false;
	}

	/* Other Discord servers keep the credentials they were added in. */
	const remainingGuilds = associatedGuilds.filter(associatedGuild => associatedGuild !== guildId);
	if (remainingGuilds.length > 0) {
		const previous = credentials.guildIds;
		credentials.guildIds = remainingGuilds;
		if (!cm.updateCredentials(steamId)) {
			credentials.guildIds = previous;
			await interaction.editReply('Could not save credentials.');
			return false;
		}
		await removePairings(dm, guildId, [steamId]);
	}
	else {
		flm.stopListener(steamId);
		cm.deleteCredentials(steamId);
	}

	const parameters = {
		steamId: `${constants.GET_STEAM_PROFILE_LINK_STEAMID(steamId)}`,
		guilds: `[${interaction.guild?.name}](https://discord.com/channels/${guildId})`
	};
	await discordMessages.sendDefaultMessage(dm, interaction, 'slashCommandSuccessTitleCredentialsRemove',
		'slashCommandSuccessDescCredentialsRemove', parameters);
	log.info(`${fn} ${id} ${lm.getIntl(config.general.language,
		'slashCommandSuccessDescCredentialsRemove', parameters)}`, logParam);

	return true;
}

async function executeInfo(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
	const fn = '[SlashCommand: credentials: info]';
	const guildId = (interaction.guild as discordjs.Guild).id;
	const logParam = {
		guildId: guildId
	};

	const id = `Interaction ID: ${interaction.id} -`

	if (!dm.validPermissions(interaction)) {
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
			'errorDescMissingPermission');
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`,
			logParam);
		return false;
	}

	await discordMessages.sendCredentialsInfoMessage(dm, interaction);
	log.info(`${fn} ${id} Successfully displaying credentials information for ` +
		`${interaction.user.username} (${interaction.user.id}).`, logParam);

	return true;
}

async function executeNews(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
	const guildId = interaction.guildId as types.GuildId;
	const guild = gim.getGuildInstance(guildId);
	const language = guild?.generalSettings.language ?? null;
	if (!guild || !dm.validPermissions(interaction, true)) {
		await interaction.editReply(lm.getIntl(language, 'errorDescMissingPermission'));
		return false;
	}
	const requested = interaction.options.getString('steam_id')?.trim();
	const candidates = await getNewsCandidates(dm, guildId);
	if (requested !== undefined) {
		if (requested !== 'auto' && !candidates.includes(requested)) {
			await interaction.editReply(lm.getIntl(language, 'credentialsNewsInvalid'));
			return false;
		}
		const previous = guild.newsReceiver;
		guild.newsReceiver = requested === 'auto' ? null : requested;
		if (guild.newsReceiver !== previous && !gim.updateGuildInstance(guildId)) {
			guild.newsReceiver = previous;
			await interaction.editReply(lm.getIntl(language, 'credentialsNewsSaveFailed'));
			return false;
		}
	}
	const receiver = selectNewsReceiver(guild.newsReceiver, candidates);
	await interaction.editReply(lm.getIntl(language, 'credentialsNewsStatus', {
		preference: guild.newsReceiver ?? lm.getIntl(language, 'credentialsNewsAuto'),
		receiver: receiver ?? lm.getIntl(language, 'credentialsNewsNone')
	}));
	return true;
}

async function executeList(dm: DiscordManager, interaction: discordjs.ChatInputCommandInteraction): Promise<boolean> {
	const fn = '[SlashCommand: credentials: list]';
	const guildId = (interaction.guild as discordjs.Guild).id;
	const logParam = {
		guildId: guildId
	};

	const id = `Interaction ID: ${interaction.id} -`

	if (!dm.validPermissions(interaction, true)) {
		await discordMessages.sendDefaultMessage(dm, interaction, 'errorTitleMissingPermission',
			'errorDescMissingPermission');
		log.warn(`${fn} ${id} ${lm.getIntl(config.general.language, 'errorDescMissingPermission')}`, logParam);
		return false;
	}

	await discordMessages.sendCredentialsListMessage(dm, interaction);
	log.info(`${fn} ${id} Successfully listing all credentials associated with the guild.`, logParam);

	return true;
}