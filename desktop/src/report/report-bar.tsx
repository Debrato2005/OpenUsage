import { useEffect, useRef, useState, type ReactNode } from 'react';
import './report-bar.css';

type Section = { id: string; name: string };
const number = (index: number) => String(index + 1).padStart(2, '0');
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, select, textarea'));
const dialogOpen = () => !!document.querySelector('dialog[open]') || [...document.querySelectorAll('[role="dialog"]')].some(node => node.getClientRects().length > 0);

// Scrolls to a section and moves the focus to its heading, so keyboard and screen reader users land there too.
export function go(id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  // The first heading in the section takes the focus, even when an eyebrow names the section.
  const heading = section.querySelector<HTMLElement>('h2, h3');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
}

/** The sticky report bar: the current section, the section pager and the page controls. J and K move between sections. */
export function ReportBar({ sections, children }: { sections: Section[]; children?: ReactNode }) {
  const bar = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(sections[0]?.id ?? null);
  const ids = sections.map(section => section.id).join(',');
  const index = Math.max(0, sections.findIndex(section => section.id === current));
  // A pager jump holds its section while the smooth scroll passes the sections between.
  const hold = useRef(0);
  const jump = (id: string) => { hold.current = Date.now() + 1000; setCurrent(id); go(id); };
  const latest = useRef({ sections, index, jump });
  latest.current = { sections, index, jump };

  // The current section is the first one whose body crosses the band just under the bar.
  useEffect(() => {
    const targets = ids.split(',').map(id => document.getElementById(id)).filter((node): node is HTMLElement => !!node);
    if (!targets.length) return;
    const top = Math.round(bar.current?.getBoundingClientRect().height ?? 64) + 8;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) entry.isIntersecting ? visible.add(entry.target.id) : visible.delete(entry.target.id);
      const first = targets.find(node => visible.has(node.id));
      if (first && Date.now() > hold.current) setCurrent(first.id);
    }, { rootMargin: `-${top}px 0px -55% 0px` });
    targets.forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [ids]);

  // Sections keep their heading clear of the bar when the page scrolls to them.
  useEffect(() => {
    const node = bar.current, host = node?.parentElement;
    if (!node || !host) return;
    const observer = new ResizeObserver(() => host.style.setProperty('--report-bar-height', `${Math.round(node.getBoundingClientRect().height)}px`));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== 'j' && key !== 'k') || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      // The bar listens only while its page shows, outside text fields and dialogs.
      if (!bar.current?.getClientRects().length || bar.current.closest('[inert]') || typing(event.target) || dialogOpen()) return;
      const { sections, index, jump } = latest.current;
      const next = sections[Math.min(sections.length - 1, Math.max(0, index + (key === 'j' ? 1 : -1)))];
      if (!next) return;
      event.preventDefault();
      jump(next.id);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const shown = sections[index];
  return <header ref={bar} className="report-bar" data-overview-header data-report-bar>
    {shown && <p className="report-bar-current" data-report-current={shown.id}><span className="report-bar-number">{number(index)}</span><span>{shown.name}</span></p>}
    {sections.length > 1 && <nav className="report-pager" aria-label="Report sections">
      <ol>{sections.map((section, at) => <li key={section.id}>
        <button type="button" className="report-pager-number" aria-label={`${number(at)} ${section.name}`} title={section.name} aria-current={at === index ? 'true' : undefined} data-report-page={section.id}
          onClick={() => jump(section.id)}>{number(at)}</button>
      </li>)}</ol>
    </nav>}
    <div className="report-bar-controls">{children}</div>
  </header>;
}
