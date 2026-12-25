import type { ReactNode, SVGProps } from 'react';

// Interface icons stay inline so the strict CSP never needs a remote asset.
function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{children}</svg>;
}

export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;
export const SearchIcon = () => <Icon><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.4-4.4" /></Icon>;
export const CardsIcon = () => <Icon><path d="M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z" /></Icon>;
export const CloseIcon = () => <Icon><path d="M6 6l12 12M18 6 6 18" /></Icon>;
export const ArrowIcon = () => <Icon><path d="M7 17 17 7M9 7h8v8" /></Icon>;
export const ShareIcon = () => <Icon><path d="M12 14V4M8 8l4-4 4 4M5 13v6h14v-6" /></Icon>;

/** The mark, and the name beside it where there is room. */
export const Wordmark = () => <span className="brand-wordmark"><svg viewBox="-2 -2 104 104" aria-hidden="true"><path d="M84 26A42 42 0 1 0 39 91" fill="none" stroke="currentColor" strokeWidth="18" strokeLinecap="round" /><g fill="currentColor"><rect x="52" y="65" width="12" height="35" rx="6" /><rect x="69" y="51" width="12" height="44" rx="6" /><rect x="86" y="38" width="12" height="46" rx="6" /></g></svg><b>OpenUsage</b></span>;
