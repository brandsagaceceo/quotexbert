// LIVE PRODUCTION ROUTE — /create-lead
// Homeowner job posting form. Edit THIS file for job creation form changes.
"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter } from "next/navigation";
import Link from "next/link";
import PhotoUploadFixed from "@/components/PhotoUploadFixed";
import { submitLead } from "@/app/actions/submitLead";
import { SIMPLE_CATEGORIES } from "@/lib/categories";
import { Sparkles, CheckCircle, AlertCircle, Users } from "lucide-react";
import { CANADIAN_POSTAL_CODE_REGEX } from "@/lib/validation/schemas";
import { HOMEOWNER_TRUST_SIGNAL } from "@/lib/founding-contractor-config";
import { privatePhotoPath } from "@/lib/private-photo-path";

type ProjectFormData = {
  title: string;
  description: string;
  category: string;
  budget: string;
  city: string;
  province: string;
  zipCode: string;
  aiEstimateId: string;
  estimateHandoffId: string;
  estimateSummary?: { scope: unknown[]; lineItems: unknown[] } | null;
};

export default function CreateLeadPage() {
  const { authUser: user } = useAuth();
  const router = useRouter();
  const [formData, setFormData] = useState<ProjectFormData>({
    title: "",
    description: "",
    category: "",
    budget: "",
    city: "",
    province: "ON",
    zipCode: "",
    aiEstimateId: "",
    estimateHandoffId: ""
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [approvePhotosForPublication, setApprovePhotosForPublication] =
    useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [postedJobId, setPostedJobId] = useState<string | null>(null);
  const [hasPendingEstimate, setHasPendingEstimate] = useState(false);
  const [estimatePhotosPending, setEstimatePhotosPending] = useState(false);
  const loadedSavedData = useRef(false);
  const draftBlocksEstimate = useRef(false);
  const uploadingEstimatePhotos = useRef(false);
  const submissionInFlight = useRef(false);

  // Function to determine category from description
  const detectCategoryFromDescription = (description: string): string => {
    const desc = description.toLowerCase();
    if (desc.includes('kitchen') || desc.includes('cabinets') || desc.includes('countertop') || desc.includes('basement') || desc.includes('bathroom') || desc.includes('shower') || desc.includes('roof') || desc.includes('siding')) return 'Renovation';
    if (desc.includes('plumb') || desc.includes('pipe') || desc.includes('drain') || desc.includes('toilet') || desc.includes('faucet') || desc.includes('water heater')) return 'Plumbing';
    if (desc.includes('electric') || desc.includes('wiring') || desc.includes('outlet') || desc.includes('lighting') || desc.includes('smart home') || desc.includes('security')) return 'Electrical';
    if (desc.includes('floor') || desc.includes('carpet') || desc.includes('tile') || desc.includes('hardwood')) return 'Flooring';
    if (desc.includes('paint')) return 'Painting';
    if (desc.includes('hvac') || desc.includes('heating') || desc.includes('cooling') || desc.includes('air condition') || desc.includes('furnace')) return 'HVAC';
    if (desc.includes('landscape') || desc.includes('garden') || desc.includes('yard') || desc.includes('lawn') || desc.includes('snow')) return 'Landscaping';
    if (desc.includes('clean') || desc.includes('wash') || desc.includes('duct')) return 'Cleaning';
    if (desc.includes('mov') || desc.includes('haul') || desc.includes('junk') || desc.includes('demol')) return 'Moving';
    if (desc.includes('handyman') || desc.includes('repair') || desc.includes('fix') || desc.includes('mount') || desc.includes('assembly')) return 'Handyman';
    return 'Other';
  };

  // Load estimate data on component mount
  useEffect(() => {
    if (loadedSavedData.current) return;
    loadedSavedData.current = true;
    // First, try to restore any previously saved form data (from interrupted session)
    const savedFormData = localStorage.getItem('create_lead_draft');
    const savedPhotos = localStorage.getItem('create_lead_draft_photos');
    let estimateData = localStorage.getItem('estimate_data');
    let estimatePhotos = localStorage.getItem('estimate_photos');
    const hasSavedDraft = Boolean(savedFormData || savedPhotos);
    let draftHandoffId: unknown;
    let estimate: { projectDescription?: string; min?: number; max?: number; aiEstimateId?: string; handoffId?: string; handoffPhotos?: unknown; scope?: unknown; lineItems?: unknown } | null = null;
    if (estimateData) {
      try {
        estimate = JSON.parse(estimateData);
        if (!estimate || typeof estimate !== 'object' || Array.isArray(estimate) ||
            typeof estimate.projectDescription !== 'string' || !estimate.projectDescription.trim()) {
          throw new Error('Invalid saved estimate');
        }
        if ('handoffPhotos' in estimate) {
          if (!Array.isArray(estimate.handoffPhotos) ||
              !estimate.handoffPhotos.every((photo) => typeof photo === 'string')) {
            throw new Error('Invalid saved estimate photos');
          }
          estimatePhotos = JSON.stringify(estimate.handoffPhotos);
        }
        if ((estimate.scope !== undefined && !Array.isArray(estimate.scope)) ||
            (estimate.lineItems !== undefined && !Array.isArray(estimate.lineItems))) {
          throw new Error('Invalid saved estimate scope');
        }
      } catch (error) {
        estimate = null;
        draftBlocksEstimate.current = true;
        console.error('Error loading estimate data:', error);
        setError('Saved estimate data could not be loaded. It remains in this browser.');
      }
    }
    
    if (savedFormData) {
      try {
        const draft = JSON.parse(savedFormData);
        draftHandoffId = draft.estimateHandoffId;
        setFormData(draft);
        
        // Show notification that data was restored
        setSuccessMessage("✓ Your previous form data has been restored!");
        setTimeout(() => setSuccessMessage(""), 5000);
      } catch (error) {
        console.error('Error loading saved form data:', error);
      }
    }
    const sameHandoff = typeof draftHandoffId === 'string' && draftHandoffId.length > 0 &&
      draftHandoffId === estimate?.handoffId;
    draftBlocksEstimate.current = Boolean(estimateData && !estimate) || (hasSavedDraft && !sameHandoff);
    setHasPendingEstimate(Boolean(draftBlocksEstimate.current && estimateData));
    
    if (savedPhotos) {
      try {
        const photoUrls = JSON.parse(savedPhotos);
        setPhotos(photoUrls);
      } catch (error) {
        console.error('Error loading saved photos:', error);
      }
    }
    // Then check for estimate data from the AI estimator (only if no saved form data)
    if (estimate && !hasSavedDraft) {
      try {
        if (estimatePhotos && !estimate.handoffId) {
          estimate.handoffId = crypto.randomUUID();
          estimateData = JSON.stringify(estimate);
          localStorage.setItem('estimate_data', estimateData);
        }
        
        // Pre-fill form with estimate data
        const description = estimate.projectDescription;
        if (typeof description === 'string' && description) {
          const detectedCategory = detectCategoryFromDescription(description);
          
          setFormData(prev => ({
            ...prev,
            title: description.length > 50
              ? description.substring(0, 50) + '...'
              : description,
            description,
            category: detectedCategory,
            budget: estimate.min && estimate.max 
              ? `$${estimate.min.toLocaleString()} - $${estimate.max.toLocaleString()}`
              : "",
            aiEstimateId: typeof estimate.aiEstimateId === "string" ? estimate.aiEstimateId : "",
            estimateHandoffId: estimate.handoffId || "",
            estimateSummary: estimate.scope !== undefined || estimate.lineItems !== undefined
              ? { scope: Array.isArray(estimate.scope) ? estimate.scope : [], lineItems: Array.isArray(estimate.lineItems) ? estimate.lineItems : [] }
              : null,
          }));
        }
        
        if (!estimatePhotos) {
          localStorage.removeItem('estimate_data');
        }
      } catch (error) {
        console.error('Error loading estimate data:', error);
        draftBlocksEstimate.current = true;
        setError('Saved estimate data could not be prepared. It remains in this browser.');
      }
    }
    if (estimateData && estimatePhotos && !draftBlocksEstimate.current) {
      setEstimatePhotosPending(true);
    }
  }, []);

  useEffect(() => {
    if (!user?.id || draftBlocksEstimate.current || uploadingEstimatePhotos.current) return;
    const estimateData = localStorage.getItem('estimate_data');
    if (!estimateData) return;

    try {
      const estimate = JSON.parse(estimateData);
      const embeddedPhotos = Object.prototype.hasOwnProperty.call(estimate, 'handoffPhotos');
      const estimatePhotos = embeddedPhotos
        ? JSON.stringify(estimate.handoffPhotos)
        : localStorage.getItem('estimate_photos');
      if (!estimatePhotos) return;
      const photosArray = JSON.parse(estimatePhotos);
      if (!Array.isArray(photosArray) || photosArray.some((photo) => typeof photo !== 'string')) {
        throw new Error('Invalid saved estimate photos');
      }

      uploadingEstimatePhotos.current = true;
      uploadBase64Photos(photosArray)
        .then((uploadedUrls) => {
          if (localStorage.getItem('estimate_data') !== estimateData ||
              (!embeddedPhotos && localStorage.getItem('estimate_photos') !== estimatePhotos)) {
            setError('The waiting estimate changed during upload. Refresh before saving or posting.');
            return;
          }
          const draftPhotos: unknown = JSON.parse(localStorage.getItem('create_lead_draft_photos') || '[]');
          if (!Array.isArray(draftPhotos) || !draftPhotos.every((photo) => typeof photo === 'string')) {
            throw new Error('Invalid saved draft photos');
          }
          localStorage.setItem('create_lead_draft_photos', JSON.stringify(Array.from(new Set([...draftPhotos, ...uploadedUrls]))));
          setPhotos((previous) => Array.from(new Set([...previous, ...uploadedUrls])));
          localStorage.removeItem('estimate_data');
          if (!embeddedPhotos) localStorage.removeItem('estimate_photos');
          setEstimatePhotosPending(false);
        })
        .catch((error) => {
          console.error('Error uploading estimate photos:', error);
          setError('Your estimate photos were not attached. Refresh this page to retry before saving or posting.');
        })
        .finally(() => {
          uploadingEstimatePhotos.current = false;
        });
    } catch (error) {
      console.error('Error loading estimate photos:', error);
      setError('Saved estimate photos could not be loaded.');
    }
  }, [user?.id]);

  // Auto-save form data to localStorage whenever it changes (for session recovery)
  useEffect(() => {
    // Only save if user has started filling out the form
    const hasData = formData.title || formData.description || formData.category || formData.budget || formData.zipCode;
    
    if (hasData) {
      localStorage.setItem('create_lead_draft', JSON.stringify(formData));
    }
  }, [formData]);

  // Auto-save photos to localStorage
  useEffect(() => {
    if (photos.length > 0) {
      localStorage.setItem('create_lead_draft_photos', JSON.stringify(photos));
    }
  }, [photos]);

  // Function to upload base64 photos to storage
  const uploadBase64Photos = async (base64Photos: string[]) => {
    if (!user?.id) throw new Error('Authentication required to upload estimate photos');

    const uploadedUrls = await Promise.all(base64Photos.map(async (base64, index) => {
      if (privatePhotoPath(base64)) return base64;
      const response = await fetch(base64);
      const blob = await response.blob();
      const file = new File([blob], `estimate-photo-${index + 1}.jpg`, {
        type: blob.type || 'image/jpeg',
      });
      const formData = new FormData();
      formData.append('photos', file);
      formData.append('type', 'leads');

      const uploadResponse = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const result = await uploadResponse.json();
      if (!uploadResponse.ok) {
        throw new Error(result.error || `Failed to upload photo ${index + 1}`);
      }

      const uploadedUrl = result.files?.[0] || result.url;
      if (!uploadedUrl) {
        throw new Error(`Upload returned no URL for photo ${index + 1}`);
      }
      return uploadedUrl as string;
    }));

    return uploadedUrls;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submissionInFlight.current) return;
    if (estimatePhotosPending) {
      setError("Wait for your estimate photos to finish uploading, or refresh to retry.");
      return;
    }
    if (photos.length > 0 && !approvePhotosForPublication) {
      setError("Approve sharing the attached photos with contractors, or remove them before posting.");
      return;
    }

    
    if (!user) {
      setError("You must be signed in to create a lead");
      return;
    }

    // Clear previous errors
    setError("");
    setFieldErrors({});
    setSuccessMessage("");

    // Validate required fields
    const errors: Record<string, string> = {};
    if (!formData.title.trim()) errors.title = "Project title is required";
    if (!formData.category) errors.category = "Please select a category";
    if (!formData.description.trim()) errors.description = "Project description is required";
    if (!formData.city.trim()) errors.city = "City or location is required";
    if (!formData.province) errors.province = "Province is required";
    const normalizedZipCode = formData.zipCode.trim().toUpperCase();
    if (normalizedZipCode && !CANADIAN_POSTAL_CODE_REGEX.test(normalizedZipCode)) {
      errors.zipCode = "Please enter a valid postal code like L1B 1E4.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Please correct the errors below");
      return;
    }

    submissionInFlight.current = true;
    setIsSubmitting(true);
    setError("");

    try {
      const submitFormData = new FormData();
      submitFormData.append("title", formData.title);
      submitFormData.append("projectType", formData.category);
      submitFormData.append("description", formData.description);
      submitFormData.append("budget", formData.budget);
      submitFormData.append("city", formData.city.trim());
      submitFormData.append("province", formData.province);
      submitFormData.append("postalCode", normalizedZipCode);
      submitFormData.append("photos", JSON.stringify(photos));
      submitFormData.append(
        "approvePhotosForPublication",
        approvePhotosForPublication ? "true" : "false",
      );
      // Pass the user ID to ensure server action has it
      submitFormData.append("userId", user.id);
      
      let result: {
        success: boolean;
        error?: string;
        code?: string;
        leadId?: string;
        alreadyPublished?: boolean;
        fieldErrors?: Record<string, string>;
        requestId?: string;
      };
      if (formData.aiEstimateId) {
        const response = await fetch(
          `/api/ai-estimates/${encodeURIComponent(formData.aiEstimateId)}/post`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              photos,
              approvePhotosForPublication,
              jobDetails: {
                title: formData.title,
                description: formData.description,
                category: formData.category,
                city: formData.city,
                province: formData.province,
                zipCode: normalizedZipCode,
                budget: formData.budget,
              },
            }),
          },
        );
        const responseData: unknown = await response.json();
        const payload =
          responseData && typeof responseData === "object" && !Array.isArray(responseData)
            ? responseData as Record<string, unknown>
            : {};
        const leadId =
          payload.lead && typeof payload.lead === "object" &&
          "id" in payload.lead && typeof payload.lead.id === "string"
            ? payload.lead.id
            : null;
        result = {
          success: response.ok && payload.success === true,
          ...(typeof payload.error === "string"
            ? { error: payload.error }
            : !response.ok
              ? { error: "Failed to create lead. Please try again." }
              : {}),
          ...(response.status === 401 ? { code: "SESSION_EXPIRED" } : {}),
          ...(leadId ? { leadId } : {}),
          ...(payload.alreadyPublished === true ? { alreadyPublished: true } : {}),
        };
      } else {
        result = await submitLead(submitFormData);
      }

      if (result.success) {
        setPostedJobId(typeof result.leadId === "string" ? result.leadId : null);
        setSuccessMessage(
          result.alreadyPublished
            ? "Your project is already live on the Job Board."
            : "Your project is live on the Job Board.",
        );

        if (!result.alreadyPublished) {
          // Track Lead event in Meta Pixel (Requirement 3)
          try {
            const { trackLead } = await import("@/lib/metaPixel");
            trackLead(formData.budget || "$5,000", formData.category, result.leadId || `lead_${Date.now()}`);
          } catch (trackErr) {
            console.error("Meta Pixel Lead tracking failed:", trackErr);
          }

          // Track Clarity event for successful lead creation
          if (typeof window !== 'undefined' && (window as any).clarity) {
            (window as any).clarity('event', 'lead_created_success', {
              hasPhotos: photos.length > 0,
              photoCount: photos.length,
              hasDescription: formData.description.length > 0,
              requestId: result.requestId
            });
          }
        }
        
        // Clear form
        setFormData({
          title: "",
          description: "",
          category: "",
          budget: "",
          city: "",
          province: "ON",
          zipCode: "",
          aiEstimateId: "",
          estimateHandoffId: ""
        });
        setPhotos([]);
        setApprovePhotosForPublication(false);
        
        // Clear saved draft from localStorage
        localStorage.removeItem('create_lead_draft');
        localStorage.removeItem('create_lead_draft_photos');
        
      } else {
        console.error("Lead submission failed:", result);
        
        // Track Clarity event for lead creation errors
        if (typeof window !== 'undefined' && (window as any).clarity) {
          (window as any).clarity('event', 'lead_creation_error', {
            errorCode: result.code || 'UNKNOWN',
            errorMessage: result.error,
            requestId: result.requestId,
            hasFieldErrors: !!(result.fieldErrors && Object.keys(result.fieldErrors).length > 0),
            fieldErrorCount: result.fieldErrors ? Object.keys(result.fieldErrors).length : 0
          });
        }
        
        // Handle field-specific errors
        let errorMessage: string;
        
        if (result.fieldErrors && Object.keys(result.fieldErrors).length > 0) {
          setFieldErrors(result.fieldErrors);
          
          // Build detailed error message from field errors
          const fieldErrorMessages = Object.entries(result.fieldErrors)
            .map(([field, msg]) => {
              const fieldName = field === 'postalCode' ? 'Postal Code' : 
                               field === 'projectType' ? 'Project Type' :
                               field.charAt(0).toUpperCase() + field.slice(1);
              return `${fieldName}: ${msg}`;
            })
            .join('; ');
          
          errorMessage = fieldErrorMessages;
        } else {
          errorMessage = result.error || "Failed to create lead. Please try again.";
        }
        
        // Display error message with requestId for support
        if (result.requestId) {
          errorMessage += `\n\nSave this ID for support: ${result.requestId}`;
        }
        
        setError(errorMessage);
        
        // Log to console for debugging
        if (process.env.NODE_ENV === 'development') {
          console.error('Lead creation failed:', {
            error: result.error,
            code: result.code,
            requestId: result.requestId,
            fieldErrors: result.fieldErrors
          });
        }
      }
    } catch (error) {
      console.error("Error creating lead:", error);
      
      // Provide helpful error messages
      if (error instanceof Error) {
        if (error.message.includes('authentication') || error.message.includes('sign in')) {
          setError("Session expired. Please refresh the page or sign in again.");
        } else if (error.message.includes('network') || error.message.includes('fetch')) {
          setError("Network error. Please check your connection and try again.");
        } else if (error.message.includes('clerk') || error.message.includes('user')) {
          setError("Authentication error. Please refresh the page and try again.");
        } else {
          setError(`Error: ${error.message}`);
        }
      } else {
        setError("An unexpected error occurred. Please refresh the page and try again.");
      }
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  const clearDraft = () => {
    if (estimatePhotosPending) {
      setError("Wait for your estimate photos to finish uploading, or refresh to retry.");
      return;
    }
    const message = hasPendingEstimate
      ? "Clear your saved draft and its photos to use the waiting estimate? This cannot be undone."
      : "Are you sure you want to clear your saved form data and start fresh?";
    if (confirm(message)) {
      localStorage.removeItem('create_lead_draft');
      localStorage.removeItem('create_lead_draft_photos');
      if (hasPendingEstimate) {
        window.location.reload();
        return;
      }
      setFormData({
        title: "",
        description: "",
        category: "",
        budget: "",
        city: "",
        province: "ON",
        zipCode: "",
        aiEstimateId: "",
        estimateHandoffId: ""
      });
      setPhotos([]);
      setSuccessMessage("Draft cleared! Starting fresh.");
      setTimeout(() => setSuccessMessage(""), 3000);
    }
  };

  // Save project privately to the homeowner's profile (no job board posting, no notifications)
  const handleSaveToProfile = async () => {
    if (estimatePhotosPending) {
      setError("Wait for your estimate photos to finish uploading, or refresh to retry.");
      return;
    }
    if (!user) {
      setError("You must be signed in to save a project.");
      return;
    }

    setError("");
    setFieldErrors({});

    const errors: Record<string, string> = {};
    if (!formData.title.trim()) errors.title = "Project title is required";
    if (!formData.description.trim()) errors.description = "Project description is required";

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Please add a title and description before saving.");
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch("/api/saved-projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: formData.title.trim(),
          description: formData.description.trim(),
          category: formData.category || "general",
          city: formData.city.trim() || null,
          province: formData.province || null,
          zipCode: formData.zipCode.trim().toUpperCase() || null,
          budget: formData.budget || null,
          photos,
          aiEstimateId: formData.aiEstimateId || null,
          estimateSummary: formData.estimateSummary || null,
        }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        // Clear draft
        localStorage.removeItem("create_lead_draft");
        localStorage.removeItem("create_lead_draft_photos");
        setSuccessMessage("Project saved to your profile! Redirecting...");
        setTimeout(() => {
          window.location.href = "/homeowner/saved-projects";
        }, 1200);
      } else {
        setError(data.error || "Failed to save project. Please try again.");
      }
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-slate-50 to-red-50 flex items-center justify-center">
        <div className="bg-white/90 backdrop-blur-sm rounded-2xl shadow-xl p-8 max-w-md w-full">
          <h1 className="text-2xl font-bold text-center mb-4">Sign In Required</h1>
          <p className="text-center mb-6">You need to sign in to create a lead.</p>
          <div className="text-center">
            <a href="/sign-in?redirect_url=%2Fcreate-lead" className="block bg-gradient-to-r from-burgundy-600 to-teal-600 text-white px-6 py-3 rounded-lg font-semibold">
              Sign In
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (user.role !== "homeowner") {
    return (
      <div className="min-h-screen bg-gradient-to-br from-teal-50 via-slate-50 to-red-50 flex items-center justify-center">
        <div className="bg-white/90 backdrop-blur-sm rounded-2xl shadow-xl p-8 max-w-md w-full">
          <h1 className="text-2xl font-bold text-center mb-4">Homeowner Access Only</h1>
          <p className="text-center mb-6">Only homeowners can create project leads.</p>
          <div className="text-center">
            <Link href="/" className="bg-gradient-to-r from-burgundy-600 to-teal-600 text-white px-6 py-3 rounded-lg font-semibold">
              Go Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-100 via-orange-50 to-amber-50 pb-safe">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Header */}
        <div className="mb-6 sm:mb-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="bg-brand p-3 rounded-xl shadow-lg">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-3xl sm:text-4xl font-bold text-brand">
                Post Your Project
              </h1>
              <p className="text-sm sm:text-base text-rose-800 font-medium mt-1">
                Get matched with verified contractors
              </p>
            </div>
          </div>
          
          {/* Value Props */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
            <div className="flex items-center gap-2 bg-white p-3 rounded-lg shadow-md border-2 border-rose-200">
              <CheckCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <span className="text-sm font-semibold text-gray-800">100% Free to Post</span>
            </div>
            <div className="flex items-center gap-2 bg-white p-3 rounded-lg shadow-md border-2 border-rose-200">
              <CheckCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <span className="text-sm font-semibold text-gray-800">Verified Contractors</span>
            </div>
            <div className="flex items-center gap-2 bg-white p-3 rounded-lg shadow-md border-2 border-rose-200">
              <CheckCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <span className="text-sm font-semibold text-gray-800">Multiple Quotes</span>
            </div>
          </div>
          
          {hasPendingEstimate && (
            <div role="status" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Your saved draft is shown. An estimate and its photos remain in this browser.
              Save or submit the draft, or use Clear &amp; Start Fresh to load the estimate.
            </div>
          )}

          {/* Auto-save indicator */}
          {(formData.title || formData.description || photos.length > 0 || hasPendingEstimate) && (
            <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
                <span className="text-sm text-blue-800">
                  💾 Your work is automatically saved
                </span>
              </div>
              <button
                type="button"
                onClick={clearDraft}
                className="text-xs text-blue-600 hover:text-blue-800 underline"
              >
                Clear & Start Fresh
              </button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl shadow-2xl border-2 border-rose-200 p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Project Title */}
            <div>
              <label htmlFor="title" className="block text-sm font-semibold text-gray-800 mb-2">
                Project Title <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                id="title"
                value={formData.title}
                onChange={(e) => {
                  setFormData({ ...formData, title: e.target.value });
                  if (fieldErrors.title) {
                    setFieldErrors(prev => ({ ...prev, title: "" }));
                  }
                }}
                placeholder="e.g., Kitchen Cabinet Installation"
                className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${
                  fieldErrors.title 
                    ? "border-red-300 focus:border-red-500 focus:ring-red-200" 
                    : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                }`}
                required
                disabled={isSubmitting}
              />
              {fieldErrors.title && (
                <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" />
                  {fieldErrors.title}
                </p>
              )}
            </div>

            {/* Category */}
            <div>
              <label htmlFor="category" className="block text-sm font-semibold text-gray-800 mb-2">
                Project Category <span className="text-rose-500">*</span>
              </label>
              <select
                id="category"
                value={formData.category}
                onChange={(e) => {
                  setFormData({ ...formData, category: e.target.value });
                  if (fieldErrors.category) {
                    setFieldErrors(prev => ({ ...prev, category: "" }));
                  }
                }}
                className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 focus:outline-none focus:ring-2 transition-all ${
                  fieldErrors.category 
                    ? "border-red-300 focus:border-red-500 focus:ring-red-200" 
                    : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                }`}
                required
                disabled={isSubmitting}
              >
                <option value="">Select a category</option>
                {SIMPLE_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              {fieldErrors.category && (
                <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" />
                  {fieldErrors.category}
                </p>
              )}
            </div>

            {/* Description */}
            <div>
              <label htmlFor="description" className="block text-sm font-semibold text-gray-800 mb-2">
                Project Description <span className="text-rose-500">*</span>
              </label>
              <textarea
                id="description"
                value={formData.description}
                onChange={(e) => {
                  setFormData({ ...formData, description: e.target.value });
                  if (fieldErrors.description) {
                    setFieldErrors(prev => ({ ...prev, description: "" }));
                  }
                }}
                placeholder="Describe your project in detail. Include specifics about what work needs to be done, materials, timeline, etc."
                rows={6}
                maxLength={3000}
                className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 transition-all resize-none ${
                  fieldErrors.description 
                    ? "border-red-300 focus:border-red-500 focus:ring-red-200" 
                    : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                }`}
                required
                disabled={isSubmitting}
              />
              {fieldErrors.description && (
                <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" />
                  {fieldErrors.description}
                </p>
              )}
              <p className={`mt-2 text-xs ${
                formData.description.length > 2700 ? 'text-red-500 font-medium' :
                formData.description.length > 2400 ? 'text-orange-500' : 'text-gray-500'
              }`}>
                {formData.description.length}/3000 characters
              </p>
            </div>

            {/* Budget and Location Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              {/* Budget */}
              <div>
                <label htmlFor="budget" className="block text-sm font-semibold text-gray-800 mb-2">
                  Estimated Budget
                </label>
                <input
                  type="text"
                  id="budget"
                  value={formData.budget}
                  onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
                  placeholder="$5,000 - $10,000"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 sm:p-4 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-200 transition-all"
                  disabled={isSubmitting}
                />
              </div>

              {/* City */}
              <div>
                <label htmlFor="city" className="block text-sm font-semibold text-gray-800 mb-2">
                  City or Location <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  id="city"
                  value={formData.city}
                  onChange={(e) => {
                    setFormData({ ...formData, city: e.target.value });
                    if (fieldErrors.city) setFieldErrors(prev => ({ ...prev, city: "" }));
                  }}
                  placeholder="e.g., Toronto"
                  className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${
                    fieldErrors.city
                      ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                      : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                  }`}
                  required
                  disabled={isSubmitting}
                />
                {fieldErrors.city && (
                  <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-4 h-4" />
                    {fieldErrors.city}
                  </p>
                )}
              </div>
            </div>

            {/* Province and Postal Code Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
              {/* Province */}
              <div>
                <label htmlFor="province" className="block text-sm font-semibold text-gray-800 mb-2">
                  Province <span className="text-rose-500">*</span>
                </label>
                <select
                  id="province"
                  value={formData.province}
                  onChange={(e) => {
                    setFormData({ ...formData, province: e.target.value });
                    if (fieldErrors.province) setFieldErrors(prev => ({ ...prev, province: "" }));
                  }}
                  className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 focus:outline-none focus:ring-2 transition-all ${
                    fieldErrors.province
                      ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                      : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                  }`}
                  required
                  disabled={isSubmitting}
                >
                  <option value="ON">Ontario</option>
                  <option value="QC">Quebec</option>
                  <option value="BC">British Columbia</option>
                  <option value="AB">Alberta</option>
                  <option value="MB">Manitoba</option>
                  <option value="SK">Saskatchewan</option>
                  <option value="NS">Nova Scotia</option>
                  <option value="NB">New Brunswick</option>
                  <option value="NL">Newfoundland and Labrador</option>
                  <option value="PE">Prince Edward Island</option>
                  <option value="NT">Northwest Territories</option>
                  <option value="YT">Yukon</option>
                  <option value="NU">Nunavut</option>
                </select>
                {fieldErrors.province && (
                  <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-4 h-4" />
                    {fieldErrors.province}
                  </p>
                )}
              </div>

              {/* Postal Code */}
              <div>
                <label htmlFor="zipCode" className="block text-sm font-semibold text-gray-800 mb-2">
                  Postal Code <span className="text-gray-500 font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  id="zipCode"
                  value={formData.zipCode}
                  onChange={(e) => {
                    setFormData({ ...formData, zipCode: e.target.value.toUpperCase() });
                    if (fieldErrors.zipCode) {
                      setFieldErrors(prev => ({ ...prev, zipCode: "" }));
                    }
                  }}
                  placeholder="K1A 0A6"
                  maxLength={7}
                  autoComplete="postal-code"
                  className={`w-full bg-gray-50 border rounded-xl p-3 sm:p-4 text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${
                    fieldErrors.zipCode
                      ? "border-red-300 focus:border-red-500 focus:ring-red-200"
                      : "border-gray-200 focus:border-rose-500 focus:ring-rose-200"
                  }`}
                  disabled={isSubmitting}
                />
                {fieldErrors.zipCode && (
                  <p className="mt-1 text-sm text-red-600 flex items-center gap-1">
                    <AlertCircle className="w-4 h-4" />
                    {fieldErrors.zipCode}
                  </p>
                )}
              </div>
            </div>

            {/* Photo Upload */}
            <div>
              <label className="block text-sm font-semibold text-gray-800 mb-3">
                Project Photos <span className="text-gray-500 font-normal">(Optional)</span>
              </label>
              <PhotoUploadFixed
                photos={photos}
                onPhotosChange={(nextPhotos) => {
                  setPhotos(nextPhotos);
                  setApprovePhotosForPublication(false);
                }}
                maxPhotos={8}
                disabled={isSubmitting}
              />
              {photos.length > 0 && (
                <label className="mt-3 flex items-start gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={approvePhotosForPublication}
                    onChange={(event) =>
                      setApprovePhotosForPublication(event.target.checked)
                    }
                    className="mt-0.5"
                  />
                  <span>
                    I approve sharing these {photos.length} photo(s) with contractors on the job board.
                  </span>
                </label>
              )}
            </div>

            {/* Success Message */}
            {successMessage && (
              <div className="bg-green-50 border-2 border-green-200 rounded-xl p-4">
                <div className="flex items-center gap-3">
                  <CheckCircle className="w-6 h-6 text-green-600 flex-shrink-0" />
                  <p className="text-green-800 font-medium">{successMessage}</p>
                </div>
                {postedJobId && (
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Link
                      href={`/homeowner/jobs/${postedJobId}`}
                      className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
                    >
                      View Posted Job
                    </Link>
                    <Link
                      href="/profile?tab=jobs"
                      className="rounded-lg border border-brand px-4 py-2 text-sm font-semibold text-brand hover:bg-rose-50"
                    >
                      Go to My Jobs
                    </Link>
                  </div>
                )}
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="bg-red-50 border-2 border-red-200 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-6 h-6 text-red-600 flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-red-800 font-medium">{error}</p>
                    {error.includes("Request ID:") && (
                      <p className="text-xs text-red-700 mt-2 font-mono bg-red-100 px-2 py-1 rounded inline-block">
                        Save this ID for support
                      </p>
                    )}
                    {(error.includes("session") || error.includes("Session") || error.includes("authentication") || error.includes("Authentication")) && (
                      <div className="mt-3 flex gap-2">
                        <button
                          onClick={() => window.location.reload()}
                          className="text-sm text-white bg-red-600 hover:bg-red-700 px-4 py-2 rounded-lg transition-colors"
                        >
                          Refresh Page
                        </button>
                        <Link 
                          href="/sign-in?redirect_url=%2Fcreate-lead"
                          className="text-sm text-red-700 bg-white border border-red-300 hover:bg-red-50 px-4 py-2 rounded-lg transition-colors inline-block"
                        >
                          Sign In Again
                        </Link>
                      </div>
                    )}
                    {error.includes("sign in") && !error.includes("session") && !error.includes("Session") && (
                      <Link href="/sign-in?redirect_url=%2Fcreate-lead" className="text-sm text-red-700 underline hover:no-underline mt-2 inline-block">
                        Sign in now
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Submit Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 pt-4">
              <button
                type="button"
                onClick={() => router.back()}
                className="flex-1 bg-gray-100 text-gray-700 py-3 sm:py-4 px-6 rounded-xl font-semibold hover:bg-gray-200 transition-all border border-gray-200"
                disabled={isSubmitting || isSaving}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveToProfile}
                disabled={isSaving || isSubmitting || successMessage !== ""}
                className="flex-1 bg-white text-brand border-2 border-brand py-3 sm:py-4 px-6 rounded-xl font-bold hover:bg-rose-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSaving ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-brand"></div>
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <span>Save to Profile</span>
                  </>
                )}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isSaving || successMessage !== ""}
                className="flex-1 bg-brand text-white py-3 sm:py-4 px-6 rounded-xl font-bold shadow-lg hover:shadow-xl hover:bg-brand-dark transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                    <span>Creating Lead...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-5 h-5" />
                    <span>Post to Job Board</span>
                  </>
                )}
              </button>
            </div>

            {/* Homeowner trust signal — contractor availability */}
            <div className="flex items-center justify-center gap-2 text-xs text-gray-500 pt-1">
              <Users className="w-3.5 h-3.5 text-rose-500 flex-shrink-0" />
              <span>{HOMEOWNER_TRUST_SIGNAL}</span>
            </div>
          </form>
        </div>

        {/* Why Post on QuoteXbert */}
        <div className="mt-6 sm:mt-8 bg-gradient-to-r from-rose-50 to-orange-50 rounded-xl p-6 border border-rose-100">
          <h3 className="font-bold text-gray-900 mb-4">Why Post on QuoteXbert? 🎉</h3>
          <ul className="space-y-2 text-sm text-gray-700">
            <li className="flex items-start gap-2">
              <span className="text-green-500 font-bold">✓</span>
              <span><strong>Free for Homeowners:</strong> Post unlimited projects at no cost</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-green-500 font-bold">✓</span>
              <span><strong>Verified Contractors:</strong> All contractors are background-checked and rated</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-green-500 font-bold">✓</span>
              <span><strong>Multiple Quotes:</strong> Compare bids from qualified professionals</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-green-500 font-bold">✓</span>
              <span><strong>AI-Powered:</strong> Get instant estimates and visualizations</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}