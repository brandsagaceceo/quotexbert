type FeedSettingsMenuLayoutOptions = {
  triggerTop: number;
  triggerBottom: number;
  viewportHeight: number;
  bottomBoundary: number;
  menuHeight: number;
};

export function getFeedSettingsMenuLayout({
  triggerTop,
  triggerBottom,
  viewportHeight,
  bottomBoundary,
  menuHeight,
}: FeedSettingsMenuLayoutOptions) {
  const gap = 8;
  const availableAbove = Math.max(0, triggerTop - gap * 2);
  const availableBelow = Math.max(
    0,
    Math.min(viewportHeight, bottomBoundary) - triggerBottom - gap * 2,
  );
  const placement =
    menuHeight <= availableBelow || availableBelow >= availableAbove
      ? "below"
      : "above";

  return {
    placement,
    maxHeight: placement === "above" ? availableAbove : availableBelow,
  } as const;
}
