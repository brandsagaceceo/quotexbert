import OpenAI from "openai";
import { isIsolatedPreview } from "@/lib/isolated-preview";

export const OPENAI_MODELS = {
  quickEstimator: "gpt-4o",
  homeownerAssistant: "gpt-6-astra",
  seoDrafting: "gpt-4o-mini",
  costEffective: "gpt-4o-mini",
  visualizer: "dall-e-3",
} as const;

let client: OpenAI | null | undefined;

export function getOpenAIClient(): OpenAI | null {
  if (isIsolatedPreview()) return null;
  if (client !== undefined) return client;

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  client =
    apiKey && !apiKey.toLowerCase().includes("demo")
      ? new OpenAI({ apiKey, timeout: 60_000 })
      : null;

  return client;
}

export function getSeoDraftingClient(): OpenAI | null {
  if (isIsolatedPreview()) return null;
  const apiKey = process.env.SEO_DRAFT_OPENAI_API_KEY?.trim();
  const sharedKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey || apiKey.toLowerCase().includes("demo") || apiKey === sharedKey) {
    return null;
  }
  return new OpenAI({ apiKey, timeout: 60_000, maxRetries: 0 });
}

export function isAiFeatureEnabled(name: "QUOTEXBERT_AI_ENABLED" | "SEO_DRAFT_AUTOMATION_ENABLED") {
  return process.env[name] === "true";
}
