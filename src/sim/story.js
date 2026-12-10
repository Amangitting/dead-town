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
    intro: 'Day 3. Harlow Creek is dark. The army is sweeping for survivors at dawn, but only stops where there are lights.',
    goal: 'Get the power back on so the rescue sweep can see the town',
    radio: "…anyone? This is Mara. The army flies over at dawn and only stops where there are lights. Get the power on. Quiet way: the breakers. Loud way: the generator. Your call.",
    routes: [
      {
        key: 'breakers', name: 'QUIET', label: 'Reset the breakers',
        steps: [
          { type: 'search', clue: 'wiring', count: 4, text: 'Find the wiring diagram', mark: 'SEARCH',
            radio: "Pete the electrician kept his wiring diagram somewhere in town. Without it you're guessing which boxes are live, and a wrong one sparks and screams." },
          { type: 'pick', points: ['switchA', 'switchB', 'switchC'], need: 2, secs: 5, text: 'Hold the 2 live breakers together ({breakers})',
            names: { switchA: 'Breaker 1', switchB: 'Breaker 2', switchC: 'Breaker 3' },
            radio: 'Two of the three boxes are live. Hold both at once. Pick wrong and the whole street will know.' },
        ],
      },
      {
        key: 'generator', name: 'LOUD', label: 'Run the generator',
        steps: [
          { type: 'deliver', items: ['fuel1', 'fuel2'], zone: 'generator', radius: 3.5, text: 'Bring 2 fuel cans to the generator', hint: 'Fuel was seen in {fuelAt}',
            radio: "The street generator just needs fuel. Two cans. Whoever carries can't shoot, so cover them." },
          { type: 'defend', zone: 'generator', radius: 8, secs: 40, surge: 2, text: 'Defend the generator while it warms up',
            radio: "It's coughing… it's running! And every one of them heard it. Hold the line!" },
        ],
      },
    ],
    done: {
      breakers: "Lights! And quietly, too. Now listen… something's wrong with my signal.",
      generator: "The street's lit up like a fairground. They'll see it from the sky. Now listen… something's wrong with my signal.",
    },
  },
  {
    name: 'WHO IS MARA?',
    intro: "The lights are on, but Mara's radio keeps cutting out, and what she says doesn't add up.",
    goal: 'Find Mara before her radio dies',
    radio: "I'm… not where I said I was. They moved me. Find me, please. People left notes about where they took the sick.",
    routes: [
      {
        key: 'clues', name: 'DETECTIVE', label: 'Follow the notes',
        steps: [
          { type: 'search', clue: 'mara', count: 5, finds: 2, text: 'Search for notes about the sick ({found}/2)', mark: 'SEARCH',
            radio: 'Check the rooms. Nurses, police, neighbours… someone wrote down where they took us.' },
          { type: 'goto', at: 'mara', r: 3, all: false, text: 'Find Mara in {mara}', mark: 'MARA?',
            radio: "That's it… I can hear footsteps. Keep coming." },
        ],
      },
      {
        key: 'trace', name: 'TECH', label: 'Trace her signal',
        steps: [
          { type: 'heavy', item: 'battery', zone: 'tower', radius: 4.5, text: 'Carry the truck battery to the radio tower', hint: 'Needs 2 people holding E next to it',
            radio: 'The tower can trace my signal if it has power. There is a truck battery out back. Two of you lift it.' },
          { type: 'hold', points: ['consoleA', 'consoleB'], secs: 6, text: 'Tune the roof antenna and the tower console together',
            names: { consoleA: 'roof antenna', consoleB: 'tower console' },
            radio: 'One on the apartment roof, one at the tower. Turn the dials together.' },
          { type: 'goto', at: 'mara', r: 3, all: false, text: 'Signal traced: get to {mara}', mark: 'MARA',
            radio: 'You found my signal. Now come and get me. Hurry.' },
        ],
      },
    ],
    done: {
      clues: 'Mara is real, alive, and furious about those notes. "Right. Let\'s get out of this town."',
      trace: 'Mara is real, alive, and impressed with the tracing. "Right. Let\'s get out of this town."',
    },
  },
  {
    name: 'LAST WAY OUT',
    intro: 'Mara has news: the army is not rescuing anyone. At dawn they burn Harlow Creek.',
    goal: 'Get everyone out of town before dawn',
    radio: "There's more than one way out, if you're brave or clever. Pick one, and don't leave anyone behind.",
    routes: [
      {
        key: 'bus', name: 'BUS', label: 'Fix the escape bus',
        steps: [
          { type: 'hold', points: ['valveA', 'valveB', 'valveC'], secs: 8, text: 'Open the gas valves at the same time',
            names: { valveA: 'garage valve', valveB: 'blue house valve', valveC: 'south road valve' },
            radio: 'The bus pump needs pressure. Garage, blue house, south road: all at once, or it vents.' },
          { type: 'deliver', items: ['fuel3', 'fuel4', 'fuel5'], zone: 'bus', radius: 5, text: 'Fuel the escape bus (3 cans)', hint: 'Cans were stashed in {fuelAt2}',
            radio: 'Pressure is up. Three cans of fuel and she runs.' },
          { type: 'defend', zone: 'bus', radius: 10, secs: 75, surge: 3, brutes: true, text: 'Survive until the bus starts!',
            radio: 'The whole town is coming. Big ones too. Hold on until the engine catches!' },
        ],
      },
      {
        key: 'blast', name: 'DEMOLITION', label: 'Blow the south barricade',
        steps: [
          { type: 'blast', at: 'barricade', r: 6, text: 'Blow up the south barricade', hint: 'Throw a grenade, or carry a red barrel there and shoot it',
            radio: "The south road is blocked by an army barricade. Blow it. Grenade, gas barrel, anything. It'll be LOUD." },
          { type: 'goto', at: 'barricade', r: 7, all: true, text: 'Everyone through the gap!', mark: 'GAP',
            radio: "It's open! Everyone through, now! Nobody gets left behind!" },
        ],
      },
      {
        key: 'radio', name: 'RADIO', label: 'Call the helicopter',
        steps: [
          { type: 'search', clue: 'freq', count: 3, text: 'Find the police frequency card', mark: 'SEARCH',
            radio: 'The police kept an emergency frequency card. Find it, then dial it in upstairs at the station.' },
          { type: 'sequence', points: ['radio1', 'radio2', 'radio3'], secs: 2.5, text: 'Turn the dials in order: {order}',
            names: { radio1: 'Dial A', radio2: 'Dial B', radio3: 'Dial C' },
            radio: 'Turn the three dials in the order on the card. Get it wrong and the feedback will scream.' },
          { type: 'defend', zone: 'radio1', radius: 9, secs: 60, surge: 2.5, text: 'Hold the police station until the helicopter lands',
            radio: 'Rescue Two answering! Sixty seconds. Hold the station!' },
        ],
      },
    ],
    openRoutes: 2,              // each match only some ways out are open
    blocked: {
      bus: 'Bad news: someone torched the bus depot. The bus is out.',
      blast: 'The army reinforced the south barricade overnight. Too thick to blow.',
      radio: 'The police radio is smashed. No helicopter tonight.',
    },
    done: {
      bus: 'The engine roars. Mara slams the door. Harlow Creek shrinks in the back window, and nobody is alone.',
      blast: 'Smoke, rubble, and then the open road. You walk out of Harlow Creek together as the sun comes up.',
      radio: 'The helicopter lifts off the roof. Below, the town burns. Above, everyone is accounted for.',
    },
  },
];

/** The night's twist, rolled each match: changes the horde, and the radio warns about it. */
export const TWISTS = [
  { key: 'normal', text: '' },
  { key: 'runners', text: "Careful: they're fast tonight. Runners everywhere.", runners: 0.3 },
  { key: 'brutes', text: 'Something big is walking around. Several somethings.', brutes: 0.08 },
  { key: 'swarm', text: 'There are more of them than yesterday. A lot more.', count: 1.35 },
  { key: 'quiet', text: "It's quiet. Too quiet. Fewer of them, but faster.", count: 0.75, runners: 0.15 },
];

/** Clue texts, filled in from the roll. */
export const CLUES = {
  wiring: "Pete's wiring diagram: \"The street circuit runs through {breakers}. The other box is DEAD: it shorts and wails.\"",
  mara: [
    "Nurse's note: \"The sick were taken to {mara}. Nobody goes in after dark.\"",
    'Police memo: "Quarantine moved to {mara}. One civilian, female, radio operator. Do not let her transmit."',
    'Torn page: "If you hear the radio lady, she is in {mara}. I left her water."',
  ],
  freq: 'Frequency card: "EMERGENCY: turn the dials {order}. In that order, or you get feedback."',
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
