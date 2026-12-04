// Farlight — Chart the Ember Reach. Tuning, names and content tables.
// All content here is original: names, systems, planets and events were
// invented for this game and appear nowhere else.
export const GAME = {
  title: 'FARLIGHT',
  subtitle: 'Chart the Ember Reach',
  shipName: 'SSV Farlight',
  width: 1280,
  height: 720,
  expeditionDays: 60,
  beaconFragmentsNeeded: 3,
  systemsTotal: 13, // 12 charted + 1 hidden (the Ember Heart)
};

export const TUNE = {
  // Flight
  thrust: 260, // px/s^2
  maxSpeed: 320,
  damping: 0.55, // velocity retained per second when idle
  shipRadius: 14,
  gravity: 9000, // planet pull constant (accel = gravity * mass / d^2, capped)
  gravityCap: 140,
  planetHitDamage: 18,
  asteroidHitDamage: 10,
  asteroidCount: 26,
  // Warp / time
  warpFuelPerUnit: 4, // fuel per 100 px of chart distance
  warpMinFuel: 8,
  warpDays: 1,
  surveyDays: 0.5,
  surfaceDays: 1,
  // Resources
  fuelMax: 100,
  hullMax: 100,
  fuelStart: 78,
  hullStart: 100,
  creditsStart: 120,
  cargoStart: 12, // sample slots
  // Economy
  fuelPrice: 1, // credits per 2 fuel
  repairPrice: 1, // credits per 2 hull
  upgradeEngineCost: 150,
  upgradeScannerCost: 120,
  upgradeCargoCost: 100,
  upgradeShieldCost: 180,
  upgradeEngineSpeed: 90, // +max speed per level
  upgradeShieldBlock: 6, // damage blocked per level
  // Survey
  scanRangeBase: 150,
  scanRangeBonus: 90, // with deep scanner
  surveyYieldBase: 2, // samples per site
  // Surface rover
  roverPowerMax: 100,
  roverSpeed: 170,
  roverPowerDrain: 2.2, // per second while moving
  roverPowerIdle: 0.6,
  samplesPerSite: 3,
  stormDamage: 9,
  // Scoring
  scorePerSystem: 100,
  scorePerDiscovery: 50,
  scorePerData: 2,
  scorePerFragment: 500,
};

// Star colours by spectral class.
export const STAR_TYPES = [
  { cls: 'M', color: '#ff9a5c', glow: '#ff6a2a', name: 'ember dwarf' },
  { cls: 'K', color: '#ffc46b', glow: '#ff9a2a', name: 'orange dwarf' },
  { cls: 'G', color: '#ffe9a8', glow: '#ffd94d', name: 'yellow star' },
  { cls: 'A', color: '#d9ecff', glow: '#9cc8ff', name: 'white star' },
  { cls: 'B', color: '#b9d4ff', glow: '#6ea8ff', name: 'blue giant' },
];

export const PLANET_KINDS = {
  rocky: { color: '#b08968', dark: '#7a5c40', label: 'Rocky world', res: 'alloys' },
  desert: { color: '#e0a458', dark: '#a8763a', label: 'Desert world', res: 'alloys' },
  ocean: { color: '#4d8fd1', dark: '#2c5f8f', label: 'Ocean world', res: 'data' },
  ice: { color: '#cfe8f5', dark: '#8fb8cc', label: 'Ice world', res: 'helium3' },
  gas: { color: '#d8b48a', dark: '#9c7a52', label: 'Gas giant', res: 'helium3' },
  volcanic: { color: '#e05c3a', dark: '#8f2f1c', label: 'Volcanic world', res: 'crystals' },
  jungle: { color: '#5da864', dark: '#386b3e', label: 'Jungle world', res: 'data' },
  barren: { color: '#9a9a9a', dark: '#5f5f5f', label: 'Barren rock', res: 'alloys' },
  crystal: { color: '#b48ce0', dark: '#7a54a8', label: 'Crystal world', res: 'crystals' },
};

export const SITE_KINDS = {
  mine: { label: 'Mineral deposit', verb: 'Mine', res: 'alloys' },
  vent: { label: 'Helium vent', verb: 'Harvest', res: 'helium3' },
  ruins: { label: 'Ancient ruins', verb: 'Excavate', res: 'data' },
  cache: { label: 'Supply cache', verb: 'Open', res: 'credits' },
  derelict: { label: 'Derelict ship', verb: 'Board', res: 'data' },
  anomaly: { label: 'Anomaly signal', verb: 'Investigate', res: 'fragment' },
};

// Hand-written system names for the Ember Reach (original).
export const SYSTEM_NAMES = [
  'Hearthgate', 'Voss', 'Kestrel Deep', 'Marlowe', 'Tessell',
  'Ilyria', 'Caldera', 'Nerys', 'Ostran', 'Pell', 'Sable', 'Umbra',
];
export const HIDDEN_SYSTEM_NAME = 'The Ember Heart';

export const PLANET_NAME_BITS = [
  'Ash', 'Briar', 'Cinder', 'Dune', 'Ember', 'Frost', 'Gale', 'Hollow',
  'Iris', 'Juno', 'Kelp', 'Lumen', 'Mire', 'Nadir', 'Onyx', 'Pico',
  'Quill', 'Rook', 'Sable', 'Tide', 'Umber', 'Vela', 'Wren', 'Xanthe',
  'Yara', 'Zephyr',
];

// Random encounter texts (original writing).
export const EVENTS = [
  {
    id: 'flare',
    title: 'Solar flare',
    text: 'The local star throws off a flare. Radiation sleets across the hull.',
    choices: [
      { label: 'Ride it out', effect: 'flare_ride' },
      { label: 'Burn to shelter (+4 fuel)', effect: 'flare_shelter' },
    ],
  },
  {
    id: 'raider',
    title: 'Raider on the scope',
    text: 'A patched-together raider slides out of the dark and demands tribute.',
    choices: [
      { label: 'Pay 40 credits', effect: 'raider_pay' },
      { label: 'Outrun them', effect: 'raider_run' },
    ],
  },
  {
    id: 'derelict',
    title: 'Derelict freighter',
    text: 'A dead freighter tumbles slowly, its beacon still blinking. No answer to hails.',
    choices: [
      { label: 'Board her', effect: 'derelict_board' },
      { label: 'Leave her adrift', effect: 'derelict_leave' },
    ],
  },
  {
    id: 'cache',
    title: 'Drifting cache',
    text: 'A sealed supply pod drifts past, stencilled with a survey corps mark.',
    choices: [
      { label: 'Haul it in', effect: 'cache_take' },
      { label: 'Leave it', effect: 'cache_leave' },
    ],
  },
];

export const LOG_FLAVOR = {
  warp: (name) => `Warped to ${name}.`,
  charted: (name) => `System ${name} charted.`,
  surveyed: (planet, site) => `Surveyed ${site} on ${planet}.`,
  fragment: (n) => `Beacon fragment ${n} of 3 recovered — the signal sharpens.`,
  hidden: () => 'The Ember Heart burns on the chart. The beacon is there.',
  landed: (planet) => `Lander down on ${planet}.`,
  returned: (planet) => `Rover back aboard from ${planet}.`,
  upgrade: (name) => `Installed: ${name}.`,
  event: (title) => `Encounter: ${title}.`,
};
