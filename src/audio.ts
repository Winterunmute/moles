type Sound = 'select' | 'order' | 'deposit' | 'build' | 'rifle' | 'cannon' | 'blast' | 'impact' | 'victory' | 'defeat' | 'dig';

const sounds: Record<Sound, { notes: number[]; end?: number; duration: number; wave: OscillatorType; gain: number }> = {
  select: { notes: [420], end: 560, duration: .08, wave: 'sine', gain: .28 },
  order: { notes: [320, 490], duration: .065, wave: 'triangle', gain: .26 },
  deposit: { notes: [435, 650], duration: .09, wave: 'sine', gain: .32 },
  build: { notes: [340, 510, 680], duration: .11, wave: 'triangle', gain: .24 },
  rifle: { notes: [160], end: 56, duration: .075, wave: 'sawtooth', gain: .17 },
  cannon: { notes: [98], end: 32, duration: .22, wave: 'triangle', gain: .48 },
  blast: { notes: [67, 41], end: 31, duration: .27, wave: 'sawtooth', gain: .28 },
  impact: { notes: [610], end: 220, duration: .043, wave: 'triangle', gain: .1 },
  victory: { notes: [262, 330, 392, 523], duration: .24, wave: 'triangle', gain: .35 },
  defeat: { notes: [294, 220, 147], duration: .28, wave: 'triangle', gain: .32 },
  dig: { notes: [77], end: 53, duration: .075, wave: 'triangle', gain: .15 },
};

export class GameAudio {
  gameVolume = .55;
  interfaceVolume = .65;
  muted = false;
  private context?: AudioContext;
  private last = new Map<Sound, number>();
  private master?: GainNode;

  unlock(): void {
    if (this.muted) return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.master = this.context.createGain();
        this.master.connect(this.context.destination);
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch { /* The game is playable without Web Audio. */ }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 1;
    if (!muted) this.unlock();
  }

  play(kind: Sound): void {
    const ctx = this.context, master = this.master;
    if (!ctx || !master || ctx.state !== 'running' || this.muted) return;
    const time = ctx.currentTime;
    if (time - (this.last.get(kind) ?? -1) < .095) return;
    this.last.set(kind, time);
    const sound = sounds[kind];
    const volume = (kind === 'select' || kind === 'order' || kind === 'victory' || kind === 'defeat')
      ? this.interfaceVolume : this.gameVolume;
    if (volume <= 0) return;
    sound.notes.forEach((note, i) => {
      const start = time + i * sound.duration * .59;
      const stop = start + sound.duration;
      const tone = ctx.createOscillator();
      const envelope = ctx.createGain();
      tone.type = sound.wave;
      tone.frequency.setValueAtTime(note, start);
      if (sound.end) tone.frequency.exponentialRampToValueAtTime(sound.end, stop);
      envelope.gain.setValueAtTime(.001, start);
      envelope.gain.linearRampToValueAtTime(sound.gain * volume, start + .012);
      envelope.gain.exponentialRampToValueAtTime(.001, stop);
      tone.connect(envelope);
      envelope.connect(master);
      tone.start(start);
      tone.stop(stop);
      tone.onended = () => { tone.disconnect(); envelope.disconnect(); };
    });
  }
}
