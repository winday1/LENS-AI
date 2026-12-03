import { AppNotification, SignalDirection } from '../types/market.ts';

export type BellKind = 'BUY' | 'SELL' | 'DROP' | 'ALERT';

let audioCtx: AudioContext | null = null;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function initBellUnlockListeners(): () => void {
  if (typeof window === 'undefined') return () => {};
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

/**
 * Builds a studio output chain with gentle dynamics limiting + warm acoustic bell tail delay.
 */
function createAcousticBus(ctx: AudioContext): GainNode {
  const input = ctx.createGain();
  input.gain.value = 0.85;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-14, ctx.currentTime);
  compressor.knee.setValueAtTime(18, ctx.currentTime);
  compressor.ratio.setValueAtTime(4, ctx.currentTime);
  compressor.attack.setValueAtTime(0.005, ctx.currentTime);
  compressor.release.setValueAtTime(0.25, ctx.currentTime);

  // Warm stereo-like room echo bus
  const delay = ctx.createDelay(1.0);
  delay.delayTime.setValueAtTime(0.165, ctx.currentTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3600, ctx.currentTime);

  const feedback = ctx.createGain();
  feedback.gain.setValueAtTime(0.26, ctx.currentTime);

  const wetGain = ctx.createGain();
  wetGain.gain.setValueAtTime(0.28, ctx.currentTime);

  input.connect(compressor);
  input.connect(delay);
  delay.connect(filter);
  filter.connect(wetGain);
  filter.connect(feedback);
  feedback.connect(delay);
  wetGain.connect(compressor);

  compressor.connect(ctx.destination);
  return input;
}

/**
 * Strikes a rich tuned chime note with soft mallet transient & natural bell partials.
 */
function strikeOriginalBellNote(
  ctx: AudioContext,
  bus: AudioNode,
  freq: number,
  startOffsetSec: number,
  durationSec = 0.78,
  volume = 0.24
): void {
  const now = ctx.currentTime + startOffsetSec;
  const noteEnv = ctx.createGain();
  noteEnv.gain.setValueAtTime(0.0001, now);
  noteEnv.gain.linearRampToValueAtTime(volume, now + 0.009);
  noteEnv.gain.exponentialRampToValueAtTime(volume * 0.38, now + 0.09);
  noteEnv.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  noteEnv.connect(bus);

  // Tuned bell/celesta partials (clean fundamental + octave + soft twelfth + subtle shimmer)
  const partials: Array<[number, number, number, OscillatorType]> = [
    [1.0, 1.0, durationSec, 'sine'],
    [2.0, 0.36, durationSec * 0.72, 'sine'],
    [3.0, 0.14, durationSec * 0.45, 'triangle'],
    [4.02, 0.08, durationSec * 0.28, 'sine'],
  ];

  for (const [ratio, amp, decay, type] of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * ratio, now);

    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0008, now + decay);

    osc.connect(g);
    g.connect(noteEnv);
    osc.start(now);
    osc.stop(now + decay + 0.03);
  }
}

function triggerOriginalRingtone(ctx: AudioContext, kind: BellKind): void {
  const bus = createAcousticBus(ctx);

  switch (kind) {
    case 'BUY':
      // Original uplifting BUY Opportunity signature: G5 -> B5 -> D6 -> G6 -> A6 shimmer
      strikeOriginalBellNote(ctx, bus, 783.99, 0.0, 0.55, 0.2);
      strikeOriginalBellNote(ctx, bus, 987.77, 0.1, 0.58, 0.21);
      strikeOriginalBellNote(ctx, bus, 1174.66, 0.2, 0.65, 0.22);
      strikeOriginalBellNote(ctx, bus, 1567.98, 0.31, 0.95, 0.26);
      strikeOriginalBellNote(ctx, bus, 1760.0, 0.44, 0.9, 0.16);
      break;

    case 'SELL':
      // Original authoritative SELL Opportunity signature: A5 -> F5 -> D5 -> A4
      strikeOriginalBellNote(ctx, bus, 880.0, 0.0, 0.52, 0.22);
      strikeOriginalBellNote(ctx, bus, 698.46, 0.11, 0.56, 0.22);
      strikeOriginalBellNote(ctx, bus, 587.33, 0.22, 0.68, 0.23);
      strikeOriginalBellNote(ctx, bus, 440.0, 0.34, 0.95, 0.26);
      break;

    case 'DROP':
      // Crisp double-pulse Drop Alert chime: E6 -> C6 (x2)
      strikeOriginalBellNote(ctx, bus, 1318.51, 0.0, 0.36, 0.19);
      strikeOriginalBellNote(ctx, bus, 1046.5, 0.11, 0.42, 0.21);
      strikeOriginalBellNote(ctx, bus, 1318.51, 0.29, 0.38, 0.19);
      strikeOriginalBellNote(ctx, bus, 1046.5, 0.4, 0.72, 0.24);
      break;

    case 'ALERT':
    default:
      // Clean refined two-note chime: D6 -> A6
      strikeOriginalBellNote(ctx, bus, 1174.66, 0.0, 0.48, 0.18);
      strikeOriginalBellNote(ctx, bus, 1760.0, 0.13, 0.72, 0.2);
      break;
  }
}

export function playBellSound(kind: BellKind): void {
  const nowMs = Date.now();
  if (nowMs - lastPlayedAt < 850) {
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx
      .resume()
      .then(() => {
        lastPlayedAt = Date.now();
        triggerOriginalRingtone(ctx, kind);
      })
      .catch(() => {});
    return;
  }

  lastPlayedAt = nowMs;
  triggerOriginalRingtone(ctx, kind);
}

export function classifyNotificationBell(notif: AppNotification): BellKind {
  const titleUpper = notif.title.toUpperCase();
  const hay = `${notif.title} ${notif.message}`.toUpperCase();

  // Priority 1: Dedicated BUY or SELL AI opportunities
  if (
    titleUpper.includes('SIGNAL IA BUY') ||
    titleUpper.includes('SIGNAL BUY') ||
    titleUpper.includes('PROPOSITION BUY') ||
    (notif.suggestedSide === 'LONG' && !titleUpper.includes('HAUSSE'))
  ) {
    return 'BUY';
  }

  if (
    titleUpper.includes('SIGNAL IA SELL') ||
    titleUpper.includes('SIGNAL SELL') ||
    titleUpper.includes('PROPOSITION SELL') ||
    (notif.suggestedSide === 'SHORT' && !titleUpper.includes('BAISSE'))
  ) {
    return 'SELL';
  }

  // Priority 2: Smart Alert invalidations & market drops / stop-loss alerts
  if (
    notif.smartCategory === 'SCENARIO_INVALIDATION' ||
    notif.severity === 'error' ||
    hay.includes('INVALIDÉ') ||
    hay.includes('BAISSE') ||
    hay.includes('CHUTE') ||
    hay.includes('DROP') ||
    hay.includes('STOP_LOSS') ||
    hay.includes('(SL)')
  ) {
    return 'DROP';
  }

  if (notif.suggestedSide === 'LONG' || hay.includes('BUY')) {
    return 'BUY';
  }
  if (notif.suggestedSide === 'SHORT' || hay.includes('SELL')) {
    return 'SELL';
  }
  return 'ALERT';
}

export function playNotificationBell(notif: AppNotification): void {
  playBellSound(classifyNotificationBell(notif));
}

export function playSignalBell(signal: SignalDirection): void {
  if (signal === 'BUY') {
    playBellSound('BUY');
  } else if (signal === 'SELL') {
    playBellSound('SELL');
  }
}
