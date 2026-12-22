"use client";
import { createColumnHelper, createPaginatedRowModel, createSortedRowModel, rowPaginationFeature, rowSortingFeature, sortFn_basic, tableFeatures, useTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface Column { key: string; header: string; align?: "right"; /** Hide on phones */ wide?: boolean; sortable?: boolean; className?: string }
export interface Row { id: string; cells: Record<string, React.ReactNode>; /** Plain values used for sorting and search, when a cell is not plain text */ values?: Record<string, string | number> }

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature, sortedRowModel: createSortedRowModel(), paginatedRowModel: createPaginatedRowModel() });
const helper = createColumnHelper<typeof features, Row>();
const valueOf = (r: Row, key: string): string | number => r.values?.[key] ?? (typeof r.cells[key] === "number" || typeof r.cells[key] === "string" ? (r.cells[key] as string | number) : "");

export function DataTable({ columns, rows, caption, search, pageSize = 25, empty }: { columns: Column[]; rows: Row[]; caption: string; search?: string; pageSize?: number; empty?: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => columns.some((c) => String(valueOf(r, c.key)).toLowerCase().includes(q))) : rows;
  }, [rows, columns, query]);
  const defs = useMemo(() => helper.columns(columns.map((c) => helper.accessor((r) => valueOf(r, c.key), { id: c.key, header: c.header, enableSorting: c.sortable !== false, sortFn: sortFn_basic }))), [columns]);
  const table = useTable({ features, columns: defs, data, getRowId: (r) => r.id, initialState: { pagination: { pageIndex: 0, pageSize } } });
  const { pageIndex } = table.state.pagination;
  const pages = table.getPageCount();
  const byKey = new Map(columns.map((c) => [c.key, c]));
  if (!rows.length && empty) return <>{empty}</>;

  return (
    <div>
      {search && (
        <div className="no-print relative border-b px-4 py-3 sm:px-5">
          <Search aria-hidden className="absolute top-1/2 left-7 size-4 sm:left-8 -translate-y-1/2 text-muted-foreground" />
          <input type="search" aria-label={search} placeholder={search} value={query} onChange={(e) => { setQuery(e.target.value); table.setPageIndex(0); }} className="h-9 w-full max-w-sm rounded-md border border-input bg-card pr-3 pl-9 text-sm" />
        </div>
      )}
      <div className="overflow-auto md:max-h-[70vh]" role="region" aria-label={caption} tabIndex={0}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            {table.getHeaderGroups().map((g) => (
              <tr key={g.id}>
                {g.headers.map((h) => {
                  const c = byKey.get(h.column.id)!;
                  const dir = h.column.getIsSorted();
                  const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
                  return (
                    <th key={h.id} scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined} className={cn("sticky top-0 z-10 border-b bg-muted px-3 py-2.5 text-left first:pl-4 last:pr-4 sm:px-4 sm:first:pl-5 sm:last:pr-5 font-medium text-muted-foreground", c.align && "text-right", c.wide && "max-md:hidden")}>
                      {h.column.getCanSort() ? <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1 hover:text-foreground">{c.header}<Icon aria-hidden className={cn("size-3.5", !dir && "opacity-50")} /></button> : c.header || <span className="sr-only">Actions</span>}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/50 [&:last-child>td]:border-b-0">
                {columns.map((c) => <td key={c.key} className={cn("border-b px-3 py-3 align-middle first:pl-4 last:pr-4 sm:px-4 sm:first:pl-5 sm:last:pr-5", c.align && "text-right tabular-nums", c.wide && "max-md:hidden", c.className)}>{r.original.cells[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</p>}
      </div>
      {pages > 1 && (
        <div className="no-print flex items-center justify-between gap-3 border-t px-4 py-2.5 text-sm text-muted-foreground">
          <span aria-live="polite">Page {pageIndex + 1} of {pages}, {data.length} rows</span>
          <span className="flex gap-2"><Button variant="outline" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>Previous</Button><Button variant="outline" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>Next</Button></span>
        </div>
      )}
    </div>
  );
}
