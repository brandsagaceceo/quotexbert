const START_PREFIX = "<!-- Inspiration bundle update:";
const END_PREFIX = "<!-- End inspiration bundle update:";

export function isBundleSectionMarker(line: string): boolean {
  return /^<!-- (?:Inspiration bundle update|End inspiration bundle update): [A-Za-z0-9_-]+ -->$/.test(line);
}

export function replaceBundleSection(content: string, bundleId: string, draft: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(bundleId) || !draft.trim() ||
    draft.includes(START_PREFIX) || draft.includes(END_PREFIX)) return null;
  const start = `${START_PREFIX} ${bundleId} -->`;
  const end = `${END_PREFIX} ${bundleId} -->`;
  const startIndex = content.indexOf(start);
  const endIndex = content.indexOf(end);
  const section = `${start}\n\n${draft.trim()}\n\n${end}`;
  const isStandalone = (index: number, marker: string) =>
    (index === 0 || content[index - 1] === "\n") &&
    (index + marker.length === content.length || content[index + marker.length] === "\n" || content[index + marker.length] === "\r");
  if ((startIndex >= 0 && !isStandalone(startIndex, start)) ||
    (endIndex >= 0 && !isStandalone(endIndex, end))) return null;
  if (startIndex < 0) {
    if (endIndex >= 0) return null;
    return `${content.trimEnd()}\n\n${section}`;
  }
  if (
    endIndex < startIndex + start.length ||
    content.indexOf(start, startIndex + start.length) >= 0 ||
    content.indexOf(end, endIndex + end.length) >= 0
  ) return null;
  const nextSection = content.indexOf(START_PREFIX, startIndex + start.length);
  if (nextSection >= 0 && nextSection < endIndex) return null;
  return `${content.slice(0, startIndex)}${section}${content.slice(endIndex + end.length)}`;
}

export function isSafeBundleSectionUpdate(current: string, proposed: string, reason: string | null): boolean {
  const bundleId = reason?.match(/^Inspiration bundle ([A-Za-z0-9_-]+) editorial update$/)?.[1];
  if (!bundleId) return false;
  const start = `${START_PREFIX} ${bundleId} -->`;
  const end = `${END_PREFIX} ${bundleId} -->`;
  const startIndex = proposed.indexOf(start);
  const endIndex = proposed.indexOf(end);
  if (startIndex < 0 || endIndex < startIndex + start.length) return false;
  const draft = proposed.slice(startIndex + start.length, endIndex).trim();
  return replaceBundleSection(current, bundleId, draft) === proposed;
}
