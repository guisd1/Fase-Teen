"use client";

import type { ProductSize } from "@/db/schema";

export default function StockFields({ size, colors, onChange, disabled }: {
  size: ProductSize;
  colors: string[];
  onChange: (value: ProductSize) => void;
  disabled?: boolean;
}) {
  const quantity = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
  const field = (label: string, stock: number, update: (value: number) => void) => (
    <label key={label} className={stock <= 0 ? "out" : stock <= 2 ? "low" : ""}>
      <span>{label}</span>
      <input type="number" min={0} value={stock} disabled={disabled} onChange={e => update(quantity(e.target.value))} />
    </label>
  );
  if (!colors.length) return <div className="admin-stock-sizes">{field(size.size || "Estoque", size.stock, stock => onChange({ size: size.size, stock }))}</div>;

  const stockByColor = size.stockByColor;
  if (!stockByColor && colors.length > 1 && size.stock !== 0) {
    return (
      <div>
        <p className="admin-hint">{size.size || "Tamanho"}: {size.stock} un. em estoque compartilhado</p>
        <button type="button" className="btn btn-light" disabled={disabled}
          onClick={() => onChange({ ...size, stockByColor: {} })}>
          Distribuir por cor
        </button>
      </div>
    );
  }

  const available = (color: string) => stockByColor
    ? (Object.hasOwn(stockByColor, color) ? stockByColor[color] : 0)
    : size.stock;
  return (
    <div className="admin-stock-sizes">
      {stockByColor && !Object.keys(stockByColor).length && size.stock !== 0 && (
        <p className="admin-hint">Informe as quantidades por cor para substituir o saldo compartilhado de {size.stock} un.</p>
      )}
      {colors.map(color => field([size.size, color].filter(Boolean).join(" / "), available(color), value => {
        const entries = colors.map(c => [c, c === color ? value : available(c)] as const);
        onChange({
          ...size,
          stock: entries.reduce((total, [, stock]) => total + stock, 0),
          stockByColor: Object.fromEntries(entries)
        });
      }))}
    </div>
  );
}
