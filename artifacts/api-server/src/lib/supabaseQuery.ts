/**
 * Fetches all rows from a Supabase query by paginating in chunks (default 1,000),
 * avoiding PostgREST's silent 1,000-row response truncation.
 */
export async function fetchAllRows<T = any>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000,
  maxPages = 100,
): Promise<T[]> {
  const results: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      throw error;
    }

    if (!data || data.length === 0) {
      break;
    }

    results.push(...data);

    if (data.length < pageSize) {
      break;
    }
  }

  return results;
}

/**
 * Wraps a filter literal in double quotes for PostgREST `.or(...)` clauses,
 * escaping backslashes and double quotes so commas/parentheses/spaces cannot
 * break or inject additional filter predicates.
 */
export function quotePostgrestValue(value: string): string {
  const sanitized = String(value)
    .replace(/[\r\n\0]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
  return `"${sanitized}"`;
}

/**
 * Escapes SQL LIKE wildcards (`%`, `_`) and normalizes whitespace before building
 * a quoted `.ilike.` pattern for PostgREST `.or(...)` filters.
 */
export function buildSafeIlikePattern(raw: string): string {
  const cleaned = String(raw)
    .replace(/[\r\n\0]/g, " ")
    .trim()
    .replace(/\\/g, "")
    .replace(/[%_]/g, "\\$&");
  return quotePostgrestValue(`%${cleaned}%`);
}
