"use client";

import { useEffect } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useRouter } from "next/navigation";
import Link from "next/link";

const ADMIN_EMAILS = ['brandsagaceo@gmail.com', 'quotexbert@gmail.com'];
import LoadingState from "@/components/ui/LoadingState";
import { 
  ChartBarIcon, 
  UserGroupIcon, 
  BriefcaseIcon, 
  CurrencyDollarIcon,
  EyeIcon,
  Cog6ToothIcon
} from "@heroicons/react/24/outline";

export default function AdminDashboard() {
  const { authUser: user, authLoading } = useAuth();
  const router = useRouter();

  // Guard: only admin emails may access this page
  useEffect(() => {
    if (!authLoading && (!user || !ADMIN_EMAILS.includes(user.email || ''))) {
      router.push('/');
    }
  }, [user, authLoading, router]);

  const adminSections = [
    {
      title: "Revenue Management Centre",
      description: "Review billing readiness, credits, pricing and revenue records",
      href: "/admin/revenue",
      icon: CurrencyDollarIcon,
      color: "from-brand-dark to-brand"
    },
    {
      title: "Leads Management",
      description: "View and manage all leads in the system",
      href: "/admin/leads",
      icon: BriefcaseIcon,
      color: "from-blue-500 to-blue-600"
    },
    {
      title: "Contractors",
      description: "Verify and manage contractor profiles",
      href: "/admin/contractors",
      icon: UserGroupIcon,
      color: "from-green-500 to-green-600"
    },
    {
      title: "SEO & Blog Studio",
      description: "Review articles, scheduling preferences and AI drafting controls",
      href: "/admin/blog/seo",
      icon: Cog6ToothIcon,
      color: "from-brand-dark to-brand"
    },
    {
      title: "Inspiration Feed Moderation",
      description: "Review posts, image rights, reports and publishing approvals",
      href: "/admin/inspiration",
      icon: EyeIcon,
      color: "from-brand-dark to-brand"
    },
    {
      title: "Affiliate Products",
      description: "Review product candidates and the approved affiliate catalogue",
      href: "/admin/affiliates",
      icon: CurrencyDollarIcon,
      color: "from-amber-500 to-amber-600"
    },
    {
      title: "Lead Pricing",
      description: "Configure lead pricing and categories",
      href: "/admin/lead-pricing",
      icon: CurrencyDollarIcon,
      color: "from-brand to-brand-light"
    },
    {
      title: "Lead Credit Refunds",
      description: "Review contractor reports and approve or reject credit restorations",
      href: "/admin/lead-credit-refunds",
      icon: CurrencyDollarIcon,
      color: "from-amber-500 to-amber-600"
    },
    {
      title: "Analytics & Insights",
      description: "View detailed analytics and insights",
      href: "/admin/insights",
      icon: ChartBarIcon,
      color: "from-brand-dark to-brand"
    },
    {
      title: "System Monitoring",
      description: "Monitor system performance and usage",
      href: "/admin/monitoring",
      icon: EyeIcon,
      color: "from-red-500 to-red-600"
    },
    {
      title: "Website Diagnostics",
      description: "Review current application health and diagnostic checks",
      href: "/admin/diagnostics",
      icon: ChartBarIcon,
      color: "from-slate-600 to-slate-700"
    }
  ];

  if (authLoading || !user || !ADMIN_EMAILS.includes(user.email || '')) {
    return (
      <LoadingState
        fullScreen
        title="Loading admin dashboard"
        subtitle="Checking your account"
      />
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50">
      <div className="max-w-7xl mx-auto px-4 py-16">
        {/* Header */}
        <div className="mb-12">
          <h1 className="text-4xl font-bold text-brand mb-4">
            QuoteXbert Admin Dashboard
          </h1>
          <p className="text-xl text-slate-600">
            Manage your platform, users, and business operations
          </p>
          {user && (
            <div className="mt-4 text-sm text-slate-500">
              Logged in as: <span className="font-medium">{user.email}</span>
            </div>
          )}
        </div>

        {/* Admin Sections Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
          {adminSections.map((section) => (
            <Link
              key={section.href}
              href={section.href}
              className="group block"
            >
              <div className="bg-gradient-to-br from-white to-brand/5 backdrop-blur-sm rounded-xl p-6 shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-105">
                <div className="flex items-center mb-4">
                  <div className={`p-3 rounded-lg bg-gradient-to-r ${section.color} mr-4`}>
                    <section.icon className="h-6 w-6 text-white" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-xl font-semibold text-slate-900 group-hover:text-brand transition-colors">
                      {section.title}
                    </h3>
                  </div>
                </div>
                <p className="text-slate-600 group-hover:text-slate-700 transition-colors">
                  {section.description}
                </p>
                <div className="mt-4 text-brand font-medium group-hover:text-brand-dark transition-colors">
                  Access →
                </div>
              </div>
            </Link>
          ))}
        </div>

      </div>
    </div>
  );
}

