'use client'

import 'maplibre-gl/dist/maplibre-gl.css'
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from 'maplibre-gl'
import type { Geometry } from 'geojson'
import { useEffect, useRef, useState } from 'react'
import { circle, type Point } from '@/domain/geo'
import { spreadPins } from './spread-pins'

setWorkerUrl('/map-worker/maplibre-gl-worker.mjs')

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
/** Used when the map tiles cannot be reached. Our own shapes and numbers still draw. */
const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#e3e9eb' } }],
}
const RAMP = ['#7db89e', '#579d80', '#2f8163', '#0b6447', '#00452d'] as const

/** 0 is not a step on the ramp. It means "too few to say" and draws white with a gray outline. */
export type Shade = 0 | 1 | 2 | 3 | 4 | 5
const fillOf = (shade: Shade) => (shade ? RAMP[shade - 1]! : '#ffffff')

export interface MapArea {
  id: string
  label: string
  center: Point
  boundary: unknown
  shade: Shade
  /** Shown on the pin. Leave out to outline the area only. */
  number?: number
}

export interface MapPin extends Point {
  id: string
  label: string
  /** A number in a list. Leave out for one of the owner's own jobs, which gets a house instead. */
  text?: string
  isChosen?: boolean
}

const HOUSE =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 21V11l8-7 8 7v10h-6v-6h-4v6Z" fill="currentColor"/></svg>'
const NO_PINS: MapPin[] = []
const NO_IDS: string[] = []

interface Props {
  label: string
  areas: MapArea[]
  pins?: MapPin[]
  shop?: Point & { radiusMiles?: number }
  /** Zooms to this area. Null shows everything. */
  selectedId?: string | null
  /** Areas drawn as picked, without zooming to them. */
  chosenIds?: string[]
  onSelect?: (id: string) => void
  className?: string
  /** Joins these points with straight lines, to show their order. It is not a road route. */
  path?: Point[]
}

const radiusShape = (shop: Point, miles: number) => ({
  type: 'Feature' as const,
  properties: {},
  geometry: { type: 'Polygon' as const, coordinates: [circle(shop, miles)] },
})

const shapes = (areas: MapArea[], picked: (string | null)[]) => ({
  type: 'FeatureCollection' as const,
  features: areas.map((a) => ({
    type: 'Feature' as const,
    geometry: a.boundary as Geometry,
    properties: {
      id: a.id,
      color: fillOf(a.shade),
      line: a.shade ? fillOf(a.shade) : '#546168',
      selected: picked.includes(a.id),
    },
  })),
})

function boundsOf(areas: MapArea[], pins: MapPin[], shop: Props['shop']): LngLatBounds {
  const bounds = new LngLatBounds()
  const extend = (value: unknown): void => {
    if (!Array.isArray(value)) return
    if (typeof value[0] === 'number') bounds.extend(value as [number, number])
    else value.forEach(extend)
  }
  areas.forEach((a) => extend((a.boundary as { coordinates: unknown }).coordinates))
  pins.forEach((p) => bounds.extend([p.lon, p.lat]))
  if (shop?.radiusMiles) circle(shop, shop.radiusMiles, 24).forEach((p) => bounds.extend(p))
  else if (shop) bounds.extend([shop.lon, shop.lat])
  return bounds
}

export function StreetMap({
  label,
  areas,
  pins = NO_PINS,
  shop,
  selectedId = null,
  chosenIds = NO_IDS,
  onSelect,
  className = '',
  path,
}: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibre | null>(null)
  const [isPlain, setIsPlain] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const start = useRef({ areas, pins, shop, path })
  const select = useRef(onSelect)
  useEffect(() => {
    select.current = onSelect
  }, [onSelect])

  useEffect(() => {
    let created: MapLibre | undefined
    let cancelled = false
    const build = async () => {
      const style = await fetch(STYLE_URL, { signal: AbortSignal.timeout(6_000) })
        .then((r) => (r.ok ? (r.json() as Promise<StyleSpecification>) : null))
        .catch(() => null)
      if (cancelled || !box.current) return
      setIsPlain(!style)
      const first = start.current
      created = new MapLibre({
        container: box.current,
        style: style ?? PLAIN_STYLE,
        bounds: boundsOf(first.areas, first.pins, first.shop),
        fitBoundsOptions: { padding: 24, maxZoom: 16 },
        // One finger scrolls the page on a phone; two fingers move the map.
        cooperativeGestures: true,
        attributionControl: { compact: false },
        dragRotate: false,
        pitchWithRotate: false,
      })
      created.touchZoomRotate.disableRotation()
      created.addControl(new NavigationControl({ showCompass: false }), 'top-right')
      created.on('load', () => {
        if (!created || cancelled) return
        if (first.shop?.radiusMiles) {
          created.addSource('radius', {
            type: 'geojson',
            data: radiusShape(first.shop, first.shop.radiusMiles),
          })
          created.addLayer({
            id: 'radius-fill',
            type: 'fill',
            source: 'radius',
            paint: { 'fill-color': '#00603f', 'fill-opacity': 0.05 },
          })
          created.addLayer({
            id: 'radius-line',
            type: 'line',
            source: 'radius',
            paint: { 'line-color': '#00603f', 'line-width': 2, 'line-dasharray': [3, 2] },
          })
        }
        created.addSource('areas', { type: 'geojson', data: shapes(first.areas, []) })
        created.addLayer({
          id: 'area-fill',
          type: 'fill',
          source: 'areas',
          paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'selected'], 0.35, 0.6] },
        })
        created.addLayer({
          id: 'area-line',
          type: 'line',
          source: 'areas',
          paint: {
            'line-color': ['case', ['get', 'selected'], '#1e2528', ['get', 'line']],
            'line-width': ['case', ['get', 'selected'], 4, 1.5],
          },
        })
        if (first.path) {
          created.addSource('path', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: first.path.map((p) => [p.lon, p.lat]) },
            },
          })
          created.addLayer({
            id: 'path-line',
            type: 'line',
            source: 'path',
            paint: { 'line-color': '#1e2528', 'line-width': 3, 'line-dasharray': [2, 1.5] },
          })
        }
        created.on('click', 'area-fill', (e) => {
          const id = e.features?.[0]?.properties.id as string | undefined
          if (id) select.current?.(id)
        })
        setMap(created)
      })
    }
    // Drawing needs WebGL, which some browsers turn off. The list beside the map has everything.
    build().catch(() => {
      if (!cancelled) setHasFailed(true)
    })
    return () => {
      cancelled = true
      created?.remove()
      setMap(null)
    }
  }, [])

  useEffect(() => {
    map?.getSource<GeoJSONSource>('areas')?.setData(shapes(areas, [selectedId, ...chosenIds]))
  }, [map, areas, selectedId, chosenIds])

  useEffect(() => {
    if (shop?.radiusMiles)
      map?.getSource<GeoJSONSource>('radius')?.setData(radiusShape(shop, shop.radiusMiles))
  }, [map, shop])

  useEffect(() => {
    if (!map) return
    const markers: Marker[] = []
    const numbered: Marker[] = []
    const add = (at: Point, element: HTMLElement, className: string, layer: number) => {
      element.className = `font-sign font-extrabold leading-none tabular-nums ${className}`
      element.style.zIndex = String(layer)
      const marker = new Marker({ element }).setLngLat([at.lon, at.lat]).addTo(map)
      markers.push(marker)
      return marker
    }
    if (shop) {
      const element = document.createElement('div')
      element.textContent = 'Your shop'
      add(shop, element, 'rounded-control bg-asphalt px-2 pt-1.5 pb-1 text-sm text-paper', 1)
    }
    for (const a of areas) {
      if (a.number === undefined) continue
      const element = document.createElement('button')
      const isSelected = a.id === selectedId || chosenIds.includes(a.id)
      element.type = 'button'
      element.textContent = String(a.number)
      element.setAttribute('aria-label', `Number ${a.number}, ${a.label}`)
      element.setAttribute('aria-pressed', String(isSelected))
      element.addEventListener('click', (e) => {
        e.stopPropagation()
        select.current?.(a.id)
      })
      if (!isSelected) element.style.backgroundColor = fillOf(a.shade)
      numbered.push(
        add(
          a.center,
          element,
          `grid cursor-pointer place-items-center rounded-control border-2 pt-0.5 ${a.shade || isSelected ? 'border-paper' : 'border-slate'} ${isSelected ? 'size-10 bg-asphalt text-xl text-paper' : `size-8 text-base ${a.shade < 3 ? 'text-asphalt' : 'text-paper'}`}`,
          isSelected ? 100 : 50 - a.number,
        ),
      )
    }
    for (const p of pins) {
      const element = document.createElement('div')
      element.title = p.label
      element.setAttribute('role', 'img')
      element.setAttribute('aria-label', p.label)
      if (p.text) element.textContent = p.text
      else element.innerHTML = HOUSE
      const look = p.text
        ? 'border-paper bg-sign pt-0.5 text-base text-paper'
        : p.isChosen
          ? 'border-paper bg-asphalt text-paper'
          : 'border-asphalt bg-paper text-asphalt'
      numbered.push(
        add(
          p,
          element,
          `grid size-8 place-items-center rounded-control border-2 ${look}`,
          p.isChosen ? 110 : 60,
        ),
      )
    }
    const spread = () =>
      spreadPins(
        numbered.map((m) => map.project(m.getLngLat())),
        38,
      ).forEach((shift, i) => numbered[i]!.setOffset([shift.x, shift.y]))
    spread()
    map.on('zoom', spread)
    return () => {
      map.off('zoom', spread)
      markers.forEach((m) => m.remove())
    }
  }, [map, areas, pins, shop, selectedId, chosenIds])

  useEffect(() => {
    if (!map) return
    const selected = areas.find((a) => a.id === selectedId)
    map.fitBounds(selected ? boundsOf([selected], [], undefined) : boundsOf(areas, pins, shop), {
      padding: selected ? 90 : 24,
      maxZoom: 16,
      duration: 700,
    })
    // Only a new selection moves the map. New data must not take it away from someone who is looking around.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedId])

  return (
    <div className={`relative isolate bg-curb ${className}`}>
      <div ref={box} role="region" aria-label={label} className="size-full" />
      {!map && (
        <p className="absolute inset-0 grid place-items-center px-6 text-center text-slate">
          {hasFailed
            ? 'This browser cannot draw the map. The list has the same information.'
            : 'Loading the map'}
        </p>
      )}
      {map && isPlain && (
        <p className="absolute top-2 left-2 rounded-control bg-paper px-2 py-1 text-sm">
          Street map unavailable. Neighborhoods are still in place.
        </p>
      )}
    </div>
  )
}
