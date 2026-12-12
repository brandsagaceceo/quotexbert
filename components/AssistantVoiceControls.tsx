"use client";

import { useEffect, useRef, useState } from "react";

interface RecognitionResult {
  isFinal: boolean;
  [index: number]: { transcript: string } | undefined;
}

interface RecognitionEvent {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResult | undefined };
}

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionConstructor = new () => BrowserRecognition;

interface Props {
  input: string;
  onInputChange: (value: string) => void;
  latestReply: string;
  disabled: boolean;
}

export default function AssistantVoiceControls({
  input,
  onInputChange,
  latestReply,
  disabled,
}: Props) {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef<BrowserRecognition | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  function stopListening() {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    }
    setListening(false);
  }

  function stopSpeaking() {
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      utteranceRef.current = null;
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }

  useEffect(() => () => {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    }
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      window.speechSynthesis.cancel();
    }
  }, []);

  useEffect(() => {
    if (!disabled || !recognitionRef.current) return;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.abort();
    setListening(false);
  }, [disabled]);

  function startListening() {
    setError("");
    const candidate: unknown = Reflect.get(window, "SpeechRecognition") || Reflect.get(window, "webkitSpeechRecognition");
    if (typeof candidate !== "function") {
      setError("Voice input is not supported by this browser.");
      return;
    }
    const Recognition = candidate as RecognitionConstructor;
    let recognition: BrowserRecognition;
    try {
      recognition = new Recognition();
    } catch {
      setError("Voice input could not start. Check microphone permissions or type instead.");
      return;
    }
    recognitionRef.current = recognition;
    recognition.lang = "en-CA";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      const parts: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        if (result?.isFinal && result[0]?.transcript.trim()) {
          parts.push(result[0].transcript.trim());
        }
      }
      if (!parts.length) return;
      const next = [inputRef.current.trim(), ...parts].filter(Boolean).join(" ");
      if (next.length > 1200) {
        setError("The transcription would exceed the message limit. Shorten your message and try again.");
        return;
      }
      inputRef.current = next;
      onInputChange(next);
    };
    recognition.onerror = () => {
      if (recognitionRef.current !== recognition) return;
      setError("Voice input failed or microphone permission was denied. You can type instead.");
      recognitionRef.current = null;
      setListening(false);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
    };
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setError("Voice input could not start. Check microphone permissions or type instead.");
    }
  }

  function readReply() {
    setError("");
    if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
      setError("Spoken replies are not supported by this browser.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(latestReply);
    utterance.lang = "en-CA";
    utterance.onend = () => {
      utteranceRef.current = null;
      setSpeaking(false);
    };
    utterance.onerror = () => {
      utteranceRef.current = null;
      setSpeaking(false);
      setError("The browser could not read this reply aloud.");
    };
    utteranceRef.current = utterance;
    try {
      window.speechSynthesis.speak(utterance);
      setSpeaking(true);
    } catch {
      utteranceRef.current = null;
      setError("The browser could not read this reply aloud.");
    }
  }

  return (
    <div className="mb-2 space-y-2 text-xs text-slate-600">
      <p>Voice input may be processed by your browser&apos;s speech provider. Review the text before sending; spoken replies may be heard nearby.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!listening && (disabled || speaking)} onClick={listening ? stopListening : startListening} className="rounded border px-2 py-1 font-semibold text-brand disabled:opacity-50">
          {listening ? "Stop voice input" : "Start voice input"}
        </button>
        <button type="button" disabled={!speaking && (!latestReply || disabled || listening)} onClick={speaking ? stopSpeaking : readReply} className="rounded border px-2 py-1 font-semibold text-brand disabled:opacity-50">
          {speaking ? "Stop reading" : "Read latest reply"}
        </button>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>
  );
}
