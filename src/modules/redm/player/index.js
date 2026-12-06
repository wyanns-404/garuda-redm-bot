const crypto = require('crypto');
const { MessageFlags, SlashCommandBuilder } = require('discord.js');
const config = require('../../../config');
const logger = require('../../../lib/logger');
const api = require('../../../lib/garuda-api');
const { baseEmbed, errorEmbed } = require('../../../lib/embeds');
const { loadWithRetry } = require('../shared');

/**
 * FITUR: Kelola player lewat Garuda API: /player, /inventory, /revive, /uang, /item.
 *
 * - Mengubah data (uang, item, revive) hanya untuk player ONLINE, lewat fungsi RSG Core di server.
 *   Player offline hanya bisa dilihat (/player, /inventory).
 * - Izin ditentukan API dari role Discord: viewer (lihat), staff (revive), owner (uang & item).
 * - Jenis uang & nama item muncul sebagai saran saat mengetik (autocomplete), diambil dari RSG di server.
 */

let enabled = false;
let catalog = { moneyTypes: [], items: [] };

const MONEY_ACTIONS = { tambah: 'add', kurangi: 'remove', set: 'set' };
const ITEM_ACTIONS = { beri: 'give', ambil: 'remove' };

const citizenOption = (option) =>
  option.setName('citizenid').setDescription('Citizen ID player').setRequired(true).setMaxLength(50);
const money = (value) => `$${Number(value ?? 0).toLocaleString('id-ID')}`;
const matches = (choices, typed) =>
  choices.filter((choice) => choice.name.toLowerCase().includes(typed.toLowerCase())).slice(0, 25);

/**
 * Jalankan aksi ke API dengan balasan yang hanya terlihat oleh staff; error API jadi pesan yang jelas.
 * @param {(citizenid: string, actor: object) => Promise<import('discord.js').EmbedBuilder>} action
 */
async function withApi(interaction, action) {
  const reply = (message) => interaction.reply({ embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral });
  if (!enabled) return reply('Fitur kelola player sedang nonaktif.');

  const citizenid = interaction.options.getString('citizenid').trim();
  if (!/^[A-Za-z0-9]{1,50}$/.test(citizenid)) return reply('Citizen ID hanya boleh huruf dan angka.');

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    await interaction.editReply({ embeds: [await action(citizenid, api.actorFrom(interaction))] });
  } catch (err) {
    if (!(err instanceof api.GarudaApiError)) throw err; // bug, bukan error API -> ditangani handler umum
    await interaction.editReply({ embeds: [errorEmbed(api.describeError(err))] });
  }
}

/** @type {import('../../../lib/modules').SlashCommand} */
const playerCommand = {
  data: new SlashCommandBuilder()
    .setName('player')
    .setDescription('Lihat data karakter player: job, uang, status online')
    .addStringOption(citizenOption),
  execute: (interaction) =>
    withApi(interaction, async (citizenid, actor) => {
      const p = await api.request('GET', `/players/${citizenid}`, { actor });
      return baseEmbed()
        .setTitle(`👤 ${p.name} (${p.citizenid})`)
        .addFields(
          { name: 'Status', value: p.online ? '🟢 Online' : '⚫ Offline', inline: true },
          { name: 'Job', value: `${p.job.label} - ${p.job.grade}${p.job.onduty ? ' (on duty)' : ''}`, inline: true },
          { name: 'Uang', value: Object.entries(p.money).map(([type, value]) => `${type}: ${money(value)}`).join('\n') || '-' }
        );
    }),
};

/** @type {import('../../../lib/modules').SlashCommand} */
const inventoryCommand = {
  data: new SlashCommandBuilder()
    .setName('inventory')
    .setDescription('Lihat isi inventory player')
    .addStringOption(citizenOption),
  execute: (interaction) =>
    withApi(interaction, async (citizenid, actor) => {
      const inv = await api.request('GET', `/players/${citizenid}/inventory`, { actor });
      const text = inv.items.map((item) => `\`${item.slot}\` ${item.label} x${item.amount}`).join('\n');
      return baseEmbed()
        .setTitle(`🎒 Inventory ${citizenid}`)
        .setDescription(text.length > 4000 ? `${text.slice(0, 4000)}\n…` : text || 'Kosong')
        .setFooter({ text: `${inv.items.length} item • ${inv.online ? 'online' : 'offline (data terakhir tersimpan)'}` });
    }),
};

/** @type {import('../../../lib/modules').SlashCommand} */
const reviveCommand = {
  data: new SlashCommandBuilder()
    .setName('revive')
    .setDescription('Revive player yang sedang online (jalur revive admin rsg-medic)')
    .addStringOption(citizenOption),
  execute: (interaction) =>
    withApi(interaction, async (citizenid, actor) => {
      await api.request('POST', `/players/${citizenid}/revive`, { actor, requestId: crypto.randomUUID() });
      return baseEmbed().setColor(0x2ecc71).setTitle('✅ Player direvive').setDescription(`Citizen ID \`${citizenid}\``);
    }),
};

/** @type {import('../../../lib/modules').SlashCommand} */
const moneyCommand = {
  data: new SlashCommandBuilder()
    .setName('uang')
    .setDescription('Tambah / kurangi / set uang player yang sedang online')
    .addStringOption((option) =>
      option
        .setName('aksi')
        .setDescription('Aksi')
        .setRequired(true)
        .addChoices(...Object.keys(MONEY_ACTIONS).map((name) => ({ name, value: name })))
    )
    .addStringOption(citizenOption)
    .addStringOption((option) => option.setName('jenis').setDescription('Jenis uang').setRequired(true).setAutocomplete(true))
    .addNumberOption((option) => option.setName('jumlah').setDescription('Jumlah').setRequired(true).setMinValue(0))
    .addStringOption((option) => option.setName('alasan').setDescription('Alasan (masuk log RSG)').setMaxLength(100)),
  execute: (interaction) =>
    withApi(interaction, async (citizenid, actor) => {
      const body = {
        action: MONEY_ACTIONS[interaction.options.getString('aksi')],
        type: interaction.options.getString('jenis'),
        amount: interaction.options.getNumber('jumlah'),
        reason: interaction.options.getString('alasan') ?? undefined,
      };
      const { before, after } = await api.request('POST', `/players/${citizenid}/money`, {
        actor,
        body,
        requestId: crypto.randomUUID(),
      });
      return baseEmbed()
        .setColor(0x2ecc71)
        .setTitle('✅ Uang player diubah')
        .addFields(
          { name: 'Player', value: `\`${citizenid}\``, inline: true },
          { name: 'Jenis', value: after.type, inline: true },
          { name: 'Saldo', value: `${money(before.balance)} → ${money(after.balance)}`, inline: true }
        );
    }),
  autocomplete: (interaction) =>
    interaction.respond(matches(catalog.moneyTypes.map((type) => ({ name: type, value: type })), interaction.options.getFocused())),
};

/** @type {import('../../../lib/modules').SlashCommand} */
const itemCommand = {
  data: new SlashCommandBuilder()
    .setName('item')
    .setDescription('Beri / ambil item player yang sedang online')
    .addStringOption((option) =>
      option
        .setName('aksi')
        .setDescription('Aksi')
        .setRequired(true)
        .addChoices(...Object.keys(ITEM_ACTIONS).map((name) => ({ name, value: name })))
    )
    .addStringOption(citizenOption)
    .addStringOption((option) => option.setName('item').setDescription('Nama item').setRequired(true).setAutocomplete(true))
    .addIntegerOption((option) =>
      option.setName('jumlah').setDescription('Jumlah').setRequired(true).setMinValue(1).setMaxValue(1000)
    ),
  execute: (interaction) =>
    withApi(interaction, async (citizenid, actor) => {
      const action = ITEM_ACTIONS[interaction.options.getString('aksi')];
      const amount = interaction.options.getInteger('jumlah');
      const { before, after } = await api.request('POST', `/players/${citizenid}/items`, {
        actor,
        body: { action, item: interaction.options.getString('item'), amount },
        requestId: crypto.randomUUID(),
      });
      const label = catalog.items.find((item) => item.name === after.item)?.label ?? after.item;
      const moved = Math.abs(after.count - before.count);
      return baseEmbed()
        .setColor(0x2ecc71)
        .setTitle(action === 'give' ? '✅ Item diberikan' : '✅ Item diambil')
        .setDescription(moved < amount ? `⚠️ Hanya ${moved} dari ${amount} yang berhasil diproses.` : null)
        .addFields(
          { name: 'Player', value: `\`${citizenid}\``, inline: true },
          { name: 'Item', value: `${label} (\`${after.item}\`)`, inline: true },
          { name: 'Jumlah di inventory', value: `${before.count} → ${after.count}`, inline: true }
        );
    }),
  autocomplete: (interaction) =>
    interaction.respond(
      matches(
        catalog.items.map((item) => ({ name: `${item.label} (${item.name})`.slice(0, 100), value: item.name })),
        interaction.options.getFocused()
      )
    ),
};

function init(client) {
  if (!config.garudaApi.enabled || !api.isConfigured()) {
    logger.info('Fitur kelola player: Garuda API mati / belum di-set, fitur ini nonaktif.');
    return;
  }

  enabled = true;
  client.once('clientReady', () =>
    loadWithRetry('katalog player (jenis uang & item)', async () => {
      catalog = await api.request('GET', '/catalog/player');
      logger.info(`Katalog player dimuat dari API: ${catalog.moneyTypes.length} jenis uang, ${catalog.items.length} item.`);
    })
  );
}

/** @type {import('../../../lib/modules').BotModule} */
const modul = { commands: [playerCommand, inventoryCommand, reviveCommand, moneyCommand, itemCommand], init };
module.exports = modul;
