import { getAiCreditMeterConfig } from "@/lib/ai-credit-meter";
import { OPENAI_MODELS } from "@/lib/openai-client";

export interface ContractorAssistantModelInput {
  latestMessage: string;
  photoCount: number;
  contractorQuoteId: string | null;
}

export function requiresAdvancedContractorAssistantModel(
  input: ContractorAssistantModelInput,
): boolean {
  return (
    input.photoCount > 0 ||
    input.contractorQuoteId !== null ||
    /\b(structural|load[- ]bearing|foundation|building code|permits?|major renovation|whole[- ]home|addition|electrical panel|service upgrade|asbestos|mold|plumbing relocation)\b/i.test(
      input.latestMessage,
    )
  );
}

function configuredModelIsCheaper(
  first: NonNullable<ReturnType<typeof getAiCreditMeterConfig>>,
  second: NonNullable<ReturnType<typeof getAiCreditMeterConfig>>,
): boolean {
  return (
    first.inputCostUsdMicrosPerMillion +
      first.outputCostUsdMicrosPerMillion <=
    second.inputCostUsdMicrosPerMillion +
      second.outputCostUsdMicrosPerMillion
  );
}

export function selectContractorAssistantModel(
  input: ContractorAssistantModelInput,
) {
  const advanced = getAiCreditMeterConfig(OPENAI_MODELS.homeownerAssistant);
  if (requiresAdvancedContractorAssistantModel(input)) {
    return {
      model: OPENAI_MODELS.homeownerAssistant,
      tier: "advanced" as const,
      meterConfig: advanced,
    };
  }

  const economical = getAiCreditMeterConfig(OPENAI_MODELS.costEffective);
  if (
    economical &&
    (!advanced || configuredModelIsCheaper(economical, advanced))
  ) {
    return {
      model: OPENAI_MODELS.costEffective,
      tier: "economical" as const,
      meterConfig: economical,
    };
  }
  return {
    model: OPENAI_MODELS.homeownerAssistant,
    tier: "advanced" as const,
    meterConfig: advanced,
  };
}
