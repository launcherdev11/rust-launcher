function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function attr(attrs: string, name: string): string | null {
  const quoted = new RegExp(`\\b${name}\\s*=\\s*(['"])(.*?)\\1`, "i").exec(attrs);
  if (quoted) return quoted[2];
  const bare = new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, "i").exec(attrs);
  return bare?.[1] ?? null;
}

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  if (/^\s*javascript:/i.test(trimmed)) return null;
  return trimmed;
}

function sanitizeImgTag(attrs: string): string {
  const src = safeHttpUrl(attr(attrs, "src"));
  if (!src) return "";
  const alt = attr(attrs, "alt") ?? "";
  const width = attr(attrs, "width");
  const widthAttr =
    width && /^\d{1,4}$/.test(width) ? ` width="${width}"` : "";
  return `<img alt="${escapeHtml(alt)}" src="${escapeHtml(src)}"${widthAttr} class="mods-desc-img" loading="lazy" />`;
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
  if (typeof DOMParser === "undefined") {
    return escapeHtml(html);
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  return Array.from(doc.body.childNodes).map(sanitizeNode).join("");
}

function sanitizeHtml(html: string): string {
  return sanitizeFragment(html);
}

const SLOT_RE = /\uE000(\d+)\uE001/g;

function restoreSlots(html: string, slots: string[]): string {
  let out = html;
  for (let pass = 0; pass < 8; pass++) {
    if (!SLOT_RE.test(out)) break;
    SLOT_RE.lastIndex = 0;
    out = out.replace(SLOT_RE, (_m, idx: string) => slots[Number(idx)] ?? "");
  }
  return out;
}

function protectHtmlBlocks(md: string): { text: string; slots: string[] } {
  const slots: string[] = [];
  const park = (fragment: string) => {
    const i = slots.length;
    slots.push(sanitizeFragment(fragment));
    return `\uE000${i}\uE001`;
  };

  let text = md.replace(/\r\n/g, "\n");

  text = text.replace(
    /\[<img\b([^>]*)\/?>\]\((https?:[^)\s]+)\)/gi,
    (_m, attrs: string, href: string) => {
      const img = sanitizeImgTag(attrs);
      const safe = safeHttpUrl(href);
      if (!img || !safe) return img || "";
      return park(
        `<a href="${escapeHtml(safe)}" target="_blank" rel="noreferrer noopener" class="mods-desc-link">${img}</a>`,
      );
    },
  );

  text = text.replace(
    /<(p|div|center|span)\b[^>]*>[\s\S]*?<\/\1>/gi,
    (m) => park(m),
  );

  text = text.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, (m) => park(m));
  text = text.replace(/<(img|br|hr)\b[^>]*\/?>/gi, (m) => park(m));

  return { text, slots };
}

function inlineMd(text: string): string {
  const pieces: string[] = [];
  const withHoles = text.replace(SLOT_RE, (m) => {
    const i = pieces.length;
    pieces.push(m);
    return `\uE010${i}\uE011`;
  });

  let s = escapeHtml(withHoles);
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
  s = s.replace(/\uE010(\d+)\uE011/g, (_m, idx: string) => pieces[Number(idx)] ?? "");
  return s;
}

function simpleMarkdownToHtml(md: string): string {
  const { text, slots } = protectHtmlBlocks(md);
  const lines = text.split("\n");
  const html: string[] = [];
  let inList = false;
  let inCode = false;
  let codeBuf: string[] = [];

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    if (raw.trim().startsWith("```")) {
      if (inCode) {
        html.push(
          `<pre class="mods-desc-pre"><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`,
        );
        codeBuf = [];
        inCode = false;
      } else {
        closeList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(raw);
      continue;
    }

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

  if (inCode) {
    html.push(
      `<pre class="mods-desc-pre"><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`,
    );
  }
  closeList();
  return restoreSlots(html.join("\n"), slots);
}

type DescriptionBodyProps = {
  body: string;
  format: "markdown" | "html";
};

export function DescriptionBody({ body, format }: DescriptionBodyProps) {
  if (!body.trim()) {
    return <p className="text-sm text-white/50">—</p>;
  }

  const html =
    format === "html" ? sanitizeHtml(body) : simpleMarkdownToHtml(body);

  return (
    <div
      className="mods-description w-full text-sm leading-relaxed text-white/80 [&_a.mods-desc-link]:inline-block [&_a.mods-desc-link]:align-middle [&_a.mods-desc-link]:text-accent-hi [&_a.mods-desc-link]:no-underline hover:[&_a.mods-desc-link]:opacity-90 [&_code]:rounded [&_code]:bg-black/40 [&_code]:px-1 [&_h1]:mb-3 [&_h1]:mt-6 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-white [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-white [&_h3]:mb-2 [&_h3]:mt-4 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-white [&_hr.mods-desc-hr]:my-4 [&_hr.mods-desc-hr]:border-white/10 [&_img.mods-desc-img]:my-1.5 [&_img.mods-desc-img]:inline-block [&_img.mods-desc-img]:h-auto [&_img.mods-desc-img]:max-h-96 [&_img.mods-desc-img]:max-w-full [&_img.mods-desc-img]:rounded-xl [&_img.mods-desc-img]:align-middle [&_li]:ml-5 [&_li]:list-disc [&_li]:py-0.5 [&_p]:mb-3 [&_.mods-desc-center]:mb-4 [&_.mods-desc-center]:flex [&_.mods-desc-center]:flex-wrap [&_.mods-desc-center]:items-center [&_.mods-desc-center]:justify-center [&_.mods-desc-center]:gap-2 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-black/40 [&_pre]:p-3 [&_strong]:text-white/90 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-accent-to/50 [&_blockquote]:pl-3 [&_blockquote]:text-white/65 [&>*:first-child]:mt-0"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
