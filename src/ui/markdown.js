import DOMPurify from 'dompurify';
import { Marked } from 'marked';
import { escapeHtml } from '../core/dom.js';

const markdown = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    {
      // Markdown normally leaves **标题：**正文 literal. Match only inline labels,
      // so escaped asterisks, code spans and fenced code keep their original text.
      name: 'compactLabel',
      level: 'inline',
      tokenizer(src) {
        const match = /^\*\*([^\s*][^*\n]{0,80}[：:])\*\*(?=\S)/u.exec(src);
        if (match) {
          const [raw, text] = match;
          return { type: 'strong', raw, text, tokens: this.lexer.inlineTokens(text) };
        }
      },
    },
  ],
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ tokens }) {
      return this.parser.parseInline(tokens);
    },
    image({ text }) {
      return escapeHtml(text);
    },
    checkbox({ checked }) {
      return checked ? '☑ ' : '☐ ';
    },
    heading({ tokens, depth }) {
      const tag = 'h' + Math.min(6, depth + 2);
      return `<${tag}>${this.parser.parseInline(tokens)}</${tag}>`;
    },
    paragraph({ tokens }) {
      // Give each handoff section its own paragraph even with just one newline.
      const sections = [[]];
      tokens.forEach((token, index) => {
        const next = tokens[index + 1];
        if (token.type === 'br' && next?.type === 'strong' && /[:：]$/.test(next.text))
          sections.push([]);
        else sections.at(-1).push(token);
      });
      return sections.map((part) => `<p>${this.parser.parseInline(part)}</p>`).join('');
    },
  },
});

// Keep links, network resources, forms and application actions outside assistant text.
const formatting = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'strong',
    'em',
    'del',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'ol',
    'ul',
    'li',
    'blockquote',
    'code',
    'pre',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
  ],
  ALLOWED_ATTR: ['start'],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
};

export function renderMarkdown(text) {
  const source = String(text ?? '');
  try {
    return DOMPurify.sanitize(markdown.parse(source), formatting);
  } catch {
    return escapeHtml(source).replace(/\r?\n/g, '<br>');
  }
}
