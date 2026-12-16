interface Returned {
  order: number;
  text: string;
}

let nextOrder = 0;
const returnedByBox = new Map<string, Returned[]>();

/** Takes a text out of a message box to send it. If the send is refused, call
 *  the result with what the box holds by then: it answers what the box should
 *  hold, with refused texts in the order they were sent, ahead of anything
 *  written since. */
export function takeText(box: string, text: string): (writtenSince: string) => string {
  const order = nextOrder++;
  return (writtenSince) => {
    const join = (parts: string[]) => parts.filter((t) => t.trim()).join("\n");
    let returned = returnedByBox.get(box) ?? [];
    const before = join(returned.map((r) => r.text));
    // Sent again or rewritten: what came back earlier is now the reader's own text.
    if (writtenSince !== before && !writtenSince.startsWith(before + "\n")) returned = [];
    const rest = returned.length ? writtenSince.slice(before.length + 1) : writtenSince;
    returned = [...returned, { order, text }].filter((r) => r.text.trim()).sort((a, b) => a.order - b.order);
    returnedByBox.set(box, returned);
    return join([...returned.map((r) => r.text), rest]);
  };
}
