/** How many columns a chat window this wide has room for.
 *  Three take 1340: 255 for the sidebar, 469 for the chat, so that a file card still fits whole, and 616 for the work.
 *  The widths themselves are in xiaolan.css and xiaolan-files.css. */
// The card with the steps only takes 312px at its smallest, margin included. At 1080px we can keep
// history open beside it and still leave 536px for the transcript.
export const columnsIn = (width: number, panel: 'work' | 'plan' = 'work') =>
  width <= 900 ? 1 : width < (panel === 'plan' ? 1080 : 1340) ? 2 : 3;

/** Where the sidebar goes. Without room beside the chat it waits, and can be called over the top as a drawer. */
export function arrange({ columns, work, docked, drawer }: { columns: number; work: boolean; docked: boolean; drawer: boolean }) {
  const overlay = columns < (work ? 3 : 2);
  const sidebar = overlay ? drawer : docked;
  return { overlay, sidebar, covered: (overlay && sidebar) || (columns === 1 && work) };
}
