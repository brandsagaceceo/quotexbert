import { SignIn } from '@clerk/nextjs';
import Logo from '@/components/Logo';

export default function SignInPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 py-12 px-4">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-6">
          <Logo size="lg" />
        </div>
        <div className="text-center mb-8">
          <p className="text-lg text-slate-700 font-medium">
            Welcome back!
          </p>
          <p className="text-sm text-slate-600 mt-2">
            Sign in to continue
          </p>
        </div>
        <SignIn
          routing="path"
          path="/sign-in"
          signUpUrl="/sign-up"
          fallbackRedirectUrl="/"
        />
      </div>
    </div>
  );
}
