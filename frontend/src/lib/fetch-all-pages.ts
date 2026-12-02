export interface PaginatedResponse<T> {
  paginacion: {
    page: number;
    pageSize: number;
    totalRegistros: number;
    totalPaginas: number;
  };
}

/** Loads each server page once, preserving filters and sort parameters in fetchPage. */
export async function fetchAllPages<T, R extends PaginatedResponse<T>>(
  fetchPage: (page: number, pageSize: number) => Promise<R>,
  getRows: (response: R) => T[],
  pageSize = 100,
): Promise<{ rows: T[]; firstPage: R }> {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('pageSize must be a positive integer');

  const firstPage = await fetchPage(1, pageSize);
  const { totalPaginas, totalRegistros } = firstPage.paginacion;
  if (!Number.isInteger(totalPaginas) || totalPaginas < 1 || totalPaginas > 10000) {
    throw new Error('The server returned an invalid page count');
  }

  const firstRows = getRows(firstPage);
  if (!Array.isArray(firstRows)) throw new Error('The server returned an invalid first page');
  const rows: T[] = [...firstRows];
  for (let page = 2; page <= totalPaginas; page += 1) {
    const response = await fetchPage(page, pageSize);
    if (response.paginacion.totalPaginas !== totalPaginas || response.paginacion.totalRegistros !== totalRegistros) {
      throw new Error('The result set changed while loading its pages; retry the export');
    }
    const pageRows = getRows(response);
    if (!Array.isArray(pageRows)) throw new Error('The server returned an invalid page');
    rows.push(...pageRows);
  }

  if (rows.length !== totalRegistros) {
    throw new Error(`Expected ${totalRegistros} rows but received ${rows.length}`);
  }
  return { rows, firstPage };
}
