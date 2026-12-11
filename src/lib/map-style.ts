// OpenFreeMap "liberty" (OpenMapTiles schema, no key) recoloured to a Google-Maps-like palette.
// Day colours were sampled from a Google Maps screenshot (colour histogram, Dec 2026).
import { useEffect, useState } from 'react';
import type { StyleSpecification } from 'maplibre-gl';

const SRC = 'https://tiles.openfreemap.org/styles/liberty';

const DAY = {
  land: '#f4f2f3', building: '#ebebed', green: '#c1f0d4', water: '#91d8ed', waterText: '#4a7f9a',
  road: '#ffffff', roadCase: '#dcdde1', hw: '#8da4b7', hwCase: '#7b93a7', rail: '#c5c8ce', text: '#5f5f5f', halo: '#ffffff',
};
// Night is a design choice (no source to sample): low-glare navy, roads lighter than land.
const NIGHT = {
  land: '#1f2430', building: '#262c3a', green: '#1f3330', water: '#0f1a2b', waterText: '#5d7fa3',
  road: '#3a4252', roadCase: '#2a303d', hw: '#5d6f85', hwCase: '#46556a', rail: '#3a4050', text: '#a5adba', halo: '#1f2430',
};

type Layer = { id: string; type: string; source?: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> };

export type MapKind = 'map' | 'satellite' | 'terrain';
export const MAP_KINDS: MapKind[] = ['map', 'satellite', 'terrain'];

// Imagery. EOX s2cloudless (CC BY-NC-SA 4.0, keyless, non-commercial with credit) is always the base: 10 m pixels,
// soft past z14. With NEXT_PUBLIC_TOMTOM_KEY (free plan, no card; over the monthly cap TomTom answers 429, never bills)
// sharp TomTom satellite to z19 sits on top, so EOX still shows if TomTom refuses a tile. The same key adds traffic.
// AWS Terrain Tiles: open data (Mapzen terrarium encoding).
const TOMTOM_KEY = process.env.NEXT_PUBLIC_TOMTOM_KEY;
const TT = '<a href="https://www.tomtom.com/" target="_blank">&copy; TomTom</a>';
/** TomTom traffic flow (colour by speed vs free flow), or null with no key. */
export const TRAFFIC = TOMTOM_KEY
  ? { url: `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${TOMTOM_KEY}`, attribution: TT }
  : null;
const SOURCES = {
  sat: {
    type: 'raster',
    tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'],
    tileSize: 256,
    maxzoom: 14,
    attribution: '<a href="https://s2maps.eu" target="_blank">Sentinel-2 cloudless 2024</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)',
  },
  ...(TOMTOM_KEY && {
    satHd: { type: 'raster', tiles: [`https://api.tomtom.com/map/1/tile/sat/main/{z}/{x}/{y}.jpg?key=${TOMTOM_KEY}`], tileSize: 256, maxzoom: 19, attribution: TT },
  }),
  dem: {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    encoding: 'terrarium',
    tileSize: 256,
    maxzoom: 15,
    attribution: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">Terrain Tiles</a>',
  },
};

export function googleish(src: StyleSpecification, night: boolean, kind: MapKind = 'map'): StyleSpecification {
  const P = night ? NIGHT : DAY;
  const sat = kind === 'satellite';
  const layers = (src.layers as unknown as Layer[]).flatMap((l): Layer[] => {
    const id = l.id;
    // Satellite: the photo replaces every filled area; roads and names stay on top (Google's hybrid view).
    if (sat && l.type === 'fill') return [];
    // Fewer POIs and no 3D: a rider glances, they don't browse.
    if (['natural_earth', 'park_outline', 'landuse_residential', 'building-3d', 'poi_r20', 'poi_r7', 'road_area_pattern'].includes(id)) return [];
    const paint: Record<string, unknown> = { ...l.paint };
    const set = (k: string, v: unknown) => (paint[k] = v);
    if (id === 'background') set('background-color', P.land);
    else if (l.type === 'fill' && /^(park|landcover_(wood|grass|wetland)|landuse_(pitch|track|cemetery))$/.test(id)) {
      set('fill-color', P.green);
      set('fill-opacity', 1);
    } else if (l.type === 'fill' && /^landuse_(hospital|school)$|^landcover_(ice|sand)$|^aeroway_fill$/.test(id)) set('fill-color', P.building);
    else if (id === 'water') set('fill-color', P.water);
    else if (/^waterway_(tunnel|river|other)$/.test(id)) set('line-color', P.water);
    else if (id === 'building') {
      set('fill-color', P.building);
      delete paint['fill-outline-color'];
    } else if (l.type === 'line' && /^(road|tunnel|bridge)_/.test(id)) {
      if (/rail/.test(id)) set('line-color', P.rail);
      else {
        const major = /motorway|trunk_primary/.test(id);
        const casing = /casing/.test(id);
        set('line-color', major ? (casing ? P.hwCase : P.hw) : casing ? P.roadCase : P.road);
      }
    } else if (l.type === 'symbol' && paint['text-color'] !== undefined) {
      set('text-color', sat ? '#ffffff' : /water/.test(id) ? P.waterText : P.text);
      set('text-halo-color', sat ? 'rgba(0,0,0,0.7)' : P.halo);
    }
    if (sat && l.type === 'line' && /^(road|tunnel|bridge)_/.test(id)) set('line-opacity', 0.6);
    // Google sets place and POI names upright; only water gets italics
    const font = l.layout?.['text-font'];
    if (Array.isArray(font) && font.includes('Noto Sans Italic') && !/water/.test(l.id)) return [{ ...l, paint, layout: { ...l.layout, 'text-font': ['Noto Sans Regular'] } }];
    return [{ ...l, paint }];
  });
  const at = (re: RegExp) => layers.findIndex((l) => re.test(l.id));
  if (sat)
    layers.splice(at(/^(road|tunnel|bridge)_/), 0, { id: 'sat', type: 'raster', source: 'sat' }, ...(SOURCES.satHd ? [{ id: 'sat-hd', type: 'raster', source: 'satHd' } as const] : []));
  // hillshade over land and parks, under water and roads, like Google's terrain view
  if (kind === 'terrain')
    layers.splice(at(/^water/), 0, {
      id: 'hillshade',
      type: 'hillshade',
      source: 'dem',
      paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': night ? '#000000' : '#5a6b5d', 'hillshade-highlight-color': night ? '#3a4252' : '#ffffff' },
    });
  const extra = sat ? { sat: SOURCES.sat, ...(SOURCES.satHd && { satHd: SOURCES.satHd }) } : kind === 'terrain' ? { dem: SOURCES.dem } : {};
  return { ...src, sources: { ...src.sources, ...extra }, layers } as unknown as StyleSpecification;
}

let raw: Promise<StyleSpecification> | null = null;

/** The recoloured style, or null while it loads. One fetch per page. */
export function useMapStyle(night: boolean, kind: MapKind = 'map') {
  const [style, setStyle] = useState<{ key: string; s: StyleSpecification } | null>(null);
  const key = `${night}-${kind}`;
  useEffect(() => {
    let live = true;
    raw ??= fetch(SRC).then((r) => {
      if (!r.ok) throw new Error(`map style HTTP ${r.status}`);
      return r.json();
    });
    raw.then(
      (s) => live && setStyle({ key, s: googleish(s, night, kind) }),
      () => {
        raw = null; // let the next mount retry
      },
    );
    return () => {
      live = false;
    };
  }, [night, kind, key]);
  return style?.s ?? null; // keep the last style while a new one builds, so the map never unmounts on a switch
}

export const LAND = { day: DAY.land, night: NIGHT.land };
