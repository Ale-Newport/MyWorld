import s from './Opening.module.css'

/** Server rendered with the copy. The room signals its first complete frame
 * via data-ready. CSS also releases the veil if the renderer never starts. */
export function RoomOpening() {
  return <div className={s.opening} data-room-opening="" role="status" aria-label="Opening portfolio">
    <div className={s.mark}>AN</div>
    <svg width="182" height="32" viewBox="0 0 182 32" fill="none" aria-hidden="true">
      <path d="M0 20H182" stroke="currentColor" opacity=".2" />
      <path className={s.vine} d="M0 20Q55 20 88 19T182 20" stroke="currentColor" pathLength="1" />
      {[34,65,90,119,148].map((x, i) => <g key={x} transform={'translate(' + x + ' 20) scale(1 ' + (i%2 ? -.7 : 1) + ')'}>
        <path className={s.leaf} style={{ animationDelay: i * 90 + 'ms' }} d="M0 0Q3 -11 17 -13Q14 -2 0 0" fill="currentColor" />
      </g>)}
    </svg>
    <span>Alejandro Newport</span>
    <noscript><style>{'[data-room-opening]{display:none}'}</style></noscript>
  </div>
}
