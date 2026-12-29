const mac = /^(Mac|iP)/.test(navigator.platform);

/** How a shortcut is written on this system. */
export const shortcut = (windows: string, apple: string) => mac ? apple : windows;

/** The key that makes a letter a shortcut. On a Mac, Ctrl with B or K edits the text being typed. */
export const commandKey = (e: { ctrlKey: boolean; metaKey: boolean }) => mac ? e.metaKey : e.ctrlKey;
