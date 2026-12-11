"use client";

import type { SizeChartPiece } from "@/db/schema";

export default function SizeChartEditor({ chart, sizes, label, placeholder, onChange, onRemove }: {
  chart: SizeChartPiece;
  sizes: string[];
  label: string;
  placeholder: string;
  onChange: (chart: SizeChartPiece) => void;
  onRemove: () => void;
}) {
  const valueFor = (size: string, col: number) => chart.rows.find(row => row.size === size)?.values[col] ?? "";
  const setColumn = (i: number, name: string) => onChange({
    ...chart,
    columns: chart.columns.map((column, index) => index === i ? name : column)
  });
  const removeColumn = (i: number) => onChange({
    ...chart,
    columns: chart.columns.filter((_, index) => index !== i),
    rows: chart.rows.map(row => ({ ...row, values: row.values.filter((_, index) => index !== i) }))
  });
  const setCell = (size: string, col: number, value: string) => {
    const values = chart.columns.map((_, index) => index === col ? value : valueFor(size, index));
    onChange({ ...chart, rows: [...chart.rows.filter(row => row.size !== size), { size, values }] });
  };

  return (
    <fieldset className="admin-chart-piece">
      <legend>{label}</legend>
      <label>Nome da peça <small>opcional</small>
        <input value={chart.title ?? ""} maxLength={60} placeholder={placeholder}
          onChange={e => onChange({ ...chart, title: e.target.value })} />
      </label>
      <div className="admin-chart-wrap">
        <table className="admin-chart">
          <thead>
            <tr>
              <th scope="col">Tamanho</th>
              {chart.columns.map((column, i) => (
                <th scope="col" key={i}>
                  <input value={column} onChange={e => setColumn(i, e.target.value)} placeholder="Medida" aria-label={`Nome da coluna ${i + 1}`} />
                  <button type="button" className="admin-icon-btn" onClick={() => removeColumn(i)} aria-label={`Remover coluna ${i + 1}`}>✕</button>
                </th>
              ))}
              {chart.columns.length < 8 && (
                <th><button type="button" className="admin-link-btn"
                  onClick={() => onChange({ ...chart, columns: [...chart.columns, ""] })}>+ Coluna</button></th>
              )}
            </tr>
          </thead>
          <tbody>
            {sizes.map(size => (
              <tr key={size}>
                <td>{size}</td>
                {chart.columns.map((column, i) => (
                  <td key={i}>
                    <input value={valueFor(size, i)} onChange={e => setCell(size, i, e.target.value)} placeholder="ex.: 62" aria-label={`${column || "Medida"} do tamanho ${size}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label>Observação <small>abaixo da tabela</small>
        <input value={chart.note ?? ""} onChange={e => onChange({ ...chart, note: e.target.value })} placeholder="Medidas da peça em centímetros." />
      </label>
      <button type="button" className="admin-link-btn" onClick={onRemove}>Remover tabela — {label.toLowerCase()}</button>
    </fieldset>
  );
}
