// Stat icons: line drawings on the command buttons' 18 × 16 grid, always beside the stat's name.

const ICONS = {
  // upgrades (keys of UPGRADES)
  armor: 'M9 1l7 3v4c0 4-4 6-7 7c-3-1-7-3-7-7V4zM9 1v14M2 8h14',
  weapons: 'M1 5h11v4H8l-2 6H3l2-6H1zM12 6h5v2h-5',
  targeting: 'M9 3a5 5 0 1 1 0 10a5 5 0 0 1 0-10zM9 0v5M9 11v5M1 8h5M12 8h5',
  actuators: 'M2 14l3-3M3 9l4 4M5 11l5-5M8 4l4 4M10 6l5-5',
  cooling: 'M9 1v14M3 4l12 8M15 4L3 12M7 2l2 2l2-2M7 14l2-2l2 2',
  // figures
  power: 'M11 1L4 9h4l-1 6l7-8h-4z',
  health: 'M7 2h4v4h4v4h-4v4H7v-4H3V6h4z',
  damage: 'M9 1l2 4l5-2l-3 5l4 3l-6 0l-1 4l-3-4l-5 1l3-4l-3-4l5 1z',
  range: 'M1 8h16M4 5L1 8l3 3M14 5l3 3l-3 3',
  speed: 'M3 3l5 5l-5 5M10 3l5 5l-5 5',
  reload: 'M15 8a6 6 0 1 1-2-4M14 1v4h-4',
  // battle counters
  time: 'M9 1a7 7 0 1 1 0 14a7 7 0 0 1 0-14zM9 4v4l3 2',
  kills: 'M3 7a6 6 0 0 1 12 0v4h-3v4H6v-4H3zM6 8h2M10 8h2',
  bounty: 'M5 1h8l4 7l-4 7H5L1 8zM9 5a3 3 0 1 1 0 6a3 3 0 0 1 0-6z',
  lance: 'M6 1h6v4H6zM3 5h12v5H3zM6 10l-2 5M12 10l2 5',
  // module roles (BODIES.mounts.accepts)
  reactor: 'M9 1a7 7 0 1 1 0 14a7 7 0 0 1 0-14zM9 5v6M6 8h6',
  sensor: 'M2 8h3l2-4l2 8l2-6l2 4h3',
  sink: 'M4 3h10v10H4zM7 3V1M11 3V1M7 13v2M11 13v2',
  actuator: 'M5 2h8v4H5zM7 6v4h4V6M6 10h6v4H6z',
  weapon: 'M1 6h10v3H7l-1 5H4l1-5H1zM11 7h6v1h-6',
  launcher: 'M3 12l4-9h4l4 9H3zM7 12v3M11 12v3',
  designator: 'M9 2v3M9 11v3M2 8h3M13 8h3M9 6a2 2 0 1 1 0 4a2 2 0 0 1 0-4z',
  cm: 'M3 13c2-6 4-8 6-8c2 0 4 2 6 8M6 9l1 2M12 9l-1 2',
  droneBay: 'M4 7h10v5H4zM2 6h3M13 6h3M7 4h4v3H7z',
  pd: 'M9 2l6 3v4c0 3-3 5-6 6c-3-1-6-3-6-6V5zM6 8h6',
  jet: 'M3 12l6-9l6 9M9 3v10M5 13h8',
  drive: 'M2 8h8l3-4h3v8h-3l-3-4H2zM4 6v4',
  array: 'M9 2v3M9 11v3M3 8h3M12 8h3M9 6a2 2 0 1 1 0 4a2 2 0 0 1 0-4zM4 4l2 2M14 4l-2 2',
  hold: 'M3 5h12v8H3zM3 8h12M7 5v8',
  bay: 'M2 11h14v3H2zM4 11V6h10v5M7 6V4h4v2',
  plate: 'M9 1l7 3v5c0 4-3 6-7 7c-4-1-7-3-7-7V4z',
  // run tabs (RUN_TABS)
  contracts: 'M4 1h7l3 3v11H4zM11 1v3h3M6.5 7.5h5M6.5 10.5h5',
  vessel: 'M3 12V6l2-2h5l7 5v3zM10 4v4h5.5M3 6L1 3v9h2M6 12v2.5M13 12v2.5',
  warp: 'M3.5 10a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5zM14 1a3 3 0 1 1 0 6a3 3 0 0 1 0-6zM6 11l4.5-4.5M8 6.5h2.5V9',
  envoy: 'M1 2h10v7H6l-3 3V9H1zM13 6h4v7h-2v2l-2-2H9v-2',
};

tunables('icons', 'Stat icons', {
  show: ['Show icons', true],
  size: ['Mech lab size', 18, 12, 28, 1],
  small: ['Counter and stat size', 11, 8, 20, 1],
});

const icon = name => (tune('icons.show') ? `<svg class="ico" data-stat="${name}" viewBox="0 0 18 16" aria-hidden="true"><path d="${ICONS[name]}"/></svg>` : '');

const applyIconSize = () => {
  for (const [name, key] of [['--ico', 'icons.size'], ['--ico-small', 'icons.small']]) document.documentElement?.style.setProperty(name, `${tune(key)}px`);
};
on('tune', applyIconSize);
applyIconSize();
