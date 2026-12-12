// LIVE PRODUCTION ROUTE — /profile
// Shared profile page for both contractors and homeowners.
"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/hooks/useAuth";
import { useToast } from "@/components/ToastProvider";
import { CATEGORY_GROUPS, type CategoryConfig } from "@/lib/categories";
import { isUnlimitedTestContractor } from "@/lib/god-access";
import { optimizeBrowserPhoto } from "@/lib/browser-photo-optimization";
import SavedProjectsList from "@/components/SavedProjectsList";
import AcceptedJobsList from "@/components/profile/AcceptedJobsList";
import ProfileMessagesPreview from "@/components/profile/ProfileMessagesPreview";
import MobilePrivacyControls from "@/components/MobilePrivacyControls";
import OverflowDetector from "@/components/dev/OverflowDetector";
import LoadingState from "@/components/ui/LoadingState";
import OnboardingTour from "@/components/OnboardingTour";
import PortfolioLikeButton from "@/components/PortfolioLikeButton";
import {
  User,
  MapPin,
  Phone,
  Globe,
  Clock,
  Mail,
  Star,
  Award,
  Camera,
  Edit3,
  Save,
  X,
  Plus,
  Briefcase,
  DollarSign,
  Edit,
  Trash,
  CheckCircle2,
  Sparkles
} from "lucide-react";

interface ProfileData {
  id: string;
  name?: string;
  email: string;
  role: string;
  phone?: string;
  city?: string;
  profilePhoto?: string;
  coverPhoto?: string;
  businessLogo?: string;
  isEmailVerified?: boolean;
  companyName?: string;
  trade?: string;
  bio?: string;
  website?: string;
  verified?: boolean;
  avgRating?: number;
  reviewCount?: number;
  completedJobs?: number;
  totalJobs?: number;
  isActive?: boolean;
  serviceRadiusKm?: number;
  displayName?: string;
}

interface PortfolioItem {
  id: string;
  title: string;
  description?: string;
  imageUrl?: string;
  projectType: string;
  projectCost?: string;
  duration?: string;
  location?: string;
  materials?: string;
  clientStory?: string;
  isPublic: boolean;
  isPinned: boolean;
  tags: string;
  createdAt: string;
  updatedAt: string;
}

interface JobData {
  id: string;
  title: string;
  status: string;
  budget: string | number;
  location?: string;
  zipCode?: string;
  applications?: Array<{ id: string }>;
  assignedContractorId?: string | null;
  createdAt: string;
}

interface SavedEstimate {
  id: string;
  description: string;
  minCost: number;
  maxCost: number;
  confidence: number;
  aiPowered: boolean;
  enhancedDescription: string;
  factors: string[];
  hasVoice: boolean;
  imageCount: number;
  status: string;
  createdAt: string;
}

interface RecentlyUsedContractor {
  contractorId: string;
  name: string;
  companyName: string | null;
  trade: string | null;
  city: string | null;
  verified: boolean;
  avgRating: number;
  reviewCount: number;
  profilePhoto: string | null;
  completedJobsWithHomeowner: number;
  mostRecentJobTitle: string;
  mostRecentJobDate: string;
  mostRecentJobCategory: string;
  mostRecentLeadId: string;
}

export default function UnifiedProfilePage() {
  const { isSignedIn, authUser, authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [jobs, setJobs] = useState<JobData[]>([]);
  const [savedEstimates, setSavedEstimates] = useState<SavedEstimate[]>([]);
  const [recentlyUsedContractors, setRecentlyUsedContractors] = useState<RecentlyUsedContractor[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [activeTab, setActiveTab] = useState(() => {
    return searchParams.get('tab') || 'overview';
  });
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showPortfolioForm, setShowPortfolioForm] = useState(false);
  const [editingPortfolioItem, setEditingPortfolioItem] = useState<PortfolioItem | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [maxCategories, setMaxCategories] = useState<number>(0);
  // Saved project drafts for homeowner overview
  const [savedProjectsList, setSavedProjectsList] = useState<Array<{
    id: string; title: string; status: string; city?: string | null; province?: string | null;
    budget?: string | null; createdAt: string; postedAsLeadId?: string | null; category: string;
  }>>([]);
  const [editData, setEditData] = useState({
    companyName: '',
    trade: '',
    bio: '',
    city: '',
    phone: '',
    website: '',
    serviceRadiusKm: 25,
    displayName: '',
    profilePhoto: '', // tracked so Save always sends the current photo URL
    businessLogo: '', // secondary business logo (contractors only)
  });

  // Track isEditing in a ref so loadProfile can read the current value inside
  // the useEffect closure without adding isEditing as a dependency.
  // Rule: only re-seed editData from DB when the user is NOT actively editing.
  const isEditingRef = useRef(false);
  useEffect(() => { isEditingRef.current = isEditing; }, [isEditing]);

  useEffect(() => {
    const loadProfile = async () => {
      // Wait for auth to load
      if (authLoading) {
        console.log("[ProfilePage] Auth still loading...");
        setIsLoading(true);
        return;
      }

      // If not signed in, redirect
      if (!isSignedIn) {
        console.log("[ProfilePage] Not signed in, redirecting to sign-in");
        setIsLoading(false);
        router.push("/sign-in");
        return;
      }

      // Wait for authUser to be populated (it might be loading from API)
      if (!authUser) {
        console.log("[ProfilePage] Waiting for authUser...");
        setIsLoading(true);
        return;
      }

      console.log("[ProfilePage] Starting profile load for user:", authUser.id, "role:", authUser.role);
      setIsLoading(true);
      
      try {
        // Fetch the actual role from the server
        const roleResponse = await fetch('/api/user/role');
        const roleData = await roleResponse.json();
        console.log("[ProfilePage] Role API response:", roleData);
        
        // If no role found anywhere, redirect to onboarding
        if (!roleData.role && !authUser.role) {
          console.log("[ProfilePage] No role found, redirecting to onboarding");
          setIsLoading(false);
          router.push("/onboarding");
          return;
        }

        const userRole = roleData.role || authUser.role;

        // Create a basic profile from authUser
        const basicProfile: ProfileData = {
          id: authUser.id,
          email: authUser.email,
          name: authUser.name || authUser.email,
          role: userRole,
        };
        
        // Set the basic profile first so page can render
        setProfile(basicProfile);
        console.log("[ProfilePage] Set basicProfile:", basicProfile);
        
        // Fetch extended profile data in background
        try {
          const profileResponse = await fetch(`/api/profile?userId=${authUser.id}`);
          if (profileResponse.ok) {
            const profileData = await profileResponse.json();
            console.log("[ProfilePage] Loaded profileData:", profileData);
            setProfile(profileData);
            
            // Only seed editData from DB when the user is NOT actively editing.
            // This prevents auth re-fires from wiping values the user is typing,
            // while still updating editData on every background refresh when idle.
            if (!isEditingRef.current) {
              console.log('[PROFILE UI] Seeding editData from DB — bio:', profileData.bio);
              setEditData({
                companyName: profileData.companyName || '',
                trade: profileData.trade || '',
                bio: profileData.bio || '',
                city: profileData.city || '',
                phone: profileData.phone || '',
                website: profileData.website || '',
                serviceRadiusKm: profileData.serviceRadiusKm || 25,
                displayName: profileData.displayName || profileData.name || '',
                profilePhoto: profileData.profilePhoto || '',
                businessLogo: profileData.businessLogo || '',
              });
            } else {
              console.log('[PROFILE UI] User is editing — skipping re-seed from auth re-fire');
            }
          }
        } catch (error) {
          console.log("[ProfilePage] Error fetching extended profile, using basic profile");
        }

        // Fetch subscription and categories for contractors
        if (userRole === 'contractor') {
          try {
            const subscriptionResponse = await fetch(`/api/user/subscription?userId=${authUser.id}`);
            if (subscriptionResponse.ok) {
              const subscriptionData = await subscriptionResponse.json();
              console.log("[ProfilePage] Loaded subscription:", subscriptionData);
              
              // Check if user is god/admin user
              const godUser = isUnlimitedTestContractor(authUser.email);
              
              // Set max categories based on tier (or unlimited for god users)
              const tierLimits: Record<string, number> = {
                'handyman': 3,
                'renovation': 6,
                'general': 10
              };
              const limit = godUser ? 999 : (tierLimits[subscriptionData.subscriptionPlan || ''] || 0);
              setMaxCategories(limit);
              
              // For god users, auto-select all categories
              if (godUser && (!subscriptionData.selectedCategories || subscriptionData.selectedCategories === '[]')) {
                const allCategoryIds = CATEGORY_GROUPS.flatMap(g => g.categories.map(c => c.id));
                setSelectedCategories(allCategoryIds);
              } else if (subscriptionData.selectedCategories) {
                // Load selected categories
                try {
                  const categories = JSON.parse(subscriptionData.selectedCategories);
                  setSelectedCategories(categories);
                } catch (e) {
                  setSelectedCategories([]);
                }
              }
            }
          } catch (error) {
            console.log("[ProfilePage] Subscription info not available");
          }
        }

        // Fetch portfolio if contractor
        if (userRole === 'contractor') {
          try {
            const portfolioResponse = await fetch(`/api/contractors/portfolio?contractorId=${authUser.id}`);
            if (portfolioResponse.ok) {
              const portfolioData = await portfolioResponse.json();
              console.log("[ProfilePage] Loaded portfolioData:", portfolioData);
              setPortfolio(portfolioData || []);
            }
          } catch (error) {
            console.log("[ProfilePage] Portfolio not available yet");
          }

          // Fetch jobs
          try {
            const jobsResponse = await fetch(`/api/jobs?contractorId=${authUser.id}`);
            if (jobsResponse.ok) {
              const jobsData = await jobsResponse.json();
              console.log("[ProfilePage] Loaded jobsData:", jobsData);
              setJobs(jobsData.jobs?.slice(0, 5) || []);
            }
          } catch (error) {
            console.log("[ProfilePage] Jobs not available yet");
          }
        } else if (userRole === 'homeowner') {
          // Fetch saved project drafts for homeowner overview
          try {
            const spRes = await fetch('/api/saved-projects');
            if (spRes.ok) {
              const spData = await spRes.json();
              setSavedProjectsList(spData.savedProjects || []);
            }
          } catch {
            // non-fatal
          }

          // Fetch saved estimates for homeowners
          try {
            const estimatesResponse = await fetch(`/api/estimates?homeownerId=${authUser.id}`);
            if (estimatesResponse.ok) {
              const estimatesData = await estimatesResponse.json();
              console.log("[ProfilePage] Loaded estimatesData:", estimatesData);
              setSavedEstimates(estimatesData.estimates || []);
            }
          } catch (error) {
            console.log("[ProfilePage] Saved estimates not available yet");
          }

          // Fetch posted jobs/leads for homeowners
          try {
            const jobsResponse = await fetch(`/api/homeowner/jobs?homeownerId=${authUser.id}`);
            console.log("[ProfilePage] Jobs API response status:", jobsResponse.status);
            if (jobsResponse.ok) {
              const jobsData = await jobsResponse.json();
              const homeownerJobs = Array.isArray(jobsData)
                ? jobsData
                : (jobsData?.jobs || []);
              console.log("[ProfilePage] Loaded homeowner jobs:", jobsData);
              console.log("[ProfilePage] Number of jobs:", homeownerJobs.length || 0);
              setJobs(homeownerJobs.slice(0, 8));
            } else {
              console.error("[ProfilePage] Jobs API error:", jobsResponse.statusText);
            }
          } catch (error) {
            console.error("[ProfilePage] Error fetching posted jobs:", error);
          }

          // Fetch Recently Used Contractors — derived from real hired/completed jobs only
          try {
            const rucResponse = await fetch(`/api/homeowner/recently-used-contractors`);
            if (rucResponse.ok) {
              const rucData = await rucResponse.json();
              setRecentlyUsedContractors(rucData.contractors || []);
            }
          } catch (error) {
            console.log("[ProfilePage] Recently used contractors not available yet");
          }
        }
        
        console.log("[ProfilePage] Setting isLoading to false");
        setIsLoading(false);
      } catch (error) {
        console.error("[ProfilePage] Error loading profile:", error);
        setIsLoading(false);
      }
    };

    console.log("[ProfilePage] About to call loadProfile");
    loadProfile();
  }, [isSignedIn, authUser, authLoading, router]);

  const handleSaveProfile = async () => {
    if (!authUser?.id) {
      toast.error('Not signed in. Please refresh and try again.');
      return;
    }
    if (isUploading) {
      toast.error('Please wait for the photo upload to finish before saving.');
      return;
    }
    if (isSaving) return; // prevent double-submit
    setIsSaving(true);
    try {
      // Double-source profilePhoto: prefer editData, fall back to current profile state
      // This guards against any stale-closure scenario where editData.profilePhoto was lost
      const photoUrl = editData.profilePhoto || profile?.profilePhoto || '';
      const savePayload = {
        userId: authUser.id,
        companyName: editData.companyName,
        trade: editData.trade,
        bio: editData.bio,
        city: editData.city,
        phone: editData.phone,
        website: editData.website,
        serviceRadiusKm: editData.serviceRadiusKm,
        displayName: editData.displayName,
        name: editData.displayName,
        profilePhoto: photoUrl,
        businessLogo: editData.businessLogo || profile?.businessLogo || '',
      };
      console.log('[PROFILE UI] Before save payload:', JSON.stringify(savePayload));
      const response = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savePayload)
      });

      if (response.ok) {
        setIsEditing(false);
        toast.success('Profile updated successfully!');

        // Refetch from DB to confirm persistence
        const refetchResponse = await fetch(`/api/profile?userId=${authUser.id}`);
        if (refetchResponse.ok) {
          const refetchedProfile = await refetchResponse.json();
          console.log('[PROFILE UI] Post-save DB — bio:', refetchedProfile.bio, 'profilePhoto:', refetchedProfile.profilePhoto);
          setProfile(refetchedProfile);
          setEditData({
            companyName: refetchedProfile.companyName || '',
            trade: refetchedProfile.trade || '',
            bio: refetchedProfile.bio || '',
            city: refetchedProfile.city || '',
            phone: refetchedProfile.phone || '',
            website: refetchedProfile.website || '',
            serviceRadiusKm: refetchedProfile.serviceRadiusKm || 25,
            displayName: refetchedProfile.displayName || refetchedProfile.name || '',
            profilePhoto: refetchedProfile.profilePhoto || '',
            businessLogo: refetchedProfile.businessLogo || '',
          });
        }
      } else {
        const errorData = await response.json().catch(() => ({}));
        const msg = errorData.error || `Server error (${response.status})`;
        console.error('[PROFILE UI] Save failed — API response:', errorData);
        toast.error(`Save failed: ${msg}`);
      }
    } catch (error) {
      console.error("[PROFILE UI] Save exception:", error);
      toast.error(`Save failed: ${error instanceof Error ? error.message : 'Please try again'}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleProfilePictureUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file');
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB');
      return;
    }

    console.log('[PROFILE UI] Before upload:', file.name, file.size, 'bytes');
    setIsUploading(true);

    try {
      // Upload file using our real upload API
      const formData = new FormData();
      formData.append('file', await optimizeBrowserPhoto(file, { width: 768, height: 768, maxUploadBytes: 5 * 1024 * 1024 }));
      formData.append('userId', authUser?.id || '');
      formData.append('type', 'profile');

      const uploadResponse = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      if (!uploadResponse.ok) {
        const error = await uploadResponse.json();
        throw new Error(error.error || 'Upload failed');
      }

      const uploadResult = await uploadResponse.json();
      console.log('[PROFILE UI] After upload URL:', uploadResult.url);

      if (!uploadResult.url) {
        throw new Error('Upload returned no URL. Check storage configuration.');
      }

      // Persist the photo URL to DB immediately
      const response = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: authUser?.id,
          profilePhoto: uploadResult.url
        })
      });

      if (response.ok) {
        toast.success('Profile picture updated!');
        // Sync both profile display state and editData so Save includes this URL
        setProfile(prev => prev ? { ...prev, profilePhoto: uploadResult.url } : prev);
        setEditData(prev => ({ ...prev, profilePhoto: uploadResult.url }));
      } else {
        const errBody = await response.json().catch(() => ({}));
        console.error('[ProfilePage] Photo DB save failed:', errBody);
        throw new Error(errBody.error || 'Failed to save photo to profile');
      }
    } catch (error) {
      console.error('Error uploading profile picture:', error);
      const msg = error instanceof Error ? error.message : 'Unknown error';
      if (msg === 'IMAGE_UPLOAD_NOT_CONFIGURED' || msg.includes('IMAGE_UPLOAD_NOT_CONFIGURED')) {
        toast.error('Image upload is not configured. Please contact support.');
      } else {
        toast.error(`Failed to upload: ${msg}`);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleBusinessLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Please select an image file'); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error('File size must be less than 5MB'); return; }

    setIsUploadingLogo(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('userId', authUser?.id || '');
      formData.append('type', 'logo');

      const uploadResponse = await fetch('/api/upload', { method: 'POST', body: formData });
      if (!uploadResponse.ok) {
        const err = await uploadResponse.json();
        throw new Error(err.error || 'Upload failed');
      }
      const { url } = await uploadResponse.json();
      if (!url) throw new Error('Upload returned no URL');

      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: authUser?.id, businessLogo: url }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to save logo');
      }
      toast.success('Business logo updated!');
      setProfile(prev => prev ? { ...prev, businessLogo: url } : prev);
      setEditData(prev => ({ ...prev, businessLogo: url }));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      toast.error(`Failed to upload logo: ${msg}`);
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleAddPortfolioItem = async (portfolioData: any) => {
    try {
      console.log('Adding portfolio item:', portfolioData);
      const response = await fetch('/api/portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractorId: authUser?.id,
          ...portfolioData
        })
      });

      if (response.ok) {
        const newItem = await response.json();
        console.log('Portfolio item added:', newItem);
        setPortfolio(prev => [newItem, ...prev]);
        setShowPortfolioForm(false);
        toast.success('Portfolio item added!');
      } else {
        const errorData = await response.json();
        console.error('Portfolio API error:', errorData);
        throw new Error(errorData.error || 'Failed to add portfolio item');
      }
    } catch (error) {
      console.error('Error adding portfolio item:', error);
      toast.error(`Failed to add portfolio item: ${error instanceof Error ? error.message : 'Please try again'}`);
    }
  };

  const handleEditPortfolioItem = async (id: string, portfolioData: any) => {
    try {
      const response = await fetch('/api/portfolio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...portfolioData })
      });

      if (response.ok) {
        const updatedItem = await response.json();
        setPortfolio(prev => prev.map(item => item.id === id ? updatedItem : item));
        setEditingPortfolioItem(null);
        toast.success('Portfolio item updated!');
      } else {
        throw new Error('Failed to update portfolio item');
      }
    } catch (error) {
      console.error('Error updating portfolio item:', error);
      toast.error('Failed to update portfolio item. Please try again.');
    }
  };

  const handleDeletePortfolioItem = async (id: string) => {
    if (!confirm('Are you sure you want to delete this portfolio item?')) {
      return;
    }

    try {
      const response = await fetch(`/api/portfolio?id=${id}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        setPortfolio(prev => prev.filter(item => item.id !== id));
        toast.success('Portfolio item deleted.');
      } else {
        const data = await response.json().catch(() => ({}));
        const msg = data.error || 'Failed to delete portfolio item.';
        toast.error(response.status === 403 ? `Not allowed: ${msg}` : msg);
      }
    } catch (error) {
      console.error('Error deleting portfolio item:', error);
      toast.error('Network error — could not delete portfolio item.');
    }
  };

  const handleDeleteHomeownerJob = async (jobId: string) => {
    if (!confirm('Are you sure you want to delete this job? This cannot be undone.')) {
      return;
    }
    try {
      const response = await fetch(`/api/homeowner/jobs/${jobId}?homeownerId=${authUser?.id}`, {
        method: 'DELETE'
      });
      if (response.ok) {
        setJobs((prev: any[]) => prev.filter((j: any) => j.id !== jobId));
        toast.success('Job deleted.');
      } else {
        throw new Error('Failed to delete job');
      }
    } catch (error) {
      console.error('Error deleting job:', error);
      toast.error('Failed to delete job. Please try again.');
    }
  };

  if (authLoading) {
    return (
      <LoadingState
        fullScreen
        title="Loading your profile"
        subtitle="Syncing your account and project data"
      />
    );
  }

  if (!isSignedIn || !authUser) {
    return null;
  }

  if (isLoading) {
    return (
      <LoadingState
        fullScreen
        title="Setting up your profile"
        subtitle="Preparing tabs, jobs, and saved estimates"
      />
    );
  }

  console.log("[ProfilePage RENDER] Rendering main profile, profile:", profile);
  console.log("[ProfilePage RENDER] Jobs state:", jobs, "Count:", jobs.length);

  const displayName = profile?.displayName || profile?.companyName || profile?.name || authUser.email;
  const isContractor = authUser.role === 'contractor';
  const getHomeownerJobStatusStyles = (status: string) => {
    const normalized = (status || '').toLowerCase();
    if (normalized === 'open') return 'bg-green-100 text-green-800';
    if (normalized === 'reviewing') return 'bg-amber-100 text-amber-800';
    if (normalized === 'assigned') return 'bg-rose-100 text-rose-800';
    if (normalized === 'completed') return 'bg-blue-100 text-blue-800';
    if (normalized === 'draft') return 'bg-slate-100 text-slate-700';
    return 'bg-gray-100 text-gray-700';
  };

  const formatJobStatus = (status: string) => {
    const normalized = (status || '').toLowerCase();
    if (normalized === 'open') return 'Open for Applications';
    if (normalized === 'reviewing') return 'Reviewing';
    if (normalized === 'assigned') return 'Contractor Assigned';
    if (normalized === 'completed') return 'Completed';
    if (normalized === 'draft') return 'Draft';
    return status || 'Unknown';
  };

  return (
    <div className="min-h-screen bg-white" style={{ paddingBottom: 'calc(80px + env(safe-area-inset-bottom, 0px) + 8px)' }}>
      {/* Development Tool - Overflow Detection */}
      <OverflowDetector />

      {/* First-login onboarding tour */}
      {profile && (profile.role === 'contractor' || profile.role === 'homeowner') && (
        <OnboardingTour role={profile.role as 'contractor' | 'homeowner'} />
      )}

      {/* Desktop Edit/Save Button - Top Right (hidden on mobile) */}
      <div className="hidden md:block fixed right-3 md:right-8 z-50" style={{ top: 'calc(var(--header-height, 64px) + 4px)' }}>
        {!isEditing ? (
          <div className="flex gap-2">
            {isContractor && (
              <button
                type="button"
                onClick={() => router.push("/?assistantProfile=contractor")}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-2 text-xs font-semibold text-brand shadow-sm hover:bg-gray-100 md:px-4 md:text-sm"
              >
                <Sparkles className="h-3 w-3 md:h-4 md:w-4" />
                <span>Profile tips</span>
              </button>
            )}
            <button
              data-tour="edit-profile-btn"
              onClick={() => setIsEditing(true)}
              className="bg-brand hover:bg-brand-dark text-white px-3 md:px-5 py-2 md:py-2.5 rounded-lg md:rounded-xl font-semibold transition-colors flex items-center gap-1.5 md:gap-2 shadow-sm text-xs md:text-base"
            >
              <Edit3 className="h-3 w-3 md:h-4 md:w-4" />
              <span className="hidden sm:inline">Edit Profile</span>
              <span className="sm:hidden">Edit</span>
            </button>
          </div>
        ) : (
          <div className="flex gap-1.5 md:gap-2">
            <button
              onClick={handleSaveProfile}
              disabled={isSaving}
              className="bg-gradient-to-r from-green-600 to-emerald-600 text-white px-3 md:px-5 py-2 md:py-2.5 rounded-lg md:rounded-xl font-semibold hover:shadow-lg flex items-center justify-center gap-1.5 shadow-lg text-xs md:text-base disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSaving ? (
                <div className="animate-spin rounded-full h-3 w-3 border-2 border-white border-t-transparent" />
              ) : (
                <Save className="h-3 w-3 md:h-4 md:w-4" />
              )}
              <span className="hidden sm:inline">{isSaving ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              onClick={() => setIsEditing(false)}
              className="bg-slate-600 text-white px-3 md:px-5 py-2 md:py-2.5 rounded-lg md:rounded-xl font-semibold hover:bg-slate-700 flex items-center justify-center gap-1.5 shadow-lg text-xs md:text-base"
            >
              <X className="h-3 w-3 md:h-4 md:w-4" />
              <span className="hidden sm:inline">Cancel</span>
            </button>
          </div>
        )}
      </div>

      {/* Profile Identity Section */}
      <div className="relative bg-brand pb-2 md:pb-6" style={{ marginTop: 'calc(-1 * var(--header-height, 64px))', paddingTop: 'calc(var(--header-height, 64px) + 4px)' }}>
        <div className="container mx-auto px-4 md:px-8">
          <div className="flex flex-row items-stretch md:items-center gap-3 md:gap-5">
            {/* Profile Picture + Business Logo stacked */}
            <div className="flex flex-col items-center gap-1.5 flex-shrink-0 self-stretch md:self-auto">
              {/* Profile Picture */}
              <div className="relative group flex-1 min-h-0 md:flex-none">
                <div className="relative w-20 md:w-32 h-full md:h-32 rounded-xl md:rounded-2xl overflow-hidden border-2 md:border-4 border-white shadow-lg md:shadow-xl bg-brand/10">
                  {profile?.profilePhoto ? (
                    <img 
                      src={profile.profilePhoto} 
                      alt={displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-brand">
                      <User className="h-12 w-12 md:h-20 md:w-20 text-white" />
                    </div>
                  )}
                  
                  {/* Edit overlay */}
                  {isEditing && (
                    <>
                      <input
                        type="file"
                        id="profilePhotoInput"
                        accept="image/*"
                        onChange={handleProfilePictureUpload}
                        className="hidden"
                      />
                      <button
                        onClick={() => document.getElementById('profilePhotoInput')?.click()}
                        disabled={isUploading}
                        className="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-300 cursor-pointer hover:bg-black/80"
                      >
                        {isUploading ? (
                          <div className="animate-spin rounded-full h-6 w-6 md:h-8 md:w-8 border-4 border-white border-t-transparent"></div>
                        ) : (
                          <>
                            <Camera className="h-6 w-6 md:h-8 md:w-8 text-white mb-1" />
                            <span className="text-white text-xs md:text-sm font-bold">Change</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Business Logo — shown for contractors who have uploaded one */}
              {isContractor && profile?.businessLogo && (
                <div className="relative w-14 h-14 rounded-xl overflow-hidden border-2 border-white shadow-md bg-white flex-shrink-0">
                  <img
                    src={profile.businessLogo}
                    alt="Business logo"
                    className="w-full h-full object-contain p-1"
                  />
                </div>
              )}

            </div>

            {/* Profile Info Card */}
            <div className="flex-1 min-w-0">
              <div className="bg-white rounded-xl md:rounded-2xl shadow-lg md:shadow-xl p-3 md:p-5 border border-slate-200">
                  {/* Mobile Edit/Save Buttons - Inline (shown only on mobile) */}
                  <div className="md:hidden flex justify-end gap-1.5 mb-1.5">
                    {!isEditing ? (
                      <>
                        {isContractor && (
                          <button
                            type="button"
                            onClick={() => router.push("/?assistantProfile=contractor")}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand/10 px-2.5 py-1 text-xs font-semibold text-brand"
                          >
                            <Sparkles className="h-3 w-3" />
                            Profile tips
                          </button>
                        )}
                        <button
                          onClick={() => setIsEditing(true)}
                          className="bg-brand hover:bg-brand-dark text-white px-2.5 py-1 rounded-lg font-semibold transition-colors flex items-center gap-1 shadow-sm text-xs"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={handleSaveProfile}
                          disabled={isSaving}
                          className="bg-gradient-to-r from-green-600 to-emerald-600 text-white px-4 py-2 rounded-lg font-semibold hover:shadow-lg flex items-center gap-2 shadow-md text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {isSaving ? (
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )}
                          {isSaving ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          onClick={() => setIsEditing(false)}
                          className="bg-slate-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-slate-700 flex items-center gap-2 shadow-md text-sm"
                        >
                          <X className="h-4 w-4" />
                          Cancel
                        </button>
                      </>
                    )}
                  </div>

                  <div>
                    <h1 className="text-lg md:text-2xl font-bold text-slate-900 mb-0.5 break-words tracking-tight">{displayName}</h1>
                    <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-900 border border-rose-200 text-xs md:text-sm font-semibold capitalize px-2 py-0.5 rounded-full mb-1">
                      {isContractor ? (profile?.trade || 'Contractor') : 'Homeowner'}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 text-slate-500 text-xs md:text-sm">
                      {(profile?.avgRating ?? 0) > 0 && (
                        <>
                          <span className="flex items-center gap-0.5">
                            <Star className="h-3 w-3 text-yellow-500 fill-yellow-500 flex-shrink-0" />
                            <span className="font-medium text-slate-700">{Number(profile?.avgRating).toFixed(1)}</span>
                          </span>
                          <span className="text-slate-300">•</span>
                        </>
                      )}
                      {profile?.city && (
                        <>
                          <span className="flex items-center gap-0.5">
                            <MapPin className="h-3 w-3 text-rose-600 flex-shrink-0" />
                            <span>{profile.city}</span>
                          </span>
                        </>
                      )}
                      {isContractor && profile?.verified && (
                        <>
                          {profile?.city && <span className="text-slate-300">•</span>}
                          <span className="flex items-center gap-0.5 text-green-600 font-medium">
                            <CheckCircle2 className="h-3 w-3 flex-shrink-0" />
                            <span>Verified</span>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

      <MobilePrivacyControls />

      {/* Navigation Tabs */}
      <div className="bg-white sticky z-30" style={{ top: 'var(--header-height, 64px)' }}>
        <div className="container mx-auto">
          {/* Mobile: Scrollable pill tabs */}
          <nav data-tour="profile-tabs" className="md:hidden flex gap-2 px-3 py-2 overflow-x-auto scrollbar-hide scroll-smooth">
            {(isContractor 
              ? ['overview', 'work', 'accepted-jobs', 'messages', 'categories', 'jobs', 'contact'] 
              : ['overview', 'projects', 'estimates', 'jobs', 'recently-used', 'contact']
            ).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`flex-shrink-0 px-3 py-1 rounded-full font-semibold text-xs capitalize whitespace-nowrap min-h-[32px] transition-all ${
                  activeTab === tab
                    ? 'bg-rose-700 text-white shadow-md'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab === 'projects' ? 'My Projects' : 
                 tab === 'estimates' ? 'AI Estimates' : 
                 tab === 'accepted-jobs' ? 'Accepted Jobs' : 
                 tab === 'work' ? 'Recent Work' :
                 tab === 'jobs' && !isContractor ? 'My Posted Jobs' :
                 tab === 'recently-used' ? 'Recently Used' :
                 tab}
              </button>
            ))}
            {/* Trailing spacer ensures the last tab clears the screen edge when scrolled fully right */}
            <span className="flex-shrink-0 w-3 block" aria-hidden="true" />
          </nav>

          {/* Desktop: Full tab bar */}
          <nav data-tour="profile-tabs" className="hidden md:flex space-x-4 md:space-x-8 px-2 md:px-4 overflow-x-auto scrollbar-hide">
            {(isContractor 
              ? ['overview', 'work', 'accepted-jobs', 'messages', 'categories', 'jobs', 'contact'] 
              : ['overview', 'projects', 'estimates', 'jobs', 'recently-used', 'contact']
            ).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`py-2.5 md:py-4 px-1 md:px-2 border-b-2 font-medium text-xs md:text-sm capitalize whitespace-nowrap ${
                  activeTab === tab
                    ? 'border-rose-700 text-rose-700'
                    : 'border-transparent text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab === 'projects' ? 'My Projects' : 
                 tab === 'estimates' ? 'AI Estimates' : 
                 tab === 'accepted-jobs' ? 'Accepted Jobs' : 
                 tab === 'work' ? 'Recent Work' :
                 tab === 'jobs' && !isContractor ? 'My Posted Jobs' :
                 tab === 'recently-used' ? 'Recently Used Contractors' :
                 tab}
              </button>
            ))}
          </nav>
        </div>
      </div>

      <div className="container mx-auto px-4 md:px-4 py-4 md:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-8">
          {/* Main Content */}
          <div className="min-w-0 lg:col-span-2 space-y-4 md:space-y-8">
            {activeTab === 'overview' && (
              <>
                {/* Bio Section */}
                <div className="bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg p-4 md:p-6 border border-slate-200">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-slate-900">About</h2>
                    {isEditing && (
                      <span className="text-xs text-rose-700 font-semibold bg-rose-50 px-3 py-1 rounded-full">Editing Mode</span>
                    )}
                  </div>
                  {isEditing ? (
                    <textarea
                      value={editData.bio}
                      onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, bio: v})); }}
                      className="w-full p-3 md:p-4 border-2 border-rose-300 rounded-lg md:rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all text-sm md:text-base"
                      rows={5}
                      placeholder="Tell people about your experience, specialties, and what makes you unique..."
                    />
                  ) : (
                    <p className="text-slate-600 leading-relaxed text-sm md:text-base">
                      {profile?.bio || "No bio added yet. Click Edit Profile to add information about your experience and services."}
                    </p>
                  )}
                </div>

                {/* Recent Work preview on overview — shown BEFORE stats so proof-of-work is immediately visible */}
                {isContractor && portfolio.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-bold text-slate-900">Recent Work</h2>
                      <button
                        onClick={() => setActiveTab('work')}
                        className="text-sm text-rose-700 font-medium hover:underline"
                      >
                        See all →
                      </button>
                    </div>
                    <div className="space-y-4">
                      {portfolio.slice(0, 3).map((item) => (
                        <div key={item.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              className="w-full object-cover max-h-56"
                              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                            />
                          )}
                          <div className="p-4">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full capitalize">{item.projectType}</span>
                              <span className="text-xs text-slate-400">{new Date(item.createdAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                            </div>
                            <h3 className="font-semibold text-slate-900 text-base leading-snug break-words">{item.title}</h3>
                            {item.description && (
                              <p className="text-sm text-slate-600 mt-1 leading-relaxed line-clamp-2 break-words">{item.description}</p>
                            )}
                            <div className="mt-2">
                              <PortfolioLikeButton itemId={item.id} readOnly />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {portfolio.length > 3 && (
                      <button
                        onClick={() => setActiveTab('work')}
                        className="w-full py-2.5 text-sm font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-100 transition-colors"
                      >
                        View all {portfolio.length} posts →
                      </button>
                    )}
                  </div>
                )}

                {/* Stats Cards — shown after Recent Work */}
                {isContractor && (
                  <div className="grid grid-cols-3 gap-2 md:gap-4">
                    <div className="bg-white rounded-lg shadow-sm border border-slate-100 p-3 md:p-4 text-center">
                      <Briefcase className="h-5 w-5 text-rose-700 mx-auto mb-1" />
                      <div className="text-lg md:text-xl font-bold text-gray-900">{profile?.completedJobs || 0}</div>
                      <div className="text-[11px] md:text-xs text-gray-500 leading-tight">Jobs Done</div>
                    </div>
                    <div className="bg-white rounded-lg shadow-sm border border-slate-100 p-3 md:p-4 text-center">
                      <Star className="h-5 w-5 text-yellow-500 mx-auto mb-1" />
                      <div className="text-lg md:text-xl font-bold text-gray-900">{profile?.avgRating ? Number(profile.avgRating).toFixed(1) : '—'}</div>
                      <div className="text-[11px] md:text-xs text-gray-500 leading-tight">Avg Rating</div>
                    </div>
                    <div className="bg-white rounded-lg shadow-sm border border-slate-100 p-3 md:p-4 text-center">
                      <Award className="h-5 w-5 text-green-600 mx-auto mb-1" />
                      <div className="text-lg md:text-xl font-bold text-gray-900">{profile?.reviewCount || 0}</div>
                      <div className="text-[11px] md:text-xs text-gray-500 leading-tight">Reviews</div>
                    </div>
                  </div>
                )}

                {/* Portfolio CTA when contractor has no posts yet */}
                {isContractor && portfolio.length === 0 && (
                  <div className="text-center py-8 bg-gradient-to-br from-slate-50 to-rose-50 rounded-2xl border-2 border-dashed border-slate-200">
                    <div className="text-5xl mb-3">📸</div>
                    <h3 className="font-bold text-slate-900 mb-1">Showcase your work</h3>
                    <p className="text-sm text-slate-500 mb-4">Add completed projects to attract more clients</p>
                    <button
                      onClick={() => setShowPortfolioForm(true)}
                      className="inline-flex items-center gap-2 bg-brand text-white font-semibold px-5 py-2.5 rounded-xl hover:shadow-lg transition-all text-sm"
                    >
                      Post Your First Project
                    </button>
                  </div>
                )}

                {!isContractor && (
                  <>
                    {/* Your Projects — merged view of drafts + posted jobs */}
                    {(savedProjectsList.length > 0 || jobs.length > 0) && (() => {
                      // Build merged list: drafts that haven't been published as jobs yet,
                      // plus posted jobs. A saved project that is 'posted' should appear
                      // only once, as the posted job entry.
                      const publishedLeadIds = new Set(
                        savedProjectsList.filter(sp => sp.postedAsLeadId).map(sp => sp.postedAsLeadId)
                      );
                      const draftItems = savedProjectsList
                        .filter(sp => sp.status !== 'posted')
                        .map(sp => ({
                          id: sp.id,
                          title: sp.title,
                          status: 'draft' as const,
                          category: sp.category,
                          locationDisplay: [sp.city, sp.province].filter(Boolean).join(', ') || '',
                          budget: sp.budget || null,
                          date: sp.createdAt,
                          href: `/homeowner/saved-projects`,
                          actionLabel: 'Edit Draft',
                          secondaryHref: `/homeowner/saved-projects`,
                          secondaryLabel: 'Post to Board',
                        }));
                      const postedItems = jobs.map((j: any) => ({
                        id: j.id,
                        title: j.title,
                        status: 'posted' as const,
                        category: j.category || '',
                        locationDisplay: [j.city, j.province].filter(Boolean).join(', ') || j.location || '',
                        budget: j.budget || null,
                        date: j.createdAt,
                        href: `/homeowner/jobs/${j.id}`,
                        actionLabel: 'View Job',
                        secondaryHref: null,
                        secondaryLabel: null,
                      }));
                      const merged = [...draftItems, ...postedItems]
                        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                        .slice(0, 4);
                      if (merged.length === 0) return null;
                      return (
                        <div className="bg-white rounded-lg md:rounded-xl shadow-md border border-slate-200 p-4 md:p-5">
                          <div className="flex items-center justify-between mb-4">
                            <h2 className="text-base md:text-lg font-bold text-slate-900">Your Projects</h2>
                            <Link
                              href="/homeowner/saved-projects"
                              className="text-xs font-semibold text-rose-700 hover:underline whitespace-nowrap"
                            >
                              View All →
                            </Link>
                          </div>
                          <div className="space-y-3">
                            {merged.map(item => (
                              <div key={item.id} className="flex items-start gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                      item.status === 'posted'
                                        ? 'bg-green-100 text-green-800'
                                        : 'bg-orange-100 text-orange-700'
                                    }`}>
                                      {item.status === 'posted' ? 'Posted' : 'Draft'}
                                    </span>
                                    {item.category && (
                                      <span className="text-xs text-slate-500">{item.category}</span>
                                    )}
                                  </div>
                                  <p className="text-sm font-semibold text-slate-900 truncate">{item.title}</p>
                                  <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400 flex-wrap">
                                    {item.locationDisplay && <span>📍 {item.locationDisplay}</span>}
                                    {item.budget && <span>💰 {item.budget}</span>}
                                    <span>{new Date(item.date).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}</span>
                                  </div>
                                </div>
                                <Link
                                  href={item.href}
                                  className="flex-shrink-0 text-xs bg-brand text-white font-semibold px-3 py-1.5 rounded-lg hover:bg-brand-dark transition-colors whitespace-nowrap"
                                >
                                  {item.actionLabel}
                                </Link>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Project Hub CTA */}
                    <div className="bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg p-5 md:p-6 lg:p-8 border border-slate-200">
                      <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-slate-900 mb-3">Your Project Hub</h2>
                      <p className="text-slate-600 text-sm md:text-base mb-5">
                        Start with an instant AI estimate, then post to the job board to get contractor applications.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <Link
                          data-tour="ai-estimate-link"
                          href="/"
                          className="inline-flex items-center justify-center gap-2 bg-brand text-white px-5 py-3 rounded-lg font-semibold hover:shadow-lg transition-all"
                        >
                          Get a Free AI Estimate
                        </Link>
                        <Link
                          data-tour="post-job-link"
                          href="/create-lead"
                          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg font-semibold border border-rose-200 text-rose-800 bg-rose-50 hover:bg-rose-100 transition-colors"
                        >
                          Post a Job Manually
                        </Link>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {activeTab === 'work' && (
              <div className="space-y-4">
                {/* Add post button */}
                <div className="flex justify-between items-center">
                  <h2 className="text-lg font-bold text-slate-900">Recent Work</h2>
                  <button
                    onClick={() => setShowPortfolioForm(true)}
                    className="bg-brand text-white px-4 py-2 rounded-xl flex items-center gap-1.5 font-semibold shadow text-sm hover:shadow-md transition-all"
                  >
                    <Plus className="h-4 w-4" />
                    Post Work
                  </button>
                </div>

                {portfolio.length > 0 ? (
                  <div className="space-y-4">
                    {portfolio.map((item) => (
                      <div key={item.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Feed image */}
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.title}
                            className="w-full object-cover max-h-72"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                          />
                        )}
                        <div className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1 flex-wrap">
                                <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full capitalize">{item.projectType}</span>
                                <span className="text-xs text-slate-400">{new Date(item.createdAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                              </div>
                              <h3 className="font-semibold text-slate-900 text-base leading-snug">{item.title}</h3>
                              {item.description && (
                                <p className="text-sm text-slate-600 mt-1 leading-relaxed">{item.description}</p>
                              )}
                              <div className="mt-2">
                                <PortfolioLikeButton itemId={item.id} readOnly />
                              </div>
                            </div>
                            <div className="flex gap-1 flex-shrink-0">
                              <button
                                onClick={() => setEditingPortfolioItem(item)}
                                className="text-slate-400 hover:text-rose-700 p-1.5 rounded-lg hover:bg-rose-50 transition-colors"
                              >
                                <Edit className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => handleDeletePortfolioItem(item.id)}
                                className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition-colors"
                              >
                                <Trash className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-gradient-to-br from-slate-50 to-rose-50 rounded-2xl border-2 border-dashed border-slate-200">
                    <Camera className="h-10 w-10 text-rose-300 mx-auto mb-3" />
                    <h3 className="font-bold text-slate-900 mb-1">Share your completed work</h3>
                    <p className="text-sm text-slate-500 mb-4 max-w-xs mx-auto">Post photos of finished projects to attract more clients</p>
                    <button
                      onClick={() => setShowPortfolioForm(true)}
                      className="bg-brand text-white px-5 py-2.5 rounded-xl font-semibold text-sm hover:shadow-md transition-all inline-flex items-center gap-2"
                    >
                      <Camera className="h-4 w-4" />
                      Post Your First Project
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'accepted-jobs' && isContractor && (
              <div className="bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg p-4 md:p-6 lg:p-8 border border-slate-200">
                <div className="mb-4 md:mb-6">
                  <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-slate-900 mb-2">Accepted Jobs</h2>
                  <p className="text-sm md:text-base text-slate-600">Jobs you've accepted and are currently working on or have completed.</p>
                </div>

                <AcceptedJobsList
                  contractorId={authUser?.id || ''}
                  highlightJobId={searchParams.get('appointmentJobId')}
                />
              </div>
            )}

            {activeTab === 'messages' && isContractor && (
              <div className="bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg p-4 md:p-6 lg:p-8 border border-slate-200">
                <div className="mb-4 md:mb-6">
                  <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-slate-900 mb-2">Messages</h2>
                  <p className="text-sm md:text-base text-slate-600">Chat with homeowners about your accepted jobs.</p>
                </div>

                <ProfileMessagesPreview contractorId={authUser?.id || ''} />
              </div>
            )}

            {activeTab === 'categories' && (
              <div className="bg-white rounded-lg md:rounded-xl shadow-md md:shadow-lg p-4 md:p-6 lg:p-8 border border-slate-200">
                <div className="mb-4 md:mb-6">
                  <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-slate-900 mb-2">My Categories</h2>
                  <p className="text-sm md:text-base text-slate-600">
                    {maxCategories > 0 
                      ? `Select up to ${maxCategories} categories to receive leads from. You've selected ${selectedCategories.length}/${maxCategories}.`
                      : "Subscribe to a tier to start selecting categories and receiving leads."}
                  </p>
                </div>

                {maxCategories === 0 ? (
                  <div className="text-center py-8 md:py-12">
                    <div className="bg-gradient-to-br from-rose-50 to-orange-50 rounded-xl md:rounded-2xl p-6 md:p-8 max-w-md mx-auto">
                      <div className="w-12 h-12 md:w-16 md:h-16 bg-brand rounded-full flex items-center justify-center mx-auto mb-3 md:mb-4">
                        <Briefcase className="h-6 w-6 md:h-8 md:w-8 text-white" />
                      </div>
                      <h3 className="text-lg md:text-xl font-bold text-slate-900 mb-2">No Active Subscription</h3>
                      <p className="text-sm md:text-base text-slate-600 mb-4 md:mb-6">
                        Subscribe to a tier to unlock category selection and start receiving leads.
                      </p>
                      <Link
                        href="/contractor/subscriptions"
                        className="inline-flex items-center gap-2 bg-brand text-white px-5 md:px-6 py-2.5 md:py-3 rounded-lg md:rounded-xl font-semibold hover:shadow-xl transform hover:scale-105 transition-all text-sm md:text-base"
                      >
                        View Subscription Tiers
                        <span className="text-lg md:text-xl">→</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Selected Categories */}
                    {selectedCategories.length > 0 && (
                      <div className="mb-8 p-6 bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl border-2 border-green-200">
                        <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
                          <CheckCircle2 className="h-5 w-5 text-green-600" />
                          Active Categories ({selectedCategories.length})
                        </h3>
                        <div className="flex flex-wrap gap-2">
                          {selectedCategories.map((catId) => {
                            const category = CATEGORY_GROUPS
                              .flatMap(g => g.categories)
                              .find(c => c.id === catId);
                            return category ? (
                              <div
                                key={catId}
                                className="bg-white px-4 py-2 rounded-lg shadow-sm border border-green-200 flex items-center gap-2 group hover:bg-red-50 hover:border-red-300 transition-all cursor-pointer"
                                onClick={async () => {
                                  const newCategories = selectedCategories.filter(id => id !== catId);
                                  setSelectedCategories(newCategories);
                                  try {
                                    await fetch('/api/user/subscription', {
                                      method: 'PUT',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ userId: authUser?.id, categories: newCategories })
                                    });
                                  } catch (e) {
                                    console.error('Failed to update categories:', e);
                                  }
                                }}
                              >
                                <span className="font-medium text-slate-900">{category.name}</span>
                                <X className="h-4 w-4 text-slate-400 group-hover:text-red-600" />
                              </div>
                            ) : null;
                          })}
                        </div>
                      </div>
                    )}

                    {/* Available Categories */}
                    {selectedCategories.length < maxCategories && (
                      <div>
                        <h3 className="text-lg font-bold text-slate-900 mb-4">
                          Available Categories ({maxCategories - selectedCategories.length} slots remaining)
                        </h3>
                        <div className="space-y-6">
                          {CATEGORY_GROUPS.map((group) => {
                            const availableCategories = group.categories.filter(
                              cat => !selectedCategories.includes(cat.id)
                            );
                            
                            if (availableCategories.length === 0) return null;
                            
                            return (
                              <div key={group.id} className="border border-slate-200 rounded-xl p-6">
                                <h4 className="font-bold text-slate-900 mb-2">{group.name}</h4>
                                <p className="text-sm text-slate-600 mb-4">{group.description}</p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  {availableCategories.map((category) => (
                                    <button
                                      key={category.id}
                                      onClick={async () => {
                                        if (selectedCategories.length >= maxCategories) return;
                                        const newCategories = [...selectedCategories, category.id];
                                        setSelectedCategories(newCategories);
                                        try {
                                          await fetch('/api/user/subscription', {
                                            method: 'PUT',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ userId: authUser?.id, categories: newCategories })
                                          });
                                        } catch (e) {
                                          console.error('Failed to update categories:', e);
                                        }
                                      }}
                                      disabled={selectedCategories.length >= maxCategories}
                                      className="text-left p-4 border-2 border-slate-200 rounded-lg hover:border-rose-500 hover:bg-rose-50 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
                                    >
                                      <div className="font-medium text-slate-900 group-hover:text-rose-700">
                                        {category.name}
                                      </div>
                                      <div className="text-sm text-slate-500 mt-1">
                                        Click to add
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {selectedCategories.length >= maxCategories && (
                      <div className="mt-8 p-6 bg-gradient-to-br from-rose-50 to-orange-50 rounded-xl border-2 border-rose-200">
                        <h3 className="text-lg font-bold text-slate-900 mb-2">
                          🎉 All category slots filled!
                        </h3>
                        <p className="text-slate-600 mb-4">
                          You've selected the maximum number of categories for your tier. Want to add more?
                        </p>
                        <Link
                          href="/contractor/subscriptions"
                          className="inline-flex items-center gap-2 bg-brand text-white px-6 py-3 rounded-xl font-semibold hover:shadow-xl transform hover:scale-105 transition-all"
                        >
                          Upgrade Your Subscription
                          <span className="text-xl">→</span>
                        </Link>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'jobs' && isContractor && (
              <div className="bg-white rounded-lg shadow-md p-6">
                <h2 className="text-xl font-bold text-gray-900 mb-6">Recent Jobs</h2>
                
                {jobs.length > 0 ? (
                  <div className="space-y-4">
                    {jobs.map((job) => (
                      <div key={job.id} className="border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow">
                        <div className="flex justify-between items-start">
                          <div>
                            <h3 className="font-bold text-gray-900">{job.title}</h3>
                            <div className="flex items-center text-sm text-gray-600 mt-1">
                              <DollarSign className="h-4 w-4 mr-1" />
                              {job.budget}
                            </div>
                          </div>
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            job.status === 'completed' ? 'bg-green-100 text-green-800' :
                            job.status === 'in-progress' ? 'bg-rose-100 text-rose-800' :
                            'bg-gray-100 text-gray-800'
                          }`}>
                            {job.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12">
                    <Briefcase className="h-12 w-12 text-gray-400 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900 mb-2">No jobs yet</h3>
                    <p className="text-gray-600">Start accepting jobs to build your work history.</p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'projects' && !isContractor && (
              <div className="bg-white rounded-xl shadow-lg p-6 md:p-8 border border-slate-200">
                <SavedProjectsList homeownerId={profile?.id || ''} />
              </div>
            )}

            {activeTab === 'estimates' && !isContractor && (
              <div className="bg-white rounded-xl shadow-lg p-6 md:p-8 border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-6">My AI Estimates</h2>
                {savedEstimates.length > 0 ? (
                  <div className="grid md:grid-cols-2 gap-4">
                    {savedEstimates.map((estimate) => (
                      <div key={estimate.id} className="w-full max-w-full min-w-0 border-2 border-slate-200 rounded-xl p-4 hover:shadow-lg transition-all bg-gradient-to-br from-white to-slate-50">
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          {(estimate as any).lead ? (
                            <span className="text-xs font-bold px-2 py-1 rounded-full bg-emerald-100 text-emerald-800">
                              ✅ Posted Job
                            </span>
                          ) : estimate.aiPowered ? (
                            <span className="text-xs font-bold px-2 py-1 rounded-full bg-rose-50 text-rose-900">
                              ✨ AI Estimate
                            </span>
                          ) : null}
                          {estimate.hasVoice && (
                            <span className="text-xs font-semibold px-2 py-1 rounded-full bg-teal-100 text-teal-700">
                              🎤 Voice
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-800 mb-1 truncate">
                          {(estimate as any).lead?.title || estimate.enhancedDescription || 'Project'}
                        </p>
                        <p className="text-slate-600 text-xs mb-3 line-clamp-2">{estimate.description}</p>
                        <div className="bg-gradient-to-r from-rose-50 to-orange-50 rounded-lg p-3 border border-rose-100">
                          <div className="text-lg font-bold text-rose-900 break-words">
                            ${estimate.minCost.toLocaleString()} - ${estimate.maxCost.toLocaleString()}
                          </div>
                          {estimate.confidence > 0 && (
                            <div className="text-xs text-slate-600">{estimate.confidence}% confidence</div>
                          )}
                        </div>
                        <div className="mt-3 flex gap-2">
                          {(estimate as any).lead ? (
                            <Link
                              href={`/homeowner/jobs/${(estimate as any).lead.id}`}
                              className="flex-1 text-xs bg-emerald-700 text-white py-2 px-3 rounded-lg hover:bg-emerald-800 transition-colors text-center"
                            >
                              View Job
                            </Link>
                          ) : (
                            <Link
                              href={`/homeowner/estimates/${estimate.id}`}
                              className="flex-1 text-xs bg-rose-700 text-white py-2 px-3 rounded-lg hover:bg-rose-800 transition-colors text-center"
                            >
                              Review &amp; Post Job
                            </Link>
                          )}
                          <button
                            onClick={async () => {
                              if (confirm('Delete this estimate?')) {
                                await fetch(`/api/estimates?id=${estimate.id}&homeownerId=${authUser?.id}`, { method: 'DELETE' });
                                setSavedEstimates(prev => prev.filter(e => e.id !== estimate.id));
                              }
                            }}
                            className="px-3 py-2 text-slate-400 hover:text-red-600 transition-colors"
                          >
                            <Trash className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-gradient-to-br from-rose-50 to-orange-50 rounded-xl">
                    <div className="text-6xl mb-4">🤖</div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">No Estimates Yet</h3>
                    <p className="text-slate-600 mb-4">Get instant cost estimates for your renovation projects</p>
                    <a href="/" className="inline-block bg-brand text-white font-bold py-3 px-6 rounded-lg hover:shadow-lg transition-all">
                      Get Free Estimate
                    </a>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'jobs' && !isContractor && (
              <div className="bg-white rounded-xl shadow-lg p-6 md:p-8 border border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
                  <h2 className="text-2xl font-bold text-slate-900">My Posted Jobs</h2>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/"
                      className="inline-flex items-center justify-center bg-brand text-white font-semibold px-4 py-2.5 rounded-lg hover:shadow-lg transition-all"
                    >
                      Get AI Estimate
                    </Link>
                    <Link
                      href="/create-lead"
                      className="inline-flex items-center justify-center text-rose-800 bg-rose-50 border border-rose-200 font-semibold px-4 py-2.5 rounded-lg hover:bg-rose-100 transition-all"
                    >
                      Post Manually
                    </Link>
                  </div>
                </div>
                {jobs.length > 0 ? (
                  <div className="space-y-4">
                    {jobs.map((job) => (
                      <div key={job.id} className="w-full max-w-full min-w-0 border-2 border-slate-200 rounded-xl p-5 hover:shadow-lg transition-all">
                        <div className="flex flex-col sm:flex-row items-start sm:justify-between gap-2 mb-3">
                          <div className="flex-1 min-w-0">
                            <h3 className="text-lg font-bold text-slate-900 mb-1 break-words">{job.title}</h3>
                            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                              <span>Budget: {typeof job.budget === 'number' ? `$${job.budget.toLocaleString()}` : job.budget}</span>
                              <span>•</span>
                              <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${getHomeownerJobStatusStyles(job.status)}`}>
                                {formatJobStatus(job.status)}
                              </span>
                              {job.applications && (
                                <>
                                  <span>•</span>
                                  <span>{job.applications.length} {job.applications.length === 1 ? 'Application' : 'Applications'}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="text-xs text-slate-500">
                            {new Date(job.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Link
                            href={`/homeowner/jobs/${job.id}`}
                            className="inline-block text-sm bg-slate-100 text-slate-800 py-2 px-4 rounded-lg hover:bg-slate-200 transition-colors"
                          >
                            View Job Details
                          </Link>
                          <Link
                            href={`/homeowner/jobs/${job.id}/applications`}
                            className="inline-block text-sm bg-rose-700 text-white py-2 px-4 rounded-lg hover:bg-rose-800 transition-colors"
                          >
                            View Applications
                          </Link>
                          <button
                            onClick={() => handleDeleteHomeownerJob(job.id)}
                            className="inline-block text-sm bg-red-50 text-red-600 py-2 px-4 rounded-lg hover:bg-red-100 border border-red-200 transition-colors"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-gradient-to-br from-rose-50 to-orange-50 rounded-xl">
                    <div className="text-6xl mb-4">📝</div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">No Posted Jobs Yet</h3>
                    <p className="text-slate-600 mb-4">Get an AI estimate, then post it to get quotes from verified contractors</p>
                    <a href="/" className="inline-block bg-brand text-white font-bold py-3 px-6 rounded-lg hover:shadow-lg transition-all">
                      Get AI Estimate
                    </a>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'recently-used' && !isContractor && (
              <div className="bg-white rounded-xl shadow-lg p-6 md:p-8 border border-slate-200">
                <h2 className="text-2xl font-bold text-slate-900 mb-2">Recently Used Contractors</h2>
                <p className="text-sm text-slate-500 mb-6">
                  Contractors you've formally hired or completed a job with through QuoteXbert.
                </p>

                {recentlyUsedContractors.length > 0 ? (
                  <div className="space-y-4">
                    {recentlyUsedContractors.map((c) => (
                      <div
                        key={c.contractorId}
                        className="border-2 border-slate-200 rounded-2xl p-5 hover:shadow-lg transition-all bg-gradient-to-br from-white to-slate-50"
                      >
                        <div className="flex items-start gap-4">
                          {c.profilePhoto ? (
                            <img
                              src={c.profilePhoto}
                              alt={c.companyName || c.name}
                              className="w-14 h-14 rounded-full object-cover flex-shrink-0 ring-2 ring-white shadow-sm"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-full bg-brand text-white flex items-center justify-center font-bold text-lg flex-shrink-0 ring-2 ring-white shadow-sm">
                              {(c.companyName || c.name).charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-slate-900 truncate">{c.companyName || c.name}</h3>
                              {c.verified && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                  ✓ Verified
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                              {c.trade && <span className="capitalize">{c.trade}</span>}
                              {c.city && <span>📍 {c.city}</span>}
                              {c.reviewCount > 0 && (
                                <span>⭐ {c.avgRating.toFixed(1)} ({c.reviewCount})</span>
                              )}
                              <span>{c.completedJobsWithHomeowner} completed job{c.completedJobsWithHomeowner !== 1 ? 's' : ''} with you</span>
                            </div>
                            <p className="text-xs text-slate-400 mt-2">
                              Most recent: <span className="font-medium text-slate-600">{c.mostRecentJobTitle}</span>
                              {' · '}
                              {new Date(c.mostRecentJobDate).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-4">
                          <a
                            href={`/contractors/profile/${c.contractorId}`}
                            className="inline-block text-sm bg-slate-100 text-slate-800 py-2 px-4 rounded-lg hover:bg-slate-200 transition-colors min-h-[40px] flex items-center"
                          >
                            View Profile
                          </a>
                          <a
                            href={`/messages?leadId=${c.mostRecentLeadId}`}
                            className="inline-block text-sm bg-rose-700 text-white py-2 px-4 rounded-lg hover:bg-rose-800 transition-colors min-h-[40px] flex items-center"
                          >
                            Message Again
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-12 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-xl">
                    <div className="text-6xl mb-4">🛠️</div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">No contractors used yet</h3>
                    <p className="text-slate-600 mb-4">Contractors you hire through QuoteXbert will appear here.</p>
                    <a href="/contractors" className="inline-block bg-brand text-white font-bold py-3 px-6 rounded-lg hover:shadow-lg transition-all">
                      Browse Contractors
                    </a>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'contact' && (
              <div className="bg-white rounded-xl shadow-lg p-5 md:p-6 border border-slate-200">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl md:text-2xl font-bold text-slate-900">Contact Information</h2>
                  {isEditing && (
                    <span className="text-xs text-rose-700 font-semibold bg-rose-50 px-3 py-1 rounded-full">Editing Mode</span>
                  )}
                </div>
                
                <div className="space-y-3">
                  {isEditing ? (
                    <>
                      {isContractor ? (
                        <>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Company Name</label>
                        <input
                          type="text"
                          value={editData.companyName || ''}
                          onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, companyName: v})); }}
                          className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                          placeholder="Your Company Name"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Trade/Specialty</label>
                        <input
                          type="text"
                          value={editData.trade}
                          onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, trade: v})); }}
                          className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                          placeholder="e.g., General Contractor, Plumber, Electrician"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Phone</label>
                        <input
                          type="tel"
                          value={editData.phone}
                          onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, phone: v})); }}
                          className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                          placeholder="(555) 123-4567"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">City</label>
                        <input
                          type="text"
                          value={editData.city}
                          onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, city: v})); }}
                          className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                          placeholder="Toronto"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-2">Website</label>
                        <input
                          type="url"
                          value={editData.website}
                          onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, website: v})); }}
                          className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                          placeholder="https://yourwebsite.com"
                        />
                      </div>
                        </>
                      ) : (
                        // ── Homeowner edit fields ──
                        <>
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-2">Display Name</label>
                            <p className="text-xs text-slate-500 mb-2">Used instead of your real name — contractors will see this.</p>
                            <input
                              type="text"
                              value={editData.displayName}
                              onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, displayName: v})); }}
                              className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                              placeholder="e.g., Alex or HomeRenovator2025"
                              style={{ fontSize: '16px' }}
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-2">Phone</label>
                            <input
                              type="tel"
                              value={editData.phone}
                              onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, phone: v})); }}
                              className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                              placeholder="(555) 123-4567"
                              style={{ fontSize: '16px' }}
                            />
                          </div>
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-2">City</label>
                            <input
                              type="text"
                              value={editData.city}
                              onChange={(e) => { const v = e.target.value; setEditData(prev => ({...prev, city: v})); }}
                              className="w-full p-4 border-2 border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500 focus:border-rose-500 transition-all"
                              placeholder="Toronto"
                              style={{ fontSize: '16px' }}
                            />
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex items-center p-3 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors">
                        <div className="flex-shrink-0 w-10 h-10 bg-brand rounded-lg flex items-center justify-center">
                          <Mail className="h-5 w-5 text-white" />
                        </div>
                        <div className="ml-3">
                          <p className="text-xs font-semibold text-slate-500 uppercase">Email</p>
                          <p className="text-sm font-medium text-slate-900">{authUser.email}</p>
                        </div>
                      </div>
                      {profile?.phone ? (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors">
                          <div className="flex-shrink-0 w-10 h-10 bg-brand rounded-lg flex items-center justify-center">
                            <Phone className="h-5 w-5 text-white" />
                          </div>
                          <div className="ml-3">
                            <p className="text-xs font-semibold text-slate-500 uppercase">Phone</p>
                            <p className="text-sm font-medium text-slate-900">{profile.phone}</p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300">
                          <Phone className="h-4 w-4 text-slate-400 mr-2.5" />
                          <span className="text-sm text-slate-500 italic">No phone number added</span>
                        </div>
                      )}
                      {profile?.website ? (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors">
                          <div className="flex-shrink-0 w-10 h-10 bg-brand rounded-lg flex items-center justify-center">
                            <Globe className="h-5 w-5 text-white" />
                          </div>
                          <div className="ml-3 flex-1 min-w-0">
                            <p className="text-xs font-semibold text-slate-500 uppercase">Website</p>
                            <a href={profile.website} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-rose-700 hover:text-rose-900 hover:underline truncate block">
                              {profile.website}
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300">
                          <Globe className="h-4 w-4 text-slate-400 mr-2.5" />
                          <span className="text-sm text-slate-500 italic">No website added</span>
                        </div>
                      )}
                      {profile?.city ? (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl hover:bg-slate-100 transition-colors">
                          <div className="flex-shrink-0 w-10 h-10 bg-brand rounded-lg flex items-center justify-center">
                            <MapPin className="h-5 w-5 text-white" />
                          </div>
                          <div className="ml-3">
                            <p className="text-xs font-semibold text-slate-500 uppercase">Location</p>
                            <p className="text-sm font-medium text-slate-900">{profile.city}</p>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center p-3 bg-slate-50 rounded-xl border-2 border-dashed border-slate-300">
                          <MapPin className="h-4 w-4 text-slate-400 mr-2.5" />
                          <span className="text-sm text-slate-500 italic">No location added</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Location */}
            {profile?.city && (
              <div className="bg-white rounded-lg shadow-md p-6">
                <h3 className="text-lg font-bold text-gray-900 mb-4">Location</h3>
                <div className="flex items-center text-gray-700">
                  <MapPin className="h-5 w-5 mr-2 text-rose-700" />
                  <span>{profile.city}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Portfolio Form Modal */}
      {showPortfolioForm && (
        <PortfolioForm
          onSubmit={handleAddPortfolioItem}
          onCancel={() => setShowPortfolioForm(false)}
          userId={authUser?.id || ''}
        />
      )}

      {/* Portfolio Edit Modal */}
      {editingPortfolioItem && (
        <PortfolioForm
          onSubmit={(data) => handleEditPortfolioItem(editingPortfolioItem.id, data)}
          onCancel={() => setEditingPortfolioItem(null)}
          userId={authUser?.id || ''}
          initialData={editingPortfolioItem}
        />
      )}
    </div>
  );
}

// Portfolio Form Component
interface PortfolioFormProps {
  onSubmit: (data: any) => void;
  onCancel: () => void;
  userId: string;
  initialData?: PortfolioItem;
}

function PortfolioForm({ onSubmit, onCancel, userId, initialData }: PortfolioFormProps) {
  const toast = useToast();
  const [formData, setFormData] = useState({
    title: initialData?.title || '',
    description: initialData?.description || '',
    projectType: initialData?.projectType || 'general',
    imageUrl: initialData?.imageUrl || ''
  });
  const [uploading, setUploading] = useState(false);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast.error('Please upload a valid image file (JPEG, PNG, or WebP)');
      return;
    }

    // Validate file size (5MB max)
    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      toast.error('Image is too large. Maximum size is 5MB. Please compress it and try again.');
      return;
    }

    setUploading(true);
    try {
      const formDataUpload = new FormData();
      formDataUpload.append('file', await optimizeBrowserPhoto(file, { width: 1920, height: 1920, maxUploadBytes: 5 * 1024 * 1024 }));
      formDataUpload.append('userId', userId);
      formDataUpload.append('type', 'portfolio');

      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formDataUpload
      });

      if (response.ok) {
        const result = await response.json();
        // Upload API returns `url` for profile uploads and `files[0]` for portfolio uploads
        const uploadedUrl = result.url || result.files?.[0] || '';
        setFormData(prev => ({ ...prev, imageUrl: uploadedUrl }));
        console.log('[PORTFOLIO] Image uploaded successfully:', uploadedUrl);
      } else {
        const errorData = await response.json();
        toast.error(errorData.error || 'Failed to upload image');
      }
    } catch (error) {
      console.error('Upload error:', error);
      toast.error('Upload failed. Please check your connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title) {
      toast.error('Please enter a project title');
      return;
    }
    onSubmit(formData);
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg flex flex-col max-h-[85dvh]">
        {/* Scrollable body — pb-28 ensures content clears the sticky bottom nav */}
        <div className="overflow-y-auto flex-1 p-5 sm:p-6 pb-28">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-lg font-bold text-gray-900">
              {initialData ? 'Edit Project' : 'Add Portfolio Project'}
            </h2>
            <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-600 p-1">
              <X className="h-5 w-5" />
            </button>
          </div>

          <form id="portfolioModalForm" onSubmit={handleSubmit} className="space-y-4">
            {/* Project Title */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                Project Title <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={formData.title}
                onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
                placeholder="e.g., Modern Kitchen Renovation"
                required
              />
            </div>

            {/* Project Type */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                Project Type
              </label>
              <select
                value={formData.projectType}
                onChange={(e) => setFormData(prev => ({ ...prev, projectType: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
              >
                <option value="general">General</option>
                <option value="kitchen">Kitchen</option>
                <option value="bathroom">Bathroom</option>
                <option value="flooring">Flooring</option>
                <option value="painting">Painting</option>
                <option value="electrical">Electrical</option>
                <option value="plumbing">Plumbing</option>
                <option value="roofing">Roofing</option>
                <option value="hvac">HVAC</option>
                <option value="landscaping">Landscaping</option>
                <option value="outdoor">Outdoor</option>
                <option value="handyman">Handyman</option>
              </select>
            </div>

            {/* Description */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                Description
              </label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500 focus:border-rose-500"
                rows={3}
                placeholder="Brief description of the project scope and results..."
              />
            </div>

            {/* Photo */}
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                Project Photo
              </label>
              <div className="border-2 border-dashed border-gray-200 rounded-xl p-4 bg-gray-50">
                {formData.imageUrl ? (
                  <div className="relative">
                    <img src={formData.imageUrl} alt="Project" className="w-full h-44 object-cover rounded-lg" />
                    <button
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, imageUrl: '' }))}
                      className="absolute top-2 right-2 bg-white/90 text-gray-600 hover:text-red-600 p-1 rounded-full shadow"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="text-center">
                    <Camera className="h-10 w-10 text-gray-300 mx-auto mb-2" />
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                      id="portfolioImageUpload"
                    />
                    <label
                      htmlFor="portfolioImageUpload"
                      className="cursor-pointer inline-flex items-center gap-2 bg-brand text-white px-4 py-2 rounded-lg text-sm font-semibold hover:shadow-md transition-all"
                    >
                      {uploading ? 'Uploading...' : 'Upload Photo'}
                    </label>
                    <p className="text-xs text-gray-400 mt-1.5">JPEG, PNG or WebP · max 5MB</p>
                  </div>
                )}
              </div>
            </div>

          </form>
        </div>

        {/* Sticky action bar — always visible above bottom nav */}
        <div className="flex gap-3 px-5 pb-4 pt-3 border-t border-gray-100 bg-white flex-shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 px-4 py-3 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { const f = document.getElementById('portfolioModalForm') as HTMLFormElement; f?.requestSubmit(); }}
            className="flex-1 px-4 py-3 bg-brand text-white rounded-xl text-sm font-semibold hover:shadow-md transition-all"
          >
            {initialData ? 'Save Changes' : 'Post Project'}
          </button>
        </div>
      </div>
    </div>
  );
}

