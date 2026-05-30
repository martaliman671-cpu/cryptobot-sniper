"use client";

import { useCallback, useEffect, useRef } from "react";

const DEFAULT_SOUND_URL = "/sounds/yandeks_-_Zvuk_zakaza_YAndeks_Taksi_78302540.mp3";
const FALLBACK_PATTERN_INTERVAL_MS = 1_650;

export function useLoopingAlertSound(isActive: boolean, soundUrl: string = DEFAULT_SOUND_URL) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const interactionHandlerRef = useRef<(() => void) | null>(null);

  const stopFallback = useCallback(() => {
    if (fallbackTimerRef.current != null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const stopAllPlayback = useCallback(() => {
    stopFallback();
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
  }, [stopFallback]);

  const playFallbackToneBurst = useCallback(() => {
    const AudioContextCtor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;

    const context = audioContextRef.current ?? new AudioContextCtor();
    audioContextRef.current = context;
    void context.resume().catch(() => {});

    const startAt = context.currentTime + 0.02;
    const notes: Array<{ frequency: number; duration: number; offset: number }> = [
      { frequency: 784, duration: 0.12, offset: 0 },
      { frequency: 988, duration: 0.12, offset: 0.16 },
      { frequency: 784, duration: 0.12, offset: 0.34 },
    ];

    for (const note of notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = note.frequency;
      gain.gain.setValueAtTime(0.0001, startAt + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.08, startAt + note.offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + note.offset + note.duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt + note.offset);
      oscillator.stop(startAt + note.offset + note.duration + 0.02);
    }
  }, []);

  const ensureFallbackLoop = useCallback(() => {
    if (fallbackTimerRef.current != null) return;
    playFallbackToneBurst();
    fallbackTimerRef.current = window.setInterval(() => {
      playFallbackToneBurst();
    }, FALLBACK_PATTERN_INTERVAL_MS);
  }, [playFallbackToneBurst]);

  useEffect(() => {
    if (typeof Audio === "undefined") return;

    const audio = audioRef.current ?? new Audio(soundUrl);
    audio.loop = true;
    audio.volume = 0.75;
    audio.preload = "auto";
    audioRef.current = audio;

    if (!isActive) {
      stopAllPlayback();
      return;
    }

    const tryStart = () => {
      const currentAudio = audioRef.current;
      if (!currentAudio) return;

      const playPromise = currentAudio.play();
      if (!playPromise || typeof playPromise.then !== "function") {
        ensureFallbackLoop();
        return;
      }

      playPromise
        .then(() => {
          stopFallback();
        })
        .catch(() => {
          ensureFallbackLoop();
        });
    };

    tryStart();

    if (!interactionHandlerRef.current) {
      interactionHandlerRef.current = () => {
        if (!isActive) return;
        tryStart();
      };
    }

    const interactionHandler = interactionHandlerRef.current;
    window.addEventListener("pointerdown", interactionHandler, { passive: true });
    window.addEventListener("keydown", interactionHandler);

    return () => {
      window.removeEventListener("pointerdown", interactionHandler);
      window.removeEventListener("keydown", interactionHandler);
    };
  }, [ensureFallbackLoop, isActive, soundUrl, stopAllPlayback, stopFallback]);

  useEffect(() => {
    return () => {
      stopAllPlayback();
      const audio = audioRef.current;
      audioRef.current = null;
      if (audio) {
        audio.src = "";
      }
      void audioContextRef.current?.close().catch(() => {});
      audioContextRef.current = null;
      interactionHandlerRef.current = null;
    };
  }, [stopAllPlayback]);
}
