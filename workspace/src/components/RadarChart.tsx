import { radarGeometry, type ChartDimension, type ChartStyle } from '@oceditor/core'

export function RadarChart({
  dimensions,
  values,
  size = 260,
  padding = 42,
  style,
  className
}: {
  dimensions: ChartDimension[]
  values: Record<string, number>
  size?: number
  padding?: number
  style?: ChartStyle
  className?: string
}) {
  const geometry = radarGeometry(dimensions, values, size, padding, style)
  const stroke = style?.color ?? '#8a5a3b'
  if (geometry.dimensions.length === 0) {
    return <p className="text-xs text-muted">暂无维度</p>
  }
  return (
    <svg
      className={className}
      width={geometry.size}
      height={geometry.size}
      viewBox={`0 0 ${geometry.size} ${geometry.size}`}
      role="img"
      aria-label="维度雷达图"
    >
      {geometry.grid.map((ring) => (
        <path key={ring.level} d={ring.path} fill="none" stroke="#e6e1d8" strokeWidth={1} />
      ))}
      {geometry.axes.map((axis) => (
        <line
          key={`axis-${axis.id}`}
          x1={geometry.center.x}
          y1={geometry.center.y}
          x2={geometry.center.x + Math.cos(axis.angle) * geometry.radius}
          y2={geometry.center.y + Math.sin(axis.angle) * geometry.radius}
          stroke="#e6e1d8"
          strokeWidth={1}
        />
      ))}
      {geometry.dataPath ? (
        <path
          d={geometry.dataPath}
          fill={stroke}
          fillOpacity={style?.fillOpacity ?? 0.22}
          stroke={stroke}
          strokeWidth={2}
        />
      ) : null}
      {geometry.axes.map((axis) => (
        <g key={`label-${axis.id}`}>
          <circle cx={axis.x} cy={axis.y} r={2.5} fill={axis.color ?? stroke} />
          <text
            x={axis.labelX}
            y={axis.labelY}
            fontSize={10}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#6f6a63"
          >
            {style?.showValues === false ? axis.label : `${axis.label} ${axis.value}/${axis.max}`}
          </text>
        </g>
      ))}
    </svg>
  )
}
