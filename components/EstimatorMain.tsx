// LIVE PRODUCTION COMPONENT — renamed for clarity (was IPhoneEstimatorMockup.tsx)
"use client";

import { useState, useEffect, useRef, ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import Image from "next/image";
import { CloudArrowUpIcon, XMarkIcon, PhotoIcon, DevicePhoneMobileIcon, SparklesIcon, MicrophoneIcon } from "@heroicons/react/24/outline";
import { CANADIAN_POSTAL_CODE_REGEX } from "@/lib/validation/schemas";
import { getVisibleAssistantDescription, takeAssistantEstimatorHandoff, type PendingAssistantDescription } from "@/lib/assistant-visualizer-handoff";

interface EstimatorMainProps {
  onEstimateComplete: (result: any, photos: string[]) => void;
  userId?: string | undefined;
  isBlocked?: boolean;
  onBlocked?: () => void;
}

// Compress a File to a JPEG base64 string ≤ ~200 KB
async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.onload = (event) => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Image failed to load'));
      img.onload = () => {
            try {
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          const MAX_WIDTH = 1024;
          const scale = Math.min(1, MAX_WIDTH / img.width);
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL("image/jpeg", 0.75);
          resolve(compressed);
        } catch (err) {
          reject(err);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

const PROJECT_TYPES = [
  "Kitchen",
  "Bathroom",
  "Plumbing",
  "Electrical",
  "Roofing",
  "Flooring",
  "Painting",
  "Deck/Fence",
  "Drywall",
  "Landscaping",
  "Basement",
  "Other",
];

interface UploadedPhoto {
  id: string;
  file: File;
  preview: string;
  isExample?: boolean;
}

export function EstimatorMain({ onEstimateComplete, userId, isBlocked, onBlocked }: EstimatorMainProps) {
  const router = useRouter();
  const { isSignedIn, isLoaded, userId: clerkUserId } = useAuth();
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [description, setDescription] = useState("");
  const [assistantDescription, setAssistantDescription] = useState<PendingAssistantDescription | null>(null);
  const [appliedAssistantOwner, setAppliedAssistantOwner] = useState<string | null>(null);
  const [assistantError, setAssistantError] = useState("");
  const [projectType, setProjectType] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState("");
  const [error, setError] = useState("");
  const [guestMessage, setGuestMessage] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (!isLoaded) return;
    const receive = () => {
      try {
        const ownerId = isSignedIn ? clerkUserId ?? null : null;
        const result = takeAssistantEstimatorHandoff(sessionStorage, ownerId);
        if (result.status === "ready" && ownerId) {
          setAssistantDescription({ ownerId, description: result.description });
          setAssistantError("");
        } else {
          setAssistantDescription(null);
          setAssistantError("The assistant details are unavailable or belong to another account. You can enter them below.");
        }
      } catch {
        setAssistantDescription(null);
        setAssistantError("Could not read the assistant details in this browser. You can enter them below.");
      }
    };
    const url = new URL(window.location.href);
    if (url.searchParams.get("assistantEstimator") === "1") {
      receive();
      url.searchParams.delete("assistantEstimator");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    window.addEventListener("assistant-estimator-handoff", receive);
    return () => window.removeEventListener("assistant-estimator-handoff", receive);
  }, [isLoaded, isSignedIn, clerkUserId]);

  useEffect(() => {
    if (!isLoaded) return;
    setAssistantDescription((pending) =>
      pending && (!isSignedIn || pending.ownerId !== clerkUserId) ? null : pending,
    );
    if (appliedAssistantOwner && (!isSignedIn || clerkUserId !== appliedAssistantOwner)) {
      setDescription("");
      setAppliedAssistantOwner(null);
    }
  }, [isLoaded, isSignedIn, clerkUserId, appliedAssistantOwner]);

  const visibleAssistantDescription = getVisibleAssistantDescription(
    assistantDescription,
    isLoaded && isSignedIn ? clerkUserId ?? null : null,
  );
  const visibleDescription = appliedAssistantOwner
    ? getVisibleAssistantDescription(
        { ownerId: appliedAssistantOwner, description },
        isLoaded && isSignedIn ? clerkUserId ?? null : null,
      ) ?? ""
    : description;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const toggleVoiceInput = () => {
    if (typeof window === 'undefined') return;

    // Check if browser supports speech recognition
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    
    if (!SpeechRecognition) {
      alert('Voice input is not supported in your browser. Please try Chrome or Safari.');
      return;
    }

    if (isListening) {
      // Stop listening
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    // Start listening
    if (!recognitionRef.current) {
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;
      recognitionRef.current.lang = 'en-US';

      recognitionRef.current.onresult = (event: any) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += transcript + ' ';
          } else {
            interimTranscript += transcript;
          }
        }

        if (finalTranscript) {
          setDescription(prev => (prev + ' ' + finalTranscript).trim());
        }
      };

      recognitionRef.current.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
        if (event.error === 'no-speech') {
          alert('No speech detected. Please try again.');
        } else if (event.error === 'not-allowed') {
          alert('Microphone access denied. Please enable microphone permissions.');
        }
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }

    recognitionRef.current.start();
    setIsListening(true);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    const files = Array.from(e.dataTransfer.files).filter(file =>
      file.type.startsWith("image/")
    );
    
    addPhotos(files);
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    addPhotos(files);
  };

  const addPhotos = (files: File[]) => {
    if (photos.length + files.length > 3) {
      setError("Please upload up to 3 photos max");
      return;
    }

    const newPhotos: UploadedPhoto[] = files.map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      file,
      preview: URL.createObjectURL(file),
    }));

    setPhotos(prev => [...prev, ...newPhotos]);
    setError("");
  };

  const removePhoto = (id: string) => {
    setPhotos(prev => {
      const photo = prev.find(p => p.id === id);
      if (photo && !photo.isExample) {
        URL.revokeObjectURL(photo.preview);
      }
      return prev.filter(p => p.id !== id);
    });
  };

  const loadExample = () => {
    setDescription("My kitchen needs new cabinets, countertops, and backsplash. The appliances are staying. About 12ft x 10ft space.");
    setProjectType("Kitchen");
    setPostalCode("M5H 2N2");
    
    // Add example photo placeholder
    const examplePhoto: UploadedPhoto = {
      id: "example-1",
      file: new File([], "example-kitchen.jpg"),
      preview: "https://images.unsplash.com/photo-1556912167-f556f1f39fdf?w=400&h=300&fit=crop",
      isExample: true,
    };
    setPhotos([examplePhoto]);
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setGuestMessage("");

    // GUEST GATE — must be first check: do not call estimate API for unauthenticated users
    if (!isSignedIn) {
      // Save form data to sessionStorage so it can be restored after sign-in
      try {
        sessionStorage.setItem('estimate_form', JSON.stringify({ description: visibleDescription, projectType, postalCode }));
      } catch {
        // sessionStorage not available — ignore
      }
      setGuestMessage("Create a free account to get your AI estimate. No credit card needed.");
      return;
    }

    // Free-use gate: block if caller says so
    if (isBlocked) {
      onBlocked?.();
      return;
    }

    if (photos.length === 0 && !visibleDescription.trim()) {
      setError("Please upload at least one photo or provide a description");
      return;
    }

    if (!projectType) {
      setError("Please select a project type");
      return;
    }

    const trimmedPostalCode = postalCode.trim();
    if (trimmedPostalCode && !CANADIAN_POSTAL_CODE_REGEX.test(trimmedPostalCode)) {
      setError("Please enter a valid postal code like L1B 1E4.");
      return;
    }

    // Enforce max 3 photos before submit
    if (photos.filter(p => !p.isExample).length > 3) {
      setError("Please upload up to 3 photos max");
      return;
    }

    // Determine real (non-example) photos for count display
    const realPhotosForCount = photos.filter(p => !p.isExample);
    setIsLoading(true);
    setLoadingStage(realPhotosForCount.length > 0
      ? `Analyzing your ${realPhotosForCount.length} photo${realPhotosForCount.length !== 1 ? 's' : ''}...`
      : "Analyzing project details...");

    let photoBase64: string[] = [];
    try {
      // Filter out example photos and compress real photos before sending
      const realPhotos = realPhotosForCount;

      // Compress photos — fall back to sending description-only if compression fails
      if (realPhotos.length > 0) {
        try {
          photoBase64 = await Promise.all(
            realPhotos.map(photo => compressImage(photo.file))
          );
        } catch (compressErr) {
          console.warn("Photo compression failed, continuing without photos:", compressErr);
          setError("The photos could not be processed, so this estimate will use the description only.");
          setLoadingStage("Analyzing project details...");
        }
      }

      setLoadingStage("Checking local pricing...");

      // Abort after 90s so the UI never hangs forever
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90_000);

      let response: Response;
      try {
        response = await fetch("/api/estimate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            description: visibleDescription.trim(),
            photos: photoBase64,
            projectType,
            postalCode: postalCode.trim().toUpperCase(),
            userId,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        console.error("Estimate failed:", data);
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }

      setLoadingStage("Matching contractors...");
      
      // Small delay to show final stage
      await new Promise(resolve => setTimeout(resolve, 500));

      onEstimateComplete(data, photoBase64);
      
      // Scroll to results
      setTimeout(() => {
        document.getElementById('estimate-results')?.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }, 300);
    } catch (err: any) {
      console.error("Upload/estimate failed:", err);
      if (err?.name === 'AbortError') {
        setError("Analysis timed out. Try adding a description instead of (or alongside) a photo, then try again.");
      } else {
        setError("The estimate could not be generated. Please try again.");
      }
    } finally {
      setIsLoading(false);
      setLoadingStage("");
    }
  };

  return (
    <div className="rounded-2xl border border-rose-100 bg-white p-5 shadow-xl sm:p-7">
        {/* Header */}
        <div className="mb-4">
          <h2 className="text-xl font-bold text-slate-900">Start your estimate</h2>
          <p className="mt-1 text-sm text-slate-600">Add a photo or describe your project below.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 md:space-y-4">
          {/* Photo Upload Area - Big Drag & Drop */}
          <div>
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`
                border-2 border-dashed rounded-2xl p-4 text-center
                transition-all duration-200 relative min-h-[148px] flex flex-col items-center justify-center
                ${isDragging
                  ? "border-brand bg-rose-100"
                  : "border-rose-300 bg-rose-50"
                }
              `}
            >
              {/* Camera icon with background */}
              <div className="w-12 h-12 rounded-2xl bg-brand flex items-center justify-center mb-2 shadow-lg">
                <CloudArrowUpIcon className="w-7 h-7 text-white" />
              </div>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="min-h-11 rounded-xl bg-brand px-6 py-3 text-sm font-bold text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                Upload a Photo
              </button>
              <p className="mt-2 text-xs text-slate-600">Choose up to 3 photos or drag and drop them here.</p>
              
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                multiple
                onChange={handleFileInput}
                className="hidden"
                aria-label="Upload project photos"
              />
            </div>

            {/* Photo Thumbnails */}
            {photos.length > 0 && (
              <div className="grid grid-cols-5 gap-2 mt-3">
                {photos.map(photo => (
                  <div key={photo.id} className="relative group">
                    {photo.isExample && (
                      <div className="absolute top-0 left-0 bg-brand text-white text-[9px] font-bold px-1 py-0.5 rounded-br z-10">
                        Example
                      </div>
                    )}
                    <Image
                      src={photo.preview}
                      alt={photo.isExample ? "Example kitchen" : "Upload preview"}
                      width={80}
                      height={80}
                      className="w-full h-16 object-cover rounded-lg border-2 border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePhoto(photo.id);
                      }}
                      className="absolute -top-2 -right-2 flex h-11 w-11 items-center justify-center rounded-full text-white"
                      aria-label="Remove photo"
                    >
                      <XMarkIcon className="h-6 w-6 rounded-full bg-red-600 p-1 shadow-lg" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Description - Compact for mobile */}
          <div>
            {assistantError && <p role="alert" className="mb-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{assistantError}</p>}
            {visibleAssistantDescription && (
              <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
                <p className="font-semibold text-brand">Project details from your assistant</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{visibleAssistantDescription}</p>
                <p className="mt-1 text-xs text-slate-600">Review these details and add photos here if needed. No estimate is requested automatically.</p>
                <button type="button" onClick={() => { setDescription(visibleAssistantDescription); setAppliedAssistantOwner(assistantDescription?.ownerId ?? null); setAssistantDescription(null); }} className="mt-2 font-semibold text-brand underline">{visibleDescription ? "Replace my description" : "Use these details"}</button>
                <button type="button" onClick={() => setAssistantDescription(null)} className="ml-4 mt-2 text-slate-600 underline">Dismiss</button>
              </div>
            )}
            <label htmlFor="description" className="block text-xs md:text-sm font-bold text-slate-900 mb-1.5 md:mb-2 flex items-center gap-1.5">
              Describe your project <span className="font-normal text-slate-500">(optional with a photo)</span>
            </label>
            <div className="relative">
              <textarea
                id="description"
                value={visibleDescription}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Examples:
• Patch a drywall hole (about 6 inches)
• Replace bathtub + tile (small bathroom)
• Install 6 potlights in living room"
                rows={4}
                className="w-full px-3 py-2 md:py-3 border-2 border-slate-300 rounded-lg md:rounded-xl focus:border-orange-500 
                         focus:ring-2 focus:ring-orange-200 outline-none transition-all text-slate-900 text-base
                         placeholder:text-slate-400 resize-none"
              />
            </div>
            <button
              type="button"
              onClick={toggleVoiceInput}
              className="mt-2 text-xs text-slate-600 hover:text-orange-600 underline flex items-center gap-1"
            >
              <MicrophoneIcon className="w-4 h-4" />
              {isListening ? 'Stop voice input' : 'Prefer to talk? Use voice'}
            </button>
            {isListening && (
              <p className="text-xs text-red-600 mt-1 font-semibold animate-pulse">
                🎤 Listening... Speak your project description
              </p>
            )}
          </div>

          {/* Project Type */}
          <div>
            <label htmlFor="projectType" className="block text-xs md:text-sm font-bold text-slate-900 mb-1.5 md:mb-2 flex items-center gap-1.5">
              Project Type <span className="text-red-500">*</span>
            </label>
            <select
              id="projectType"
              value={projectType}
              onChange={(e) => setProjectType(e.target.value)}
              required
              className="w-full px-3 py-2 md:py-2.5 border-2 border-slate-300 rounded-lg focus:border-orange-500 
                       focus:ring-2 focus:ring-orange-200 outline-none transition-all text-slate-900 text-base
                       bg-white cursor-pointer"
            >
              <option value="">Select project type...</option>
              {PROJECT_TYPES.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>

          {/* Postal Code */}
          <div>
            <label htmlFor="postalCode" className="block text-xs font-bold text-slate-700 mb-1">
              Postal Code <span className="text-slate-400 font-normal">(optional, for GTA pricing)</span>
            </label>
            <input
              id="postalCode"
              type="text"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value.toUpperCase())}
              placeholder="M5H 2N2"
              maxLength={7}
              className="w-full px-3 py-2 md:py-2.5 border-2 border-slate-300 rounded-lg focus:border-orange-500 
                       focus:ring-2 focus:ring-orange-200 outline-none transition-all text-slate-900 text-base
                       placeholder:text-slate-400"
            />
          </div>

          {/* Guest Sign-In Prompt */}
          {guestMessage && (
            <div className="bg-orange-50 border-2 border-orange-300 rounded-lg p-3">
              <p className="text-sm text-slate-800 font-semibold mb-2">{guestMessage}</p>
              <button
                type="button"
                onClick={() => {
                  const redirectPath = typeof window !== 'undefined'
                    ? window.location.pathname + window.location.search
                    : '/';
                  router.push(`/sign-in?redirect_url=${encodeURIComponent(redirectPath)}`);
                }}
                className="w-full bg-brand hover:bg-brand-dark text-white font-bold py-2.5 px-4 rounded-lg text-sm
                         transition-all shadow-md"
              >
                Sign In / Create Free Account
              </button>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="bg-red-50 border-2 border-red-200 rounded-lg p-2.5">
              <p className="text-xs text-red-700 font-semibold">{error}</p>
            </div>
          )}

          {/* Submit Button - Smaller on mobile */}
          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-brand hover:bg-brand-dark text-white font-bold py-3 md:py-4 px-4 md:px-6 rounded-lg md:rounded-xl text-sm md:text-base
                     transition-all transform hover:scale-[1.02] disabled:opacity-50 
                     disabled:cursor-not-allowed disabled:transform-none shadow-lg md:shadow-xl
                     focus:outline-none focus:ring-4 focus:ring-orange-300"
          >
            {isLoading ? (
              <span className="flex flex-col items-center justify-center gap-2">
                <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                <span className="font-bold">{loadingStage}</span>
                <span className="text-xs opacity-75">This takes just 10-15 seconds...</span>
              </span>
            ) : (
              <span className="flex items-center justify-center gap-2">
                <SparklesIcon className="w-5 h-5" />
                Get My Estimate
              </span>
            )}
          </button>

          {/* Enhanced Reassurance Microcopy */}
          <div className="text-center space-y-1">
            <p className="text-xs text-slate-600 font-medium">
              Sign in to generate your estimate. No credit card required.
            </p>
            <p className="text-xs text-slate-500">
              Contractors won't see your info until you choose to share it
            </p>
          </div>
        </form>
    </div>
  );
}
