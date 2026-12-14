// Runs inside the page (injected with chrome.scripting.executeScript), so it must stay self-contained.
// -> [{url, text}] for the page's http(s) links (only those touching the selection when selectionOnly), deduped by URL, without links back
// to the page itself. Bandcamp embedded players count as the link in their embed code.
export function collectLinks(selectionOnly) {
  const selection = window.getSelection();
  const here = location.href.split("#")[0];
  const found = new Map();
  // Lazy loaders keep a not-yet-loaded player's address in a data attribute
  const players = ["src", "data-src", "data-lazy-src"].map(attr => `iframe[${attr}*="bandcamp.com/EmbeddedPlayer" i]`);
  for (const node of document.querySelectorAll(["a[href]", ...players].join())) {
    if (selectionOnly && !(selection && selection.rangeCount > 0 && selection.containsNode(node, true))) {
      continue;
    }
    // The player's album link is its fallback content, which the HTML parser leaves as raw text inside the iframe
    const a = node.tagName === "IFRAME"
        ? new DOMParser().parseFromString(node.textContent, "text/html").querySelector("a[href]")
        : node;
    if (!a || !/^https?:$/.test(a.protocol) || a.href.split("#")[0] === here) {
      continue;
    }
    const text = (a.innerText || a.textContent || a.querySelector("img[alt]")?.alt || a.title || "").replace(/\s+/g, " ").trim();
    if (!found.has(a.href) || (!found.get(a.href) && text)) {
      found.set(a.href, text);
    }
  }
  return [...found].map(([url, text]) => ({url, text}));
}
