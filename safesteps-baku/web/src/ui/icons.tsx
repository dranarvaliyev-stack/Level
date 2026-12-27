/** One icon family, drawn for this project: 24 px grid, 1.7 px strokes, round joins, a solid accent where it helps recognition. */
import type { ReactNode, SVGProps } from "react";

const P: Record<string, ReactNode> = {
  home: <><path d="M4 11.2 12 4.5l8 6.7" /><path d="M6 10v9.5h12V10" /><path d="M10 19.5v-5h4v5" /></>,
  map: <><path d="M9 4.5 3.5 7v12.5L9 17l6 2.5 5.5-2.5V4.5L15 7 9 4.5Z" /><path d="M9 4.5V17M15 7v12.5" /></>,
  route: <><circle cx="6" cy="18" r="2.2" /><circle cx="18" cy="6" r="2.2" fill="currentColor" /><path d="M8.2 18H14a3.5 3.5 0 0 0 0-7h-4a2.5 2.5 0 0 1 0-5h5.8" /></>,
  school: <><path d="M3.5 9.5 12 5l8.5 4.5L12 14 3.5 9.5Z" /><path d="M7 11.6V16c0 1.4 2.3 2.5 5 2.5s5-1.1 5-2.5v-4.4" /><path d="M20.5 9.5V15" /></>,
  chart: <><path d="M4.5 4.5v15h15" /><path d="M8.5 16v-4M12.5 16V8.5M16.5 16v-6" strokeWidth="2.4" /></>,
  cube: <><path d="m12 3.8 7.2 4v8.4l-7.2 4-7.2-4V7.8l7.2-4Z" /><path d="m4.8 7.8 7.2 4 7.2-4M12 11.8v8.4" /></>,
  flag: <><path d="M6 20.5v-16" /><path d="M6 5c4-2 7.500 2 12 0v8.500c-4.500 2-8-2-12 0" /></>,
  book: <><path d="M12 6.500C10 5 7 4.700 4 5v13.500c3-.300 6 0 8 1.500 2-1.500 5-1.800 8-1.500V5c-3-.300-6 0-8 1.500Z" /><path d="M12 6.500V20" /></>,
  info: <><circle cx="12" cy="12" r="8.200" /><path d="M12 11v5" /><circle cx="12" cy="8" r="0.600" fill="currentColor" /></>,
  layers: <><path d="m12 4 8.500 4.500L12 13 3.500 8.500 12 4Z" /><path d="m3.500 12.300 8.500 4.500 8.500-4.500M3.500 16l8.500 4.500 8.500-4.500" /></>,
  search: <><circle cx="10.800" cy="10.800" r="6.300" /><path d="m15.500 15.500 4.500 4.500" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />, menu: <path d="M4 7h16M4 12h16M4 17h16" />, plus: <path d="M12 5v14M5 12h14" />, minus: <path d="M5 12h14" />, check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  chevron: <path d="m9 5.500 6.500 6.500L9 18.500" />, down: <path d="m5.500 9 6.500 6.500L18.500 9" />, back: <path d="M19 12H5.500M11 6l-6 6 6 6" />, arrow: <path d="M5 12h13.500M13 6l6 6-6 6" />, swap: <path d="M7.500 4.500v15M7.500 19.500 4 16M7.500 19.500 11 16M16.500 19.500v-15M16.500 4.500 13 8M16.500 4.500 20 8" />,
  sun: <><circle cx="12" cy="12" r="3.800" /><path d="M12 3.500v2M12 18.500v2M3.500 12h2M18.500 12h2M6 6l1.400 1.400M16.600 16.600 18 18M18 6l-1.400 1.400M7.400 16.600 6 18" /></>,
  moon: <path d="M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700Z" />, locate: <><circle cx="12" cy="12" r="5.500" /><circle cx="12" cy="12" r="1.600" fill="currentColor" /><path d="M12 3v3.500M12 17.500V21M3 12h3.500M17.500 12H21" /></>,
  compass: <><circle cx="12" cy="12" r="8.200" /><path d="m12 6.500 2.200 5.500h-4.400L12 6.500Z" fill="currentColor" stroke="none" /><path d="m12 17.500 2.200-5.500h-4.400L12 17.500Z" /></>,
  leaf: <><path d="M19.500 4.500c.600 8.500-3 14-9.500 14a5 5 0 0 1-5-5c0-6 6-8.500 14.500-9Z" /><path d="M4.500 20.500C6.500 15.500 10 12 14 10" /></>,
  tree: <><path d="M12 21v-7" /><path d="M12 3.500c-3 0-5 2-5 4.500-1.800.500-3 1.800-3 3.500C4 13.500 5.800 15 8 15h8c2.200 0 4-1.500 4-3.500 0-1.700-1.200-3-3-3.500 0-2.500-2-4.500-5-4.500Z" /><path d="m12 14-2.500-2.500M12 12l2-2" /></>,
  air: <path d="M3.500 9h10a2.500 2.500 0 1 0-2.300-3.500M3.500 13h14a2.700 2.700 0 1 1-2.500 3.800M3.500 17h6.500a2 2 0 1 1-1.800 2.800" />, noise: <><path d="M4.500 9.800v4.400h3.200L12 18V6L7.700 9.800H4.500Z" /><path d="M15 9.500a3.500 3.500 0 0 1 0 5M17.500 7a7 7 0 0 1 0 10" /></>,
  heat: <><path d="M10 13.800V6a2 2 0 1 1 4 0v7.800a4 4 0 1 1-4 0Z" /><path d="M12 9.500v6" strokeWidth="2.200" /><circle cx="12" cy="17" r="1.500" fill="currentColor" stroke="none" /></>,
  lamp: <><path d="M7 21V7.500A3.500 3.500 0 0 1 10.500 4H15" /><path d="M13 4h5l1.200 4h-7.400L13 4Z" fill="currentColor" /><path d="M12.500 11.500 11 15M15.500 11.500V16M18.500 11.500 20 15M4.500 21h5" /></>,
  crossing: <path d="M4 18.500 6 5.500M9 18.500l1-13M15 18.500l-1-13M20 18.500l-2-13" strokeWidth="2.800" strokeLinecap="butt" />,
  steps: <><path d="M7.200 4c1.700 0 2.600 1.700 2.600 4 0 1.600-.400 2.500-.600 3.800H5.700C5.300 10.300 4.700 9.500 4.700 7.600 4.700 5.500 5.700 4 7.200 4Z" /><path d="M5.900 14h3.300c0 1.700-.500 2.800-1.700 2.800S5.800 15.700 5.900 14Z" fill="currentColor" /><path d="M16.800 7.200c-1.700 0-2.600 1.700-2.600 4 0 1.600.400 2.500.600 3.800h3.500c.400-1.500 1-2.300 1-4.200 0-2.100-1-3.600-2.500-3.600Z" /><path d="M18.100 17.200h-3.300c0 1.700.500 2.800 1.700 2.800s1.700-1.100 1.600-2.800Z" fill="currentColor" /></>,
  cone: <><path d="M10.500 4h3l4 14h-11l4-14Z" /><path d="M4 20.500h16M9.200 9h5.600M8 13.500h8" /></>, bin: <><path d="M5 7h14M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13" /><path d="M10.200 10.500v6M13.800 10.500v6" /></>,
  wheel: <><circle cx="10.500" cy="15.500" r="5" /><circle cx="11" cy="4.800" r="1.500" fill="currentColor" /><path d="M11 8v4.500h4.500l2.500 5M11 9.500h3.500" /></>, traffic: <><path d="M4 16.500v-4l1.800-4.700A2 2 0 0 1 7.700 6.500h8.600a2 2 0 0 1 1.900 1.300L20 12.500v4" /><path d="M4 12.500h16M4 16.500h16v2h-3v-2M7 16.500v2H4v-2" /></>,
  heart: <path d="M12 19.500C6 15.500 4 12.500 4 9.500A4 4 0 0 1 12 8a4 4 0 0 1 8 1.500c0 3-2 6-8 10Z" />, shade: <><path d="M3.500 12a8.500 8.500 0 0 1 17 0H3.500Z" /><path d="M12 12v6.500a2 2 0 0 0 4 0" /><path d="M12 3.500V2" /></>,
  bike: <><circle cx="6.500" cy="15.500" r="3.500" /><circle cx="17.500" cy="15.500" r="3.500" /><path d="M6.500 15.500 10 8.500h5l2.500 7M10 8.500l3 7h-6.500M8.500 8.500h3M15 8.500l-.500-2h2" /></>, speed: <><circle cx="12" cy="12" r="8.200" /><path d="m12 12 3.500-4" /><path d="M7.500 15.500h9" /></>,
  parking: <><rect x="4.500" y="4.500" width="15" height="15" rx="3" /><path d="M9.800 16.500V8h3a2.700 2.700 0 0 1 0 5.400h-3" /></>, bus: <><rect x="5" y="4.500" width="14" height="13" rx="2.500" /><path d="M5 12h14M8 17.500v2M16 17.500v2" /><circle cx="8.500" cy="14.800" r=".700" fill="currentColor" /><circle cx="15.500" cy="14.800" r=".700" fill="currentColor" /></>,
  camera: <><path d="M4 8h3.500L9 5.500h6L16.500 8H20v11H4V8Z" /><circle cx="12" cy="13" r="3.200" /></>, shield: <><path d="M12 3.800 19 6.500v5c0 4.300-2.800 7.300-7 8.700-4.200-1.400-7-4.400-7-8.700v-5l7-2.700Z" /><path d="m9 12 2.200 2.200L15.200 10" /></>,
  download: <path d="M12 4.500v10M8 11l4 4 4-4M5 19.500h14" />, print: <><path d="M7 9V4.500h10V9M7 16.500H4.500V9h15v7.500H17" /><path d="M7 14h10v5.500H7V14Z" /></>, share: <><circle cx="6.500" cy="12" r="2.300" /><circle cx="17" cy="6" r="2.300" /><circle cx="17" cy="18" r="2.300" /><path d="m8.600 10.900 6.300-3.700M8.600 13.100l6.300 3.700" /></>,
  link: <path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1" />, pin: <><path d="M12 21c4.500-4.700 6.500-8 6.500-11a6.500 6.500 0 1 0-13 0c0 3 2 6.300 6.500 11Z" /><circle cx="12" cy="10" r="2.300" /></>,
  chat: <><path d="M4.500 5.500h15v10.500H12l-4 3.500V16H4.500V5.500Z" /><path d="M8.500 9.500h7M8.500 12.500h4.500" /></>, send: <path d="M4.500 12 20 4.500 15.500 20l-4-6.500L4.500 12Zm7 1.500L20 4.500" />, clock: <><circle cx="12" cy="12" r="8.200" /><path d="M12 7.500V12l3 2" /></>, eye: <><path d="M3 12c2.500-4.500 5.500-6.500 9-6.500s6.500 2 9 6.500c-2.500 4.500-5.500 6.500-9 6.500S5.500 16.500 3 12Z" /><circle cx="12" cy="12" r="2.600" /></>,
  satellite: <><path d="m9.500 9.500 5 5M8 14l-3.500 3.500 2 2L10 16M14 8l3.500-3.500 2 2L16 10M12.500 6.500l5 5-3 3-5-5 3-3Z" /><path d="M4.500 12.500a7 7 0 0 0 7 7" /></>, time: <><path d="M4.500 12a7.500 7.500 0 1 1 2.200 5.300" /><path d="M4.500 17.500v-3h3M12 8v4.300l3 1.700" /></>, kid: <><circle cx="12" cy="5.800" r="2.300" /><path d="M8 20v-5l-1.500-4.500 3-1.500h5l3 1.500L16 15v5M12 15v5" /></>,
  drop: <path d="M12 4c3.500 4 5.500 7 5.500 9.800a5.500 5.500 0 0 1-11 0C6.500 11 8.500 8 12 4Z" />, dog: <><path d="M4 10.500 6.500 9 9 10.500h6l3.500-4 .500 3 2 1-1 2.500h-2.500V19h-2v-4h-6v4h-2v-6.500L4 13v-2.500Z" /></>, manhole: <><ellipse cx="12" cy="13" rx="8" ry="4.500" /><path d="M7.500 13h9M9.500 10.800h5M9.500 15.200h5M12 3.500v4" /></>, swing: <path d="M5 20 9 4.500h6L19 20M10 4.500v10M14 4.500v10M9 14.500h6" />, brick: <path d="M4 6h16v12H4V6ZM4 12h16M10 6v6M15 12v6M7 12v6" />,
  play: <path d="M8 5.500v13l10.500-6.500L8 5.500Z" fill="currentColor" />, pause: <path d="M8 5.500v13M16 5.500v13" strokeWidth="3" />, undo: <path d="M8.500 5.500 4.500 9.500l4 4M5 9.500h9a5 5 0 0 1 0 10H9" />, target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>, lock: <><rect x="5.500" y="10.500" width="13" height="9" rx="2" /><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500" /></>, warn: <><path d="M12 4.500 21 19.500H3L12 4.500Z" /><path d="M12 10v4.500" /><circle cx="12" cy="17" r=".700" fill="currentColor" /></>,
};
export type IconName = keyof typeof P;
export function Icon({ name, size = 20, ...rest }: { name: string; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>{P[name] ?? P.info}</svg>;
}

/** The mark: a zebra crossing whose stripes climb like steps. */
export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7.500" fill="var(--color-forest)" />
      <path d="M6 25.500h4.600l1.300-5.600H7.300L6 25.500Z" fill="#ddf4e8" /><path d="M12 25.500h4.600l2.300-10h-4.600L12 25.500Z" fill="#8fe0bd" /><path d="M18 25.500h4.600L26.800 7.500h-4.600L18 25.500Z" fill="#16a578" />
    </svg>
  );
}
