export function nextStreamingText(
  current: string,
  target: string,
  maxCharacters = 12,
) {
  if (!target.startsWith(current)) return target;
  const currentCharacters = Array.from(current).length;
  const remaining = Array.from(target).slice(currentCharacters);
  return `${current}${remaining.slice(0, maxCharacters).join("")}`;
}
