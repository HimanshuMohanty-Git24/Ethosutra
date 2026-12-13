import { useId, useState, type ReactNode } from 'react';
import { useCopy } from '../../components/Bits';
import { CLASS_META, type Cmd, type CmdGroup, type CommandClass, type Shell } from './commands';
import '../../styles/pages/lab-ui.css';

export function CopyButton({ text, label = 'Copy', id }: { text: string; label?: string; id?: string }) {
  const [copied, copy] = useCopy();
  const key = id ?? text.slice(0, 40);
  return (
    <button type="button" className="btn small lab-copy" onClick={() => copy(text, key)} aria-live="polite">
      {copied === key ? 'Copied ✓' : label}
    </button>
  );
}

export function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CodeBlock({ code, title, lang, actions }: { code: string; title?: ReactNode; lang?: string; actions?: ReactNode }) {
  return (
    <figure className="lab-code">
      <figcaption className="lab-code-head">
        <span className="lab-code-title">{title}</span>
        {lang && <span className="lab-code-lang">{lang}</span>}
        <span className="spacer" />
        {actions}
        <CopyButton text={code} />
      </figcaption>
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

export function ClassBadge({ c, compact = false }: { c: CommandClass; compact?: boolean }) {
  const m = CLASS_META[c];
  return (
    <span className={`cmd-badge cmd-${c}`} title={`${m.label}: ${m.desc}`}>
      <span aria-hidden="true" className="cmd-badge-dot" />
      {compact ? m.short : m.label}
    </span>
  );
}

function CmdRow({ cmd, shell }: { cmd: Cmd; shell: Shell }) {
  const text = shell === 'powershell' ? cmd.ps : cmd.sh;
  const prompt = shell === 'powershell' ? 'PS>' : '$';
  return (
    <li className="term-cmd">
      <div className="term-cmd-head">
        <span className="term-cmd-title">{cmd.title}</span>
        <span className="term-badges">
          {cmd.classes.map((c) => (
            <ClassBadge key={c} c={c} compact />
          ))}
        </span>
      </div>
      <div className="term-line">
        <pre tabIndex={0}>
          {text.split('\n').map((l, i) => (
            <span key={i} className="term-l">
              <span className="term-prompt" aria-hidden="true">
                {prompt}
              </span>{' '}
              {l}
            </span>
          ))}
        </pre>
        <CopyButton text={text} id={`${cmd.id}-${shell}`} />
      </div>
      {cmd.note && <p className="term-note">{cmd.note}</p>}
    </li>
  );
}

/** The terminal quickstart: shell tabs, grouped commands, a class badge on every command. Nothing is executed. */
export function Terminal({ groups, filter }: { groups: CmdGroup[]; filter?: CommandClass | null }) {
  const [shell, setShell] = useState<Shell>(() => (typeof navigator !== 'undefined' && /Win/i.test(navigator.platform || navigator.userAgent) ? 'powershell' : 'bash'));
  const [group, setGroup] = useState(groups[0]?.id ?? '');
  const tabsId = useId();
  const g = groups.find((x) => x.id === group) ?? groups[0];
  if (!g) return null;
  const cmds = filter ? g.cmds.filter((c) => c.classes.includes(filter)) : g.cmds;
  return (
    <div className="terminal">
      <div className="term-chrome">
        <span className="term-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="term-title mono">ethosutra — {shell === 'powershell' ? 'Windows PowerShell' : 'bash / zsh'}</span>
        <div className="seg term-shell" role="group" aria-label="Shell">
          <button type="button" aria-pressed={shell === 'powershell'} onClick={() => setShell('powershell')}>
            PowerShell
          </button>
          <button type="button" aria-pressed={shell === 'bash'} onClick={() => setShell('bash')}>
            bash
          </button>
        </div>
      </div>
      <div className="term-body">
        <div className="term-tabs" role="tablist" aria-label="Command groups" id={tabsId}>
          {groups.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={x.id === g.id}
              aria-controls={`${tabsId}-${x.id}`}
              onClick={() => setGroup(x.id)}
              className={x.id === g.id ? 'active' : undefined}
            >
              {x.title}
            </button>
          ))}
        </div>
        <div className="term-panel" role="tabpanel" id={`${tabsId}-${g.id}`}>
          <p className="term-intro"># {g.intro}</p>
          <ol className="term-cmds">
            {cmds.map((c) => (
              <CmdRow key={c.id} cmd={c} shell={shell} />
            ))}
            {cmds.length === 0 && <li className="term-note">No command of this kind in this group.</li>}
          </ol>
        </div>
      </div>
    </div>
  );
}
