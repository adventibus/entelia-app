// Text width at the graph's 12 px system font, measured once per string on a shared canvas.
const cache = new Map<string, number>();
let context: CanvasRenderingContext2D | null | undefined;

export function measureText(text: string): number {
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  if (context === undefined) {
    context = document.createElement("canvas").getContext("2d");
    if (context) context.font = `500 12px ${getComputedStyle(document.documentElement).getPropertyValue("--font-sans") || "system-ui"}`;
  }
  const width = context ? context.measureText(text).width : text.length * 7.2;
  cache.set(text, width);
  return width;
}
