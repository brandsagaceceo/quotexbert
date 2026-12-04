"use client";

const steps = [
  { title: "Share your project", description: "Upload a photo or describe what you need done." },
  { title: "Get an AI estimate", description: "See a starting cost range for your renovation." },
  { title: "Connect with contractors", description: "Choose whether to post your job and compare local quotes." },
];

export function HowItWorksSection() {
  return (
    <section className="bg-slate-50 px-4 py-10 sm:py-14">
      <div className="mx-auto max-w-5xl">
        <h2 className="text-center text-2xl font-bold text-slate-900 sm:text-3xl">How QuoteXbert works</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="text-center">
              <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#800020] font-bold text-white">{index + 1}</span>
              <h3 className="mt-3 font-bold text-slate-900">{step.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
