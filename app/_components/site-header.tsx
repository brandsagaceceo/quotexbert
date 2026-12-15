"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import Logo from "@/components/Logo";
import NotificationBell from "@/components/NotificationBell";
import { useClerk } from "@clerk/nextjs";
import { ChevronDown } from "lucide-react";
import { Capacitor } from "@capacitor/core";

const MORE_LINKS = [
  { href: "/renovation-costs", label: "Renovation Costs" },
  { href: "/guides", label: "Renovation Guides" },
  { href: "/blog", label: "Blog" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/affiliates", label: "Affiliate Program" },
] as const;

const IOS_HOMEOWNER_LINKS = [
  { href: "/visualizer", label: "Design visualization" },
  { href: "/contractors", label: "Find contractors" },
  { href: "/homeowner/quotes", label: "Compare quotes" },
  { href: "/homeowner/saved-projects", label: "Saved projects" },
  { href: "/feed", label: "Inspiration Feed" },
] as const;

const IOS_CONTRACTOR_LINKS = [
  { href: "/contractor/dashboard", label: "Virtual Office" },
  { href: "/contractor/quotes", label: "Estimates and quotes" },
  { href: "/contractor/customers", label: "Customers" },
  { href: "/contractor/appointments", label: "Appointments" },
  { href: "/profile?tab=accepted-jobs", label: "Expenses and project finances" },
  { href: "/contractor/settings", label: "AutoPilot settings" },
  { href: "/feed", label: "Inspiration Feed" },
] as const;

export default function SiteHeader() {
  const pathname = usePathname();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<"more" | "account" | "tools" | null>(null);
  const [isNativeIos, setIsNativeIos] = useState(false);
  const { isSignedIn, authLoading, authUser: user } = useAuth();
  const { signOut } = useClerk();
  const headerRef = useRef<HTMLElement>(null);
  const isContractor = isSignedIn && user?.role === "contractor";

  useEffect(() => {
    setIsNativeIos(Capacitor.getPlatform() === "ios");
  }, []);

  useEffect(() => {
    function handleClickOutside(e: PointerEvent) {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
        setIsMobileMenuOpen(false);
      }
    }
    document.addEventListener("pointerdown", handleClickOutside);
    return () => document.removeEventListener("pointerdown", handleClickOutside);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenDropdown(null);
        setIsMobileMenuOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Notify AIAssistantPopup when mobile menu opens/closes so it can hide
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mobileMenuToggle", { detail: { open: isMobileMenuOpen } })
      );
    }
  }, [isMobileMenuOpen]);

  const toggle = (name: "more" | "account" | "tools") =>
    setOpenDropdown((prev) => (prev === name ? null : name));
  const closeMenus = () => {
    setOpenDropdown(null);
    setIsMobileMenuOpen(false);
  };

  if (pathname === "/feed" || pathname.startsWith("/feed/")) return null;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 bg-white border-b border-gray-100 shadow-sm"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 lg:h-[70px]">

          {/* Logo */}
          <div className="flex-shrink-0">
            <Logo size="responsive-header" showText={true} />
          </div>

          <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-1">
            <Link
              href="/"
              className="text-gray-700 hover:text-brand px-3 py-2 text-sm font-semibold rounded-lg hover:bg-brand/5 transition-colors"
            >
              AI Estimate
            </Link>
            <Link
              href={isContractor ? "/contractor/jobs" : "/create-lead"}
              className="bg-brand hover:bg-brand-dark text-white px-3.5 py-2 rounded-lg text-sm font-bold transition-colors"
            >
              {isContractor ? "Browse Jobs" : "Post a Job"}
            </Link>
            <Link
              href="/contractors/join"
              className="text-gray-700 hover:text-brand px-3 py-2 text-sm font-semibold rounded-lg hover:bg-brand/5 transition-colors"
            >
              For Contractors
            </Link>
            <div className="relative">
              <button
                type="button"
                onClick={() => toggle("more")}
                aria-expanded={openDropdown === "more"}
                aria-controls="desktop-more-menu"
                className="flex items-center gap-1 text-gray-700 hover:text-brand px-3 py-2 text-sm font-semibold rounded-lg hover:bg-brand/5 transition-colors"
              >
                More
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-200 ${openDropdown === "more" ? "rotate-180" : ""}`}
                />
              </button>
              <div
                id="desktop-more-menu"
                hidden={openDropdown !== "more"}
                className="absolute top-full left-0 mt-1.5 w-56 bg-white rounded-xl border border-gray-100 shadow-lg py-1.5 z-50"
              >
                {MORE_LINKS.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpenDropdown(null)}
                    className="block px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-brand/5 hover:text-brand transition-colors"
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>
          </nav>

          {!authLoading && isSignedIn && user && (
            <div className="flex items-center">
              <NotificationBell />
            </div>
          )}

          <div className="hidden lg:flex items-center gap-2">
            {isSignedIn && user ? (
              <>
                <Link
                  href="/messages"
                  className="text-gray-600 hover:text-brand text-sm font-semibold transition-colors px-2 py-2"
                >
                  Messages
                </Link>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => toggle("account")}
                    aria-expanded={openDropdown === "account"}
                    aria-controls="desktop-account-menu"
                    className="flex items-center gap-1.5 text-gray-700 hover:text-brand text-sm font-semibold border border-gray-200 hover:border-brand px-3 py-2 rounded-lg transition-colors"
                  >
                    {user.name?.split(" ")[0] || "Account"}
                    <ChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${openDropdown === "account" ? "rotate-180" : ""}`}
                    />
                  </button>
                  <div
                    id="desktop-account-menu"
                    hidden={openDropdown !== "account"}
                    className="absolute top-full right-0 mt-1.5 w-44 bg-white rounded-xl border border-gray-100 shadow-lg py-1.5 z-50"
                  >
                    <Link href="/profile" onClick={() => setOpenDropdown(null)} className="block px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-brand/5 hover:text-brand transition-colors">Profile</Link>
                    <button
                      type="button"
                      onClick={() => { signOut(); setOpenDropdown(null); }}
                      className="w-full text-left px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-brand/5 hover:text-brand transition-colors"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  className="text-gray-600 hover:text-brand px-3 py-2 text-sm font-semibold transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  href="/sign-up"
                  className="bg-brand hover:bg-brand-dark text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors"
                >
                  Get Started
                </Link>
              </>
            )}
          </div>

          {/* Mobile: Sign In shortcut — gated on authLoading to prevent Sign In ↔ bell flicker */}
          {!authLoading && !isSignedIn && (
            <div className="lg:hidden flex items-center mr-1">
              <Link
                href="/sign-in"
                className="text-brand border border-brand text-xs font-bold px-3 py-1.5 rounded-lg hover:bg-brand/5 transition-colors"
              >
                Sign In
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setOpenDropdown(null);
              setIsMobileMenuOpen((isOpen) => !isOpen);
            }}
            className="lg:hidden inline-flex items-center justify-center p-2 rounded-lg text-gray-700 hover:text-brand hover:bg-brand/5 transition-colors"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-menu"
            aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          >
            {isMobileMenuOpen ? (
              <svg className="h-6 w-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="h-6 w-6" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>

        <div
          id="mobile-navigation-menu"
          hidden={!isMobileMenuOpen}
          className={`lg:hidden border-t border-gray-100 bg-white pb-4 ${isNativeIos ? "max-h-[calc(100dvh-4rem)] overflow-y-auto" : ""}`}
        >
          <nav aria-label="Mobile navigation" className="px-2 pt-2 space-y-0.5">
            <Link href="/" onClick={closeMenus} className="block py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors">
              AI Estimate
            </Link>
            <Link
              href={isContractor ? "/contractor/jobs" : "/create-lead"}
              onClick={closeMenus}
              className="block py-3 px-3 text-sm font-bold text-white bg-brand hover:bg-brand-dark rounded-lg transition-colors"
            >
              {isContractor ? "Browse Jobs" : "Post a Job"}
            </Link>
            <Link href="/contractors/join" onClick={closeMenus} className="block py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors">
              For Contractors
            </Link>
            {isNativeIos && (
              <div>
                <button
                  type="button"
                  onClick={() => toggle("tools")}
                  aria-expanded={openDropdown === "tools"}
                  aria-controls="mobile-app-tools"
                  className="w-full flex items-center justify-between py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors"
                >
                  {isContractor ? "Contractor tools" : "Homeowner tools"}
                  <ChevronDown size={16} className={openDropdown === "tools" ? "rotate-180" : ""} />
                </button>
                <div id="mobile-app-tools" hidden={openDropdown !== "tools"} className="pl-3">
                  {(isContractor ? IOS_CONTRACTOR_LINKS : IOS_HOMEOWNER_LINKS).map(({ href, label }) => (
                    <Link key={href} href={href} onClick={closeMenus} className="block py-2.5 px-3 text-sm font-medium text-gray-600 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors">
                      {label}
                    </Link>
                  ))}
                </div>
              </div>
            )}
            <div>
              <button
                type="button"
                onClick={() => toggle("more")}
                aria-expanded={openDropdown === "more"}
                aria-controls="mobile-more-menu"
                className="w-full flex items-center justify-between py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors"
              >
                More
                <ChevronDown
                  size={16}
                  className={`transition-transform duration-200 ${openDropdown === "more" ? "rotate-180" : ""}`}
                />
              </button>
              <div
                id="mobile-more-menu"
                hidden={openDropdown !== "more"}
                className="pl-3"
              >
                {MORE_LINKS.map(({ href, label }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={closeMenus}
                    className="block py-2.5 px-3 text-sm font-medium text-gray-600 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors"
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>
          </nav>

          <div className="border-t border-gray-100 mt-2 pt-2 px-2">
            {isSignedIn && user ? (
              <>
                <p className="px-3 pb-1 text-xs font-semibold text-gray-500">Account</p>
                <Link href="/messages" onClick={closeMenus} className="block py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors">
                  Messages
                </Link>
                <Link href="/profile" onClick={closeMenus} className="block py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors">
                  Profile
                </Link>
                <button
                  type="button"
                  onClick={() => { signOut(); closeMenus(); }}
                  className="w-full text-left py-3 px-3 text-sm font-semibold text-gray-700 hover:text-brand hover:bg-brand/5 rounded-lg transition-colors"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link href="/sign-up" onClick={closeMenus} className="block text-center bg-brand hover:bg-brand-dark text-white px-4 py-3 rounded-lg text-sm font-bold transition-colors">
                  Get Started
                </Link>
                {authLoading && (
                  <Link href="/sign-in" onClick={closeMenus} className="mt-1 block text-center py-3 px-4 text-sm font-semibold text-gray-700 border border-gray-200 hover:border-brand hover:text-brand rounded-lg transition-colors">
                    Sign In
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}