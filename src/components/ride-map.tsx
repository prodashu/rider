'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { AttributionControl, Layer, Map, Marker, Source, type MapRef } from 'react-map-gl/maplibre';
import type { LngLat } from '@/lib/geo';
import { LAND, TRAFFIC, useMapStyle, type MapKind } from '@/lib/map-style';
import type { Mate, Trip, View } from '@/lib/ride';
import type { Meet } from '@/lib/rooms';
import { Avatar } from './ui';

export type Pad = { top: number; bottom: number; left: number; right: number };

// Turbopack bundles maplibre into a chunk, so its default worker URL (next to the module) 404s.
// predev/prebuild copy the worker into public/; point maplibre there before any map is created.
const mapLib =
  typeof window === 'undefined'
    ? undefined
    : import('maplibre-gl').then((m) => {
        m.setWorkerUrl(`/maplibre-gl-worker.mjs?v=${m.getVersion()}`);
        return m;
      });

/** Full-bleed map with the Google-like style. Renders the land colour until the style arrives. */
export function BaseMap({
  mapRef, center, zoom = 12, night = false, kind = 'map', rainUrl = null, traffic = false, onUserMove, attribTop = 0, children,
}: {
  mapRef?: RefObject<MapRef | null>;
  center: LngLat;
  zoom?: number;
  night?: boolean;
  kind?: MapKind;
  /** RainViewer tile URL of the latest radar frame, or null for no rain layer */
  rainUrl?: string | null;
  traffic?: boolean;
  onUserMove?: () => void;
  /** px to push the (top-right) map credits below floating UI. */
  attribTop?: number;
  children?: ReactNode;
}) {
  const style = useMapStyle(night, kind);
  const user = (e: { originalEvent?: unknown }) => e.originalEvent && onUserMove?.();
  // rain draws over roads and buildings but under every name
  const firstLabel = useMemo(() => style?.layers.find((l) => l.type === 'symbol' && /label/.test(l.id))?.id, [style]);
  if (!style) return <div className="absolute inset-0" style={{ background: night ? LAND.night : LAND.day }} />;
  return (
    <Map
      ref={mapRef}
      mapLib={mapLib}
      initialViewState={{ longitude: center[0], latitude: center[1], zoom }}
      mapStyle={style}
      attributionControl={false}
      // compact credits start expanded; fold them to the (i) so they never cover the UI
      onLoad={(e) => e.target.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show')}
      dragRotate={false}
      touchPitch={false}
      onDragStart={user}
      onZoomStart={user}
      onRotateStart={user}
      style={{ position: 'absolute', inset: 0 }}
    >
      <AttributionControl compact position="top-right" style={{ marginTop: attribTop + 10 }} />
      {rainUrl && (
        <Source
          key={rainUrl}
          id="rain"
          type="raster"
          tiles={[rainUrl]}
          tileSize={256}
          maxzoom={7}
          attribution='<a href="https://www.rainviewer.com/" target="_blank">Weather data by RainViewer</a>'
        >
          <Layer id="rain" type="raster" beforeId={firstLabel} paint={{ 'raster-opacity': 0.7 }} />
        </Source>
      )}
      {traffic && TRAFFIC && (
        <Source id="traffic" type="raster" tiles={[TRAFFIC.url]} tileSize={256} attribution={TRAFFIC.attribution}>
          <Layer id="traffic" type="raster" beforeId={firstLabel} />
        </Source>
      )}
      {children}
    </Map>
  );
}

export function RouteLine({ coords, id = 'route' }: { coords: LngLat[]; id?: string }) {
  const data = useMemo(() => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } }), [coords]);
  return (
    <Source id={id} type="geojson" data={data}>
      <Layer
        id={`${id}-casing`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{ 'line-color': '#1557b0', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 16, 15] }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        paint={{ 'line-color': '#1a73e8', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 10] }}
      />
    </Source>
  );
}

/** Classic red map pin. */
export function DestPin({ at }: { at: LngLat }) {
  return (
    <Marker longitude={at[0]} latitude={at[1]} anchor="bottom">
      <svg width="27" height="43" viewBox="0 0 27 43" aria-label="Destination" className="drop-shadow-[0_2px_2px_rgb(0_0_0/0.3)]">
        <path d="M13.5 1C6.6 1 1 6.6 1 13.5 1 23 13.5 42 13.5 42S26 23 26 13.5C26 6.6 20.4 1 13.5 1z" fill="#ea4335" stroke="#b31412" strokeWidth="1.2" />
        <circle cx="13.5" cy="13.5" r="4.6" fill="#b31412" />
      </svg>
    </Marker>
  );
}

/** You, when not navigating: the blue dot. */
export function MeDot({ at }: { at: LngLat }) {
  return (
    <Marker longitude={at[0]} latitude={at[1]}>
      <div className="dot" aria-label="You" />
    </Marker>
  );
}

export function RiderPin({ m, lead }: { m: Mate; lead: boolean }) {
  return (
    <Marker longitude={m.lon} latitude={m.lat} anchor="top" offset={[0, -18]}>
      <div className={`pin${m.flags.lost ? ' lost' : ''}`} style={{ '--c': m.color } as React.CSSProperties}>
        <Avatar name={m.name} color={m.color} size={36} className="face" />
        <span className="tag">
          {m.name}
          {lead && <em className="ml-1 not-italic text-blue">· lead</em>}
        </span>
      </div>
    </Marker>
  );
}

/** The crew's regroup spot: a yellow flag pin with its name. */
export function MeetPin({ m }: { m: Pick<Meet, 'lat' | 'lon' | 'label'> }) {
  return (
    <Marker longitude={m.lon} latitude={m.lat} anchor="bottom">
      <div className="flex flex-col items-center" aria-label={`Meet point: ${m.label}`}>
        <span className="mb-1 max-w-[160px] truncate rounded-full bg-[#fbbc04] px-2.5 py-0.5 text-[12px] font-medium text-[#202124] shadow-e1">{m.label}</span>
        <svg width="28" height="36" viewBox="0 0 28 36" aria-hidden className="drop-shadow-[0_2px_2px_rgb(0_0_0/0.3)]">
          <path d="M14 35 C 11 26, 1 22, 1 13 A 13 13 0 1 1 27 13 C 27 22, 17 26, 14 35Z" fill="#fbbc04" stroke="#e37400" strokeWidth="1.5" />
          <path d="M10 20 V7 M10 7.5 H19 L16.5 10.5 L19 13.5 H10" fill="#202124" stroke="#202124" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      </div>
    </Marker>
  );
}

export function RideMap({
  view, trip, night, kind, rainUrl, traffic, northUp = false, follow, onUserMove, overview, pad, attribTop, mapRef, children,
}: {
  attribTop?: number;
  kind?: MapKind;
  rainUrl?: string | null;
  traffic?: boolean;
  /** keep north at the top while following instead of turning the map with the bike */
  northUp?: boolean;
  children?: ReactNode;
  /** optional handle for the parent (meet-point picking reads the map centre) */
  mapRef?: RefObject<MapRef | null>;
  view: View;
  trip: Trip;
  night: boolean;
  follow: boolean;
  onUserMove: () => void;
  overview: number;
  pad: Pad;
}) {
  const own = useRef<MapRef>(null);
  const ref = mapRef ?? own;
  const fix = view.me;

  // Heading-up follow camera; zooms out as speed rises so the next turn stays on screen.
  useEffect(() => {
    const m = ref.current;
    if (!m || !fix || !follow) return;
    const v = fix.speed ?? 0;
    m.easeTo({
      center: fix.p,
      bearing: northUp ? 0 : (fix.heading ?? m.getBearing()),
      pitch: northUp ? 0 : 45,
      zoom: v > 20 ? 15 : v > 10 ? 15.8 : 16.4,
      padding: pad,
      duration: 900,
    });
  }, [fix, follow, pad, ref, northUp]);

  // Overview: everyone + destination in frame.
  useEffect(() => {
    const m = ref.current;
    if (!m || !overview) return;
    const pts = [trip.dest, ...(fix ? [fix.p] : []), ...view.crew.map((c) => [c.lon, c.lat] as LngLat), ...(view.meet ? [[view.meet.lon, view.meet.lat] as LngLat] : [])];
    const lon = pts.map((p) => p[0]), lat = pts.map((p) => p[1]);
    m.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], {
      padding: { top: pad.top, bottom: pad.bottom, left: pad.left + 40, right: pad.right + 40 },
      bearing: 0,
      pitch: 0,
      maxZoom: 15,
      duration: 900,
    });
    // only when the button is pressed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview]);

  return (
    <BaseMap mapRef={ref} center={trip.dest} night={night} kind={kind} rainUrl={rainUrl} traffic={traffic} onUserMove={onUserMove} attribTop={attribTop}>
      {view.route && <RouteLine coords={view.route.coords} />}
      <DestPin at={trip.dest} />
      {view.meet && <MeetPin m={view.meet} />}
      {view.crew.map((c) => (
        <RiderPin key={c.id} m={c} lead={c.id === trip.lead} />
      ))}
      {fix && (
        <Marker longitude={fix.p[0]} latitude={fix.p[1]} rotation={fix.heading ?? 0} rotationAlignment="map" pitchAlignment="map">
          <svg width="40" height="40" viewBox="0 0 40 40" aria-label="You" className="drop-shadow-[0_2px_3px_rgb(0_0_0/0.35)]">
            <path d="M20 4 L33 34 L20 27 L7 34 Z" fill="#1a73e8" stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
          </svg>
        </Marker>
      )}
      {children}
    </BaseMap>
  );
}
