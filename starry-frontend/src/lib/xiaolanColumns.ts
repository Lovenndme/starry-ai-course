/** How many columns a chat window this wide has room for.
 *  Three take 1340: 255 for the sidebar, 469 for the chat, so that a file card still fits whole, and 616 for the work,
 *  whose buttons then fit in one row. The widths themselves are in xiaolan.css and xiaolan-files.css. */
export const columnsIn = (width: number) => width <= 900 ? 1 : width < 1340 ? 2 : 3;

/** Where the sidebar goes. Without room beside the chat it waits, and can be called over the top as a drawer. */
export function arrange({ columns, work, docked, drawer }: { columns: number; work: boolean; docked: boolean; drawer: boolean }) {
  const overlay = columns < (work ? 3 : 2);
  const sidebar = overlay ? drawer : docked;
  return { overlay, sidebar, covered: (overlay && sidebar) || (columns === 1 && work) };
}
