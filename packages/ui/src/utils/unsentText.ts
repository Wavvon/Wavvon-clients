interface Returned {
  order: number;
  text: string;
}

interface Box {
  returned: Returned[];
  /** Whether something written since followed them. */
  followed: boolean;
}

let nextOrder = 0;
const boxes = new Map<string, Box>();

// A space, not a line break: the message box has a single line and drops breaks.
const join = (parts: string[]) => parts.filter((t) => t.trim()).join(" ");

/** Takes a text out of a message box to send it. If the send is refused, call
 *  the result with what the box holds by then: it answers what the box should
 *  hold, with refused texts in the order they were sent, ahead of anything
 *  written since. */
export function takeText(box: string, text: string): (writtenSince: string) => string {
  const order = nextOrder++;
  // The box is empty now: what came back to it earlier is gone with this send.
  boxes.delete(box);
  return (writtenSince) => {
    let { returned, followed } = boxes.get(box) ?? { returned: [], followed: false };
    let rest = writtenSince;
    const before = join(returned.map((r) => r.text));
    if (!before || !`${writtenSince} `.startsWith(`${before} `)) {
      // Rewritten: what came back earlier is the reader's own text now.
      returned = [];
    } else if (followed || writtenSince === before) {
      rest = writtenSince.slice(before.length).trimStart();
    } else {
      // Continued by hand: it stays in one piece, where the refused text was.
      returned = [{ order: returned[0].order, text: writtenSince }];
      rest = "";
    }
    returned = [...returned, { order, text }].filter((r) => r.text.trim()).sort((a, b) => a.order - b.order);
    followed = rest.trim() !== "";
    boxes.set(box, { returned, followed });
    return join([...returned.map((r) => r.text), rest]);
  };
}
