export function clean(
  input: string,
  options?: { level?: 'safe' | 'strong' | 'telegraph'; minLength?: number },
): { text: string; before: number; after: number; saved: number }
