/**
 * Reads every row of a query, one page at a time. The backend returns at most 1,000 rows per
 * request, so a single read silently stops there. The query must end its order with a unique key.
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  size = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + size - 1);
    if (error) throw error;
    if (!data?.length) return out;
    out.push(...data);
  }
}
