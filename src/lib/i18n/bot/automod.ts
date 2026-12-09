import { makeTr } from "../bot.ts";

export const automodTr = makeTr({
  reason: { ru: "Автомодерация: {rule}", en: "AutoMod: {rule}" },
  blocked: { ru: "Сообщение заблокировано автомодерацией: {rule}", en: "Message blocked by AutoMod: {rule}" },
  trapReason: { ru: "Защищённый канал: сообщения разрешены только администраторам", en: "Protected channel: only administrators may write here" },
  trapTitle: { ru: "Trap-канал", en: "Trap channel" },
  trapDone: { ru: "Trap-канал: сообщение удалено, история автора очищена, пользователь заблокирован", en: "Trap channel: message deleted, author history cleared, user banned" },
  trapFailed: { ru: "Trap-канал: сообщение удалено, история очищена, бан не применён", en: "Trap channel: message deleted, history cleared, ban failed" },
  noActions: { ru: "Только блокировка", en: "Block only" },
});
