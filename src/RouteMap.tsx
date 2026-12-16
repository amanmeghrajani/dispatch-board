import { type Order } from './model'
export function RouteMap({ order }: { order: Order }) {
  const offset = ((4818 - order.id) % 4) * 13
  const x = 350 - offset,
    y = 36 + offset
  const arrived = order.stage === 'failed' || order.stage === 'delivered'
  const color =
    order.stage === 'failed' ? '#c83e22' : order.stage === 'delivered' ? '#087355' : '#2856cc'
  return (
    <svg
      className="map"
      viewBox="0 0 425 148"
      role="img"
      aria-label={`Illustrative route from North depot to ${order.stop}, ${order.area}`}
    >
      <defs>
        <pattern
          id="grid"
          width="62"
          height="48"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-14)"
        >
          <rect width="62" height="48" fill="#f9fbfa" />
          {[
            [2, 2, 21, 16],
            [26, 2, 34, 16],
            [2, 21, 37, 25],
            [42, 21, 18, 25],
          ].map(([x, y, width, height]) => (
            <rect key={x + '-' + y} {...{ x, y, width, height }} fill="#e2e8eb" rx="2" />
          ))}
        </pattern>
      </defs>
      <rect width="425" height="148" fill="url(#grid)" />
      <path d="M-5 20L66 2l11 39L6 58ZM347 121l60-15 14 52h-67Z" fill="#c5e0c6" />
      <path
        d="M180 -20C200 38 253 25 227 88S254 127 284 169"
        stroke="#add7ee"
        strokeWidth="28"
        fill="none"
      />
      <g fill="none" stroke="#fff" strokeWidth="7">
        <path d="M0 116L425 10M0 59L225 149M148 -4L188 151M277 -10L316 151M110 155L430 75" />
      </g>
      <path
        d={`M61 101 L123 85 L130 108 L205 89 L197 67 L281 46 L290 ${y + 15} L${x} ${y}`}
        fill="none"
        stroke="#2856cc"
        strokeWidth="4.5"
        strokeDasharray={arrived ? 'none' : '8 4'}
        strokeLinejoin="round"
      />
      <circle cx="61" cy="101" r="7" fill="white" stroke="#152644" strokeWidth="4" />
      <text x="23" y="126">
        North depot
      </text>
      <text x="91" y="33" className="district">
        BAYPORT
      </text>
      <g transform={`translate(${x} ${y})`}>
        <circle r="19" fill={color} opacity=".16" />
        <circle r="10" fill={color} stroke="white" strokeWidth="3" />
        <circle r="3" fill="white" />
      </g>
      {order.stage === 'transit' && (
        <g transform="translate(215 62)">
          <circle r="14" fill="white" />
          <path d="M-8 -2L7 -6L0 8L-2 1Z" fill="#2349c9" />
        </g>
      )}
    </svg>
  )
}
