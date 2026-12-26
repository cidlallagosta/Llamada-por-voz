import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  results: SpeechRecognitionResultListLike;
  resultIndex: number;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function setMediaSessionState(state: 'playing' | 'paused' | 'none'): void {
  if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore on browsers without writable mediaSession state
    }
  }
}

export function speakSpanish(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    setMediaSessionState('playing');
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-ES';
    utterance.rate = 1.0;
    utterance.onend = () => setMediaSessionState('none');
    utterance.onerror = () => setMediaSessionState('none');
    const voices = window.speechSynthesis.getVoices();
    const esVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('es-es')) ??
      voices.find((v) => v.lang.toLowerCase().startsWith('es'));
    if (esVoice) {
      utterance.voice = esVoice;
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    setMediaSessionState('none');
  }
}

interface UseVoiceDialerOptions {
  onFinalTranscript: (transcript: string) => void;
}

export function useVoiceDialer({ onFinalTranscript }: UseVoiceDialerOptions) {
  const [isSupported] = useState<boolean>(() => getSpeechRecognitionConstructor() !== null);
  const [isListening, setIsListening] = useState(false);
  const [isSpeechActive, setIsSpeechActive] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  const settledRef = useRef(false);

  useEffect(() => {
    onFinalRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore if already stopped
      }
    }
    setMediaSessionState('none');
    setIsListening(false);
    setIsSpeechActive(false);
  }, []);

  const releaseMicrophoneAndSpeech = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    setMediaSessionState('none');
    setIsListening(false);
    setIsSpeechActive(false);
  }, []);

  const startListening = useCallback((): boolean => {
    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      setErrorCode('unsupported');
      return false;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }

    setErrorCode(null);
    setInterimTranscript('');
    settledRef.current = false;

    const recognition = new Recognition();
    recognition.lang = 'es-ES';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
      setMediaSessionState('playing');
      setIsListening(true);
      setIsSpeechActive(false);
    };

    recognition.onspeechstart = () => {
      setIsSpeechActive(true);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      let finalText = '';

      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalText += `${text} `;
        } else {
          interim += `${text} `;
        }
      }

      const displayInterim = (finalText || interim).trim();
      setInterimTranscript(displayInterim);

      if (finalText.trim() && !settledRef.current) {
        settledRef.current = true;
        setIsListening(false);
        setIsSpeechActive(false);
        onFinalRef.current(finalText.trim());
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      setIsListening(false);
      setIsSpeechActive(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setErrorCode('not-allowed');
      } else if (event.error === 'no-speech') {
        setErrorCode('no-speech');
      } else if (event.error !== 'aborted') {
        setErrorCode(event.error || 'unknown');
      }
    };

    recognition.onend = () => {
      setMediaSessionState('none');
      setIsListening(false);
      setIsSpeechActive(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      return true;
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      return false;
    }
  }, []);

  // Release mic and speech immediately when head unit suspends / screen turns off (ACC OFF)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        releaseMicrophoneAndSpeech();
      }
    };
    const handlePageHide = () => {
      releaseMicrophoneAndSpeech();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      releaseMicrophoneAndSpeech();
    };
  }, [releaseMicrophoneAndSpeech]);

  return {
    isSupported,
    isListening,
    isSpeechActive,
    interimTranscript,
    errorCode,
    startListening,
    stopListening,
    clearError: () => setErrorCode(null),
  };
}
