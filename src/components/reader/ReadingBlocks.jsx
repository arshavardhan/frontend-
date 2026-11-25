import React from 'react';
import { Check } from 'lucide-react';

/**
 * Renders the reading blocks the backend produces from a lesson's reading.md (or from older
 * lessons through its compatibility adapter). Only these node types exist and every value is
 * rendered as text, so no authored HTML ever reaches the page.
 */

const SAFE_LINK = /^(https:\/\/|mailto:|#)/i;

export function Inline({ nodes }) {
  return (nodes ?? []).map((n, i) => {
    switch (n.t) {
      case 'text': return <React.Fragment key={i}>{n.v}</React.Fragment>;
      case 'strong': return <strong key={i}><Inline nodes={n.c} /></strong>;
      case 'em': return <em key={i}><Inline nodes={n.c} /></em>;
      case 'del': return <del key={i}><Inline nodes={n.c} /></del>;
      case 'code': return <code key={i}>{n.v}</code>;
      case 'break': return <br key={i} />;
      case 'link':
        if (!SAFE_LINK.test(n.href ?? '')) return <React.Fragment key={i}><Inline nodes={n.c} /></React.Fragment>;
        return n.href.startsWith('#')
          ? <a key={i} href={n.href} onClick={(e) => { e.preventDefault(); document.getElementById(n.href.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}><Inline nodes={n.c} /></a>
          : <a key={i} href={n.href} target="_blank" rel="noreferrer noopener"><Inline nodes={n.c} /></a>;
      default: return null;
    }
  });
}

/** Images come from https URLs or the backend's content-media route only. */
const safeSrc = (src) => (/^https:\/\//i.test(src) || src?.startsWith('/api/content-media/') || src?.startsWith('/content-media/') ? src : null);

export function Figure({ block }) {
  const src = safeSrc(block.src);
  if (!src) return null;
  return (
    <figure className="lr-figure">
      <img src={src} alt={block.alt} loading="lazy" />
      {block.caption && <figcaption>{block.caption}</figcaption>}
    </figure>
  );
}

function List({ block }) {
  const Tag = block.ordered ? 'ol' : 'ul';
  return (
    <Tag className="lr-list" start={block.ordered && block.start !== 1 ? block.start : undefined}>
      {block.items.map((item, i) => (
        <li key={i}><Inline nodes={item.content} />{item.children && <List block={item.children} />}</li>
      ))}
    </Tag>
  );
}

function Block({ block }) {
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}`;
      return <Tag id={block.id} className={`lr-h${block.level}`}><Inline nodes={block.content} /></Tag>;
    }
    case 'paragraph': return <p><Inline nodes={block.content} /></p>;
    case 'list': return <List block={block} />;
    case 'code':
      return (
        <figure className="lr-code">
          {block.language && <figcaption>{block.language}</figcaption>}
          <pre tabIndex={0}><code>{block.code}</code></pre>
        </figure>
      );
    case 'table':
      return (
        <div className="lr-table" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead><tr>{block.header.map((c, i) => <th key={i} style={block.align[i] ? { textAlign: block.align[i] } : undefined}><Inline nodes={c} /></th>)}</tr></thead>
            <tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((c, i) => <td key={i} style={block.align[i] ? { textAlign: block.align[i] } : undefined}><Inline nodes={c} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'image': return <Figure block={block} />;
    case 'quote': return <blockquote className="lr-quote"><ReadingBlocks blocks={block.blocks} /></blockquote>;
    case 'objectives':
      return (
        <section className="lr-objectives" aria-label={block.title}>
          <h2>{block.title}</h2>
          <ul>{block.items.map((it, i) => <li key={i}><Check size={18} strokeWidth={3} aria-hidden="true" /><span><Inline nodes={it} /></span></li>)}</ul>
        </section>
      );
    case 'divider': return <hr className="lr-divider" />;
    default: return null;
  }
}

export default function ReadingBlocks({ blocks }) {
  return (blocks ?? []).map((b, i) => <Block key={`${b.type}-${i}`} block={b} />);
}
