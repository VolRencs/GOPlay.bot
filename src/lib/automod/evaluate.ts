import type { Bi } from "../i18n/core.ts";
import { matchDomain, similarity, type MessageFeatures } from "./text.ts";
import type { BotConfigs, DetectionData, MediaMode, Punishment, RuleConfig, WindowEntry } from "./rules.ts";

export const MEDIA_LABELS: Record<MediaMode, Bi> = {
  any: { ru: "Фото и видео", en: "Images and videos" },
  image: { ru: "Только фото", en: "Images only" },
  video: { ru: "Только видео", en: "Videos only" },
};

export const evaluateCaps = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["caps"];
  if (features.caps.letters < c.minLetters) return null;
  if (features.caps.percent < c.percent) return null;
  return { evidence: `Заглавные: ${features.caps.percent}%` };
};

export const evaluateLinks = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["links"];
  if (c.channels.length && !c.channels.includes(features.channelId)) return null;
  if (c.blockInvites) {
    const blocked = features.invites.find(code => !c.allowInviteCodes.includes(code));
    if (blocked) return { evidence: `Инвайт: ${blocked}` };
  }
  if (!c.blockLinks) return null;
  const linkHosts = features.hosts.filter(host => !features.inviteHosts.includes(host));
  if (!linkHosts.length) return null;
  const matched = linkHosts.find(host =>
    c.mode === "block_all"
      ? true
      : c.mode === "allowlist"
        ? !c.domains.some(domain => matchDomain(host, domain))
        : c.domains.some(domain => matchDomain(host, domain)),
  );
  return matched ? { evidence: `Ссылка: ${matched}` } : null;
};

export const evaluateChannelPolicy = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["channelPolicy"];
  if (c.linkOnly.includes(features.channelId) && !features.hasLink) return { evidence: "В канале разрешены только ссылки" };
  if (c.mediaOnly.includes(features.channelId)) {
    const allowed = c.media === "any" ? features.hasMedia : features.mediaTypes.has(c.media);
    if (!allowed) return { evidence: `В канале разрешено только медиа: ${MEDIA_LABELS[c.media].ru}` };
  }
  return null;
};

export const evaluateAttachments = (config: RuleConfig, features: MessageFeatures): DetectionData | null => {
  const c = config as BotConfigs["attachments"];
  const match = features.attachments.find(attachment => c.extensions.includes(attachment.extension) || (attachment.contentType !== null && c.mimeTypes.includes(attachment.contentType.toLowerCase())));
  return match ? { evidence: `Вложение: ${match.name}` } : null;
};

export function evaluateFlood(config: RuleConfig, features: MessageFeatures, entries: readonly WindowEntry[]): DetectionData | null {
  const c = config as BotConfigs["flood"];
  if (entries.length >= c.messages) return { evidence: `Сообщений: ${entries.length}`, burst: [...entries] };
  if (!features.canonical) return null;
  const same = entries.filter(entry => entry.text === features.canonical);
  if (same.length >= c.duplicates) return { evidence: `Повторов: ${same.length}`, burst: same };
  if (!c.fuzzy || features.canonical.length < 8) return null;
  const near = entries.filter(entry => entry.text.length >= 8 && similarity(entry.text, features.canonical) >= 0.85);
  return near.length >= c.duplicates ? { evidence: `Похожих сообщений: ${near.length}`, burst: near } : null;
}

export function evaluateEmoji(config: RuleConfig, features: MessageFeatures, entries: readonly WindowEntry[]): DetectionData | null {
  const c = config as BotConfigs["emoji"];
  if (features.emojiCount > c.maxPerMessage) return { evidence: `Эмодзи: ${features.emojiCount}` };
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  return total > c.maxInWindow ? { evidence: `Эмодзи в окне: ${total}`, burst: [...entries] } : null;
}

export const punishmentRank: Record<Punishment, number> = { none: 0, warn: 1, timeout: 2, kick: 3, ban: 4 };

export function strongest(left: Punishment, right: Punishment): Punishment {
  return punishmentRank[right] > punishmentRank[left] ? right : left;
}

export function escalationFactor(count: number): number {
  return 2 ** Math.min(4, Math.max(0, count));
}

export function escalatedTimeoutMs(baseSeconds: number, count: number, escalation: boolean, maxMs: number): number {
  const base = Math.max(1, baseSeconds) * 1000;
  return Math.min(maxMs, escalation ? base * escalationFactor(count) : base);
}
