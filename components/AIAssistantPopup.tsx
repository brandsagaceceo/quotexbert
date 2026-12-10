"use client";

import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { X, MessageCircle, Sparkles, Home, Briefcase, Send, Paperclip } from 'lucide-react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { getAssistantNavigationIntent } from '@/lib/ai-assistant-navigation';
import { saveAssistantVisualizerHandoff } from '@/lib/assistant-visualizer-handoff';

interface Message {
  role: 'assistant' | 'user';
  content: string;
  photoCount?: number;
  actions?: { label: string; href: string; variant?: 'primary' | 'secondary'; draft?: string; ownerId?: string }[];
}

interface GuidedJobDraft {
  id: string;
  title: string;
  description: string;
  category: string;
  city: string | null;
  province: string | null;
  zipCode: string | null;
  budget: string | null;
  timeline: string | null;
  materials: string[];
  photos: string[];
}

export default function AIAssistantPopup() {
  const { authUser, isSignedIn } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const estimateIdFromUrl = searchParams.get('assistantEstimate');
  const quoteIdFromUrl = searchParams.get('assistantQuote');
  const projectIdFromUrl = searchParams.get('assistantProject');
  const jobIdFromUrl = searchParams.get('assistantJob');
  const profileContextFromUrl = searchParams.get('assistantProfile');
  const contractorQuoteIdFromUrl = searchParams.get('assistantContractorQuote');
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [userType, setUserType] = useState<'homeowner' | 'contractor' | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showHelperBubble, setShowHelperBubble] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [guidedAiEnabled, setGuidedAiEnabled] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [photoUploadBusy, setPhotoUploadBusy] = useState(false);
  const [assistantPhotos, setAssistantPhotos] = useState<string[]>([]);
  const [assistantEstimateId, setAssistantEstimateId] = useState<string | null>(null);
  const [assistantQuoteId, setAssistantQuoteId] = useState<string | null>(null);
  const [assistantProjectId, setAssistantProjectId] = useState<string | null>(null);
  const [assistantJobId, setAssistantJobId] = useState<string | null>(null);
  const [assistantProfileContext, setAssistantProfileContext] = useState(false);
  const [assistantContractorQuoteId, setAssistantContractorQuoteId] = useState<string | null>(null);
  const [jobDraft, setJobDraft] = useState<GuidedJobDraft | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const chatWindowRef = useRef<HTMLDivElement>(null);
  const assistantPhotoInputRef = useRef<HTMLInputElement>(null);
  const activeAssistantContextRef = useRef<string | null>(null);

  useEffect(() => {
    fetch('/api/ai/assistant')
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        setGuidedAiEnabled(result.enabled === true);
      })
      .catch(() => setGuidedAiEnabled(false));
  }, []);

  // Pages where the widget should be hidden (forms, messaging, dense UIs)
  const HIDE_ON_PATHS = ['/messages', '/chat', '/create-lead', '/create-project', '/sign-in', '/sign-up', '/second-opinion', '/landing/estimate', '/profile', '/contractor/subscriptions', '/contractor/jobs', '/ai-quote', '/ai-renovation-check', '/billing'];
  const shouldHideForPath = HIDE_ON_PATHS.some((p) => pathname?.startsWith(p));

  // Hide widget when site-header mobile menu opens
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ open: boolean }>).detail;
      setMobileMenuOpen(detail.open);
      if (detail.open && isOpen) setIsOpen(false);
    };
    window.addEventListener('mobileMenuToggle', handler);
    return () => window.removeEventListener('mobileMenuToggle', handler);
  }, [isOpen]);

  useEffect(() => {
    // Determine user type
    if (isSignedIn && authUser) {
      setUserType(authUser.role === 'contractor' ? 'contractor' : 'homeowner');
    }

    // Check cooldown period (24 hours since last dismissal)
    const lastDismissed = localStorage.getItem('aiAssistantLastDismissed');
    if (lastDismissed) {
      const hoursSinceDismissed = (Date.now() - parseInt(lastDismissed)) / (1000 * 60 * 60);
      if (hoursSinceDismissed < 24) {
        return;
      }
    }

    // Only auto-open once per session
    const shownThisSession = sessionStorage.getItem('aiAssistantShownThisSession');
    if (shownThisSession) {
      return;
    }

    // Auto-open disabled — widget button remains visible for users to click
  }, [isSignedIn, authUser]);

  // Auto-hide on form/messaging pages and when estimator/form is in viewport on mobile
  useEffect(() => {
    if (shouldHideForPath) {
      setIsHidden(true);
      if (isOpen) setIsOpen(false);
      return;
    }

    // Hide on pages that opt-out via data attribute (e.g. not-found page)
    const hasOptOut = typeof document !== 'undefined' && !!document.querySelector('[data-no-ai-widget]');
    if (hasOptOut) {
      setIsHidden(true);
      return;
    }

    const handleScroll = () => {
      if (!buttonRef.current) return;
      
      const viewportHeight = window.innerHeight;
      const scrollY = window.scrollY;
      const docHeight = document.documentElement.scrollHeight;
      
      // Hide if near bottom (within 300px) on mobile to avoid overlapping CTAs
      if (window.innerWidth < 768) {
        const nearBottom = scrollY + viewportHeight > docHeight - 300;
        setIsHidden(nearBottom);
      } else {
        setIsHidden(false);
      }
    };

    setIsHidden(false);
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [shouldHideForPath, pathname]);

  // On mobile: hide widget when the estimator tool is scrolled into view
  useEffect(() => {
    if (shouldHideForPath || typeof window === 'undefined') return;
    const estimatorEl = document.querySelector('[data-estimator]');
    if (!estimatorEl) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry || window.innerWidth >= 768) return; // desktop: no-op
        if (entry.isIntersecting) {
          setIsHidden(true);
        } else {
          setIsHidden(false);
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(estimatorEl);
    return () => observer.disconnect();
  }, [shouldHideForPath, pathname]);

  // On mobile: hide widget when any input/textarea/select is focused (user is interacting with a form).
  // IMPORTANT: exclude focus events that happen inside the chat window itself — otherwise the
  // widget's own input field closes the popup every time the user tries to type.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleFocusIn = (e: FocusEvent) => {
      if (window.innerWidth >= 768) return;
      // If the focused element is inside our chat window, do NOT hide
      if (chatWindowRef.current && chatWindowRef.current.contains(e.target as Node)) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        setIsHidden(true);
        if (isOpen) setIsOpen(false);
      }
    };
    const handleFocusOut = () => {
      if (window.innerWidth >= 768) return;
      // Small delay to allow new focus to settle — if another field is focused, handleFocusIn will re-hide
      setTimeout(() => {
        const active = document.activeElement;
        // If focus moved into the chat window, keep it visible
        if (chatWindowRef.current && chatWindowRef.current.contains(active as Node)) return;
        const tag = active?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !shouldHideForPath) {
          setIsHidden(false);
        }
      }, 200);
    };
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, [shouldHideForPath, isOpen]);

  // Show a one-time helper bubble for contractors to aid discoverability
  useEffect(() => {
    if (userType !== 'contractor') return;
    if (typeof window !== 'undefined' && localStorage.getItem('aiHelperBubbleDismissed')) return;
    const timer = setTimeout(() => setShowHelperBubble(true), 3000);
    return () => clearTimeout(timer);
  }, [userType]);

  // Track virtual keyboard height on mobile so the chat window stays above it
  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const handleViewportChange = () => {
      const kbHeight = window.innerHeight - vv.height - vv.offsetTop;
      setKeyboardOffset(Math.max(0, kbHeight));
    };
    vv.addEventListener('resize', handleViewportChange);
    vv.addEventListener('scroll', handleViewportChange);
    return () => {
      vv.removeEventListener('resize', handleViewportChange);
      vv.removeEventListener('scroll', handleViewportChange);
    };
  }, []);

  const initializeChat = () => {
    const welcomeMessage: Message = {
      role: 'assistant',
      content: isSignedIn 
        ? `Hi ${authUser?.name || 'there'}! 👋 I'm your QuoteXbert AI assistant. How can I help you today?`
        : "Hi! 👋 I'm your QuoteXbert AI assistant. I can help homeowners get instant quotes and contractors find work. What brings you here today?",
      actions: isSignedIn 
        ? userType === 'homeowner'
          ? [
              { label: '📸 Get Instant Quote', href: '/#instant-quote', variant: 'primary' },
              { label: '📄 AI Quote Generator', href: '/ai-quote', variant: 'secondary' },
              { label: 'Visualize a Renovation', href: '/visualizer', variant: 'secondary' },
              { label: 'Prepare a Project', href: '/create-lead', variant: 'secondary' },
              { label: '👷 Browse Contractors', href: '/contractors', variant: 'secondary' },
            ]
          : [
              { label: '📋 Browse Jobs', href: '/contractor/jobs', variant: 'primary' },
              { label: '💼 My Profile', href: '/profile', variant: 'secondary' },
              { label: 'Manage Quotes', href: '/contractor/quotes', variant: 'secondary' },
              { label: '📖 View Terms', href: '#', variant: 'secondary' },
            ]
        : [
            { label: '🏠 I am a Homeowner', href: '#homeowner', variant: 'primary' },
            { label: '👷 I am a Contractor', href: '#contractor', variant: 'secondary' },
          ]
    };
    setMessages([welcomeMessage]);
  };

  useEffect(() => {
    let contextType:
      | 'estimate'
      | 'quote'
      | 'project'
      | 'job'
      | 'contractor-profile'
      | 'contractor-quote'
      | null = null;
    let contextId: string | null = null;
    if (estimateIdFromUrl) {
      contextType = 'estimate';
      contextId = estimateIdFromUrl;
    } else if (quoteIdFromUrl) {
      contextType = 'quote';
      contextId = quoteIdFromUrl;
    } else if (projectIdFromUrl) {
      contextType = 'project';
      contextId = projectIdFromUrl;
    } else if (jobIdFromUrl) {
      contextType = 'job';
      contextId = jobIdFromUrl;
    } else if (profileContextFromUrl === 'contractor') {
      contextType = 'contractor-profile';
      contextId = profileContextFromUrl;
    } else if (contractorQuoteIdFromUrl) {
      contextType = 'contractor-quote';
      contextId = contractorQuoteIdFromUrl;
    }

    if (!contextType || !contextId) {
      setAssistantEstimateId(null);
      setAssistantQuoteId(null);
      setAssistantProjectId(null);
      setAssistantJobId(null);
      setAssistantProfileContext(false);
      setAssistantContractorQuoteId(null);
      activeAssistantContextRef.current = null;
      return;
    }
    const isContractorContext =
      contextType === 'contractor-profile' || contextType === 'contractor-quote';
    if (
      !isSignedIn ||
      (isContractorContext
        ? authUser?.role !== 'contractor'
        : authUser?.role !== 'homeowner')
    ) {
      setAssistantEstimateId(null);
      setAssistantQuoteId(null);
      setAssistantProjectId(null);
      setAssistantJobId(null);
      setAssistantProfileContext(false);
      setAssistantContractorQuoteId(null);
      activeAssistantContextRef.current = null;
      return;
    }

    setAssistantEstimateId(contextType === 'estimate' ? contextId : null);
    setAssistantQuoteId(contextType === 'quote' ? contextId : null);
    setAssistantProjectId(contextType === 'project' ? contextId : null);
    setAssistantJobId(contextType === 'job' ? contextId : null);
    setAssistantProfileContext(contextType === 'contractor-profile');
    setAssistantContractorQuoteId(
      contextType === 'contractor-quote' ? contextId : null,
    );
    setIsOpen(true);
    const contextKey = `${authUser?.id ?? 'unknown'}:${contextType}:${contextId}`;
    if (activeAssistantContextRef.current !== contextKey) {
      activeAssistantContextRef.current = contextKey;
      initializeChat();
    }
  }, [estimateIdFromUrl, quoteIdFromUrl, projectIdFromUrl, jobIdFromUrl, profileContextFromUrl, contractorQuoteIdFromUrl, isSignedIn, authUser?.id, authUser?.role]);

  const handleActionClick = (href: string, label: string, draft?: string, ownerId?: string) => {
    if (href.startsWith('#assistant-question:')) {
      setInputValue(decodeURIComponent(href.slice('#assistant-question:'.length)));
    } else if (href === '#visualizer-description') {
      if (!isSignedIn || !authUser?.id || authUser.id !== ownerId || !draft) {
        setMessages((prev) => [...prev, { role: 'assistant', content: 'Please sign in to the same account and request the visualization again.' }]);
        return;
      }
      try {
        saveAssistantVisualizerHandoff(sessionStorage, authUser.id, draft);
        router.push('/visualizer?assistantDraft=1');
        setIsOpen(false);
      } catch (error) {
        setMessages((prev) => [...prev, {
          role: 'assistant',
          content: error instanceof Error && error.message.includes('1,000 characters')
            ? error.message
            : 'Could not transfer the description in this browser. You can open the visualizer and enter it there.',
          actions: [{ label: 'Open Visualizer', href: '/visualizer', variant: 'primary' }],
        }]);
      }
    } else if (href === '#homeowner') {
      const msg: Message = {
        role: 'assistant',
        content: "Perfect! As a homeowner, I can help you:\n\n✨ Get instant AI-powered quotes by uploading photos\n📄 Generate professional contracts instantly\n👷 Connect with verified contractors\n💰 100% free - no hidden fees!\n\nReady to get started?",
        actions: [
          { label: '📸 Upload Photos for Quote', href: '/#instant-quote', variant: 'primary' },
          { label: '📄 Generate Free Contract', href: '/ai-quote', variant: 'secondary' },
          { label: '📖 Read Blog Tips', href: '/blog', variant: 'secondary' },
        ]
      };
      setMessages(prev => [...prev, msg]);
    } else if (href === '#contractor') {
      const msg: Message = {
        role: 'assistant',
        content: "Welcome, contractor! QuoteXbert helps you:\n\n📋 Find qualified leads in your area\n💼 Build your portfolio\n⭐ Get reviews and ratings\n📊 Grow your business\n\n**Important:** By accepting jobs, you agree to our contractor terms including professional standards, response times, and quality guarantees.",
        actions: [
          { label: '📖 Read Terms & Conditions', href: '#terms', variant: 'primary' },
          { label: '👤 Create Contractor Profile', href: '/sign-up', variant: 'secondary' },
        ]
      };
      setMessages(prev => [...prev, msg]);
    } else if (href === '#terms') {
      setShowTerms(true);
    } else if (href === '#') {
      // Show terms for signed-in contractors
      setShowTerms(true);
    } else if (href === '#refresh') {
      window.location.reload();
    } else if (href.startsWith('mailto:')) {
      window.location.href = href;
    } else if (href.startsWith('/#')) {
      setIsOpen(false);
      if (pathname !== '/') {
        router.push(href);
      } else {
        setTimeout(() => {
          const element = document.querySelector(href.substring(1));
          element?.scrollIntoView({ behavior: 'smooth' });
        }, 300);
      }
    } else {
      router.push(href);
      setIsOpen(false);
    }
  };

  const handleAssistantPhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (assistantPhotos.length + files.length > 3) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'You can attach up to three project photos to this conversation.' },
      ]);
      return;
    }
    if (files.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Please choose JPEG, PNG, or WebP photos up to 5 MB each.' },
      ]);
      return;
    }

    setPhotoUploadBusy(true);
    try {
      const formData = new FormData();
      formData.append('type', 'leads');
      files.forEach((file) => formData.append('photos', file));
      const response = await fetch('/api/upload', { method: 'POST', body: formData });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.files) || !result.files.every((url: unknown) => typeof url === 'string')) {
        throw new Error('Photo upload failed');
      }
      setAssistantPhotos((current) => [...current, ...result.files]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'I could not securely attach those photos. Please try again.' },
      ]);
    } finally {
      setPhotoUploadBusy(false);
    }
  };

  const handlePublishJobDraft = async () => {
    if (!jobDraft) return;
    if (!jobDraft.city?.trim() || !jobDraft.province?.trim()) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Add the project city and province before posting it.' },
      ]);
      return;
    }
    if (!window.confirm('Review this project draft, then post it to the contractor job board?')) return;

    setAssistantBusy(true);
    try {
      const update = await fetch('/api/saved-projects', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: jobDraft.id,
          title: jobDraft.title,
          description: jobDraft.description,
          category: jobDraft.category,
          city: jobDraft.city,
          province: jobDraft.province,
          zipCode: jobDraft.zipCode,
          budget: jobDraft.budget,
          location: [jobDraft.city, jobDraft.province].filter(Boolean).join(', '),
          photos: jobDraft.photos,
        }),
      });
      if (!update.ok) throw new Error('Draft update failed');

      const response = await fetch(`/api/saved-projects/${encodeURIComponent(jobDraft.id)}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photos: jobDraft.photos }),
      });
      if (!response.ok) throw new Error('Project publication failed');
      setJobDraft(null);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'Your reviewed project has been posted to the contractor job board.' },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: 'I could not post that project. Your private draft remains available to edit.' },
      ]);
    } finally {
      setAssistantBusy(false);
    }
  };

  const handleSendMessage = async () => {
    const message = inputValue.trim();
    if ((!message && assistantPhotos.length === 0) || assistantBusy || photoUploadBusy) return;

    const userMsg: Message = {
      role: 'user',
      content: message || 'Please review these renovation photos.',
      ...(assistantPhotos.length ? { photoCount: assistantPhotos.length } : {}),
    };
    setMessages(prev => [...prev, userMsg]);
    setInputValue('');

    if (getAssistantNavigationIntent(message) === 'visualizer') {
      setMessages((prev) => [...prev, {
        role: 'assistant',
        content: 'Open the existing renovation visualizer to upload a room photo and review your idea. Opening it does not generate an image.',
        actions: [
          ...(isSignedIn && authUser?.id && message.length <= 1000
            ? [{ label: 'Bring this description to the visualizer', href: '#visualizer-description', draft: message, ownerId: authUser.id, variant: 'primary' as const }]
            : []),
          { label: 'Open Visualizer', href: '/visualizer', variant: 'secondary' },
        ],
      }]);
      return;
    }

    if (guidedAiEnabled && isSignedIn && userType) {
      setAssistantBusy(true);
      try {
        const history = [...messages, userMsg]
          .slice(-8)
          .map(({ role, content }) => ({ role, content }));
        const response = await fetch('/api/ai/assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId: crypto.randomUUID(),
            messages: history,
            photos: assistantPhotos,
            ...(assistantEstimateId ? { estimateId: assistantEstimateId } : {}),
            ...(assistantQuoteId ? { quoteId: assistantQuoteId } : {}),
            ...(assistantProjectId ? { projectId: assistantProjectId } : {}),
            ...(assistantJobId ? { jobId: assistantJobId } : {}),
            ...(assistantProfileContext ? { profileContext: 'contractor' } : {}),
            ...(assistantContractorQuoteId ? { contractorQuoteId: assistantContractorQuoteId } : {}),
          }),
        });
        const result = await response.json();
        if (!response.ok || typeof result.reply !== 'string') {
          const error = new Error(
            typeof result.error === 'string'
              ? result.error
              : 'Assistant request failed',
          );
          Object.assign(error, { code: result.code });
          throw error;
        }

        const responseMessage: Message = {
          role: 'assistant',
          content: `${result.reply}${
              Number.isSafeInteger(result.remainingAiCredits)
                ? `\n\nAI credits remaining: ${new Intl.NumberFormat('en-CA').format(result.remainingAiCredits)}${
                    result.lowAiCreditBalance === true
                      ? ' (low balance; review the available credit options below)'
                      : ''
                  }`
                : ''
          }`,
          ...((Array.isArray(result.followUpQuestions) && result.followUpQuestions.length) ||
          result.lowAiCreditBalance === true
              ? { actions: [
                  ...(Array.isArray(result.followUpQuestions)
                    ? result.followUpQuestions.map((question: string) => ({
                        label: question,
                        href: `#assistant-question:${encodeURIComponent(question)}`,
                        variant: 'secondary' as const,
                      }))
                    : []),
                  ...(result.lowAiCreditBalance === true
                    ? [{
                        label: 'Review AI credits',
                        href: '/contractor/subscriptions?tab=credits#credit-wallets',
                        variant: 'primary' as const,
                      }]
                    : []),
                ] }
            : {}),
        };
        setMessages((prev) => [...prev, responseMessage]);
        if (result.jobDraft && typeof result.jobDraft.id === 'string') {
          setJobDraft({ ...result.jobDraft, photos: assistantPhotos });
        }
        return;
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'I could not reach the guided assistant just now.';
        const code =
          error instanceof Error && 'code' in error
            ? error.code
            : undefined;
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: message,
            ...(code === 'AI_CREDITS_INSUFFICIENT'
              ? {
                  actions: [{
                    label: 'Review AI credits',
                    href: '/contractor/subscriptions?tab=credits#credit-wallets',
                    variant: 'primary' as const,
                  }],
                }
              : {}),
          },
        ]);
        return;
      } finally {
        setAssistantBusy(false);
      }
    }

    const lowerInput = message.toLowerCase();
    const navigationIntent = getAssistantNavigationIntent(message);
    try {
      let response: Message;

      if (assistantEstimateId || assistantQuoteId || assistantProjectId || assistantJobId || assistantProfileContext || assistantContractorQuoteId) {
        response = {
          role: 'assistant',
          content: assistantProfileContext || assistantContractorQuoteId
            ? 'Guided AI is not enabled right now. Your contractor profile and quote tools remain available in your workspace.'
            : 'Guided AI is not enabled right now. Your selected job, project, estimate, or quote remains available in your homeowner workspace.',
          actions: [
            { label: assistantProfileContext ? 'View My Profile' : assistantContractorQuoteId ? 'Manage My Quotes' : assistantJobId ? 'View My Jobs' : 'View Homeowner Workspace', href: assistantProfileContext ? '/profile' : assistantContractorQuoteId ? '/contractor/quotes' : assistantJobId ? '/homeowner/jobs' : assistantProjectId ? '/homeowner/saved-projects' : assistantQuoteId ? '/homeowner/quotes' : '/homeowner/estimates', variant: 'primary' },
          ],
        };
        setMessages((prev) => [...prev, response]);
        return;
      }

      // Gate: logged-out users trying protected actions
      if (!isSignedIn) {
        const isProtectedRequest =
          (lowerInput.includes('post my') && (lowerInput.includes('job') || lowerInput.includes('project'))) ||
          (lowerInput.includes('send') && lowerInput.includes('message')) ||
          (lowerInput.includes('message') && lowerInput.includes('contractor')) ||
          lowerInput.includes('my dashboard') ||
          lowerInput.includes('accept') && lowerInput.includes('job') ||
          (lowerInput.includes('my profile') && !lowerInput.includes('create')) ||
          navigationIntent !== null ||
          lowerInput.includes('my account');

        if (isProtectedRequest) {
          response = {
            role: 'assistant',
            content: 'Please sign in or create a free account to continue.',
            actions: [
              { label: '🔑 Sign In', href: '/sign-in', variant: 'primary' },
              { label: '📝 Create Free Account', href: '/sign-up', variant: 'secondary' },
            ]
          };
          setMessages(prev => [...prev, response]);
          return;
        }
      }

      if (
        lowerInput.includes('what is quotexbert') ||
        lowerInput.includes('about quotexbert') ||
        lowerInput.includes('how does quotexbert work') ||
        lowerInput.includes('tell me about') ||
        (lowerInput.includes('about') && lowerInput.includes('platform'))
      ) {
        response = {
          role: 'assistant',
          content: "QuoteXbert is a GTA-based home renovation platform that connects homeowners with verified contractors.\n\n🏠 **For Homeowners:** Upload photos to get instant AI-powered quotes, generate professional contracts, and receive bids from local contractors — 100% free.\n\n👷 **For Contractors:** Access qualified leads, build your portfolio, and grow your renovation business.",
          actions: isSignedIn
            ? [{ label: '📸 Get an Instant Quote', href: '/#instant-quote', variant: 'primary' }]
            : [
                { label: '🏠 Sign Up as Homeowner', href: '/sign-up', variant: 'primary' },
                { label: '👷 Sign Up as Contractor', href: '/sign-up', variant: 'secondary' },
              ]
        };
      } else if (
        lowerInput.includes('ai estimate') ||
        lowerInput.includes('estimate work') ||
        (lowerInput.includes('how does') && lowerInput.includes('estimate')) ||
        (lowerInput.includes('how does') && lowerInput.includes('ai')) ||
        (lowerInput.includes('how does') && lowerInput.includes('work'))
      ) {
        response = {
          role: 'assistant',
          content: "Our AI estimator works in 3 steps:\n\n1. 📸 **Upload photos** of your renovation project\n2. 📝 **Describe the work** you need done\n3. ⚡ **Get instant estimates** — our AI analyses your photos and description to provide accurate cost ranges based on real GTA market data\n\nNo account required to try it!",
          actions: [{ label: '📸 Try the AI Estimator', href: '/#instant-quote', variant: 'primary' }]
        };
      } else if (
        lowerInput.includes('contractors join') ||
        lowerInput.includes('join as a contractor') ||
        lowerInput.includes('become a contractor') ||
        lowerInput.includes('how do contractors') ||
        lowerInput.includes('contractor join') ||
        lowerInput.includes('join quotexbert')
      ) {
        response = {
          role: 'assistant',
          content: "Contractors can join QuoteXbert by:\n\n1. 📝 Creating a contractor account\n2. ✅ Setting up your profile with skills and service area\n3. 💳 Choosing a subscription plan to access leads\n4. 📋 Browsing and bidding on renovation jobs\n\nStart receiving qualified local leads today!",
          actions: [
            { label: '👷 Join as Contractor', href: '/sign-up', variant: 'primary' },
            { label: '💳 View Plans', href: '/contractor/subscriptions', variant: 'secondary' },
          ]
        };
      } else if (navigationIntent === 'saved_projects') {
        response = authUser?.role === 'contractor'
          ? {
              role: 'assistant',
              content: 'Saved project drafts are private to homeowner accounts. You can manage your contractor profile or browse available jobs.',
              actions: [
                { label: '⚙️ Contractor Profile', href: '/profile', variant: 'primary' },
                { label: '📋 Browse Jobs', href: '/contractor/jobs', variant: 'secondary' },
              ],
            }
          : {
              role: 'assistant',
              content: 'Your private saved project drafts are available in your homeowner workspace.',
              actions: [
                { label: '📂 Open Saved Projects', href: '/homeowner/saved-projects', variant: 'primary' },
              ],
            };
      } else if (navigationIntent === 'estimate_history') {
        response = authUser?.role === 'contractor'
          ? {
              role: 'assistant',
              content: 'Homeowner estimate history is private to homeowner accounts. To draft a contractor quote, use the existing AI quote tool.',
              actions: [
                { label: '📄 Draft a Contractor Quote', href: '/ai-quote', variant: 'primary' },
              ],
            }
          : {
              role: 'assistant',
              content: 'Your estimates and their details are available in your homeowner workspace.',
              actions: [
                { label: '📊 View My Estimates', href: '/homeowner/estimates', variant: 'primary' },
              ],
            };
      } else if (
        lowerInput.includes('quote') ||
        lowerInput.includes('cost') ||
        lowerInput.includes('price')
      ) {
        response = {
          role: 'assistant',
          content: "To get an instant AI-powered quote, simply upload photos of your project and describe what you need. Our AI analyses your photos and gives you accurate cost estimates in seconds!",
          actions: [{ label: '📸 Get Instant Quote Now', href: '/#instant-quote', variant: 'primary' }]
        };
      } else if (
        lowerInput.includes('contractor') ||
        lowerInput.includes('find') ||
        lowerInput.includes('hire')
      ) {
        response = {
          role: 'assistant',
          content: "You can browse our verified contractors by category, location, and ratings. Once you get your AI quote, you can post your project and receive bids from qualified contractors.",
          actions: [
            { label: '👷 Browse Contractors', href: '/contractors', variant: 'primary' },
            { label: '📸 Get Quote First', href: '/#instant-quote', variant: 'secondary' },
          ]
        };
      } else if (
        lowerInput.includes('contract') ||
        lowerInput.includes('proposal')
      ) {
        response = {
          role: 'assistant',
          content: "Generate a professional, legally-formatted contract instantly! Just enter your project details and our AI creates a complete contract you can edit, print, or download.",
          actions: [{ label: '📄 Generate Free Contract', href: '/ai-quote', variant: 'primary' }]
        };
      } else if (
        lowerInput.includes('post') ||
        lowerInput.includes('renovation job') ||
        lowerInput.includes('create a job') ||
        (lowerInput.includes('job') && lowerInput.includes('how')) ||
        lowerInput.includes('work') ||
        lowerInput.includes('lead')
      ) {
        if (userType === 'contractor') {
          response = {
            role: 'assistant',
            content: "Browse available jobs in your categories and service area. You can filter by budget, location, and project type. Make sure you've set up your profile and selected categories!",
            actions: [
              { label: '📋 Browse Jobs', href: '/contractor/jobs', variant: 'primary' },
              { label: '⚙️ Update Categories', href: '/profile?tab=categories', variant: 'secondary' },
            ]
          };
        } else if (!isSignedIn) {
          response = {
            role: 'assistant',
            content: "To post a renovation job, you'll need a free homeowner account. Here's how it works:\n\n1. Create a free account\n2. Describe your project and upload photos\n3. Receive bids from verified contractors in your area\n\nIt's 100% free for homeowners!",
            actions: [
              { label: '🏠 Create Free Account', href: '/sign-up', variant: 'primary' },
              { label: '📸 Get a Quote First', href: '/#instant-quote', variant: 'secondary' },
            ]
          };
        } else {
          response = {
            role: 'assistant',
            content: "To post a renovation job:\n\n1. Head to the Create Lead page\n2. Describe your project in detail\n3. Upload photos for accuracy\n4. Set your budget and timeline\n\nContractors in your area will send you proposals!",
            actions: [{ label: '📋 Post a Job', href: '/create-lead', variant: 'primary' }]
          };
        }
      } else if (
        lowerInput.includes('subscription') ||
        lowerInput.includes('plan') ||
        lowerInput.includes('upgrade') ||
        lowerInput.includes('payment') ||
        lowerInput.includes('billing')
      ) {
        response = {
          role: 'assistant',
          content: userType === 'contractor'
            ? "QuoteXbert offers contractor subscription plans with access to unlimited leads, priority listing, and AI tools. Head to your subscription page to compare plans."
            : "QuoteXbert is completely free for homeowners — no subscription needed. Contractors pay to access leads.",
          actions: userType === 'contractor'
            ? [{ label: '💳 View Plans', href: '/contractor/subscriptions', variant: 'primary' }]
            : [{ label: '📸 Get Free Quote', href: '/#instant-quote', variant: 'primary' }]
        };
      } else if (
        lowerInput.includes('sign up') ||
        lowerInput.includes('register') ||
        lowerInput.includes('account') ||
        lowerInput.includes('login') ||
        lowerInput.includes('sign in')
      ) {
        response = {
          role: 'assistant',
          content: "Creating an account is free and takes under a minute. Sign up as a homeowner to post projects, or as a contractor to start winning jobs.",
          actions: [
            { label: '🏠 Sign Up as Homeowner', href: '/sign-up', variant: 'primary' },
            { label: '👷 Sign Up as Contractor', href: '/sign-up', variant: 'secondary' },
          ]
        };
      } else if (
        lowerInput.includes('contact') ||
        lowerInput.includes('phone') ||
        lowerInput.includes('reach') ||
        lowerInput.includes('problem') ||
        lowerInput.includes('issue') ||
        lowerInput.includes('bug') ||
        lowerInput.includes('error') ||
        lowerInput.includes('help') ||
        lowerInput.includes('support') ||
        lowerInput.includes('not working')
      ) {
        response = {
          role: 'assistant',
          content: "You can reach the QuoteXbert support team directly:\n\n📧 **Email:** quotexbert@gmail.com\n📞 **Phone:** 905-242-9460\n\nFor page issues, try refreshing or switching browsers.",
          actions: [
            { label: '📧 Email Support', href: 'mailto:quotexbert@gmail.com', variant: 'primary' },
            { label: '🔄 Refresh Page', href: '#refresh', variant: 'secondary' },
          ]
        };
      } else {
        response = {
          role: 'assistant',
          content: "I'm your QuoteXbert assistant — I specialise in home renovation quotes, contractor connections, and project pricing in the GTA.\n\nHere's what I can help with:",
          actions: isSignedIn
            ? [
                { label: '📸 Get an Instant Quote', href: '/#instant-quote', variant: 'primary' },
                { label: '👷 Find a Contractor', href: '/contractors', variant: 'secondary' },
                { label: '📋 Browse Jobs', href: '/contractor/jobs', variant: 'secondary' },
              ]
            : [
                { label: '📸 Get an Instant Quote', href: '/#instant-quote', variant: 'primary' },
                { label: '👷 Find a Contractor', href: '/contractors', variant: 'secondary' },
                { label: '📝 Create Free Account', href: '/sign-up', variant: 'secondary' },
              ]
        };
      }

      setMessages(prev => [...prev, response]);
    } catch {
      const fallback: Message = {
        role: 'assistant',
        content: "I'm having trouble answering right now. You can contact QuoteXbert support at quotexbert@gmail.com or 905-242-9460.",
        actions: [{ label: '📧 Email Support', href: 'mailto:quotexbert@gmail.com', variant: 'primary' }]
      };
      setMessages(prev => [...prev, fallback]);
    }
  };

  return (
    <>
      {/* Small dismissible helper bubble for discoverability */}
      {showHelperBubble && !isHidden && !isOpen && !mobileMenuOpen && (
        <div
          className="fixed z-40 flex items-center gap-2 bg-white border border-rose-200 shadow-lg rounded-xl px-3 py-2"
          style={{
            bottom: 'calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px) + 4rem)',
            right: '1rem',
            maxWidth: '190px',
          }}
        >
          <span className="text-xs text-gray-700 leading-snug">✨ AI can help draft replies
          </span>
          <button
            onClick={() => {
              setShowHelperBubble(false);
              if (typeof window !== 'undefined') {
                localStorage.setItem('aiHelperBubbleDismissed', '1');
              }
            }}
            className="text-gray-300 hover:text-gray-500 flex-shrink-0"
            aria-label="Dismiss helper bubble"
          >
            <X className="w-3 h-3" />
          </button>
          {/* Arrow pointing down toward the button */}
          <span
            className="absolute -bottom-1.5 right-5 w-3 h-3 bg-white border-r border-b border-rose-200 rotate-45"
            aria-hidden="true"
          />
        </div>
      )}

      {/* Floating Button - Hidden near bottom on mobile to avoid CTA overlaps */}
      {!isOpen && !mobileMenuOpen && (
        <button
          id="quotexbert-ai-launcher"
          ref={buttonRef}
          onClick={() => {
            setIsOpen(true);
            if (messages.length === 0) initializeChat();
          }}
          className={`floating-widget-safe bg-brand hover:bg-brand-dark text-white rounded-full shadow-lg hover:shadow-xl transition-colors duration-200 flex items-center gap-1 md:gap-1.5 group${
            isHidden ? ' widget-hidden' : ''
          }`}
          aria-label="Open AI Assistant"
        >
          <Sparkles className="h-3.5 w-3.5 md:h-4 md:w-4" />
          <MessageCircle className="h-3.5 w-3.5 md:h-4 md:w-4" />
          <span className="max-w-0 overflow-hidden group-hover:max-w-xs transition-all duration-300 whitespace-nowrap font-semibold text-[11px] md:text-xs">
            Need Help?
          </span>
        </button>
      )}

      {/* Chat Window */}
      {isOpen && (
        <div
          id="quotexbert-ai-panel"
          tabIndex={-1}
          ref={chatWindowRef}
          className="fixed z-50 w-full max-w-sm sm:max-w-md md:max-w-lg lg:w-96 right-0 left-0 sm:left-auto sm:right-4 mx-auto sm:mx-0 bg-white rounded-2xl shadow-2xl border-2 border-rose-200 flex flex-col overflow-hidden"
          style={{
            maxHeight: '80vh',
            bottom: keyboardOffset > 0
              ? `${keyboardOffset + 8}px`
              : 'calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px) + 0.75rem)',
          }}
        >
          {/* Header */}
          <div className="bg-brand text-white p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="bg-white/20 backdrop-blur-sm p-2 rounded-full">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold text-lg">QuoteXbert AI</h3>
                <p className="text-xs text-white/90">Your renovation assistant</p>
                {(assistantEstimateId || assistantQuoteId || assistantProjectId || assistantJobId || assistantProfileContext || assistantContractorQuoteId) && (
                  <p className="text-xs text-white/90">
                    {assistantProfileContext ? 'Contractor profile setup mode' : assistantContractorQuoteId ? 'Contractor quote drafting mode' : assistantJobId ? 'Job description planning mode' : assistantProjectId ? 'Project planning mode' : assistantQuoteId ? 'Quote explanation mode' : 'Estimate explanation mode'}
                  </p>
                )}
              </div>
            </div>
            <button
              onClick={() => {
                setIsOpen(false);
                localStorage.setItem('aiAssistantLastDismissed', Date.now().toString());
              }}
              className="text-white hover:bg-white/20 p-2 rounded-full transition-all"
              aria-label="Close assistant"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {!guidedAiEnabled && (
            <p className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm text-brand">
              Guided AI planning is not enabled. The site-help options remain available; they do not generate an AI plan.
            </p>
          )}

          {/* Messages */}
          <div className="flex-1 p-4 space-y-4 overflow-y-auto bg-gradient-to-b from-gray-50 to-white" style={{ minHeight: '120px', maxHeight: 'calc(80vh - 160px)' }}>
            {messages.map((msg, idx) => (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85vw] sm:max-w-[85%] ${msg.role === 'user' ? 'bg-brand text-white' : 'bg-white border-2 border-gray-200'} rounded-2xl p-3 shadow-md`}>
                  <p className="text-sm whitespace-pre-line">{msg.content}</p>
                  {msg.photoCount ? (
                    <p className="mt-2 text-xs opacity-80">Attached {msg.photoCount} private project photo{msg.photoCount === 1 ? '' : 's'}</p>
                  ) : null}
                  {guidedAiEnabled &&
                  userType === 'homeowner' &&
                  msg.role === 'assistant' &&
                  /\b(estimate|pricing|cost)\b/i.test(msg.content) ? (
                    <a
                      href="/#estimator-tool"
                      className="mt-3 inline-block text-sm font-semibold text-rose-800 underline"
                    >
                      Open the existing Quick Estimator
                    </a>
                  ) : null}
                  {msg.actions && (
                    <div className="mt-3 space-y-2">
                      {msg.actions.map((action, actionIdx) => (
                        <button
                          key={actionIdx}
                          onClick={() => handleActionClick(action.href, action.label, action.draft, action.ownerId)}
                          className={`w-full text-left px-4 py-2 rounded-lg font-semibold text-sm transition-all ${
                            action.variant === 'primary'
                              ? 'bg-brand text-white hover:shadow-lg'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {assistantBusy && (
              <p className="text-sm text-gray-500" role="status">QuoteXbert is thinking…</p>
            )}
          </div>

          {jobDraft && (
            <section className="max-h-64 overflow-y-auto border-t bg-rose-50 p-3 space-y-2" aria-label="Editable private project draft">
              <h4 className="font-semibold text-sm text-gray-900">Review your private project draft</h4>
              <input
                aria-label="Project title"
                value={jobDraft.title}
                onChange={(event) => setJobDraft({ ...jobDraft, title: event.target.value })}
                className="w-full rounded border px-2 py-1 text-sm"
              />
              <textarea
                aria-label="Project description"
                value={jobDraft.description}
                onChange={(event) => setJobDraft({ ...jobDraft, description: event.target.value })}
                className="w-full rounded border px-2 py-1 text-sm"
                rows={3}
              />
              <div className="grid grid-cols-2 gap-2">
                <input aria-label="Category" value={jobDraft.category} onChange={(event) => setJobDraft({ ...jobDraft, category: event.target.value })} className="rounded border px-2 py-1 text-sm" />
                <input aria-label="City" value={jobDraft.city || ''} onChange={(event) => setJobDraft({ ...jobDraft, city: event.target.value || null })} placeholder="City" className="rounded border px-2 py-1 text-sm" />
                <input aria-label="Province" value={jobDraft.province || ''} onChange={(event) => setJobDraft({ ...jobDraft, province: event.target.value || null })} placeholder="Province" className="rounded border px-2 py-1 text-sm" />
                <input aria-label="Postal code" value={jobDraft.zipCode || ''} onChange={(event) => setJobDraft({ ...jobDraft, zipCode: event.target.value || null })} placeholder="Postal code (optional)" className="rounded border px-2 py-1 text-sm" />
                <input aria-label="Budget" value={jobDraft.budget || ''} onChange={(event) => setJobDraft({ ...jobDraft, budget: event.target.value || null })} placeholder="Budget (optional)" className="rounded border px-2 py-1 text-sm" />
              </div>
              <p className="text-xs text-gray-600">
                Private draft · {jobDraft.photos.length} attached photo{jobDraft.photos.length === 1 ? '' : 's'} · {jobDraft.timeline || 'Timeline not set'}
              </p>
              <button
                type="button"
                onClick={handlePublishJobDraft}
                disabled={assistantBusy || !jobDraft.title.trim() || !jobDraft.description.trim()}
                className="w-full rounded bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Review and post to job board
              </button>
            </section>
          )}

          {/* Input */}
          <div className="p-4 border-t-2 border-gray-100 bg-white">
            {guidedAiEnabled && isSignedIn && userType === 'homeowner' && (
              <div className="mb-2 flex items-center justify-between text-xs text-gray-600">
                <label className="inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 hover:bg-gray-50">
                  <Paperclip className="h-3.5 w-3.5" />
                  {photoUploadBusy ? 'Uploading…' : `Add private photos${assistantPhotos.length ? ` (${assistantPhotos.length}/3)` : ''}`}
                  <input
                    ref={assistantPhotoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={photoUploadBusy || assistantPhotos.length >= 3}
                    onChange={handleAssistantPhotoChange}
                    className="sr-only"
                  />
                </label>
                <span>Only you can access photos until you choose to post.</span>
              </div>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendMessage()}
                placeholder={guidedAiEnabled ? "Ask about your renovation plan..." : "Ask me anything about QuoteXbert..."}
                autoComplete="off"
                className="flex-1 px-4 py-2 border-2 border-gray-300 rounded-lg focus:border-rose-500 focus:ring-2 focus:ring-rose-200 transition-all text-sm"
              />
              <button
                type="button"
                onClick={() => void handleSendMessage()}
                disabled={(!inputValue.trim() && assistantPhotos.length === 0) || assistantBusy || photoUploadBusy}
                className="bg-brand hover:bg-brand-dark text-white p-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Terms Modal for Contractors */}
      {showTerms && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-y-auto p-8 shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-3xl font-black text-gray-900">Contractor Terms & Conditions</h2>
              <button
                onClick={() => setShowTerms(false)}
                className="text-gray-500 hover:text-gray-700 p-2"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-6 text-gray-700">
              <section>
                <h3 className="text-xl font-bold text-gray-900 mb-3">📋 Professional Standards</h3>
                <ul className="space-y-2 list-disc list-inside">
                  <li>Maintain valid business licenses and insurance</li>
                  <li>Respond to leads within 24 hours</li>
                  <li>Provide accurate quotes and timelines</li>
                  <li>Complete work to professional standards</li>
                </ul>
              </section>

              <section>
                <h3 className="text-xl font-bold text-gray-900 mb-3">⏰ Response Times</h3>
                <ul className="space-y-2 list-disc list-inside">
                  <li>Initial lead response: Within 24 hours</li>
                  <li>Quote submission: Within 48 hours</li>
                  <li>Message responses: Within 12 hours during business days</li>
                </ul>
              </section>

              <section>
                <h3 className="text-xl font-bold text-gray-900 mb-3">✅ Quality Guarantees</h3>
                <ul className="space-y-2 list-disc list-inside">
                  <li>All work must meet local building codes</li>
                  <li>Provide written warranties where applicable</li>
                  <li>Use quality materials as specified</li>
                  <li>Clean up job site upon completion</li>
                </ul>
              </section>

              <section>
                <h3 className="text-xl font-bold text-gray-900 mb-3">⭐ Reviews & Ratings</h3>
                <ul className="space-y-2 list-disc list-inside">
                  <li>Homeowners can leave reviews after project completion</li>
                  <li>Maintain a minimum 4.0 rating to stay active</li>
                  <li>Respond professionally to all feedback</li>
                </ul>
              </section>

              <section>
                <h3 className="text-xl font-bold text-gray-900 mb-3">💰 Payment & Fees</h3>
                <ul className="space-y-2 list-disc list-inside">
                  <li>QuoteXbert charges contractors, not homeowners</li>
                  <li>Lead fees vary by project size and location</li>
                  <li>Subscription plans available for unlimited leads</li>
                  <li>No hidden fees or commissions on completed work</li>
                </ul>
              </section>
            </div>

            <div className="mt-8 flex gap-4">
              <button
                onClick={() => setShowTerms(false)}
                className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-xl font-bold hover:bg-gray-300 transition-all"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setShowTerms(false);
                  if (!isSignedIn) {
                    router.push('/sign-up?role=contractor');
                  }
                }}
                className="flex-1 bg-brand hover:bg-brand-dark text-white py-3 rounded-xl font-bold transition-colors"
              >
                {isSignedIn ? 'I Understand' : 'Sign Up as Contractor'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
