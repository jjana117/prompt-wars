import type { CSSProperties } from 'react'

export interface ArenaTheme {
  readonly wall: 'scrap' | 'stone' | 'machine' | 'stall' | 'wagon'
  readonly floor: number
  readonly floorAlternate: number
  readonly floorMark: number
  readonly edge: number
  readonly gapGlow: number
  readonly wallTop: number
  readonly wallFront: number
  readonly wallSide: number
  readonly wallAccent: number
  readonly backdrop: string
  readonly haze: string
}

const themes: Record<string, ArenaTheme> = {
  Scrapyard: {
    wall: 'scrap', floor: 0x806862, floorAlternate: 0xa38370, floorMark: 0xffc281,
    edge: 0xeac19c, gapGlow: 0xff7a42, wallTop: 0x82605a, wallFront: 0x51383e,
    wallSide: 0x352e38, wallAccent: 0xff9b49, backdrop: '#20171d', haze: '#71412f',
  },
  Ruins: {
    wall: 'stone', floor: 0xa69d83, floorAlternate: 0xc4b894, floorMark: 0xdbd5ad,
    edge: 0xe4dbbd, gapGlow: 0x6ed0ad, wallTop: 0xc8b991, wallFront: 0x807e6d,
    wallSide: 0x526665, wallAccent: 0x83d5ac, backdrop: '#172923', haze: '#487260',
  },
  Workshop: {
    wall: 'machine', floor: 0x687a9a, floorAlternate: 0x8796b3, floorMark: 0xb8d7ee,
    edge: 0xc6d7ef, gapGlow: 0x8e82ff, wallTop: 0x768bad, wallFront: 0x3c5377,
    wallSide: 0x273755, wallAccent: 0xd7a9ff, backdrop: '#151d37', haze: '#394f8d',
  },
  'Big Workshop': {
    wall: 'machine', floor: 0x7a7997, floorAlternate: 0xa19bb3, floorMark: 0xffd2e5,
    edge: 0xd8cde5, gapGlow: 0xff78b7, wallTop: 0x9d82a5, wallFront: 0x635078,
    wallSide: 0x3c3658, wallAccent: 0xff9fb3, backdrop: '#241832', haze: '#70436b',
  },
  Market: {
    wall: 'stall', floor: 0xb39378, floorAlternate: 0xd3af88, floorMark: 0xffe1ab,
    edge: 0xf1d2a9, gapGlow: 0x4bd6cf, wallTop: 0xd35c77, wallFront: 0x7c4265,
    wallSide: 0x423758, wallAccent: 0xffd170, backdrop: '#282039', haze: '#69516d',
  },
  'Big Market': {
    wall: 'stall', floor: 0x8b91a0, floorAlternate: 0xb0abc0, floorMark: 0xe9daf2,
    edge: 0xddd5ec, gapGlow: 0x65e8e1, wallTop: 0x7564b9, wallFront: 0x544b85,
    wallSide: 0x34344e, wallAccent: 0xffbe87, backdrop: '#20213d', haze: '#555485',
  },
  'Train Yard': {
    wall: 'wagon', floor: 0x667e83, floorAlternate: 0x8ea5a0, floorMark: 0xc5d8c9,
    edge: 0xc0d3ce, gapGlow: 0xffae64, wallTop: 0x888b67, wallFront: 0x4b625e,
    wallSide: 0x304947, wallAccent: 0xf5ae64, backdrop: '#15262a', haze: '#3d6965',
  },
  'Big Train Yard': {
    wall: 'wagon', floor: 0x687789, floorAlternate: 0x899bb0, floorMark: 0xe4d8b0,
    edge: 0xc5d0df, gapGlow: 0xff886d, wallTop: 0xa2675f, wallFront: 0x684956,
    wallSide: 0x3e364a, wallAccent: 0xffc478, backdrop: '#202333', haze: '#654653',
  },
}

export function arenaTheme(name: string): ArenaTheme {
  return themes[name] ?? themes.Workshop
}

export function arenaSurfaceStyle(name: string): CSSProperties {
  const { backdrop, haze, wallAccent } = arenaTheme(name)
  return {
    '--arena-backdrop': backdrop,
    '--arena-haze': haze,
    '--arena-accent': `#${wallAccent.toString(16).padStart(6, '0')}`,
  } as CSSProperties
}
