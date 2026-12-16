export interface NotificationDropdownLayoutInput {
  buttonRect: { right: number; bottom: number };
  viewportWidth: number;
  viewportHeight: number;
}

export interface NotificationDropdownLayout {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
}

export function getNotificationDropdownLayout({
  buttonRect,
  viewportWidth,
  viewportHeight,
}: NotificationDropdownLayoutInput): NotificationDropdownLayout {
  const width = Math.min(384, Math.max(0, viewportWidth - 16));
  const left = Math.max(
    8,
    Math.min(buttonRect.right - width, viewportWidth - width - 8),
  );
  const bottomClearance = viewportWidth < 768 ? 84 : 16;
  const top = Math.max(
    8,
    Math.min(buttonRect.bottom + 8, viewportHeight - bottomClearance - 80),
  );

  return {
    left,
    top,
    width,
    maxHeight: Math.max(80, viewportHeight - top - bottomClearance),
  };
}
