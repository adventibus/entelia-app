// Symbols, drawn as 16 px strokes in currentColor (SF Symbols' regular weight, approximated).
import type { SVGProps } from "react";

const PATHS = {
  sidebar: "M2.5 3.5h11v9h-11zM6 3.5v9",
  inspector: "M2.5 3.5h11v9h-11zM10 3.5v9",
  runs: "M5 3.5l7 4.5-7 4.5z",
  needs: "M2.5 9.5l1.5-6h8l1.5 6v3h-11zM2.5 9.5h3.5l.5 1.5h3l.5-1.5h3.5",
  agents: "M4 4.5a1.5 1.5 0 1 0 0-.01M12 4.5a1.5 1.5 0 1 0 0-.01M8 12a1.5 1.5 0 1 0 0-.01M5.2 5.4l2 5M10.8 5.4l-2 5M5.5 4.5h5",
  effects: "M9 2l-5 7h4l-1 5 5-7H8z",
  workers: "M4.5 4.5h7v7h-7zM6.5 2.5v2M9.5 2.5v2M6.5 11.5v2M9.5 11.5v2M2.5 6.5h2M2.5 9.5h2M11.5 6.5h2M11.5 9.5h2",
  workspaces: "M2.5 4.5h4l1 1.5h6v6.5h-11z",
  settings: "M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  search: "M7 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 10l3.5 3.5",
  plus: "M8 3v10M3 8h10",
  check: "M3.5 8.5l3 3 6-7",
  warning: "M8 2.5l6 10.5H2zM8 6.5v3M8 11.2v.1",
  back: "M10 3L5 8l5 5",
  chevron: "M4.5 6.5L8 10l3.5-3.5",
  close: "M4 4l8 8M12 4l-8 8",
  question: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM6.3 6.3a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.6-.7 1.1v.4M8 11.3v.1",
  logo: "M3 4.5h4v3H3zM9 8.5h4v3H9zM7 6h1.5a.5.5 0 0 1 .5.5V10",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
