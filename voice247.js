// ==========================================================================
// 🎧 [TÍNH NĂNG MỚI] /treovoice — Treo voice 24/7 cùng người dùng với nhạc Lofi
// --------------------------------------------------------------------------
// • /treovoice bat [station]  → Nino vào đúng kênh voice bạn đang đứng và phát Lofi 24/7
// • /treovoice tat            → Nino rời kênh voice và dừng treo
//
// Cách hoạt động:
// - Phát radio Lofi miễn phí (stream trực tiếp qua ffmpeg), tự đổi link/kênh dự phòng khi 1 kênh chết.
// - Không bao giờ tự rời khi kênh vắng người. Bị kick/rớt mạng thì tự vào lại (backoff tăng dần).
// - Bị admin kéo sang kênh khác thì tự cập nhật theo kênh mới.
// - Lưu trạng thái vào file riêng voice_247.json (KHÔNG đụng game_data.json) nên
//   khi khởi động lại bot sẽ tự động treo lại như cũ.
// ==========================================================================
const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const {
    joinVoiceChannel, createAudioPlayer, createAudioResource, entersState,
    AudioPlayerStatus, VoiceConnectionStatus, StreamType, NoSubscriberBehavior
} = require('@discordjs/voice');
const prism = require('prism-media');

const STATE_FILE = path.join(__dirname, 'voice_247.json');

// 📻 Danh sách kênh Lofi / chill miễn phí. Mỗi kênh có nhiều link (mirror) để dự phòng.
// Muốn thêm kênh mới chỉ cần thêm 1 object vào mảng này.
const LOFI_STATIONS = [
    {
        key: 'groove', name: 'Groove Salad (SomaFM)',
        urls: ['https://ice1.somafm.com/groovesalad-128-mp3', 'https://ice5.somafm.com/groovesalad-128-mp3']
    },
    {
        key: 'fluid', name: 'Fluid (SomaFM)',
        urls: ['https://ice1.somafm.com/fluid-128-mp3', 'https://ice5.somafm.com/fluid-128-mp3']
    },
    {
        key: 'lofi_laut', name: 'Lofi Radio (laut.fm)',
        urls: ['https://lofi.stream.laut.fm/lofi']
    },
    {
        key: 'lofi_africa', name: 'Lofi Radio (StreamAfrica)',
        urls: ['https://play.streamafrica.net/lofiradio']
    }
];

const sessions = new Map(); // guildId -> session
let clientRef = null;

// ==========================================
// 💾 LƯU / ĐỌC TRẠNG THÁI TREO
// ==========================================
function loadState() {
    try {
        return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {};
    } catch {
        return {};
    }
}

function saveState() {
    const data = {};
    for (const [guildId, s] of sessions) {
        data[guildId] = { channelId: s.channelId, station: LOFI_STATIONS[s.stationIdx].key };
    }
    try {
        fs.writeFileSync(STATE_FILE, JSON.stringify(data, null, 2));
    } catch (err) {
        console.error(`❌ [VOICE] Không lưu được ${STATE_FILE}: ${err.message}`);
    }
}

// ==========================================
// 🎶 PHÁT NHẠC (ffmpeg → PCM → opus)
// ==========================================
function killTranscoder(sess) {
    if (sess.transcoder) {
        try { sess.transcoder.destroy(); } catch { /* bỏ qua */ }
        sess.transcoder = null;
    }
}

function scheduleStream(sess, delay) {
    if (sess.stopped || sess.streamTimer) return;
    sess.streamTimer = setTimeout(() => {
        sess.streamTimer = null;
        startStream(sess);
    }, delay);
}

function startStream(sess) {
    if (sess.stopped) return;
    killTranscoder(sess);

    const station = LOFI_STATIONS[sess.stationIdx];
    const url = station.urls[sess.urlIdx % station.urls.length];

    try {
        const transcoder = new prism.FFmpeg({
            args: [
                '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
                '-i', url,
                '-analyzeduration', '0', '-loglevel', '0',
                '-f', 's16le', '-ar', '48000', '-ac', '2'
            ]
        });
        transcoder.on('error', (err) => console.error(`⚠️ [VOICE] ffmpeg lỗi (${station.name}): ${err.message}`));

        sess.transcoder = transcoder;
        sess.streamStartedAt = Date.now();
        sess.player.play(createAudioResource(transcoder, { inputType: StreamType.Raw }));
        console.log(`🎧 [VOICE] ${sess.guildId}: đang phát ${station.name}`);
    } catch (err) {
        console.error(`❌ [VOICE] Không khởi động được stream ${station.name}: ${err.message}`);
        sess.streamStartedAt = Date.now();
        onStreamEnded(sess);
    }
}

// Stream dừng (hết / lỗi / rớt mạng) → tự phát lại, nếu chết liên tục thì đổi link / đổi kênh khác
function onStreamEnded(sess) {
    if (sess.stopped) return;

    if (sess.manualSwitch) {
        sess.manualSwitch = false;
        return scheduleStream(sess, 200);
    }

    const lived = Date.now() - (sess.streamStartedAt || 0);
    if (lived < 10000) {
        sess.streamFails++;
        sess.urlIdx++;
        if (sess.urlIdx >= LOFI_STATIONS[sess.stationIdx].urls.length) {
            sess.urlIdx = 0;
            sess.stationIdx = (sess.stationIdx + 1) % LOFI_STATIONS.length;
            saveState();
            console.log(`🔁 [VOICE] ${sess.guildId}: kênh lỗi, chuyển sang ${LOFI_STATIONS[sess.stationIdx].name}`);
        }
    } else {
        sess.streamFails = 0;
    }
    const delay = sess.streamFails === 0 ? 2000 : Math.min(30000, 1000 * 2 ** Math.min(sess.streamFails, 5));
    scheduleStream(sess, delay);
}

// ==========================================
// 🔌 KẾT NỐI VOICE (tự vào lại khi bị rớt)
// ==========================================
function createSession(guildId, channelId, stationIdx) {
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    const sess = {
        guildId, channelId, stationIdx, urlIdx: 0,
        player, connection: null, transcoder: null,
        stopped: false, connecting: false, manualSwitch: false,
        streamStartedAt: 0, streamFails: 0, connFails: 0,
        streamTimer: null, rejoinTimer: null
    };
    player.on(AudioPlayerStatus.Idle, () => onStreamEnded(sess));
    player.on('error', (err) => console.error(`⚠️ [VOICE] Player lỗi: ${err.message}`));
    sessions.set(guildId, sess);
    return sess;
}

function scheduleRejoin(sess) {
    if (sess.stopped || sess.rejoinTimer) return;
    sess.connFails++;
    const delay = Math.min(60000, 3000 * 2 ** Math.min(sess.connFails - 1, 5));
    console.log(`🔄 [VOICE] ${sess.guildId}: sẽ thử vào lại voice sau ${Math.round(delay / 1000)}s`);
    sess.rejoinTimer = setTimeout(() => {
        sess.rejoinTimer = null;
        connectSession(sess);
    }, delay);
}

async function connectSession(sess, { initial = false } = {}) {
    if (sess.stopped || sess.connecting) return false;
    sess.connecting = true;
    let connection = null;
    try {
        const guild = await clientRef.guilds.fetch(sess.guildId).catch(() => null);
        const channel = guild ? await guild.channels.fetch(sess.channelId).catch(() => null) : null;
        if (!guild || !channel || channel.type !== ChannelType.GuildVoice) {
            console.error(`❌ [VOICE] ${sess.guildId}: kênh voice ${sess.channelId} không còn tồn tại → dừng treo.`);
            stopSession(sess.guildId);
            return false;
        }

        // Dọn connection cũ (đặt null TRƯỚC khi destroy để listener cũ bỏ qua)
        if (sess.connection) {
            const old = sess.connection;
            sess.connection = null;
            try { old.destroy(); } catch { /* bỏ qua */ }
        }

        connection = joinVoiceChannel({
            channelId: channel.id,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: true,
            selfMute: false
        });
        sess.connection = connection;
        const thisConn = connection;

        thisConn.on(VoiceConnectionStatus.Disconnected, async () => {
            if (sess.stopped || sess.connection !== thisConn) return;
            try {
                // Nếu chỉ bị kéo sang kênh khác thì sẽ tự Signalling/Connecting lại
                await Promise.race([
                    entersState(thisConn, VoiceConnectionStatus.Signalling, 5000),
                    entersState(thisConn, VoiceConnectionStatus.Connecting, 5000)
                ]);
            } catch {
                // Bị kick / mất kết nối thật sự → vào lại
                if (!sess.stopped && sess.connection === thisConn) scheduleRejoin(sess);
            }
        });
        thisConn.on(VoiceConnectionStatus.Destroyed, () => {
            if (!sess.stopped && sess.connection === thisConn) {
                sess.connection = null;
                scheduleRejoin(sess);
            }
        });
        thisConn.on('error', (err) => console.error(`⚠️ [VOICE] Connection lỗi: ${err.message}`));

        await entersState(thisConn, VoiceConnectionStatus.Ready, 30000);
        thisConn.subscribe(sess.player);
        sess.connFails = 0;

        if (sess.player.state.status === AudioPlayerStatus.Idle) startStream(sess);
        return true;
    } catch (err) {
        console.error(`❌ [VOICE] ${sess.guildId}: không vào được voice: ${err.message}`);
        if (connection) {
            if (sess.connection === connection) sess.connection = null;
            try { connection.destroy(); } catch { /* bỏ qua */ }
        }
        if (!initial) scheduleRejoin(sess);
        return false;
    } finally {
        sess.connecting = false;
    }
}

function stopSession(guildId) {
    const sess = sessions.get(guildId);
    if (!sess) return false;
    sess.stopped = true;
    clearTimeout(sess.streamTimer);
    clearTimeout(sess.rejoinTimer);
    killTranscoder(sess);
    try { sess.player.stop(true); } catch { /* bỏ qua */ }
    if (sess.connection) {
        const conn = sess.connection;
        sess.connection = null;
        try { conn.destroy(); } catch { /* bỏ qua */ }
    }
    sessions.delete(guildId);
    saveState();
    return true;
}

// ==========================================
// 🧾 ĐỊNH NGHĨA LỆNH SLASH
// ==========================================
const command = new SlashCommandBuilder()
    .setName('treovoice')
    .setDescription('🎧 Treo Nino trong kênh voice của bạn 24/7 với nhạc Lofi miễn phí')
    .setDMPermission(false)
    .addSubcommand(sub => sub.setName('bat').setDescription('Cho Nino vào kênh voice bạn đang đứng và treo nhạc Lofi 24/7')
        .addStringOption(o => o.setName('station').setDescription('Chọn kênh Lofi (bỏ trống = ngẫu nhiên)')
            .addChoices(
                { name: '🎲 Ngẫu nhiên', value: 'random' },
                ...LOFI_STATIONS.map(s => ({ name: s.name, value: s.key }))
            )))
    .addSubcommand(sub => sub.setName('tat').setDescription('Cho Nino rời kênh voice và dừng treo'));

// ==========================================
// ⚙️ XỬ LÝ LỆNH — trả về true nếu là lệnh /treovoice (đã xử lý xong)
// ==========================================
async function handleVoice247Interaction(interaction, client) {
    if (!interaction.isChatInputCommand() || interaction.commandName !== 'treovoice') return false;
    clientRef = clientRef || client;

    try {
        if (!interaction.inGuild()) {
            await interaction.reply({ content: '❌ Lệnh này chỉ dùng được trong server thôi, đồ ngốc!', ephemeral: true });
            return true;
        }
        const sub = interaction.options.getSubcommand();
        if (sub === 'bat') await runBat(interaction);
        else if (sub === 'tat') await runTat(interaction);
    } catch (err) {
        console.error('Lỗi lệnh /treovoice:', err);
        const msg = '❌ **[TREO VOICE]** Có lỗi xảy ra, thử lại sau nhé!';
        try {
            if (interaction.deferred || interaction.replied) await interaction.editReply({ content: msg });
            else await interaction.reply({ content: msg, ephemeral: true });
        } catch { /* bỏ qua */ }
    }
    return true;
}

async function runBat(interaction) {
    const guild = interaction.guild;
    const voiceChannel = interaction.member?.voice?.channel;

    if (!voiceChannel) {
        return interaction.reply({ content: '🎀 **Nino:** "Cậu phải ở trong voice đã."', ephemeral: true });
    }
    if (voiceChannel.type !== ChannelType.GuildVoice) {
        return interaction.reply({ content: '❌ Hiện chỉ hỗ trợ kênh voice thường, không hỗ trợ Stage channel.', ephemeral: true });
    }

    const me = guild.members.me || await guild.members.fetchMe();
    const perms = voiceChannel.permissionsFor(me);
    const missing = [];
    if (!perms.has(PermissionFlagsBits.ViewChannel)) missing.push('Xem kênh');
    if (!perms.has(PermissionFlagsBits.Connect)) missing.push('Kết nối');
    if (!perms.has(PermissionFlagsBits.Speak)) missing.push('Nói');
    if (missing.length) {
        return interaction.reply({ content: `❌ Bot thiếu quyền **${missing.join(', ')}** ở kênh <#${voiceChannel.id}>. Nhờ Admin cấp quyền giúp nhé!`, ephemeral: true });
    }
    if (voiceChannel.full && me.voice.channelId !== voiceChannel.id && !perms.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({ content: `❌ Kênh <#${voiceChannel.id}> đã đầy người, tớ không chen vào được.`, ephemeral: true });
    }

    const requested = interaction.options.getString('station');
    let stationIdx;
    if (!requested || requested === 'random') {
        stationIdx = Math.floor(Math.random() * LOFI_STATIONS.length);
    } else {
        stationIdx = Math.max(0, LOFI_STATIONS.findIndex(s => s.key === requested));
    }

    await interaction.deferReply();

    let sess = sessions.get(guild.id);

    // Đang treo sẵn trong cùng kênh
    if (sess && sess.channelId === voiceChannel.id) {
        if (requested && requested !== 'random') {
            sess.stationIdx = stationIdx;
            sess.urlIdx = 0;
            sess.streamFails = 0;
            sess.manualSwitch = true;
            killTranscoder(sess);
            if (!sess.player.stop(true)) {
                sess.manualSwitch = false;
                scheduleStream(sess, 200);
            }
            saveState();
            return interaction.editReply(`🎶 **[TREO VOICE]** Đã đổi sang **${LOFI_STATIONS[stationIdx].name}** ở <#${voiceChannel.id}>.`);
        }
        return interaction.editReply(`🎧 **Nino:** "Tớ đang treo ở <#${voiceChannel.id}> rồi mà, đang phát **${LOFI_STATIONS[sess.stationIdx].name}** đó!"`);
    }

    // Đang treo ở kênh khác trong server → chuyển sang kênh của người dùng
    if (sess) {
        sess.channelId = voiceChannel.id;
        if (requested && requested !== 'random') {
            sess.stationIdx = stationIdx;
            sess.urlIdx = 0;
        }
        sess.connFails = 0;
        const ok = await connectSession(sess);
        saveState();
        return interaction.editReply(ok
            ? `🎧 **[TREO VOICE]** Đã chuyển sang <#${voiceChannel.id}>, đang phát **${LOFI_STATIONS[sess.stationIdx].name}** 24/7.`
            : `⚠️ **[TREO VOICE]** Chưa vào được <#${voiceChannel.id}>, tớ sẽ tự thử lại liên tục.`);
    }

    // Treo mới
    sess = createSession(guild.id, voiceChannel.id, stationIdx);
    const ok = await connectSession(sess, { initial: true });
    if (!ok) {
        if (sessions.get(guild.id) === sess) stopSession(guild.id);
        return interaction.editReply('❌ **[TREO VOICE]** Không vào được kênh voice (quá thời gian kết nối). Kiểm tra quyền của bot rồi thử lại nhé!');
    }
    saveState();
    return interaction.editReply(
        `🎧 **[TREO VOICE]** Nino đã vào <#${voiceChannel.id}> và treo 24/7!\n` +
        `📻 Đang phát: **${LOFI_STATIONS[stationIdx].name}**\n`
    );
}

async function runTat(interaction) {
    const sess = sessions.get(interaction.guild.id);
    if (!sess) {
        return interaction.reply({ content: '🎀 **Nino:** "Tớ có treo ở đâu đâu mà bắt tớ rời hả?"', ephemeral: true });
    }

    // Chỉ người đang ở cùng kênh voice hoặc người có quyền Quản lý server mới được tắt
    const sameChannel = interaction.member?.voice?.channelId === sess.channelId;
    const isManager = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!sameChannel && !isManager) {
        return interaction.reply({ content: `❌ Bạn phải đang ở cùng kênh <#${sess.channelId}> (hoặc có quyền Quản lý server) mới tắt được.`, ephemeral: true });
    }

    stopSession(interaction.guild.id);
    return interaction.reply('👋 **[TREO VOICE]** Nino đã rời kênh voice.');
}

// ==========================================
// 🚀 KHỞI TẠO — gọi 1 lần khi bot ready
// ==========================================
function initVoice247(client) {
    clientRef = client;

    // Bị admin kéo sang kênh khác → treo theo kênh mới
    client.on('voiceStateUpdate', (oldState, newState) => {
        if (newState.id !== client.user.id) return;
        const sess = sessions.get(newState.guild.id);
        if (!sess || sess.stopped) return;
        if (newState.channelId && newState.channelId !== sess.channelId) {
            sess.channelId = newState.channelId;
            saveState();
            console.log(`➡️ [VOICE] ${sess.guildId}: bot được chuyển sang kênh ${newState.channelId}`);
        }
    });

    // Bot bị kick khỏi server → dọn dẹp
    client.on('guildDelete', (guild) => {
        if (sessions.has(guild.id)) stopSession(guild.id);
    });

    // Khôi phục các phiên treo đã lưu từ lần chạy trước
    const saved = loadState();
    const toConnect = [];
    for (const [guildId, info] of Object.entries(saved)) {
        if (!client.guilds.cache.has(guildId) || !info || !info.channelId) continue;
        const idx = Math.max(0, LOFI_STATIONS.findIndex(s => s.key === info.station));
        toConnect.push(createSession(guildId, info.channelId, idx));
    }
    (async () => {
        for (const sess of toConnect) {
            await connectSession(sess);
            await new Promise(r => setTimeout(r, 1500));
        }
        if (toConnect.length) console.log(`🎧 [VOICE] Đã khôi phục ${toConnect.length} phiên treo voice 24/7.`);
    })();
}

module.exports = { command, handleVoice247Interaction, initVoice247, LOFI_STATIONS };
