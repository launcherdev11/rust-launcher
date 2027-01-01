function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  return trimmed;
}

const DROP_CONTENT_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "link",
  "meta",
  "base",
]);

const ALLOWED_FORMATTING_TAGS = new Set([
  "p",
  "div",
  "span",
  "center",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "blockquote",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "code",
  "pre",
]);

function sanitizeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeHtml(node.textContent ?? "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP_CONTENT_TAGS.has(tag)) {
    return "";
  }

  const inner = Array.from(el.childNodes).map(sanitizeNode).join("");

  if (tag === "a") {
    const href = safeHttpUrl(el.getAttribute("href"));
    if (!href) return inner;
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer noopener" class="mods-desc-link">${inner}</a>`;
  }
  if (tag === "img") {
    const src = safeHttpUrl(el.getAttribute("src"));
    if (!src) return "";
    const alt = el.getAttribute("alt") ?? "";
    const width = el.getAttribute("width");
    const widthAttr =
      width && /^\d{1,4}$/.test(width) ? ` width="${width}"` : "";
    return `<img alt="${escapeHtml(alt)}" src="${escapeHtml(src)}"${widthAttr} class="mods-desc-img" loading="lazy" />`;
  }
  if (tag === "br") {
    return "<br/>";
  }
  if (tag === "hr") {
    return '<hr class="mods-desc-hr" />';
  }
  if (ALLOWED_FORMATTING_TAGS.has(tag)) {
    const align = (el.getAttribute("align") ?? "").toLowerCase();
    const style = el.getAttribute("style") ?? "";
    const centered =
      align === "center" || /text-align\s*:\s*center/i.test(style);
    const cls = centered ? ' class="mods-desc-center"' : "";
    return `<${tag}${cls}>${inner}</${tag}>`;
  }

  return inner;
}

function sanitizeFragment(html: string): string {
  if (typeof document === "undefined") {
    return escapeHtml(html);
  }
  const template = document.createElement("template");
  template.innerHTML = html;
  return Array.from(template.content.childNodes).map(sanitizeNode).join("");
}

function protectHtmlBlocks(md: string): { text: string; slots: string[] } {
  const slots: string[] = [];
  const park = (fragment: string) => {
    const i = slots.length;
    slots.push(fragment);
    return `\uE000${i}\uE001`;
  };

  let text = md.replace(/\r\n/g, "\n");

  text = text.replace(
    /\[(<img\b[^>]*>)\]\((https?:[^)\s]+)\)/gi,
    (_m, img: string, href: string) => `<a href="${escapeHtml(href)}">${img}</a>`,
  );
  text = text.replace(/<(p|div|center|span|a)\b[^>]*>[\s\S]*?<\/\1>|<(?:img|br|hr)\b[^>]*>/gi, park);

  return { text, slots };
}

function inlineMd(text: string): string {
  let s = escapeHtml(text);
  s = s.replace(
    /!\[([^\]]*)\]\((https?:[^)\s]+)\)/g,
    '<img alt="$1" src="$2" class="mods-desc-img" loading="lazy" />',
  );
  s = s.replace(
    /\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer noopener" class="mods-desc-link">$1</a>',
  );
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  return s;
}

function markdownBlocks(md: string): string {
  const { text, slots } = protectHtmlBlocks(md);
  const lines = text.split("\n");
  const html: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    if (/^\s*\uE000\d+\uE001\s*$/.test(raw)) {
      closeList();
      html.push(raw.trim());
      continue;
    }

    const heading = raw.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${inlineMd(heading[2])}</h${level}>`);
      continue;
    }

    const listItem = raw.match(/^[-*]\s+(.+)$/);
    if (listItem) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineMd(listItem[1])}</li>`);
      continue;
    }

    if (raw.trim() === "") {
      closeList();
      html.push("<br/>");
      continue;
    }

    closeList();
    html.push(`<p>${inlineMd(raw)}</p>`);
  }

  closeList();
  return html.join("\n").replace(/\uE000(\d+)\uE001/g, (_m, idx) => slots[Number(idx)] ?? "");
}

function simpleMarkdownToHtml(md: string): string {
  const blocks: string[] = [];
  let lines: string[] = [];
  let inCode = false;
  const flush = () => {
    const text = lines.join("\n");
    if (inCode) blocks.push(`<pre><code>${escapeHtml(text)}</code></pre>`);
    else if (lines.length) blocks.push(markdownBlocks(text));
    lines = [];
  };
  for (const line of md.split(/\r?\n/)) {
    if (line.trim().startsWith("```")) {
      flush();
      inCode = !inCode;
    } else {
      lines.push(line);
    }
  }
  flush();
  return blocks.join("\n");
}

type DescriptionBodyProps = {
  body: string;
  format: "markdown" | "html";
};

export function DescriptionBody({ body, format }: DescriptionBodyProps) {
  if (!body.trim()) {
    return <p className="text-sm text-white/50">—</p>;
  }

  const html = sanitizeFragment(format === "html" ? body : simpleMarkdownToHtml(body));

  return (
    <div
      className="mods-description w-full text-sm leading-relaxed text-white/80 [&_a.mods-desc-link]:inline-block [&_a.mods-desc-link]:align-middle [&_a.mods-desc-link]:text-accent-hi [&_a.mods-desc-link]:no-underline hover:[&_a.mods-desc-link]:opacity-90 [&_code]:rounded [&_code]:bg-black/40 [&_code]:px-1 [&_h1]:mb-3 [&_h1]:mt-6 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-white [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-white [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-white [&_hr.mods-desc-hr]:my-4 [&_hr.mods-desc-hr]:border-white/10 [&_img.mods-desc-img]:my-1.5 [&_img.mods-desc-img]:inline-block [&_img.mods-desc-img]:h-auto [&_img.mods-desc-img]:max-h-96 [&_img.mods-desc-img]:max-w-full [&_img.mods-desc-img]:rounded-xl [&_img.mods-desc-img]:align-middle [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p]:mb-3 [&_.mods-desc-center]:mb-4 [&_.mods-desc-center]:flex [&_.mods-desc-center]:flex-wrap [&_.mods-desc-center]:items-center [&_.mods-desc-center]:justify-center [&_.mods-desc-center]:gap-2 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-black/40 [&_pre]:p-3 [&_strong]:text-white/90 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-accent-to/50 [&_blockquote]:pl-3 [&_blockquote]:text-white/65 [&>*:first-child]:mt-0"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
