/** Row geometry for dragging a list. Pure, so it can be tested without layout. */
export type RowBox = { top: number; height: number };

/** Index the held row would take after travelling `travel` px: it passes a row at its middle. */
export function dropIndex(boxes: readonly RowBox[], from: number, travel: number): number {
  const held = boxes[from];
  if (!held) return from;
  const top = held.top + travel;
  const bottom = top + held.height;
  let to = from;
  for (let i = from + 1; i < boxes.length; i += 1) {
    const box = boxes[i]!;
    if (bottom > box.top + box.height / 2) to = i;
  }
  for (let i = from - 1; i >= 0; i -= 1) {
    const box = boxes[i]!;
    if (top < box.top + box.height / 2) to = i;
  }
  return to;
}

/**
 * Vertical shift of every row. Passed rows step aside by the held row's height. The held row
 * follows the finger inside the list, or rests in its new place when `travel` is `null`.
 */
export function dragOffsets(
  boxes: readonly RowBox[],
  from: number,
  to: number,
  travel: number | null,
): number[] {
  const held = boxes[from];
  const first = boxes[0];
  const last = boxes.at(-1);
  if (!held || !first || !last) return boxes.map(() => 0);
  const target = boxes[to] ?? held;
  const rest =
    to > from ? target.top + target.height - held.height - held.top : target.top - held.top;
  const min = first.top - held.top;
  const max = last.top + last.height - held.height - held.top;
  return boxes.map((_, index) => {
    if (index === from) return travel === null ? rest : Math.min(max, Math.max(min, travel));
    if (index > from && index <= to) return -held.height;
    if (index < from && index >= to) return held.height;
    return 0;
  });
}

/** Apply a confirmed move to a local list. The previous uid is null for the first place. */
export function moveListItem<T extends { uid: string | null }>(
  items: T[],
  uid: string,
  previousUid: string | null,
): T[] {
  const from = items.findIndex((item) => item.uid === uid);
  if (from < 0 || previousUid === uid) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  const after = previousUid === null ? -1 : next.findIndex((row) => row.uid === previousUid);
  if (previousUid !== null && after < 0) return items;
  next.splice(after + 1, 0, item!);
  return next;
}
