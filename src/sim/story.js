/**
 * The story of Dead Town, as data. All original.
 *
 * Three acts. Each act has one GOAL and a reason for it, and 2-3 ROUTES to reach it: the team
 * chooses (quiet and clever, or loud and fast). The first route finished wins the act. Every match
 * the host re-rolls where things are hidden, which clue is real, the codes and orders, which
 * escape routes are open, and a twist for the night (see MissionDirector.#roll), so no two
 * matches play the same.
 *
 * Step types (see MissionDirector):
 *  reach    - every survivor gets inside a building (or onto its roof)
 *  goto     - survivors get to a place ({ at: site or rolled spot, r, all })
 *  deliver  - carry items to a zone (carriers can't shoot: others cover them)
 *  heavy    - two or more people lift an item together and walk it somewhere
 *  hold     - hold E at points far apart, at the same time
 *  search   - hold E at hiding places until the right one turns up (it holds a clue)
 *  pick     - hold the RIGHT points together (a clue says which); a wrong one sets off an alarm
 *  sequence - hold points one after another in the order a clue gives; a mistake resets it loudly
 *  blast    - set off an explosion (grenade, red barrel) next to a place
 *  defend   - keep someone in a zone while the horde surges
 * Text may use {tokens} the director fills in from the roll: {mara}, {breakers}, {order}, {fuelAt}…
 */
export const STORY_TITLE = 'DEAD TOWN';

export const ACTS = [
  {
    name: 'LIGHTS OUT',
    intro: 'The town has no power. A rescue team flies over at dawn, but they only land where they see lights.',
    goal: 'Turn the town lights back on, so the rescue team can see you',
    radio: "Hello? This is Mara. Rescue only lands where there are lights. Turn the power on. Pick one way: fix the fuse boxes (quiet), or start the big generator (loud).",
    routes: [
      {
        key: 'breakers', name: 'FUSE BOXES', label: 'Quiet way: fix the fuse boxes',
        steps: [
          { type: 'search', clue: 'wiring', count: 4, text: 'Find the wiring map: go to a SEARCH marker and hold E', mark: 'SEARCH',
            radio: "The electrician left a wiring map in one of the marked places. It tells you which fuse boxes work. Go and search them." },
          { type: 'pick', points: ['switchA', 'switchB', 'switchC'], need: 2, secs: 5, text: 'Go to the working fuse boxes and hold E on them: {breakers}',
            names: { switchA: 'Fuse box 1', switchB: 'Fuse box 2', switchC: 'Fuse box 3' },
            radio: 'The map says which boxes work. Hold E on those. Do NOT touch the broken one: it sets off an alarm and zombies come running.' },
        ],
      },
      {
        key: 'generator', name: 'GENERATOR', label: 'Loud way: start the generator',
        steps: [
          { type: 'deliver', items: ['fuel1', 'fuel2'], zone: 'generator', radius: 3.5, text: 'Pick up 2 fuel cans (G) and drop them at the generator', hint: 'Fuel cans are in {fuelAt}',
            radio: "The generator needs 2 cans of fuel. You can't shoot while carrying one, so stay close to your team." },
          { type: 'defend', zone: 'generator', radius: 8, secs: 40, surge: 2, text: 'Stay near the generator until it starts. Zombies are coming!',
            radio: "It's starting! But the noise is bringing every zombie in town. Stay next to it and fight!" },
        ],
      },
    ],
    done: {
      breakers: "The lights are on! Nice and quiet. Wait... my radio is breaking up.",
      generator: "The whole street is lit up. Rescue will see it! Wait... my radio is breaking up.",
    },
  },
  {
    name: 'FIND MARA',
    intro: 'Mara, the woman on the radio, is trapped somewhere in town. Find her.',
    goal: 'Find Mara, the woman on the radio, and bring her with you',
    radio: "I'm locked in somewhere and I don't know where. People left notes about it. Or you can track my radio signal. Please hurry.",
    routes: [
      {
        key: 'clues', name: 'NOTES', label: 'Find notes that say where she is',
        steps: [
          { type: 'search', clue: 'mara', count: 5, finds: 2, text: 'Search the SEARCH markers for notes (hold E). Found {found} of 2', mark: 'SEARCH',
            radio: 'Search the marked rooms. Two notes will tell you where I am.' },
          { type: 'goto', at: 'mara', r: 3, all: false, text: 'Go to Mara: {mara}', mark: 'MARA',
            radio: "I can hear you! Keep coming." },
        ],
      },
      {
        key: 'trace', name: 'SIGNAL', label: 'Track her radio signal',
        steps: [
          { type: 'heavy', item: 'battery', zone: 'tower', radius: 4.5, text: 'Carry the big battery to the radio tower (stand next to it and hold E, then walk)', hint: 'With a friend it moves faster: both hold E',
            radio: 'The radio tower can find me, but it needs power. Bring it the big battery.' },
          { type: 'hold', points: ['consoleA', 'consoleB'], secs: 6, text: 'Hold E at the marked switches: {holdHow}',
            names: { consoleA: 'roof antenna', consoleB: 'tower console' },
            radio: 'Switch on the roof antenna and the tower. Then the tower can find me.' },
          { type: 'goto', at: 'mara', r: 3, all: false, text: 'Signal found! Go to Mara: {mara}', mark: 'MARA',
            radio: 'You found my signal! Come and get me.' },
        ],
      },
    ],
    done: {
      clues: 'You found Mara, alive! "Thank you. Now let\'s get out of this town."',
      trace: 'You found Mara, alive! "Thank you. Now let\'s get out of this town."',
    },
  },
  {
    name: 'ESCAPE',
    intro: 'Bad news: nobody is coming to rescue you. You have to leave town on your own.',
    goal: 'Get out of town. Pick one way out',
    radio: "There are a few ways out. Pick one. Don't leave anyone behind.",
    routes: [
      {
        key: 'bus', name: 'BUS', label: 'Fix the bus and drive out',
        steps: [
          { type: 'hold', points: ['valveA', 'valveB', 'valveC'], secs: 8, text: 'Turn the gas valves: hold E at each marked valve',
            names: { valveA: 'garage valve', valveB: 'blue house valve', valveC: 'south road valve' },
            radio: 'The bus needs gas. Turn on the marked valves.' },
          { type: 'deliver', items: ['fuel3', 'fuel4', 'fuel5'], zone: 'bus', radius: 5, text: 'Bring 3 fuel cans to the bus (pick up with G)', hint: 'Fuel cans are in {fuelAt2}',
            radio: 'Now the bus needs 3 cans of fuel.' },
          { type: 'defend', zone: 'bus', radius: 10, secs: 75, surge: 3, brutes: true, text: 'Stay near the bus until the engine starts!',
            radio: 'The engine is loud and the whole town is coming, big ones too! Stay by the bus!' },
        ],
      },
      {
        key: 'blast', name: 'EXPLOSION', label: 'Blow up the road block',
        steps: [
          { type: 'blast', at: 'barricade', r: 6, text: 'Blow up the road block: throw a grenade at it, or shoot a red barrel next to it', hint: 'Grenades: police station and gun store. Red barrels: carry one with G',
            radio: "The south road is blocked. Blow it up with a grenade or a red barrel. It will be loud!" },
          { type: 'goto', at: 'barricade', r: 7, all: true, text: 'Everyone run through the hole!', mark: 'GO HERE',
            radio: "It's open! Everyone go through, now!" },
        ],
      },
      {
        key: 'radio', name: 'HELICOPTER', label: 'Call a helicopter',
        steps: [
          { type: 'search', clue: 'freq', count: 3, text: 'Find the radio code card: search the SEARCH markers (hold E)', mark: 'SEARCH',
            radio: 'The police have a radio code card. Find it, then use the radio upstairs in the police station.' },
          { type: 'sequence', points: ['radio1', 'radio2', 'radio3'], secs: 2.5, text: 'Upstairs in the police station, hold E on the dials in this order: {order}',
            names: { radio1: 'Dial A', radio2: 'Dial B', radio3: 'Dial C' },
            radio: 'Use the dials in the order on the card. The wrong order makes a loud noise that brings zombies.' },
          { type: 'defend', zone: 'radio1', radius: 9, secs: 60, surge: 2.5, text: 'Stay at the police station until the helicopter comes!',
            radio: 'Helicopter is on the way! One minute. Stay at the police station!' },
        ],
      },
    ],
    openRoutes: 2,              // each match only some ways out are open
    blocked: {
      bus: 'The bus is burnt. That way is closed.',
      blast: 'The road block is too strong to blow up. That way is closed.',
      radio: 'The police radio is broken. No helicopter. That way is closed.',
    },
    done: {
      bus: 'The bus starts and you drive out of town. You made it!',
      blast: 'You walk out through the smoke as the sun comes up. You made it!',
      radio: 'The helicopter lifts you off the roof. You made it!',
    },
  },
];

/** The night's twist, rolled each match: changes the horde, and the radio warns about it. */
export const TWISTS = [
  { key: 'normal', text: '' },
  { key: 'runners', text: 'Watch out: many fast zombies tonight.', runners: 0.3 },
  { key: 'brutes', text: 'Watch out: big, tough zombies tonight.', brutes: 0.08 },
  { key: 'dogs', text: 'Watch out: packs of zombie dogs tonight. They are fast but weak.', dogs: 0.12 },
  { key: 'swarm', text: 'Watch out: more zombies than usual tonight.', count: 1.35 },
  { key: 'quiet', text: 'Fewer zombies tonight, but some are fast.', count: 0.75, runners: 0.15 },
];

/** Clue texts, filled in from the roll. */
export const CLUES = {
  wiring: 'Wiring map: the working fuse boxes are {breakers}. The other one is broken: do not touch it.',
  mara: [
    'Nurse note: "We took the radio lady to {mara}."',
    'Police note: "Mara is locked in {mara}."',
    'Torn page: "Mara is in {mara}. I left her some water."',
  ],
  freq: 'Radio code card: use the dials in this order: {order}.',
};

/** Notes left around town (flavour, always there): where (building index, floor) and what they say. */
export const NOTES = [
  { building: 0, floor: 0, text: "Pete: Sealed the back door with the wardrobe. If you're reading this, it didn't hold." },
  { building: 1, floor: 0, text: 'SHOP NOTICE: Closed until further notice. Do NOT let Mr. Hale back in. He bit Linda.' },
  { building: 2, floor: 1, text: "Mara's diary, day 2: The phones died at noon. The radio didn't. Somebody has to keep talking." },
  { building: 2, floor: 2, text: 'Apt 3B: Kids, if you come back, the key is under the plant. We went to the bus depot. Love, Mum.' },
  { building: 3, floor: 1, text: 'The noise draws them. The quiet ones live. The loud ones… you know.' },
  { building: 4, floor: 0, text: 'Garage log: Bus 12 refuelled, ready. Driver never showed. Keys in the ignition.' },
];
