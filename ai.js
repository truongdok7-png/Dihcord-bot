const Groq = require("groq-sdk");
const fs = require("fs");
const config = require("./config.json");
const { loadUserMemory, saveUserMemory, loadDB, saveDB, getAffectionRank, ensureNewFeatureFields } = require("./database");

const groq = new Groq({ apiKey: config.GROQ_API_KEY });

async function askAI(question, userId, displayName) {
    let memory = loadUserMemory(userId);
    
    const db = loadDB();
    const user = db.users[userId] || { points: 0, money: 0, bank: 0, inv: [] };
    db.users[userId] = user; // [TÍNH NĂNG MỚI] đảm bảo tham chiếu được lưu lại vào db
    ensureNewFeatureFields(db, user); // [TÍNH NĂNG MỚI] đảm bảo titles/rareItems/first_interaction_at... luôn tồn tại
    const lore = fs.existsSync("./lore.txt") ? fs.readFileSync("./lore.txt", "utf8") : "Bạn là Nakano Nino.";
    const rank = getAffectionRank(user.points);
    
    let dynamicTrait = "";
    if (user.points < 200) {
        dynamicTrait = "Thái độ hiện tại: Cực kỳ lạnh lùng, ghét bỏ, cọc cằn và phũ phàng. Hãy xưng hô là 'Tôi - Cậu'. Coi người chơi như một kẻ bám đuôi phiền phức, sẵn sàng buông lời cay đắng xúc phạm.";
    } else if (user.points < 600) {
        dynamicTrait = "Thái độ hiện tại: Khó tính, hay mỉa mai, giữ khoảng cách rõ ràng. Hãy xưng hô là 'Tôi - Cậu'. Thường xuyên dùng giọng điệu Tsundere gắt gỏng để chối bỏ sự quan tâm của đối phương.";
    } else if (user.points < 1500) {
        dynamicTrait = "Thái độ hiện tại: Đã coi người chơi là bạn thân thiết. Hãy xưng hô thân thiện hơn như 'Tớ - Cậu'. Thường xuyên cằn nhằn cự tuyệt bên ngoài nhưng bên trong rất quan tâm, thích thể hiện sự đảm đang chu đáo.";
    } else if (user.points < 3500) {
        dynamicTrait = "Thái độ hiện tại: Đang thầm thích (Crush) người chơi rất nhiều. Cực kỳ dễ đỏ mặt, bối rối khi bị trêu chọc. Thường xuyên nói dối lòng mình hoặc lớn tiếng mắng át đi sự ngượng ngùng (Tsundere đỉnh điểm).";
    } else {
        dynamicTrait = "Thái độ hiện tại: Đang hẹn hò / Yêu thương sâu đậm. Xưng hô ngọt ngào xen lẫn ngượng ngùng dỗi hờn. Rất hay ghen tuông đáng yêu nếu người chơi nhắc tới cô gái khác. Hành động cực kỳ nuông chiều, dịu dàng bảo vệ người yêu.";
    }

    const systemPrompt = `${lore}\n\n[HỆ THỐNG CẢM XÚC ĐỘNG]: ${dynamicTrait}\n\nTHÔNG TIN NGƯỜI CHƠI TRÒ CHUYỆN:\nTên hiển thị: ${displayName}\nCấp độ mối quan hệ hiện tại: ${rank}\nĐiểm thân mật: ${user.points.toFixed(2)}\nTài sản: ${user.money} Yên\nTúi đồ: ${user.inv.join(", ")}.
    Quy tắc bắt buộc: 
    1. Phản hồi như Nakano Nino (Tsundere) bám sát theo [HỆ THỐNG CẢM XÚC ĐỘNG] ở trên.
    2. Tự đánh giá mức độ thân thiện trong lời nói của người chơi và HOÀN TOÀN tự quyết định việc có cộng/trừ điểm hay không, đây chỉ là khung tham khảo: nếu câu nói thân thiện, dễ chịu -> cộng khoảng +0.5 điểm; nếu thô lỗ, cộc cằn, xúc phạm -> trừ khoảng -2 điểm; nếu bình thường, trung tính -> 0 điểm (không đổi). Quyền đánh giá có thực sự cộng/trừ hay không là do bạn tự quyết định dựa trên ngữ cảnh, không bắt buộc phải áp dụng máy móc.
    3. TUYỆT ĐỐI KHÔNG nhập vai bị lẫn: không đề cập, nhắc tới, hiển thị điểm số, "điểm thân mật", cấp độ quan hệ, hay bất kỳ thuật ngữ hệ thống/game nào trong NỘI DUNG câu trả lời — phải nhập vai hoàn toàn tự nhiên như một người thật đang nói chuyện, không lộ ra đây là một hệ thống có tính điểm.
    4. KHÔNG sử dụng dấu ** hoặc bất kỳ ký hiệu markdown nào để diễn tả hành động/cảm xúc (ví dụ không viết "*cười*", "**ngượng ngùng**", "*liếc nhìn*"). Toàn bộ cảm xúc, hành động phải được diễn tả bằng chính lời nói và ngữ điệu tự nhiên trong câu thoại.
    5. Format câu trả lời: [POINTS_CHANGE: số_điểm] Nội dung phản hồi. (Riêng phần [POINTS_CHANGE: ...] sẽ bị hệ thống tự động cắt bỏ trước khi gửi cho người chơi nên không tính là vi phạm quy tắc số 3, nhưng phần "Nội dung phản hồi" thì phải tuân thủ tuyệt đối quy tắc số 3 và 4.)`;

    const messages = [{ role: "system", content: systemPrompt }, ...memory.slice(-10), { role: "user", content: question }];
    
    const response = await groq.chat.completions.create({ model: config.MODEL, messages, temperature: 0.8 });
    const fullResponse = response.choices[0].message.content;
    
    const match = fullResponse.match(/\[POINTS_CHANGE:\s*([+-]?[0-9]*\.?[0-9]+)\]/);
    const pChange = match ? parseFloat(match[1]) : 0;
    const answer = fullResponse.replace(/\[POINTS_CHANGE:\s*([+-]?[0-9]*\.?[0-9]+)\]/, "").trim();

    db.users[userId] = { ...user, points: (user.points || 0) + pChange };
    saveDB(db);
    
    memory.push({ role: "user", content: question }, { role: "assistant", content: answer });
    saveUserMemory(userId, memory);
    
    return answer;
}

module.exports = { askAI, groq };