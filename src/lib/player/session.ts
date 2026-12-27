import { type Guild } from "discord.js";
import { AudioPlayerStatus, NoSubscriberBehavior, VoiceConnectionStatus, createAudioPlayer, entersState, joinVoiceChannel, type VoiceConnection } from "@discordjs/voice";
import { setTimeout as delay } from "node:timers/promises";
import { logger } from "../logger.ts";
import { count } from "../perf.ts";
import { ACTIVE_STREAM_LIMIT, activeStreamCount, startAudioStream, type StreamHandle } from "./streamer.ts";
import { hydrateTrackMeta, isAllowedMediaUrl, redactMediaUrl, setHydrateHooks } from "./resolver.ts";
import { moveWithinList, MAX_QUEUE, MAX_DURATION_SECONDS, isNaturalEnd, isRetryableFailure, nextLoopMode, partitionByIndices, shuffleWithin, type LoopMode, type StreamOutcome, type Track } from "./types.ts";
import { musicSettingsFor } from "../music-settings.ts";

type Session = {
  guildId: string;
  textChannelId: string;
  connection: VoiceConnection;
  player: ReturnType<typeof createAudioPlayer>;
  current: Track | null;
  queue: Track[];
  loopMode: LoopMode;
  idleSince: number | null;
  activityTimer: NodeJS.Timeout | null;
  skipFlag: boolean;
  generation: number;
  handle: StreamHandle | null;
  failedStarts: number;
  lastResumeSec: number;
  recovery: "none" | "resumed" | "restarted";
  streamWaitSince: number | null;
};

const sessions = new Map<string, Session>();

const PANEL_PREVIEW_SIZE = 5;

let onMusicChange: ((guildId: string) => void) | null = null;
export function setOnMusicChange(fn: (guildId: string) => void): void { onMusicChange = fn; }
function notify(guildId: string): void { try { onMusicChange?.(guildId); } catch {  } }

let onTrackStart: ((guildId: string, requestedBy: string) => void) | null = null;
export function setOnTrackStart(fn: (guildId: string, requestedBy: string) => void): void { onTrackStart = fn; }

let playerEnvironment: { humansInBotChannel: (guildId: string) => number } | null = null;
export function setPlayerEnvironment(env: { humansInBotChannel: (guildId: string) => number }): void { playerEnvironment = env; }

function dropHydratedTrack(guildId: string, track: Track): void {
  const session = sessions.get(guildId);
  if (!session) return;
  if (session.current === track) {
    skipCurrent(guildId);
    return;
  }
  const index = session.queue.indexOf(track);
  if (index === -1) return;
  session.queue.splice(index, 1);
  prefetchNext(guildId);
  notify(guildId);
}

setHydrateHooks({
  onTooLong: dropHydratedTrack,
  onFailure: (guildId, track, code) => {
    logger.warn("[MUSIC] Убираю неиграбельный трек", guildId, track.title, code);
    dropHydratedTrack(guildId, track);
  },
  onChange: notify,
});

export const getSessionTextChannelId = (guildId: string): string | null => sessions.get(guildId)?.textChannelId ?? null;
export const hasCurrent = (guildId: string): boolean => sessions.get(guildId)?.current != null;
export const queueSizeOf = (guildId: string): number => sessions.get(guildId)?.queue.length ?? 0;

function prefetchNext(guildId: string): void {
  const next = sessions.get(guildId)?.queue[0];
  if (next) hydrateTrackMeta(next, guildId);
}

export function getQueueSnapshot(guildId: string): { current: Track | null; queue: Track[] } {
  const s = sessions.get(guildId);
  return { current: s?.current ?? null, queue: [...s?.queue ?? []] };
}

export function playbackStateOf(guildId: string) {
  const s = sessions.get(guildId);
  if (!s?.current) return null;
  const state = s.player.state;
  return {
    current: s.current,
    queuePreview: s.queue.slice(0, PANEL_PREVIEW_SIZE),
    queueLength: s.queue.length,
    paused: state.status === AudioPlayerStatus.Paused,
    loopMode: s.loopMode,
    positionSec: Math.floor(s.lastResumeSec + ("playbackDuration" in state ? state.playbackDuration / 1000 : 0)),
  };
}

function refreshActivityTimer(s: Session): boolean {
  disarmActivityTimer(s);
  const seconds = musicSettingsFor(s.guildId).leave_after_seconds;
  const ms = seconds > 0 ? seconds * 1000 : 0;
  if (!ms) { s.idleSince = null; return true; }
  const humans = playerEnvironment?.humansInBotChannel(s.guildId) ?? 1;
  const paused = s.player.state.status === AudioPlayerStatus.Paused;
  const drained = s.current === null && s.queue.length === 0;
  if (humans > 0 && !paused && !drained) { s.idleSince = null; return true; }
  if (s.idleSince === null) s.idleSince = Date.now();
  const remain = s.idleSince + ms - Date.now();
  if (remain <= 0) { destroySession(s.guildId); return false; }
  s.activityTimer = setTimeout(() => {
    logger.info("[MUSIC] Бездействие (нет слушателей / тишина / пауза) — покидаю канал", s.guildId);
    destroySession(s.guildId);
  }, remain).unref();
  return true;
}
function disarmActivityTimer(s: Session): void {
  if (s.activityTimer) { clearTimeout(s.activityTimer); s.activityTimer = null; }
}

export function refreshSessionActivity(guildId: string): void {
  const s = sessions.get(guildId);
  if (s) refreshActivityTimer(s);
}

export function connectToVoice(guild: Guild, voiceChannelId: string, textChannelId: string): boolean {
  const guildId = guild.id;
  const existing = sessions.get(guildId);
  if (existing && existing.connection.state.status !== VoiceConnectionStatus.Destroyed) {
    existing.textChannelId = textChannelId;
    if (existing.connection.joinConfig.channelId === voiceChannelId) return true;
    try {
      if (!existing.connection.rejoin({ channelId: voiceChannelId, selfDeaf: true, selfMute: false })) throw new Error("rejoin rejected");
      return true;
    } catch (error) {
      logger.warn("[MUSIC] Не удалось переподключиться к голосовому каналу", guildId, error);
      return false;
    }
  }
  if (existing) destroySession(guildId);
  const connection = joinVoiceChannel({ channelId: voiceChannelId, guildId, adapterCreator: guild.voiceAdapterCreator, selfDeaf: true });
  const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play, maxMissedFrames: 250 } });
  connection.subscribe(player);
  const session: Session = {
    guildId, textChannelId, connection, player,
    current: null, queue: [], loopMode: "off",
    idleSince: null,
    activityTimer: null,
    skipFlag: false, generation: 0, handle: null,
    failedStarts: 0, lastResumeSec: 0, recovery: "none",
    streamWaitSince: null,
  };
  sessions.set(guildId, session);
  const alive = () => sessions.get(guildId) === session;

  void entersState(connection, VoiceConnectionStatus.Ready, 15_000).catch((error: unknown) => {
    logger.warn("[MUSIC] Не удалось установить голосовое соединение", guildId, error);
    if (alive()) destroySession(guildId);
  });
  const onDisconnected = () => {
    Promise.race([
      entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
      entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
    ]).catch((error: unknown) => {
      logger.warn("[MUSIC] Голосовое соединение не восстановилось", guildId, error);
      if (alive()) destroySession(guildId);
    });
  };
  if (connection.state.status === VoiceConnectionStatus.Disconnected) onDisconnected();
  connection.on(VoiceConnectionStatus.Disconnected, onDisconnected);
  connection.on(VoiceConnectionStatus.Destroyed, () => { if (alive()) destroySession(guildId); });
  connection.on("error", error => {
    logger.warn("[MUSIC] Ошибка голосового соединения", guildId, error);
  });

  player.on(AudioPlayerStatus.Playing, () => {
    if (sessions.get(guildId) !== session) return;
    try { refreshActivityTimer(session); }
    catch (error) { logger.warn("[MUSIC] Не удалось обновить таймер активности", guildId, error); }
    session.failedStarts = 0;
  });
  player.on("error", error => {
    if (sessions.get(guildId) === session) logger.warn("[MUSIC] Ошибка аудиопотока", guildId, redactMediaUrl(error.message));
  });
  player.on(AudioPlayerStatus.Idle, oldState => {
    if (sessions.get(guildId) !== session) return;
    const playedMs = oldState.status === AudioPlayerStatus.Playing || oldState.status === AudioPlayerStatus.Paused || oldState.status === AudioPlayerStatus.AutoPaused
      ? oldState.playbackDuration
      : 0;
    if (session.handle) {
      void handleIdle(session, playedMs, session.generation, session.handle)
        .catch(error => logger.warn("[MUSIC] Ошибка обработки завершения трека", guildId, error));
    }
  });
  refreshActivityTimer(session);
  return true;
}

function destroySession(guildId: string): void {
  const s = sessions.get(guildId);
  if (!s) return;
  sessions.delete(guildId);
  disarmActivityTimer(s);
  try { s.handle?.cancel(); } catch {  }
  try { s.player.stop(true); } catch {  }
  try { s.connection.destroy(); } catch {  }
  notify(guildId);
}

export function stopAndLeave(guildId: string): void { destroySession(guildId); }
export function destroyAllSessions(): void { for (const id of [...sessions.keys()]) destroySession(id); }

export function enqueueTrack(guildId: string, track: Track): boolean {
  const s = sessions.get(guildId);
  if (!s || s.queue.length >= MAX_QUEUE) return false;
  s.queue.push(track);
  if (s.queue.length === 1) prefetchNext(guildId);
  notify(guildId);
  return true;
}

export function shuffleQueue(guildId: string): void {
  const s = sessions.get(guildId);
  if (!s) return;
  shuffleWithin(s.queue);
  prefetchNext(guildId);
  notify(guildId);
}

export function removeQueueTracks(guildId: string, indices: number[]): Track[] {
  const s = sessions.get(guildId);
  if (!s) return [];
  const [kept, gone] = partitionByIndices(s.queue, indices);
  if (!gone.length) return [];
  s.queue = kept;
  prefetchNext(guildId);
  notify(guildId);
  return gone;
}

export function moveQueueTrack(guildId: string, from: number, to: number): number {
  const s = sessions.get(guildId);
  if (!s) return -1;
  const at = moveWithinList(s.queue, from, to);
  if (at >= 0) { prefetchNext(guildId); notify(guildId); }
  return at;
}

export function togglePause(guildId: string): void {
  const s = sessions.get(guildId);
  if (!s?.current) return;
  if (s.player.state.status === AudioPlayerStatus.Paused) s.player.unpause();
  else s.player.pause();
  refreshActivityTimer(s);
  notify(guildId);
}

export function cycleLoop(guildId: string): void {
  const s = sessions.get(guildId);
  if (!s) return;
  s.loopMode = nextLoopMode(s.loopMode);
  notify(guildId);
}

export function skipCurrent(guildId: string): void {
  const s = sessions.get(guildId);
  if (!s?.current) return;
  s.skipFlag = true;
  s.handle?.cancel();
  if (s.player.state.status === AudioPlayerStatus.Paused) s.player.unpause();
  refreshActivityTimer(s);
  s.player.stop();
}

export function playNext(guildId: string): Track | null {
  const s = sessions.get(guildId);
  if (!s) return null;
  const next = s.queue.shift() ?? null;
  s.current = next;
  s.generation++;
  s.skipFlag = false;
  s.lastResumeSec = 0;
  s.recovery = "none";
  s.streamWaitSince = null;
  if (!refreshActivityTimer(s)) return null;
  notify(guildId);
  if (!next) return null;
  launch(s, next, 0, false, true);
  prefetchNext(guildId);
  return next;
}

const OUTCOME_RACE_MS = 1_500;
const RETRY_DELAYS_MS = [3_000, 8_000] as const;
const STREAM_WAIT_TIMEOUT_MS = 5 * 60_000;

function scheduleLaunch(s: Session, track: Track, offsetSec: number, forceRefresh: boolean, delayMs: number): void {
  const generation = s.generation;
  setTimeout(() => {
    if (sessions.get(s.guildId) !== s || s.generation !== generation || s.current !== track) return;
    if (s.skipFlag) { s.skipFlag = false; advance(s, track, false); return; }
    launch(s, track, offsetSec, forceRefresh);
  }, delayMs).unref();
}

function launch(s: Session, track: Track, offsetSec: number, forceRefresh = false, announce = false): void {
  if (track.duration && track.duration > MAX_DURATION_SECONDS) {
    logger.warn("[MUSIC] Трек длиннее лимита — пропускаю", s.guildId, track.title);
    advance(s, null);
    return;
  }
  if (s.skipFlag) { s.skipFlag = false; advance(s, track, false); return; }
  if (announce) { try { onTrackStart?.(s.guildId, track.requestedBy); } catch {  } }
  if (/^https?:\/\//i.test(track.query) && !isAllowedMediaUrl(track.query)) {
    logger.warn("[MUSIC] Отклонена ссылка на недопустимый хост", s.guildId);
    failForward(s, "unsupported-url");
    return;
  }
  if (activeStreamCount() >= ACTIVE_STREAM_LIMIT) {
    count("music.limit_wait");
    const waitSince = (s.streamWaitSince ??= Date.now());
    const gen = s.generation;
    const retry = () => {
      if (sessions.get(s.guildId) !== s || s.generation !== gen || s.current !== track) return;
      if (s.skipFlag) { s.skipFlag = false; s.streamWaitSince = null; advance(s, track, false); return; }
      if (s.player.state.status === AudioPlayerStatus.Playing) { s.streamWaitSince = null; return; }
      if (Date.now() - waitSince >= STREAM_WAIT_TIMEOUT_MS) {
        s.streamWaitSince = null;
        failForward(s, "stream-limit-timeout");
        return;
      }
      if (activeStreamCount() >= ACTIVE_STREAM_LIMIT) {
        setTimeout(retry, 1_000).unref();
        return;
      }
      launch(s, track, offsetSec, forceRefresh);
    };
    setTimeout(retry, 1_000).unref();
    return;
  }
  s.streamWaitSince = null;
  s.handle?.cancel();
  const handle = startAudioStream({ track, player: s.player, offsetSec, forceRefresh, onMetadata: () => notify(s.guildId) });
  s.handle = handle;
  const generation = s.generation;
  void handle.outcome.then(() => {
    if (sessions.get(s.guildId) !== s || s.generation !== generation || s.current !== track || s.handle !== handle) return;
    if (s.player.state.status !== AudioPlayerStatus.Idle) return;
    void handleIdle(s, 0, generation, handle);
  });
}

async function handleIdle(s: Session, playedMs: number, generation: number, handle: StreamHandle): Promise<void> {
  if (sessions.get(s.guildId) !== s || s.generation !== generation || s.handle !== handle) return;
  const finished = s.current;
  const playedSec = s.lastResumeSec + playedMs / 1000;
  const outcome = await Promise.race([handle.outcome, delay(OUTCOME_RACE_MS, null, { ref: false })]);
  if (sessions.get(s.guildId) !== s || s.generation !== generation || s.current !== finished || s.handle !== handle) return;
  s.handle = null;
  if (!outcome) handle.cancel();
  if (s.skipFlag) { s.skipFlag = false; advance(s, finished, false); return; }
  if (outcome?.kind === "source-error" && outcome.code === "TOO_LONG") {
    logger.info("[MUSIC] Трек длиннее лимита — пропускаю", s.guildId, finished?.title ?? "");
    advance(s, finished, false);
    return;
  }

  // A missing outcome is a stall, unless a track with a known duration reached its end.
  const naturalEnd = isNaturalEnd(playedSec, finished?.duration)
    && (outcome?.kind === "eof" || (outcome === null && Boolean(finished?.duration)));
  if (finished && s.loopMode === "track" && naturalEnd) {
    s.lastResumeSec = 0;
    s.recovery = "none";
    launch(s, finished, 0);
    return;
  }
  if (finished && outcome?.kind !== "external" && !naturalEnd) {
    tryResumeOrForward(s, finished, playedSec, outcome ?? { kind: "stall", phase: "middle" });
    return;
  }
  advance(s, finished);
}

function tryResumeOrForward(s: Session, track: Track, playedSec: number, outcome: StreamOutcome): void {
  if (!isRetryableFailure(outcome)) {
    failForward(s, outcome.kind === "source-error" ? outcome.detail || "источник недоступен" : outcome.kind);
    return;
  }
  if (s.recovery === "none") {
    s.recovery = "resumed";
    s.lastResumeSec = Math.max(s.lastResumeSec, playedSec);
    count("music.resume");
    logger.warn("[MUSIC] Стрим прервался рано — резюм с позиции", s.guildId, track.title, `${Math.floor(playedSec)}c`, outcome.kind, "detail" in outcome ? redactMediaUrl(outcome.detail) : "");
    scheduleLaunch(s, track, playedSec, true, RETRY_DELAYS_MS[0]);
    return;
  }
  if (s.recovery !== "restarted") {
    s.recovery = "restarted";
    s.lastResumeSec = 0;
    scheduleLaunch(s, track, 0, true, RETRY_DELAYS_MS[1]);
    return;
  }
  failForward(s, outcome.kind === "source-error" ? outcome.detail || "источник умер"
    : outcome.kind === "stall" ? (outcome.phase === "start" ? "источник не начал отдавать данные за 30 c" : "поток замер при активном плеере")
    : outcome.kind);
}

function failForward(s: Session, reason: string): void {
  const track = s.current;
  s.failedStarts++;
  count("music.fail_forward");
  if (s.failedStarts >= 3) {
    logger.error("[MUSIC] Три трека подряд не смогли играть — останавливаю плеер", s.guildId, reason);
    destroySession(s.guildId);
    return;
  }
  logger.warn("[MUSIC] Трек не смог играть — переключаюсь", s.guildId, track?.title ?? "", redactMediaUrl(reason));
  advance(s, null);
}

function advance(s: Session, finished: Track | null, requeue = true): void {
  s.streamWaitSince = null;
  if (requeue && s.loopMode === "queue" && finished) {
    if (s.queue.length < MAX_QUEUE) s.queue.push(finished);
    else logger.warn("[MUSIC] Очередь заполнена — трек не возвращён в конец", s.guildId, finished.title);
  }
  if (s.queue.length > 0) { playNext(s.guildId); return; }
  s.current = null;
  refreshActivityTimer(s);
  notify(s.guildId);
}

export function moveToVoice(guildId: string, channelId: string): void {
  const s = sessions.get(guildId);
  if (!s) return;
  if (s.connection.state.status === VoiceConnectionStatus.Destroyed) { destroySession(guildId); return; }
  if (s.connection.joinConfig.channelId === channelId) return;
  try {
    s.connection.rejoin({ channelId, selfDeaf: true, selfMute: false });
  } catch (error) {
    logger.warn("[MUSIC] Не удалось переехать в канал автора", guildId, channelId, error);
  }
}
