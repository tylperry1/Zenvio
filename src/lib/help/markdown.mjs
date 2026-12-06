/**
 * A small, safe Markdown subset for Help Center articles.
 *
 * The parser returns plain data (never HTML), and the React renderer emits text
 * nodes, so article bodies cannot inject markup. Supported:
 * headings, paragraphs, ordered/unordered lists, tables, blockquotes/callouts,
 * images, video embeds, fenced code and horizontal rules, plus inline bold,
 * italic, code and links.
 */

import { headingId } from "./search.mjs";

const CALLOUT_TONES = { note: "note", tip: "tip", warning: "warning", info: "note" };

/** Only same-origin paths, http(s) and mailto are allowed as links. */
export function safeHref(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^mailto:[^\s]+@[^\s]+$/i.test(value)) return value;
  return null;
}

/** Only direct video files or same-origin paths are embeddable. */
export function safeVideoSrc(raw) {
  const href = safeHref(raw);
  if (!href) return null;
  return /\.(mp4|webm|ogg)(\?.*)?$/i.test(href) || href.startsWith("/") ? href : null;
}

/**
 * Inline segments: `{ text, bold, italic, code, href }`.
 * Nothing is interpreted as HTML.
 */
export function inlineSegments(source) {
  const text = String(source ?? "");
  const segments = [];
  const push = (value, flags = {}) => {
    if (!value) return;
    segments.push({ text: value, bold: false, italic: false, code: false, href: null, ...flags });
  };

  // Links first, then emphasis inside the remaining text.
  const linkPattern = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let last = 0;
  for (const match of text.matchAll(linkPattern)) {
    const at = match.index ?? 0;
    if (at > last) pushEmphasis(text.slice(last, at), push);
    const href = safeHref(match[2]);
    const label = match[1];
    if (href) push(label.replace(/[*_`]/g, ""), { href });
    else push(label);
    last = at + match[0].length;
  }
  if (last < text.length) pushEmphasis(text.slice(last), push);
  return segments;
}

function pushEmphasis(chunk, push) {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/g;
  let last = 0;
  for (const match of chunk.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) push(chunk.slice(last, at));
    const token = match[0];
    if (token.startsWith("**")) push(token.slice(2, -2), { bold: true });
    else if (token.startsWith("`")) push(token.slice(1, -1), { code: true });
    else push(token.slice(1, -1), { italic: true });
    last = at + token.length;
  }
  if (last < chunk.length) push(chunk.slice(last));
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * Parse a markdown body into blocks.
 * Each block has a stable `id` where it makes sense (headings for the TOC).
 */
export function parseMarkdown(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  const flushParagraph = (buffer) => {
    if (!buffer.length) return;
    const text = buffer.join(" ").trim();
    if (text) blocks.push({ type: "paragraph", text, segments: inlineSegments(text) });
    buffer.length = 0;
  };

  const paragraph = [];
  while (index < lines.length) {
    const raw = lines[index];
    const line = raw.trimEnd();

    // Fenced code
    if (/^\s*```/.test(raw)) {
      flushParagraph(paragraph);
      const language = raw.trim().replace(/^```/, "").trim();
      const code = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "code", language, text: code.join("\n") });
      continue;
    }

    // Callout block
    const calloutOpen = /^\s*:::(note|tip|warning|info)\s*$/.exec(line);
    if (calloutOpen) {
      flushParagraph(paragraph);
      const tone = CALLOUT_TONES[calloutOpen[1]] || "note";
      const inner = [];
      index += 1;
      while (index < lines.length && !/^\s*:::\s*$/.test(lines[index])) {
        inner.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "callout", tone, blocks: parseMarkdown(inner.join("\n")) });
      continue;
    }

    // Headings
    const heading = /^(#{1,4})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flushParagraph(paragraph);
      const level = heading[1].length;
      const text = heading[2].replace(/[*_`]/g, "").trim();
      blocks.push({ type: "heading", level, text, id: headingId(text) });
      index += 1;
      continue;
    }

    // Horizontal rule
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flushParagraph(paragraph);
      blocks.push({ type: "divider" });
      index += 1;
      continue;
    }

    // Tables
    if (line.includes("|") && isTableSeparator(lines[index + 1] || "")) {
      flushParagraph(paragraph);
      const head = splitRow(line);
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].includes("|") && lines[index].trim()) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    // Images (with optional caption on the next non-empty line starting with _)
    const image = /^\s*!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)\s*$/.exec(line);
    if (image) {
      flushParagraph(paragraph);
      const src = safeHref(image[2]);
      if (src) blocks.push({ type: "image", src, alt: image[1] || "", caption: image[3] || "" });
      index += 1;
      continue;
    }

    // Video embed
    const video = /^\s*@video\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line);
    if (video) {
      flushParagraph(paragraph);
      const src = safeVideoSrc(video[2]);
      if (src) blocks.push({ type: "video", src, label: video[1] || "Product video" });
      index += 1;
      continue;
    }

    // Lists (supports one nesting level through indentation)
    const listItem = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(raw);
    if (listItem) {
      flushParagraph(paragraph);
      const ordered = /\d+\./.test(listItem[2]);
      const items = [];
      while (index < lines.length) {
        const next = /^(\s*)([-*+]|\d+\.)\s+(.*)$/.exec(lines[index]);
        if (!next) break;
        const [, indent, , text] = next;
        if (indent.length >= 2 && items.length) {
          items[items.length - 1].sub.push(text.trim());
        } else {
          items.push({ text: text.trim(), segments: inlineSegments(text.trim()), sub: [] });
        }
        index += 1;
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Blank line ends a paragraph
    if (!line.trim()) {
      flushParagraph(paragraph);
      index += 1;
      continue;
    }

    paragraph.push(line.trim());
    index += 1;
  }
  flushParagraph(paragraph);
  return blocks;
}

/** Plain text version of a body, for search indexing and meta descriptions. */
export function markdownToText(markdown) {
  return parseMarkdown(markdown)
    .map((block) => {
      if (block.type === "heading" || block.type === "paragraph") return block.text;
      if (block.type === "list") return block.items.map((item) => item.text).join(" ");
      if (block.type === "callout") return markdownToText(block.blocks.map((b) => b.text || "").join("\n"));
      if (block.type === "table") return [block.head.join(" "), ...block.rows.map((row) => row.join(" "))].join(" ");
      if (block.type === "image") return block.alt;
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

/** Reading time in minutes, minimum 1. */
export function readingMinutes(markdown) {
  const words = markdownToText(markdown).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
