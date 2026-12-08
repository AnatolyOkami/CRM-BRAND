let context: AudioContext | null = null;

const getContext = (): AudioContext | null => {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  context ??= new AudioContext();
  return context;
};

/**
 * Browsers keep the sound of a page silent until the person has touched it once: the first click or key press
 * wakes the audio, so that the signal of a new request can play later without any gesture.
 */
export const armNewLeadSound = (): (() => void) => {
  const wake = () => {
    void getContext()?.resume();
  };
  window.addEventListener("pointerdown", wake, { once: true });
  window.addEventListener("keydown", wake, { once: true });
  return () => {
    window.removeEventListener("pointerdown", wake);
    window.removeEventListener("keydown", wake);
  };
};

/** One soft "blip": a short rising tone that fades out. It is played once per new request. */
export const playNewLeadSound = (): void => {
  const audio = getContext();
  if (!audio) return;
  void audio.resume().then(() => {
    const now = audio.currentTime;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(420, now);
    tone.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.35, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    tone.connect(gain).connect(audio.destination);
    tone.start(now);
    tone.stop(now + 0.32);
  });
};
