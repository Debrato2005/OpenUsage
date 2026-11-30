import type { CSSProperties } from 'react';

/** Text with rolling digits. A screen reader gets the plain text, and CSS draws each digit as its own column. */
export function Roll({ text }: { text: string }) {
  return <><span className="sr-only">{text}</span><span className="roll" aria-hidden="true">{[...text].map((c, i) => /\d/.test(c)
    ? <i key={`d${i}`} className="roll-digit" data-c={c} style={{ '--d': c } as CSSProperties} />
    : <i key={`c${i}`} className="roll-char" data-c={c} data-unit={c !== '$' && c !== ',' && i > 0 ? '' : undefined} />)}</span></>;
}
