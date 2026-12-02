const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(new URL('../src/lib/fetch-all-pages.ts', `file://${__filename}`), 'utf8');
const js = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const moduleObject = { exports: {} };
const sandbox = { exports: moduleObject.exports, module: moduleObject };
vm.runInNewContext(js, sandbox);
const { fetchAllPages } = sandbox.module.exports;

test('fetchAllPages gathers every page and preserves the first page metadata', async () => {
  const calls = [];
  const result = await fetchAllPages(async (page, size) => {
    calls.push([page, size]);
    return { paginacion: { page, pageSize: size, totalRegistros: 5, totalPaginas: 3 }, rows: page === 3 ? [5] : [page * 2 - 1, page * 2] };
  }, (response) => response.rows, 2);
  assert.deepEqual(calls, [[1, 2], [2, 2], [3, 2]]);
  assert.deepEqual(Array.from(result.rows), [1, 2, 3, 4, 5]);
  assert.equal(result.firstPage.paginacion.totalRegistros, 5);
});

test('fetchAllPages fails rather than exporting a partial result when page metadata changes', async () => {
  await assert.rejects(
    () => fetchAllPages(async (page, size) => ({
      paginacion: { page, pageSize: size, totalRegistros: page === 1 ? 3 : 4, totalPaginas: 2 }, rows: [page],
    }), (response) => response.rows, 2),
    /result set changed/,
  );
});

test('fetchAllPages rejects short results rather than silently exporting missing rows', async () => {
  await assert.rejects(
    () => fetchAllPages(async (page, size) => ({
      paginacion: { page, pageSize: size, totalRegistros: 3, totalPaginas: 2 }, rows: [page],
    }), (response) => response.rows, 2),
    /Expected 3 rows but received 2/,
  );
});
