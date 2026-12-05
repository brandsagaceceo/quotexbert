import { SignUp } from '@clerk/nextjs';
import Logo from '@/components/Logo';

export default function SignUpPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-neutral-50 py-6 sm:py-12 px-4 overflow-y-auto safe-area-top safe-area-bottom">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-5 sm:mb-6 animate-fade-in-up">
          <Logo size="lg" />
        </div>
        <div className="text-center mb-6 sm:mb-8 animate-fade-in-up">
          <p className="text-base sm:text-lg text-slate-700 font-medium">
            Get started in seconds
          </p>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 sm:mt-2">
            Enter your email to receive a verification code
          </p>
        </div>
        <SignUp
          routing="path"
          path="/sign-up"
          signInUrl="/sign-in"
          fallbackRedirectUrl="/onboarding"
        />
      </div>
    </div>
  );
}
