// Textos largos del perfil: párrafos separados por líneas y listas que empiezan por «- ». Los usan la web, el PDF y los correos.
import { esc } from './util.js';

export type Block = { type: 'p'; text: string } | { type: 'ul'; items: string[] };

export function parseBody(body: string): Block[] {
  const out: Block[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const last = out.at(-1);
    if (!line.startsWith('- ')) out.push({ type: 'p', text: line });
    else if (last?.type === 'ul') last.items.push(line.slice(2));
    else out.push({ type: 'ul', items: [line.slice(2)] });
  }
  return out;
}

export function bodyHtml(body: string): string {
  return parseBody(body).map((b) => (b.type === 'p' ? `<p>${esc(b.text)}</p>` : `<ul>${b.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`)).join('');
}
