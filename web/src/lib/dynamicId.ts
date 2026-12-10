// Testability trap: ids that change on every page load.
// A locator like #current-password-k3j9x works until the next reload, then breaks.
// Within one page load the id stays the same, so labels and aria attributes still work.

const PAGE_LOAD_SUFFIX = Math.random().toString(36).slice(2, 7);

export const dynamicId = (prefix: string) => `${prefix}-${PAGE_LOAD_SUFFIX}`;
