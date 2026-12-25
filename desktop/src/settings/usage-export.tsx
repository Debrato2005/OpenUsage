import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { invoke, type UsageExportFormat, type UsageExportPreview, type UsageExportReceipt } from '../contracts';
import { Lcd, Line, Marks, Plate, Sheet } from '../machine/parts';
import { useZone } from '../time-display';
import { exact } from '../usage-format';
import { Segmented } from '../viz';
import './usage-export.css';

const failures: Record<string, string> = {
  insufficient_space: 'There is not enough free space. Free some space, then try again.',
  export_unavailable: 'The file could not be written. Check your Downloads folder, then try again.',
  workspace_locked: 'Unlock your workspace, then try again.',
  export_unsafe_text: 'A name could be read as a spreadsheet formula. Choose JSON.',
  export_too_large: 'This period is too large for one file. Choose fewer days.',
};
const failure = (error: unknown) => typeof error === 'string' && failures[error] || 'The file could not be prepared. Try again.';
const leftOut = { projectNamesIncluded: 'Project names', pathsIncluded: 'File paths', secretsIncluded: 'Keys and passwords' } as const;
const days = (zone: string | null) => {
  const last = new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return { since: new Date(Date.parse(last) - 29 * 86_400_000).toISOString().slice(0, 10), until: last };
};
const rows = (count: number) => `${exact.format(count)} ${count === 1 ? 'row' : 'rows'}`;

/** Local usage as a table of days. The file is shown first and written only as it was shown. */
export function UsageExport({ busy }: { busy: boolean }) {
  const zone = useZone(), id = useId();
  const [open, setOpen] = useState(false), [format, setFormat] = useState<UsageExportFormat>('csv'), [range, setRange] = useState(() => days(zone));
  const [preview, setPreview] = useState<UsageExportPreview | null>(null), [exists, setExists] = useState(false), [error, setError] = useState<string | null>(null), [saving, setSaving] = useState(false), [receipt, setReceipt] = useState<UsageExportReceipt | null>(null);
  const turn = useRef(0);
  const ordered = !!range.since && !!range.until && range.since <= range.until;
  useEffect(() => {
    const own = ++turn.current;
    setPreview(null); setExists(false); setError(null);
    if (!open || !ordered) return;
    invoke('export_local_usage', { format, ...range, previewOnly: true, confirmed: false }).then(
      value => { if (own === turn.current && 'preview' in value) { setPreview(value); setExists(value.fileExists); } },
      cause => { if (own === turn.current) setError(failure(cause)); });
    return () => { turn.current++; };
  }, [open, format, range, ordered]);

  function start() { setReceipt(null); setFormat('csv'); setRange(days(zone)); setOpen(true); }
  const close = () => { if (!saving) setOpen(false); };
  async function save() {
    if (!preview || saving) return;
    setSaving(true); setError(null);
    try {
      const value = await invoke('export_local_usage', { format, ...range, fileName: preview.fileName, ...(exists && { overwrite: true as const }), confirmed: true });
      if (!('preview' in value)) { setReceipt(value); setOpen(false); }
    } catch (cause) { if (cause === 'export_file_exists') setExists(true); else setError(failure(cause)); }
    finally { setSaving(false); }
  }
  const day = (name: string, key: 'since' | 'until') => <label htmlFor={`${id}-${key}`}>{name}<input id={`${id}-${key}`} type="date" required value={range[key]} disabled={saving} aria-invalid={!ordered} onChange={event => setRange({ ...range, [key]: event.target.value })} /></label>;

  return <Plate title="Usage">
    <Line name="Tokens and estimated value by day" small="Not encrypted"><Button variant="outline" disabled={busy} onClick={start}>Export usage</Button></Line>
    {receipt && <div className="file-receipt" role="status"><Lcd><bdi>{receipt.fileName}</bdi></Lcd><small>{rows(receipt.rowCount)} saved in <bdi>{receipt.directory}</bdi></small></div>}
    <Sheet title="Export usage" open={open} onClose={close} size="medium">
      <div className="app-dialog-section usage-export" aria-busy={saving || open && ordered && !preview && !error}>
        <div className="usage-export-choices">{day('First day', 'since')}{day('Last day', 'until')}
          <Segmented label="Format" value={format} options={[['csv', 'CSV'], ['json', 'JSON']] as const} disabled={saving} onChange={setFormat} /></div>
        {!ordered && <p className="operation-error" role="alert">The last day is before the first day.</p>}
        {ordered && !preview && !error && <p role="status">Checking…</p>}
        {preview && <>
          <Marks label="Columns" items={preview.fields} />
          <Marks label="Left out" off items={(Object.keys(leftOut) as (keyof typeof leftOut)[]).filter(key => !preview.redactions[key]).map(key => leftOut[key])} />
          <div className="usage-export-file"><Lcd>{rows(preview.rowCount)}</Lcd><span><b><bdi>{preview.fileName}</bdi></b><small><bdi>{preview.directory}</bdi></small><small>Not encrypted</small></span></div>
        </>}
        {exists && <p className="usage-export-exists" role="alert">A file with this name is already there.</p>}
        {error && <p className="operation-error" role="alert">{error}</p>}
      </div>
      <div className="app-dialog-foot"><div className="profile-actions">
        <Button variant="outline" disabled={saving} onClick={close}>Cancel</Button>
        <Button variant={exists ? 'destructive' : 'default'} disabled={!preview || saving} onClick={() => void save()}>{exists ? 'Replace file' : 'Save'}</Button>
      </div></div>
    </Sheet>
  </Plate>;
}
