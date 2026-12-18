'use client'

import { useCanvas2D } from '@/hooks/useCanvas2D'
import { useEffect, useRef } from 'react'
import { readPalette, type ProjectVisualProps, type VisualPalette } from './types'
import { sceneFor } from './scenes'
import s from './visual.module.css'

const tau = Math.PI * 2
const { sin, cos, abs, floor, min, max } = Math
const unit = (n: number) => min(1, max(0, n))
const fract = (v: number) => v - floor(v)
const noise = (i: number) => fract(sin(i * 437.31) * 1087)
type Point = [number, number]
const polar = (a: number, r: number): Point => [r * cos(a), r * sin(a)]

// An actual finite Life simulation. Only the visible generation is painted.
function generations() {
  let cells = Array.from({ length: 32 * 22 }, (_, i) => noise(i) < .32)
  return Array.from({ length: 80 }, () => {
    const frame = cells
    cells = cells.map((alive, i) => {
      let n = 0
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        if ((x || y) && frame[((floor(i / 32) + y + 22) % 22) * 32 + (i + x + 32) % 32]) n++
      }
      return n === 3 || (n === 2 && alive)
    })
    return frame
  })
}
let life: boolean[][] | undefined

export function Diagram({ project, progress, active, reducedMotion }: ProjectVisualProps) {
  const look = useRef([0, 0])
  const palette = useRef<VisualPalette | null>(null)
  const kind = sceneFor(project!)
  const ref = useCanvas2D({
    setup: ({ ctx }) => { palette.current = readPalette(ctx.canvas) },
    draw: ({ ctx: c, w, h, t }) => {
      if (active === false) return
      const colours = palette.current ?? readPalette(c.canvas)
      const { ink, inkFaint: faint, inkSoft: soft, bg, accent, signal } = colours
      const phase = reducedMotion ? .62 : progress ?? (.5 - .5 * cos(t * .46))
      const clock = reducedMotion ? 3.7 : t * .62 + phase * 5
      const a = clock * 1.8
      const turn = phase * tau + a * .15
      const inkIn = reducedMotion ? 1 : unit(.08 + 2 * t + phase)
      const path = (points: Point[], colour = ink, weight = 1, fill = '') => {
        c.beginPath()
        for (const [x, y] of points) c.lineTo(x, y)
        if (fill) { c.closePath(); c.fillStyle = fill; c.fill() }
        if (weight) { c.strokeStyle = colour; c.lineWidth = weight; c.stroke() }
      }
      const dot = (x: number, y: number, r: number, fill = accent, line = '') => {
        c.beginPath(); c.arc(x, y, r, 0, tau)
        if (fill) { c.fillStyle = fill; c.fill() }
        if (line) { c.lineWidth = 1; c.strokeStyle = line; c.stroke() }
      }
      const box = (x: number, y: number, w: number, h: number, stroke = ink, fill = bg, r = 3) => {
        c.beginPath(); c.roundRect(x, y, w, h, r)
        if (fill) { c.fillStyle = fill; c.fill() }
        c.strokeStyle = stroke; c.lineWidth = 1.2; c.stroke()
      }
      const text = (label: string, x: number, y: number, size = 12, colour = ink) => {
        c.font = '500 ' + size + 'px monospace'
        c.textAlign = 'center'; c.fillStyle = colour; c.fillText(label, x, y)
      }
      const series = (count: number, fn: (i: number) => Point) => Array.from({ length: count }, (_, i) => fn(i))
      c.clearRect(0, 0, w, h)
      c.save()
      c.translate(w / 2, h / 2)
      const scale = min(w / 580, h / 442)
      c.scale(scale, scale)
      c.lineCap = 'round'; c.lineJoin = 'round'
      c.globalAlpha = .38
      for (let x = -240; x <= 240; x += 24) for (let y = -168; y <= 168; y += 24) dot(x, y, .85, faint)
      for (const x of [-254, 254]) for (const y of [-185, 185]) {
        path([[x - 5, y], [x + 5, y]], soft); path([[x, y - 5], [x, y + 5]], soft)
      }
      c.globalAlpha = inkIn
      if (!reducedMotion) c.translate(look.current[0] * 7, look.current[1] * 7)
      switch (kind) {
        case 'terrain':
        case 'editor':
        case 'colony': {
          const angle = (kind === 'editor' ? .68 : .23) + phase * .6 + .05 * sin(clock)
          const point = (x: number, y: number, z: number): Point =>
            [(x * cos(angle) - y * sin(angle)), (x * sin(angle) + y * cos(angle)) * .52 - z + 28]
          if (kind === 'colony') {
            for (let i = 0; i < 81; i++) {
              const x = (i % 9 - 4) * 36, y = (floor(i / 9) - 4) * 36
              const height = (noise(i) > .69 ? 26 + noise(i * 3) * 82 : 5) * unit(phase * 3 + .6 - i / 70)
              const roof = (h: number) => [point(x,y,h), point(x+32,y,h), point(x+32,y+32,h), point(x,y+32,h)]
              const u = roof(height), b = roof(0)
              path([u[1], u[2], b[2], b[1]], ink, .8, soft)
              path([u[2], u[3], b[3], b[2]], ink, .8, faint)
              path(u, ink, 1, height > 18 ? accent : bg)
              if (height > 20) dot(...point(x+16, y+16, height+6), 2.8, ink)
            }
          } else {
            for (let j = 0; j < 22; j++) {
              const r = 221 - j * 9
              const outline = series(121, i => {
                const b = tau * i / 120
                const radius = r * (1 + .096 * sin(5*b) + .09 * cos(3*b+.25*j) + .035 * sin(9*b))
                return point(radius*cos(b), radius*sin(b), j * (3.5 + 1.65 * phase))
              })
              path(outline, j%4 ? soft : accent, j%4 ? .86 : 2, bg)
              if (j === 16) dot(...outline[floor(fract(clock*.15)*120)], 5)
            }
            if (kind === 'editor') {
              for (const end of [point(120,0,80), point(0,120,80), point(0,0,175)]) {
                path([point(0,0,80),end], accent,2); box(end[0]-4,end[1]-4,8,8,accent)
              }
            }
          }
          break
        }
        case 'fluid':
          for (let j = 0; j < 52; j++) {
            const pts = series(138, i => {
              const x = (i - 69) * 3.5, y = (j - 25.5) * 5.5
              const field = Math.exp(-((x*x + y*y) / 14000))
              return [x + field * 25 * sin(a + y*.024), y + Math.sign(y) * field * 61 + 13*sin(.033*x - a + j*.04)]
            })
            path(pts, j % 4 ? signal : ink, j%4 ? .64 : 1.4)
            dot(...pts[floor(fract(clock*.24 + noise(j)) * pts.length)], 2.3, accent)
          }
          break
        case 'life': {
          life ??= generations()
          const i = floor(clock * 6) % life.length
          life[i].forEach((alive, j) => {
            if (!alive) return
            const col = life![(i+79)%80][j] ? ink : accent
            box((j%32-16)*15, (floor(j/32)-11)*15, 12, 12, col, col, 1)
          })
          break
        }
        case 'pitch':
        case 'voice': {
          if (kind === 'pitch') {
            for (let j=0;j<5;j++) path([[-225, 40+j*21],[225,40+j*21]], faint)
            for (let i=0;i<12;i++) {
              const x = i*38-210, y = 114 - floor(6*noise(i+9))*10.5
              path([[x,y],[x,y-38]], ink,1.5)
              dot(x-4,y,6,phase > i/13 ? accent : ink)
            }
          } else {
            for (let i=0;i<6;i++) dot(0,0,75+i*15+sin(a-i*.7)*6,'',i===2?accent:faint)
          }
          for (let j=0;j<100;j++) {
            const x=(j-49.5)*4.5, y=kind==='pitch'?-70:0
            const h=3+abs(sin(x*.056+a)*cos(x*.105-a*.8))*82*Math.exp(-x*x/20000)
            path([[x,y-h],[x,y+h]],j < phase*100 ? accent:ink,2.8)
          }
          break
        }
        case 'neural':
        case 'crawler': {
          const neural = kind === 'neural'
          const nodes = series(neural ? 200 : 42, i => {
            const side = i%2 ? -1 : 1
            const r=neural ? 110*Math.sqrt(noise(i+7)) : 43*floor(1+i/11)
            const b=2.4*i + clock*.13
            return [r*cos(b)+(neural?side*102:0), r*sin(b)*(neural?1.22:.85)]
          })
          nodes.forEach((p,i) => {
            const q=nodes[neural?(i*37)%nodes.length:floor(i/4)]
            c.globalAlpha=neural?.18:.56
            path([p,q],i%3?soft:signal, .83)
            c.globalAlpha=1
            if(i%7===0) {const f=fract(clock*.42+noise(i));dot(p[0]+(q[0]-p[0])*f,p[1]+(q[1]-p[1])*f,2.8)}
            if (neural) dot(...p,1+noise(i)*3.5,i%5?ink:accent)
            else box(p[0]-10,p[1]-6,20,12,ink,i%5?bg:accent)
          })
          break
        }
        case 'processor':
        case 'package': {
          for(let i=0;i<4;i++) {
            for(let j=-5;j<=5;j++) {
              const x=j*14
              path([[x,78],[x,103],[x*1.62,141],[x*1.62,161]],soft,1)
              dot(x*1.62,161,3,(j+i+floor(a))%4===0?accent:bg,ink)
              if((j+i)%3===0) dot(x,78+fract(clock+j*.16)*24,3)
            }
            c.rotate(tau/4)
          }
          box(-85,-85,170,170,ink,ink,9)
          box(-69,-69,138,138,faint,bg,4)
          for(let i=0;i<6;i++) for(let j=0;j<6;j++)
            box(i*19-55,j*19-55,15,15,faint,noise(i*j+floor(a))>.6?accent:bg,1)
          break
        }
        case 'arcade': {
          const y = (x: number) => 99 * sin(x*.009 + a)
          box(-218,-141,436,282,ink,'',12)
          for(let i=-11;i<=11;i++) dot(0,i*11,1.8,faint)
          for(const x of [-195,195]) box(x-5,y(x)-31,10,62,ink,ink)
          for(let i=0;i<15;i++) {
            const x=185*(2*abs(2*fract(clock*.34-i*.004)-1)-1)
            dot(x,y(x),8-i*.5,i?signal:accent)
          }
          break
        }
        case 'arm': {
          const joints: Point[] = [[-130,125]]
          for (const [i,b] of [-1.48+.55*sin(clock),-.7+.58*cos(clock),.65+.6*sin(a)].entries()) {
            const prev=joints[i], next=polar(b, i===0?163:i===1?144:91)
            const j:Point=[prev[0]+next[0],prev[1]+next[1]]
            path([prev,j],ink,29); path([prev,j],bg,24); dot(...prev,20,bg,ink); dot(...prev,9)
            joints.push(j)
          }
          const [x,y]=joints[3]
          path([[x+34,y-16],[x+18,y-23],[x,y],[x+18,y+23],[x+34,y+16]],ink,5)
          box(-198,144,136,12,ink,soft)
          break
        }
        case 'balance': {
          path([[0,-112],[0,122]],ink,6); box(-77,125,154,14,ink,ink)
          const lift=sin(a)*26
          path([[-160,-69-lift],[160,-69+lift]],ink,4); dot(0,-69,10)
          for (const side of [-1,1]) {
            const x=side*152,y=side*lift-69
            path([[x-74,y+132],[x,y],[x+74,y+132]],soft,1.7)
            path(series(41,i=>[x+74*cos(i*Math.PI/40),y+132+34*sin(i*Math.PI/40)]),accent,2,accent)
          }
          break
        }
        case 'wardrobe':
          for(const i of [-1,1,0]) {
            c.save(); c.translate(i*126, i===0?-8:20+10*sin(a+i)); c.rotate(i*.14)
            box(-89,-131,178,262,ink,bg,11)
            path([[-26,-71],[-76,-39],[-55,-4],[-44,-10],[-44,69],[44,69],[44,-10],[55,-4],[76,-39],[26,-71],[12,-52],[-12,-52]],ink,1.5,i?faint:accent)
            path([[-43,57],[43,57]],bg); dot(0,102,5,i?soft:accent); c.restore()
          }
          break
        case 'moon':
        case 'tools': {
          const moon=kind==='moon'
          dot(0,0,132,'',faint); dot(0,0,81,'',signal)
          dot(0,0,56,ink); dot(0,0,43,bg)
          if (moon) dot(18+sin(a)*11,-6,41,ink)
          else text('↔',0,10,37)
          for (let i=0;i<8;i++) {
            const b=turn*.26+i*tau/8
            const [x,y]=polar(b,145)
            if(moon) dot(x,y,i===1?19:3,i===1?accent:soft)
            else {
              path([polar(b,56),polar(b,121)],faint)
              box(x-28,y-19,56,38,soft,i===0?accent:bg)
              text(['PDF','SVG','ZIP','MP4','JPG','QR','PNG','WAV'][i],x,y+4,13,i?ink:bg)
            }
          }
          break
        }
        case 'transfer':
        case 'support':
          for (const x of [-152,152]) {
            box(x-55,-111,110,222,ink,bg,17); box(x-47,-101,94,202,soft,'',12)
            dot(x,-87,3,soft)
            for(let j=0;j<4;j++) box(x+(j%2?-29:-35),-54+j*32,63,23,soft,j%2?bg:accent,8)
          }
          for(let k=-1;k<=1;k++) {
            const p=series(81,i=>[i*2.4-96,k*sin(i*Math.PI/80)*35])
            path(p,faint); dot(...p[floor(fract(clock*.5+k*.3)*80)],5)
          }
          break
        default: {
          const calendar=kind==='calendar', rank=kind==='ranking', phone=kind==='scaffold'
          const half=phone?86:202
          box(-half,-145,half*2,290,ink,bg,12)
          for(let i=0;i<3;i++) dot(-half+20+13*i,-125,3,i===0?accent:faint)
          path([[-half,-106],[half,-106]],soft)
          if(calendar){
            for(let j=0;j<31;j++) {
              const x=(j%7)*53-182,y=floor(j/7)*44-89
              box(x,y,46,37,faint,noise(j)>.65&&j<phase*40?accent:bg)
              text(String(j+1),x+23,y+23)
            }
          } else if (rank || kind==='search') {
            for(let j=0;j<6;j++) {
              const y=j*36-70
              dot(-164,y,8,j===0?accent:soft)
              path([[-136,y],[ -136+(280-j*31)*(.63+phase*.37),y]],j===0?accent:soft,6)
              text('0'+(j+1),166,y+5)
            }
          } else {
            const n=phone?1:3
            for(let i=0;i<n;i++) {
              const x=phone?-62:-181+i*124
              box(x,-86,115,203,soft)
              box(x+9,-77,97,80,accent,i===floor(phase*2.99)||phone?accent:bg)
              if (phone) {
                const y = -65 + phase * 79
                path([[x-6,y],[x+122,y]],ink,1.2)
                for (let k=0;k<3;k++) dot(x+41+16*k,-37,3+cos(clock*4-k),bg)
              }
              for(let j=0;j<5;j++) path([[x+11,24+j*16],[x+11+noise(j+i)*64+23,24+j*16]],soft,2)
            }
          }
        }
      }
      c.restore()
    },
  })
  useEffect(() => {
    const update = () => { if (ref.current) palette.current = readPalette(ref.current) }
    window.addEventListener('site:theme', update)
    return () => window.removeEventListener('site:theme', update)
  }, [ref])
  return <canvas ref={ref} className={s.canvas} aria-hidden="true" data-diagram={kind}
    onPointerMove={e => { look.current = [e.nativeEvent.offsetX / e.currentTarget.clientWidth - .5, e.nativeEvent.offsetY / e.currentTarget.clientHeight - .5] }}
    onPointerLeave={() => { look.current = [0, 0] }} />
}
