import { parseSeoArticleEdits } from "@/lib/seo/article-validation";
import type { SeoTopic } from "@/lib/seo/topics";

export function buildCatalogueGuide(topic: SeoTopic) {
  const content = `A useful buying decision starts with the work your home actually needs, not with a long list of products. This guide helps you organize your requirements, compare available options and discuss a suitable scope with the people doing the work.

Editorial note (remove before approval): ${topic.focus}

## Define the project before comparing products

Write down what is staying, what is being replaced and what problem the renovation should solve. Measure the relevant space and record access, existing finishes and any constraints that affect the work. Take photographs for your own records and note questions that need an on-site answer. Separate essential requirements from preferences so that you can compare options against the same list. Where a measurement or existing condition is uncertain, ask a qualified professional to verify it before ordering.

## Check compatibility and the complete scope

Consider how each potential purchase will fit with the materials, surfaces and equipment already planned for the project. Check the manufacturer's current specifications for dimensions, installation requirements and intended use. Ask whether accessories, preparation materials or additional components are needed rather than assuming they are included. A contractor can help identify compatibility questions and explain which parts of the scope are included in a written quote. Do not rely on a product listing as a substitute for an assessment of your home.

## Compare the practical details

Use the same checklist for each option: what is included, available sizes and finishes, delivery arrangements, returns, warranty terms and any maintenance instructions. Check current availability and the full cost directly with the seller, including applicable delivery charges and taxes. Keep a note of the version or model you reviewed so that everyone is discussing the same item. Avoid treating a higher price or a particular label as proof that an option is suitable for your project.

## Review approved catalogue options

Relevant catalogue recommendations may appear with this article. They are starting points for comparison, not a guarantee of compatibility, performance or availability. Read the current seller and manufacturer information yourself, and ask your contractor to confirm whether an option fits the agreed scope. Product details, availability and prices can change. If a recommendation is not a good fit, compare alternatives using the same requirements instead of forcing the project to match a product.

## Coordinate the purchase and installation

Before ordering, agree who is responsible for measuring, ordering, receiving, inspecting and storing each item. Clarify how substitutions or damaged deliveries will be handled, and record decisions in writing. Compare itemized quotes on the basis of the same scope and allowances. For work involving safety, structural conditions or regulated systems, consult an appropriately qualified professional and the relevant local authority rather than relying on a shopping guide.

## Make a decision you can revisit

Keep your measurements, selected specifications and questions together with the project quote. Review the current product details immediately before buying and allow time to resolve uncertainties. A clear scope and a documented comparison are more useful than an unsupported claim that one product is best for every home.`;
  const draft = {
    title: `Buying guide: ${topic.titleBrief}`,
    excerpt: `Compare practical purchasing considerations for ${topic.category.toLowerCase()} renovation planning, including compatibility, quotes, delivery and current product details.`,
    content,
    seoTitle: `${topic.city} ${topic.category} renovation buying guide`,
    seoDescription: `Plan a ${topic.category.toLowerCase()} renovation purchase with a practical checklist for compatibility, product details, quotes, delivery and installation.`,
    tags: [topic.category, topic.city, "renovation buying guide"],
    affiliateProductIds: [],
  };
  const validated = parseSeoArticleEdits(draft, topic);
  if (!validated) throw new Error("INVALID_CATALOGUE_GUIDE_TEMPLATE");
  return validated;
}

export function isCatalogueGuideRewritten(content: string, topic: SeoTopic): boolean {
  if (content.toLowerCase().includes("editorial note (remove before approval)"))
    return false;
  const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const original = words(buildCatalogueGuide(topic).content);
  const edited = words(content);
  if (edited.length < 400 || (content.match(/^#{2,3}\s+\S+/gm)?.length ?? 0) < 3)
    return false;
  const shingles = (items: string[]) => {
    const result = new Set<string>();
    for (let index = 0; index <= items.length - 8; index++)
      result.add(items.slice(index, index + 8).join(" "));
    return result;
  };
  const baseline = shingles(original);
  const revised = shingles(edited);
  const unchanged = [...baseline].filter((part) => revised.has(part)).length;
  return baseline.size > 0 && unchanged / baseline.size <= 0.5;
}
