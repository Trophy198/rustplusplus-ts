import { type ChatInputCommandInteraction, EmbedBuilder, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { guildInstanceManager as gim, localeManager as lm } from '../../index';
import { lookupRecycle, recyclerTypes } from '../handlers/recycle';
import type { DiscordManager } from '../managers/discordManager';
import type { Languages } from '../managers/LocaleManager';

export default {
    name: 'recycle',
    getData(lang: Languages) {
        const label = (key: string) => lm.getIntl(lang, key);
        return new SlashCommandBuilder().setName('recycle').setDescription(label('commandsRecycleDesc'))
            .addStringOption(o => o.setName('name').setDescription(label('theNameOfTheItem')))
            .addStringOption(o => o.setName('id').setDescription(label('theIdOfTheItem')))
            .addIntegerOption(o => o.setName('quantity').setMinValue(1)
                .setDescription(label('commandsRecycleQuantityDesc')))
            .addStringOption(o => o.setName('recycler-type').setDescription(label('commandsRecycleRecyclerTypeDesc'))
                .addChoices(...recyclerTypes.map(value => ({ name: label(value), value }))));
    },
    async execute(dm: DiscordManager, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guild = interaction.guildId ? gim.getGuildInstance(interaction.guildId) : null;
        if (!guild || !dm.validPermissions(interaction)) {
            await interaction.editReply(lm.getIntl(guild?.generalSettings.language ?? null,
                'errorDescMissingPermission'));
            return false;
        }
        const lang = guild.generalSettings.language;
        const name = interaction.options.getString('name')?.trim();
        const query = name || interaction.options.getString('id') || '';
        const result = lookupRecycle(lang, query, interaction.options.getInteger('quantity') ?? 1,
            interaction.options.getString('recycler-type') ?? 'recycler', !name);
        if (typeof result === 'string') {
            await interaction.editReply(result);
        } else {
            const embed = new EmbedBuilder().setTitle(result.title).addFields(
                { name: lm.getIntl(lang, 'recycleYieldEach'), value: result.direct.join('\n') },
                { name: lm.getIntl(lang, 'recycleExpected'), value: result.expected.join('\n') }
            );
            await interaction.editReply({ embeds: [embed] });
        }
        return true;
    }
};
