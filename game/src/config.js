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
  warpFuelPerUnit: 5, // fuel per 100 px of chart distance (was 4: the
  // beeline win cost 41-68 fuel against a 78 start, so fuel never mattered)
  warpMinFuel: 8,
  warpDays: 1,
  surveyDays: 0.5,
  surfaceDays: 1,
  // Emergency refuel (R with no helium): credits buy fuel at ~4x the
  // station rate, so a stranded expedition can always buy its way home.
  emergencyFuelCost: 40, // credits
  emergencyFuelGain: 20, // fuel
  // Map richness: systems far from Hearthgate pay more. Distance is chart
  // distance from the home system; tier 1 (mid) x1.5, tier 2 (far) x2.
  richnessMidDist: 400,
  richnessFarDist: 700,
  richnessMidMult: 1.5,
  richnessFarMult: 2,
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
  roverPowerMax: 70, // was 100: a full run never came close to empty, so
  // power was a display number, not a decision — 70 makes storms hurt
  roverSpeed: 170,
  roverPowerDrain: 2.2, // per second while moving
  roverPowerIdle: 0.6,
  samplesPerSite: 3,
  roverSampleData: 4, // data per rover sample (x richness of the system)
  surfaceCacheCredits: 30, // credits per rover cache (x richness)
  stormDamage: 14, // was 9: standing in a storm cell now drains the rover
  // Scoring
  scorePerSystem: 100,
  scorePerDiscovery: 50,
  scorePerData: 2,
  scorePerAlloy: 1, // alloys and crystals finally count: they can be sold
  scorePerCrystal: 2, // at the station, and they add to the final score
  scorePerFragment: 500,
};

  // Slingshot (gravity assist): a tangential flyby inside a planet's
  // gravity ring borrows the planet's pull — free speed plus a fuel
  // refund, so long legs are a routing puzzle, not just arithmetic.
  // The boost is capped and cooled down so it can never throw the ship
  // into the planet it just borrowed from.
export const SLINGSHOT = {
    ringRadius: 90, // edge distance from a planet inside which a flyby can trigger
    minEdge: 20, // must stay this clear of the surface to trigger (collision band is 12)
    minSpeed: 100, // need at least this speed to borrow the pull: a fast
    // deliberate flyby qualifies, but gravity drift and routine slow
    // approaches (which top out well under 100 at ring distance) do not
    boost: 50, // extra speed along the tangent, px/s
    maxSpeed: 420, // absolute speed cap right after a slingshot
    boostCapExtra: 100, // how far above maxSpeed the cap sits while the boost lasts
    boostTime: 2, // seconds the raised cap lasts
    fuelSave: 18, // fuel refunded on a clean flyby
    cooldown: 4, // seconds before the next slingshot can fire
    flashTime: 1.5, // seconds the golden trail lingers
    maxTangentAngle: 60, // degrees: velocity must be within this of the tangent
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

// The lost outpost logs: one left behind in each of the 12 systems, found
// on first arrival. Each names the next system that still holds an
// unrecovered beacon fragment ({next} is filled in when the log is found),
// so the story doubles as navigation; the last log is the truth the whole
// expedition has been sailing toward. Every line fits the log panel: each
// was measured in Chrome at the panel's 12px (≤218 px with {next} replaced
// by the longest name, "The Ember Heart", against the panel's 228 px cut),
// with the destination name first so it can never be truncated away. No
// line carries a day number: the panel already stamps the expedition sol
// beside each entry, and a "Day N" in the text clashed with it.
export const OUTPOST_LOGS = [
  '{next} beats every 11s.',
  '{next}: the crew hums it.',
  '{next}: the signal warms.',
  '{next}: one band holds.',
  '{next}: a fragment sleeps.',
  '{next}: the pulse is strong.',
  '{next}: beats, not sols.',
  '{next}: it sang. Third waits.',
  '{next}: fuel low, spirits high.',
  '{next}: we went on. Follow.',
  '{next}: the last fragment.',
  'It waited a century. Now we answer.',
];

export const LOG_FLAVOR = {
  // Log lines are truncated at 228 px in the discovery-log panel: keep the
  // payload (system name, fuel figure) early so it survives the cut.
  warp: (name, fuel) => `Warped to ${name} (${fuel} fuel).`,
  charted: (name) => `System ${name} charted.`,
  surveyed: (planet, site) => `Surveyed ${site} on ${planet}.`,
  fragment: (n) => `Beacon fragment ${n} of 3 recovered — the signal sharpens.`,
  clue: (name) => `Fragment in ${name} (ruins map).`,
  beaconFound: (planet) => `Beacon found on ${planet}.`,
  hidden: () => 'The Ember Heart burns on the chart. The beacon is there.',
  landed: (planet) => `Lander down on ${planet}.`,
  returned: (planet) => `Rover back aboard from ${planet}.`,
  upgrade: (name) => `Installed: ${name}.`,
  event: (title) => `Encounter: ${title}.`,
};
