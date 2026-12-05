/** Outline (Heroicons-style) SVG icon from one or more `d` paths. */
export function Icon({
  path,
  class: className = "size-4",
  strokeWidth = 2,
}: {
  path: string | string[];
  class?: string;
  strokeWidth?: number;
}) {
  const paths = Array.isArray(path) ? path : [path];
  return (
    <svg class={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={strokeWidth} aria-hidden="true">
      {paths.map((d) => (
        <path key={d} stroke-linecap="round" stroke-linejoin="round" d={d} />
      ))}
    </svg>
  );
}
