export function Table({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <table className="w-full table-auto border-collapse text-left font-mono select-text">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} className="border-b py-1 pr-3 font-sans font-medium text-muted">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index} className="border-b align-top">
            {row.map((cell, column) => (
              <td key={column} className="py-1 pr-3 break-all">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
