import React from 'react';
import { OPERATOR, PLACEHOLDER_LABELS, type OperatorKey } from '../../legal/operator';
import type { Block, PolicyDocument } from '../../legal/documents';

const MARKER = /\{\{(tbc:[^}]+|[A-Za-z]+)\}\}/g;
const URL = /(https:\/\/[^\s)]+)/g;

function Placeholder({ label }: { label: string }) {
  return (
    <mark className="rounded bg-amber-100 px-1 py-0.5 text-amber-900 font-semibold not-italic" title="Placeholder — not yet confirmed">
      [to be confirmed: {label}]
    </mark>
  );
}

function linkify(text: string, keyPrefix: string): React.ReactNode[] {
  return text.split(URL).map((part, i) =>
    /^https:\/\//.test(part) ? (
      <a key={`${keyPrefix}-u${i}`} href={part} target="_blank" rel="noopener noreferrer" className="text-[#0077CC] underline break-all">
        {part.replace(/^https:\/\//, '')}
      </a>
    ) : (
      <React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>
    ),
  );
}

/** Renders policy text, substituting operator details and marking unknowns. */
export function RichText({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(MARKER)) {
    const start = match.index ?? 0;
    out.push(...linkify(text.slice(last, start), `s${index}`));
    const token = match[1];
    if (token.startsWith('tbc:')) {
      out.push(<Placeholder key={`p${index}`} label={token.slice(4)} />);
    } else if (token in OPERATOR) {
      const value = OPERATOR[token as OperatorKey];
      // Real values only; placeholders are never rendered as mailto/tel links.
      out.push(value ? <React.Fragment key={`v${index}`}>{value}</React.Fragment> : <Placeholder key={`p${index}`} label={PLACEHOLDER_LABELS[token as OperatorKey]} />);
    } else {
      out.push(<Placeholder key={`p${index}`} label={token} />);
    }
    last = start + match[0].length;
    index += 1;
  }
  out.push(...linkify(text.slice(last), 'end'));
  return <>{out}</>;
}

export function PolicyBlock({ block }: { block: Block }) {
  if (typeof block === 'string') return <p className="leading-relaxed"><RichText text={block} /></p>;
  if ('list' in block) {
    return (
      <ul className="list-disc pl-5 space-y-1.5 leading-relaxed">
        {block.list.map((item, i) => <li key={i}><RichText text={item} /></li>)}
      </ul>
    );
  }
  if ('note' in block) {
    return <p className="rounded-xl bg-sky-50 border border-sky-100 p-3 text-sm"><RichText text={block.note} /></p>;
  }
  return (
    <div className="overflow-x-auto -mx-1 px-1">
      <table className="w-full min-w-[520px] text-left text-sm border-collapse">
        <thead>
          <tr>{block.table.head.map((h) => <th key={h} scope="col" className="border-b-2 border-slate-200 py-2 pr-3 font-bold text-[#10233F] align-bottom">{h}</th>)}</tr>
        </thead>
        <tbody>
          {block.table.rows.map((row, r) => (
            <tr key={r} className="align-top">
              {row.map((cell, c) => (
                <td key={c} className={`border-b border-slate-100 py-2 pr-3 ${c === 0 ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>
                  <RichText text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PolicyBody({ doc }: { doc: PolicyDocument }) {
  return (
    <div className="space-y-8">
      {doc.sections.map((section) => (
        <section key={section.id} id={`${doc.slug}-${section.id}`} aria-labelledby={`${doc.slug}-${section.id}-h`} className="space-y-3 text-[15px] text-slate-700">
          <h2 id={`${doc.slug}-${section.id}-h`} className="text-lg sm:text-xl font-black text-[#10233F] tracking-tight">{section.heading}</h2>
          {section.blocks.map((block, i) => <PolicyBlock key={i} block={block} />)}
        </section>
      ))}
    </div>
  );
}
