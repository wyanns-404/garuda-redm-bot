const fs = require('fs');
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  GatewayOpcodes,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');
const config = require('../../config');
const logger = require('../../lib/logger');
const { errorEmbed, baseEmbed } = require('../../lib/embeds');

/**
 * Penjaga voice: bot KEDUA (token & aplikasi sendiri, bisa dipakai server Discord mana pun) yang duduk
 * di 1 channel voice per server, mute + deafen. Dipanggil dengan /panggilpenunggu dari channel voice user,
 * dikeluarkan dengan /usirpenunggu. Channel terakhir per server disimpan di data/channels.json, jadi setelah restart / terputus / ditendang
 * bot masuk lagi ke sana.
 * Jalan di proses yang sama dengan bot utama supaya hemat RAM (runtime & library dipakai bersama).
 * Tidak memakai @discordjs/voice: cukup kirim Voice State Update ke gateway, tanpa koneksi audio.
 * Command-nya didaftarkan ke aplikasi bot kedua (global), BUKAN lewat deploy.js bot utama.
 */
const REJOIN_DELAY_MS = 5 * 1000;
const DATA_FILE = path.join(__dirname, 'data', 'channels.json');

const commands = [
  new SlashCommandBuilder()
    .setName('panggilpenunggu')
    .setDescription('Panggil penunggu ke channel voice tempat kamu berada')
    .setContexts(InteractionContextType.Guild),
  new SlashCommandBuilder()
    .setName('usirpenunggu')
    .setDescription('Keluarkan penunggu dari channel voice (harus satu channel dengannya, atau punya izin Move Members)')
    .setContexts(InteractionContextType.Guild),
];

/** @returns {Record<string, string>} guildId -> channelId */
function loadChannels() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') logger.warn(`Penjaga voice: ${DATA_FILE} tidak terbaca (${err.message}), mulai kosong.`);
    return {};
  }
}

function saveChannels(channels) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  // Tulis ke file sementara lalu rename, supaya file tidak rusak kalau proses mati di tengah menulis
  fs.writeFileSync(`${DATA_FILE}.tmp`, JSON.stringify(channels, null, 2));
  fs.renameSync(`${DATA_FILE}.tmp`, DATA_FILE);
}

function init() {
  const { token } = config.features.voiceGuard;
  if (!token) return;

  const guard = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
  const channels = loadChannels();
  const rejoinTimers = new Map(); // guildId -> timeout

  const forget = (guildId) => {
    if (!channels[guildId]) return;
    delete channels[guildId];
    saveChannels(channels);
  };

  const sendVoiceState = (guild, channelId) =>
    guild.shard.send({
      op: GatewayOpcodes.VoiceStateUpdate,
      d: { guild_id: guild.id, channel_id: channelId, self_mute: true, self_deaf: true },
    });

  const join = (guildId) => {
    const guild = guard.guilds.cache.get(guildId);
    const channel = guild?.channels.cache.get(channels[guildId]);
    if (!channel?.isVoiceBased()) {
      logger.warn(`Penjaga voice: channel ${channels[guildId]} di server ${guildId} tidak ditemukan, dilewati.`);
      return;
    }
    sendVoiceState(guild, channel.id);
  };

  guard.once('clientReady', () => {
    guard.application.commands
      .set(commands.map((command) => command.toJSON()))
      .catch((err) => logger.error('Penjaga voice: gagal mendaftarkan command:', err));
  });

  // shardReady muncul saat start DAN setiap kali sesi gateway dibuat ulang (di situ bot keluar dari voice)
  guard.on('shardReady', () => {
    logger.info(`Penjaga voice login sebagai ${guard.user.tag}, masuk ke ${Object.keys(channels).length} channel tersimpan.`);
    for (const guildId of Object.keys(channels)) join(guildId);
  });

  // Ditendang / dipindah / terputus -> masuk lagi setelah jeda singkat (jeda mencegah loop cepat)
  guard.on('voiceStateUpdate', (_old, state) => {
    const target = channels[state.guild.id];
    if (state.id !== guard.user.id || !target || state.channelId === target || rejoinTimers.has(state.guild.id)) return;
    logger.info(`Penjaga voice keluar dari channel di ${state.guild.name} (sekarang: ${state.channelId ?? 'tidak di voice'}), masuk lagi.`);
    rejoinTimers.set(
      state.guild.id,
      setTimeout(() => {
        rejoinTimers.delete(state.guild.id);
        join(state.guild.id);
      }, REJOIN_DELAY_MS)
    );
  });

  // Bot dikeluarkan dari server / channel-nya dihapus -> lupakan, supaya tidak dicoba terus
  guard.on('guildDelete', (guild) => forget(guild.id));
  guard.on('channelDelete', (channel) => {
    if (channels[channel.guildId] === channel.id) forget(channel.guildId);
  });

  const summon = (interaction, reply) => {
    const channel = interaction.member?.voice?.channel;
    if (!channel) return reply(errorEmbed('Masuk ke channel voice dulu, lalu jalankan command ini lagi.'));
    if (!channel.joinable) return reply(errorEmbed(`Penunggu tidak punya izin **View Channel** + **Connect** di ${channel}.`));
    if (channel.full && !channel.permissionsFor(guard.user)?.has(PermissionFlagsBits.MoveMembers)) {
      return reply(errorEmbed(`${channel} sudah penuh.`));
    }

    channels[interaction.guildId] = channel.id;
    saveChannels(channels);
    join(interaction.guildId);
    logger.info(`Penjaga voice dipanggil ke ${channel.name} (${interaction.guild.name}) oleh ${interaction.user.tag}.`);
    return reply(baseEmbed().setDescription(`👻 Penunggu masuk ke ${channel} dan akan kembali ke sini kalau terputus.`));
  };

  const dismiss = (interaction, reply) => {
    const target = channels[interaction.guildId];
    if (!target) return reply(errorEmbed('Penunggu sedang tidak dipanggil di server ini.'));
    const sameChannel = interaction.member?.voice?.channelId === target;
    if (!sameChannel && !interaction.memberPermissions?.has(PermissionFlagsBits.MoveMembers)) {
      return reply(errorEmbed(`Masuk ke <#${target}> bersama penunggu dulu, atau minta orang dengan izin **Move Members**.`));
    }

    // Hapus dulu dari daftar & batalkan jadwal masuk lagi, supaya keluarnya tidak dianggap "ditendang"
    clearTimeout(rejoinTimers.get(interaction.guildId));
    rejoinTimers.delete(interaction.guildId);
    forget(interaction.guildId);
    sendVoiceState(interaction.guild, null);
    logger.info(`Penjaga voice diusir dari ${interaction.guild.name} oleh ${interaction.user.tag}.`);
    return reply(baseEmbed().setDescription(`👋 Penunggu keluar dari <#${target}>. Panggil lagi dengan /panggilpenunggu.`));
  };

  const handlers = { panggilpenunggu: summon, usirpenunggu: dismiss };
  guard.on('interactionCreate', async (interaction) => {
    const handler = interaction.isChatInputCommand() && handlers[interaction.commandName];
    if (!handler) return;
    await handler(interaction, (embed) => interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral }).catch(() => {}));
  });

  // Tanpa listener ini, error koneksi bot kedua bisa ikut mematikan bot utama
  guard.on('error', (err) => logger.error('Penjaga voice error:', err));
  guard.login(token).catch((err) => logger.error('Penjaga voice gagal login:', err));
}

module.exports = { init };
