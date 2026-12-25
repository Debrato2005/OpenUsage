import type { ReactNode } from 'react';
import { localLogToolNames, localLogToolTints, type LocalLogTool } from '../../../desktop/src/local-tools';

export function Switch<T extends string>({ label, value, options, change, className = '' }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; change: (value: T) => void; className?: string;
}) {
  return <div className={`switch ${className}`} role="group" aria-label={label}>
    {options.map(([key, name]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => change(key)}>{name}</button>)}
  </div>;
}

/** A name, its recessed display and one short line under it. */
export function Display({ name, value, children }: { name: ReactNode; value: ReactNode; children?: ReactNode }) {
  return <div><dt>{name}</dt><dd><span className="lcd">{value}</span>{children}</dd></div>;
}

/** The names of the lights on a board, for its lower rim. */
export function Lamps({ tools }: { tools: readonly LocalLogTool[] }) {
  return <span className="lamps">{tools.map(tool => <span key={tool} data-tint={localLogToolTints[tool]}><i className="lamp" aria-hidden="true" />{localLogToolNames[tool]}</span>)}</span>;
}
