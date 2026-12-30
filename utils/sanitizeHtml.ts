export const escapeHtml = (text: string): string => {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const ALLOWED_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i',
  'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'small',
  'span', 'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th',
  'thead', 'tr', 'u', 'ul', 'ai-image-gen'
]);

const DROP_WITH_CONTENT_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'applet', 'form', 'input',
  'button', 'textarea', 'select', 'meta', 'link', 'base', 'svg', 'math',
  'template', 'noscript', 'noembed', 'noframes', 'xmp', 'title', 'plaintext'
]);

const ALLOWED_GLOBAL_ATTRS = new Set(['class', 'dir', 'lang', 'title', 'style']);

const ALLOWED_TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'data-file-id']),
  td: new Set(['colspan', 'rowspan']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  'ai-image-gen': new Set(['prompt'])
};

const SAFE_URL_PROTOCOLS = /^(?:https?:|mailto:|tel:|#)/i;
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;
const SAFE_FILE_ID = /^[a-z0-9_-]{4,128}$/i;

const sanitizeStyle = (styleValue: string): string => {
  const decommented = styleValue.replace(/\/\*[\s\S]*?\*\//g, '');
  const safeParts: string[] = [];
  const forbidden = /(expression|javascript:|vbscript:|url\s*\(|@import|behavior\s*:|binding\s*:|\\)/i;
  if (forbidden.test(decommented)) return '';
  decommented.split(';').forEach((decl) => {
    const idx = decl.indexOf(':');
    if (idx === -1) return;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!prop || !val) return;
    if (/^(color|background|background-color|border|border-[a-z-]+|margin|margin-[a-z-]+|padding|padding-[a-z-]+|font-[a-z-]+|text-[a-z-]+|line-height|max-width|min-width|width|height|max-height|display|border-radius|box-shadow|gap|align-items|justify-content|flex|flex-direction|white-space|overflow-x|list-style)$/.test(prop)) {
      safeParts.push(`${prop}: ${val}`);
    }
  });
  return safeParts.join('; ');
};

const isSafeHref = (rawUrl: string): boolean => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  return SAFE_URL_PROTOCOLS.test(trimmed);
};

export const isSafeImageSrc = (rawSrc: string): boolean => {
  const trimmed = (rawSrc || '').trim();
  if (!trimmed) return false;
  if (SAFE_FILE_ID.test(trimmed)) return true;
  if (SAFE_DATA_IMAGE.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
};

export const sanitizeHtml = (rawHtml: string): string => {
  if (!rawHtml) return '';
  if (typeof DOMParser === 'undefined') {
    return escapeHtml(rawHtml);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${rawHtml}</body>`, 'text/html');

  const cleanNode = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (DROP_WITH_CONTENT_TAGS.has(tag)) {
        el.remove();
        continue;
      }

      if (!ALLOWED_TAGS.has(tag)) {
        // Unwrap disallowed non-dangerous container tags, preserving safe text children
        cleanNode(el);
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
          }
          el.remove();
        }
        continue;
      }

      const tagAllowed = ALLOWED_TAG_ATTRS[tag];
      const attrs = Array.from(el.attributes);
      let hasBlankTarget = false;
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
          continue;
        }
        const allowed = ALLOWED_GLOBAL_ATTRS.has(name) || (tagAllowed ? tagAllowed.has(name) : false);
        if (!allowed) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === 'style') {
          const cleanedStyle = sanitizeStyle(attr.value);
          if (cleanedStyle) el.setAttribute('style', cleanedStyle);
          else el.removeAttribute('style');
        } else if (tag === 'a' && name === 'href') {
          if (!isSafeHref(attr.value)) {
            el.removeAttribute('href');
          }
        } else if (tag === 'a' && name === 'target') {
          if (attr.value === '_blank') {
            hasBlankTarget = true;
          } else {
            el.removeAttribute('target');
          }
        } else if (tag === 'a' && name === 'rel') {
          el.removeAttribute('rel');
        } else if (tag === 'img' && name === 'src') {
          if (!isSafeImageSrc(attr.value)) {
            el.removeAttribute('src');
          }
        } else if (tag === 'img' && name === 'data-file-id') {
          if (!SAFE_FILE_ID.test(attr.value.trim())) {
            el.removeAttribute('data-file-id');
          }
        }
      }

      if (tag === 'a' && hasBlankTarget) {
        el.setAttribute('rel', 'noopener noreferrer');
      }

      cleanNode(el);
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
};
