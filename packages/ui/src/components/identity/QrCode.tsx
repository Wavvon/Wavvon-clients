import { useMemo } from "react";
import { encode } from "uqr";

/** A QR code drawn as SVG cells: the authenticator secret, a pairing code. */
export function QrCode({ value, size = 180, label }: { value: string; size?: number; label: string }) {
  const data = useMemo(() => encode(value, { border: 2 }).data, [value]);
  const n = data.length;
  return (
    <svg className="qr-code" role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#fff" />
      {data.map((row, y) => row.map((on, x) => (on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#000" /> : null)))}
    </svg>
  );
}
