// A table with alternating rows and one selected row (Docker Desktop, Finder). ↑/↓ move the selection,
// Return opens, Esc clears. Above 200 rows it virtualises with react-virtuoso.
import { clsx } from "clsx";
import { memo, useEffect, useRef, type ReactNode } from "react";
import { TableVirtuoso, type TableVirtuosoHandle } from "react-virtuoso";
import { useListNavigation } from "../lib/keyboard";
import "./Table.css";

export interface Column<T> {
  key: string;
  title: string;
  width?: string;
  numeric?: boolean;
  /** Hidden below this window width (px), so narrow windows keep the essential columns. */
  hideBelow?: number;
  render: (row: T) => ReactNode;
}

export interface TableProps<T> {
  label: string;
  rows: T[];
  rowId: (row: T) => string;
  columns: Column<T>[];
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  onOpen?: (id: string) => void;
  onScrolled?: (scrolled: boolean) => void;
  empty?: ReactNode;
}

const VIRTUAL_ABOVE = 200;

export function Table<T>({ label, rows, rowId, columns, selected, onSelect, onOpen, onScrolled, empty }: TableProps<T>) {
  const ids = rows.map(rowId);
  const select = onSelect ?? (() => {});
  const onKeyDown = useListNavigation(ids, selected, select, onOpen);
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useRef<TableVirtuosoHandle>(null);
  const big = rows.length > VIRTUAL_ABOVE;

  useEffect(() => {
    if (!selected) return;
    if (big) {
      const index = ids.indexOf(selected);
      if (index >= 0) virtual.current?.scrollIntoView({ index });
      return;
    }
    scroller.current?.querySelector(`[data-row-id="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" });
    // Only a selection change scrolls; a reload that reorders rows must not move the reader.
  }, [selected, big]);

  const colgroup = (
    <colgroup>
      {columns.map((c) => (
        <col key={c.key} style={c.width ? { width: c.width } : undefined} className={colClass(c)} />
      ))}
    </colgroup>
  );
  const head = (
    <tr>
      {columns.map((c) => (
        <th key={c.key} scope="col" className={clsx(colClass(c), c.numeric && "num-col")}>
          {c.title}
        </th>
      ))}
    </tr>
  );
  const cells = (row: T) =>
    columns.map((c) => (
      <td key={c.key} className={clsx(colClass(c), c.numeric && "num-col num")}>
        {c.render(row)}
      </td>
    ));

  if (!rows.length && empty) return <div className="table-empty">{empty}</div>;

  const shared = {
    className: "table-wrap",
    tabIndex: 0,
    role: "grid",
    "aria-label": label,
    onKeyDown,
    onClick: (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) select(null);
    },
  } as const;

  if (big) {
    return (
      <div {...shared}>
        <TableVirtuoso
          ref={virtual}
          className="table-scroll"
          data={rows}
          computeItemKey={(_, row) => rowId(row)}
          onScroll={(e) => onScrolled?.((e.currentTarget as HTMLElement).scrollTop > 0)}
          components={{
            Table: (props) => (
              <table {...props} className="table" role="presentation">
                {colgroup}
                {props.children}
              </table>
            ),
            TableRow: ({ item, ...props }) => {
              const id = rowId(item);
              return <Row {...props} id={id} index={props["data-index"]} selected={id === selected} onSelect={select} onOpen={onOpen} />;
            },
          }}
          fixedHeaderContent={() => head}
          itemContent={(_, row) => cells(row)}
        />
      </div>
    );
  }

  return (
    <div {...shared} ref={scroller} onScroll={(e) => onScrolled?.(e.currentTarget.scrollTop > 0)}>
      <table className="table" role="presentation">
        {colgroup}
        <thead>{head}</thead>
        <tbody>
          {rows.map((row, index) => {
            const id = rowId(row);
            return (
              <Row key={id} id={id} index={index} selected={id === selected} onSelect={select} onOpen={onOpen}>
                {cells(row)}
              </Row>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function colClass(c: { hideBelow?: number }) {
  return c.hideBelow ? `hide-below-${c.hideBelow}` : undefined;
}

interface RowProps {
  id: string;
  index: number;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: ((id: string) => void) | undefined;
  children?: ReactNode;
}

const Row = memo(function Row({ id, index, selected, onSelect, onOpen, children, ...rest }: RowProps) {
  return (
    <tr
      {...rest}
      role="row"
      data-row-id={id}
      aria-selected={selected}
      className={clsx("table-row", index % 2 === 1 && "table-row-alt")}
      onClick={() => onSelect(id)}
      onDoubleClick={() => onOpen?.(id)}
    >
      {children}
    </tr>
  );
});
