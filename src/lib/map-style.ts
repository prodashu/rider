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

type Layer = { id: string; type: string; paint?: Record<string, unknown>; layout?: Record<string, unknown> };

export function googleish(src: StyleSpecification, night: boolean): StyleSpecification {
  const P = night ? NIGHT : DAY;
  const layers = (src.layers as unknown as Layer[]).flatMap((l): Layer[] => {
    const id = l.id;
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
      set('text-color', /water/.test(id) ? P.waterText : P.text);
      set('text-halo-color', P.halo);
    }
    // Google sets place and POI names upright; only water gets italics
    const font = l.layout?.['text-font'];
    if (Array.isArray(font) && font.includes('Noto Sans Italic') && !/water/.test(l.id)) return [{ ...l, paint, layout: { ...l.layout, 'text-font': ['Noto Sans Regular'] } }];
    return [{ ...l, paint }];
  });
  return { ...src, layers } as unknown as StyleSpecification;
}

let raw: Promise<StyleSpecification> | null = null;

/** The recoloured style, or null while it loads. One fetch per page. */
export function useMapStyle(night: boolean) {
  const [style, setStyle] = useState<{ night: boolean; s: StyleSpecification } | null>(null);
  useEffect(() => {
    let live = true;
    raw ??= fetch(SRC).then((r) => {
      if (!r.ok) throw new Error(`map style HTTP ${r.status}`);
      return r.json();
    });
    raw.then(
      (s) => live && setStyle({ night, s: googleish(s, night) }),
      () => {
        raw = null; // let the next mount retry
      },
    );
    return () => {
      live = false;
    };
  }, [night]);
  return style?.night === night ? style.s : null;
}

export const LAND = { day: DAY.land, night: NIGHT.land };
