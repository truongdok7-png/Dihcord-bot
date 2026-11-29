const { Client, GatewayIntentBits, REST, Routes, ActivityType, Partials } = require('discord.js');
const fs = require("fs");
const config = require("./config.json");
const commandsList = require("./commands");
const { startAutomatedGreetings } = require("./cron");
const { askAI, groq } = require("./ai");
const { handleInteraction } = require("./interaction");
const { MEMORY_DIR, loadDB, saveDB, loadUserMemory, saveUserMemory, checkLoanStatus, TITLE_SHOP, ensureNewFeatureFields } = require("./database");
const { startDashboard } = require("./dashboard");
const { initVoice247, handleVoice247Interaction } = require("./voice247"); // [TÍNH NĂNG MỚI] Treo voice 24/7
const { handleSetupInteraction, sendWelcome } = require("./setup"); // [TÍNH NĂNG MỚI] /setup — cài đặt theo từng server
const { getGuildSettings, migrateLegacy } = require("./guildSettings");
const { awardMessageXp, handleLevelInteraction } = require("./levels"); // [TÍNH NĂNG MỚI] Level theo tin nhắn, /leaderboard, /vnd
const { handleCasinoInteraction } = require("./casino"); // [TÍNH NĂNG MỚI] Casino VND: /slot /xocdia /baucua /blackjack

const client = new Client({ 
    intents: [
        GatewayIntentBits.Guilds, 
        GatewayIntentBits.GuildMessages, 
        GatewayIntentBits.MessageContent, 
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMembers, // [TÍNH NĂNG MỚI] Cần để nhận event guildMemberAdd cho lời chào mừng thành viên mới
        GatewayIntentBits.GuildVoiceStates // [TÍNH NĂNG MỚI] Cần để treo voice 24/7 (/treovoice)
    ],
    partials: [Partials.Channel]
});

// ==========================================
// 🖥️ KHỞI ĐỘNG API ĐIỀU KHIỂN NỘI BỘ (cho tab Bot Nino trong app)
// ==========================================
startDashboard(client);

// ==========================================
// 🏷️ [TÍNH NĂNG MỚI] TỰ ĐỘNG TẠO ROLE DANH HIỆU TRONG SERVER
// Mỗi danh hiệu trong Cửa Hàng Danh Hiệu VIP sẽ tương ứng với 1 role Discord.
// Nếu role chưa tồn tại trong server, bot sẽ tự tạo (cần quyền "Manage Roles").
// ID role được lưu lại trong game_data.json (db.titleRoleIds) để dùng khi gán cho người mua.
// ==========================================
async function ensureTitleRoles(client) {
    const db = loadDB();
    if (!db.titleRoleIds) db.titleRoleIds = {};

    for (const guild of client.guilds.cache.values()) {
        if (!getGuildSettings(guild.id).titleRoles.enabled) continue; // [TÍNH NĂNG MỚI] tắt được bằng /setup
        for (const title of TITLE_SHOP) {
            const roleName = title.name.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
            const mapKey = `${guild.id}_${title.key}`;

            let role = guild.roles.cache.find(r => r.name === roleName);
            if (!role) {
                try {
                    role = await guild.roles.create({
                        name: roleName,
                        color: title.color || null,
                        mentionable: false,
                        reason: "Tự động tạo role Danh Hiệu VIP cho Nino Bot"
                    });
                    console.log(`🏷️ [ROLE] Đã tạo role mới "${roleName}" tại server "${guild.name}".`);
                } catch (err) {
                    console.error(`❌ [ROLE] Không thể tạo role "${roleName}" tại "${guild.name}": ${err.message} (Kiểm tra lại quyền "Manage Roles" của bot!)`);
                    continue;
                }
            }
            db.titleRoleIds[mapKey] = role.id;
        }
    }
    saveDB(db);
}

// ==========================================
// 🚀 KHỞI TẠO BOT & ĐĂNG KÝ LỆNH SLASH
// ==========================================
client.once('ready', async () => {
    // ==========================================
    // 🟢 [TÍNH NĂNG MỚI] TRẠNG THÁI ONLINE CỦA BOT
    // Hiển thị: "Đang chơi with Discord" + chấm xanh online
    // type: Playing / Listening / Watching / Competing / Custom
    // status: online / idle / dnd / invisible
    // ==========================================
    // ==========================================
    // 🟢 [TÍNH NĂNG MỚI] TRẠNG THÁI ONLINE CỦA BOT
    // Luân phiên giữa 2 trạng thái: "Đang chơi with Discord" và custom "Đang nhìn cậu đấy..."
    // type: Playing / Listening / Watching / Competing / Custom
    // status: online / idle / dnd / invisible
    // ==========================================
    const statusList = [
        { name: 'nilgn', type: ActivityType.Listening },
    ];
    let statusIndex = 0;
    const updatePresence = () => {
        client.user.setPresence({
            activities: [statusList[statusIndex]],
            status: 'dnd'
        });
        console.log(`🟢 [PRESENCE] Đã đổi sang trạng thái #${statusIndex + 1}`);
        statusIndex = (statusIndex + 1) % statusList.length;
    };
    updatePresence();
    // setInterval(updatePresence, 30000); // 30 giây đổi 1 lần (ĐÃ TẮT)

    if (!fs.existsSync(MEMORY_DIR)) {
        fs.mkdirSync(MEMORY_DIR, { recursive: true });
    }

    const rest = new REST({ version: '10' }).setToken(config.TOKEN);
    try {
        await rest.put(Routes.applicationCommands(config.CLIENT_ID), { body: commandsList });
        console.log("🤖 Nino RPG Engine Ultimate Edition v3.6 đã sẵn sàng vận hành!");
        console.log(`📡 Bot tag: ${client.user.tag}`);
        console.log(`🏠 Đang phục vụ ${client.guilds.cache.size} server(s)`);
    } catch (error) {
        console.error("Lỗi khi đăng ký Slash Commands:", error);
    }

    // [TÍNH NĂNG MỚI] Chuyển ID kênh cũ (welcome + thông báo) sang cấu hình server, chỉ chạy cho server chưa cài
    await migrateLegacy(client).catch(e => console.error("Lỗi chuyển cấu hình cũ:", e.message));

    // [TÍNH NĂNG MỚI] Tự động tạo role Danh Hiệu VIP nếu chưa có trong server
    await ensureTitleRoles(client);
    
    // Kích hoạt bộ thời gian tự động chào sáng / chúc tối
    startAutomatedGreetings(client);

    // [TÍNH NĂNG MỚI] Khôi phục các phiên treo voice 24/7 đã lưu
    initVoice247(client);
});

// ==========================================
// ⚙️ XỬ LÝ LỆNH INTERACTION GAME
// ==========================================
client.on('interactionCreate', async (interaction) => {
    if (await handleSetupInteraction(interaction, client)) return; // [TÍNH NĂNG MỚI] /setup
    if (await handleVoice247Interaction(interaction, client)) return; // [TÍNH NĂNG MỚI] /treovoice
    if (await handleLevelInteraction(interaction)) return; // [TÍNH NĂNG MỚI] /leaderboard, /vnd
    if (await handleCasinoInteraction(interaction)) return; // [TÍNH NĂNG MỚI] casino VND
    await handleInteraction(interaction, client);
});

// ==========================================
// 💬 XỬ LÝ TIN NHẮN CHAT TỰ ĐỘNG
// ==========================================
client.on("messageCreate", async (message) => {
    if (message.author.bot) return;

    awardMessageXp(message).catch(e => console.error("[LEVELS]", e.message)); // [TÍNH NĂNG MỚI] +XP mỗi tin nhắn (cooldown 30s)
    
    let db = loadDB();
    const uid = message.author.id;

    if (!db.users[uid]) {
        db.users[uid] = { points: 0, money: 0, bank: 0, bank_last_interest: Date.now(), inv: [], last_daily: 0, loan: { status: 'none', borrowed_at: 0, last_borrowed: 0 }, disabled_until: 0, reset_money_after_ban: false };
    }
    ensureNewFeatureFields(db, db.users[uid]); // [TÍNH NĂNG MỚI]

    if (message.content === "!clear") { 
        saveUserMemory(message.author.id, []); 
        return message.reply("🧹 Lịch sử chat bộ nhớ bền vững trên file JSON của bạn đã dọn dẹp sạch sẽ."); 
    }

    const isDM = message.channel.isDMBased();
    let shouldReply = false;

    // [TÍNH NĂNG MỚI] Cài đặt chat AI theo từng server (/setup): bật/tắt, giới hạn kênh, tự xen vào
    const chatCfg = isDM ? null : getGuildSettings(message.guildId).chat;
    if (chatCfg) {
        const chId = message.channel.isThread() ? message.channel.parentId : message.channelId;
        if (!chatCfg.enabled) return;
        if (chatCfg.channelIds.length && !chatCfg.channelIds.includes(chId)) return;
    }

    if (isDM) {
        shouldReply = message.mentions.has(client.user); // [TÍNH NĂNG MỚI] DM: chỉ trả lời AI khi có tag @Nino, nhắn thường thì im lặng
        if (!shouldReply && message.content) { // vẫn lưu tin vào chat_memory (không gọi AI) để dashboard hiển thị được
            const mem = loadUserMemory(uid);
            mem.push({ role: "user", content: message.content });
            saveUserMemory(uid, mem);
        }
    } else if (message.mentions.has(client.user)) {
        shouldReply = true;
    } else if (message.content.toLowerCase().includes('nino')) {
        shouldReply = true;
    } else {
        const randomChance = Math.random(); 
        if (randomChance < 0.00003 && (!chatCfg || chatCfg.randomInterrupt)) { 
            shouldReply = true;
            console.log(`[NINO INTERRUPT] Đã kích hoạt xen vào cuộc chuyện của ${message.author.username}`);
        }
    }

    if (!shouldReply) return;

    const isBanned = checkLoanStatus(uid, db);
    if (isBanned) {
        return message.reply("💥 **[LUẬT SÒNG BẠC]** Biến đi chỗ khác! *(Bạn đang bị đóng băng tính năng 24h do nợ quá hạn)*.");
    }

    await message.channel.sendTyping();
    const answer = await askAI(message.content, message.author.id, message.member?.displayName || message.author.username);
    
    if (answer.length > 2000) {
        await message.reply(answer.slice(0, 1950) + "\n*(Tin nhắn quá dài nên tớ cắt bớt nha...)*");
    } else {
        await message.reply(answer);
    }
});

// ==========================================
// 👋 [TÍNH NĂNG MỚI] TỰ ĐỘNG CHÀO MỪNG THÀNH VIÊN MỚI
// Kênh, bật/tắt và nội dung lời chào cài riêng cho từng server bằng /setup (xem setup.js → sendWelcome)
// Cần Intent "Server Members Intent" (bật trong Discord Developer Portal) + GatewayIntentBits.GuildMembers
// ==========================================
client.on('guildMemberAdd', async (member) => {
    try {
        const r = await sendWelcome(member);
        if (!r.ok && r.reason !== "Welcome đang tắt.") console.error(`❌ [WELCOME] ${member.guild.name}: ${r.reason}`);
    } catch (err) {
        console.error("Lỗi gửi lời chào mừng thành viên mới:", err.message);
    }
});

client.login(config.TOKEN);