/**
 * The story of Dead Town, as data: three chapters, each a chain of team objectives, with the radio
 * voice that guides you (Mara, a ham-radio operator holed up somewhere in town) and notes left by
 * the people who lived here. All original.
 *
 * Objective types (see MissionDirector):
 *  reach   - every survivor gets to a place (a building, or its roof)
 *  deliver - carry items to a zone (carriers can't shoot: others cover them)
 *  heavy   - two or more people lift an item together and walk it somewhere
 *  hold    - people hold E at points far apart, at the same time
 *  defend  - keep someone in a zone while the horde surges
 */
export const STORY_TITLE = 'DEAD TOWN';

export const CHAPTERS = [
  {
    name: 'LIGHTS OUT', intro: 'Day 3. Harlow Creek has gone dark.',
    stages: [
      { type: 'reach', building: 0, text: 'Get inside the corner house', hint: 'Shut the door behind you!',
        radio: "…is anyone out there? This is Mara. If you can hear me, get off the street. The corner house, the one with the lights out. Go!" },
      { type: 'deliver', items: ['fuel1', 'fuel2'], zone: 'generator', radius: 3.5, text: 'Find 2 fuel cans and bring them to the generator', hint: 'One is upstairs here, one is in the corner shop',
        radio: "There's a generator on the street. Old Pete kept fuel cans upstairs, and the shop has some too. Whoever carries can't shoot, so cover them." },
      { type: 'hold', points: ['switchA', 'switchB'], secs: 5, text: 'Hold BOTH breaker switches at the same time', hint: 'One is upstairs in the house, one in the shop',
        radio: "The breakers are wired in series, the house AND the shop. Somebody stands at each, same time. You'll have to split up. I'm sorry." },
      { type: 'defend', zone: 'generator', radius: 8, secs: 45, surge: 2, text: 'Defend the generator while it warms up', hint: 'Push furniture against the doors to slow them down',
        radio: "It's coughing… it's running! But they love noise. Here they come. Barricade, hold the line!" },
    ],
  },
  {
    name: "MARA'S SIGNAL", intro: 'The power is on. Now someone has to hear you.',
    stages: [
      { type: 'reach', building: 2, roof: true, text: 'Climb to the roof of the Marigold Apartments', hint: 'Stairs are at the back of the hallway',
        radio: "I can see your lights from here! I'm in the Marigold Apartments, but I can't reach the roof antenna with this leg. Come up. All of you." },
      { type: 'heavy', item: 'battery', zone: 'tower', radius: 4.5, text: 'Carry the heavy battery to the radio tower', hint: 'Needs 2 people holding E next to it',
        radio: "The tower's dead too. There's a truck battery out back, it weighs a ton. Two of you lift it, the others keep the dead off them." },
      { type: 'hold', points: ['consoleA', 'consoleB'], secs: 6, text: 'Tune the roof antenna and the tower console together', hint: 'One person on the roof, one at the tower',
        radio: "One of you on the roof with the antenna, one down at the tower console. Turn the dials together when I say… now!" },
      { type: 'defend', zone: 'tower', radius: 9, secs: 60, surge: 2.5, text: 'Keep the tower running until help answers',
        radio: "We're broadcasting! Every receiver in the county… and every one of THEM can hear it too. Hold on!" },
    ],
  },
  {
    name: 'LAST BUS OUT', intro: 'A voice answered: "Bus at the north barricade. Make it run."',
    stages: [
      { type: 'hold', points: ['valveA', 'valveB', 'valveC'], secs: 8, text: 'Open the 3 gas valves at the same time', hint: 'Garage, the blue house upstairs, and the south street',
        radio: "The bus is diesel, but the pump needs pressure. Three valves: the garage, the blue house, the south road. All at once, or it vents." },
      { type: 'deliver', items: ['fuel3', 'fuel4', 'fuel5'], zone: 'bus', radius: 5, text: 'Fuel the escape bus (3 cans)', hint: 'Check the garage, the blue house and the back lots',
        radio: "Pressure's up. Now it just needs fuel. Three cans. I'm coming down… I'll meet you at the bus." },
      { type: 'defend', zone: 'bus', radius: 10, secs: 90, surge: 3, brutes: true, text: 'Survive until the bus starts!',
        radio: "The whole town is coming. Big ones too. Ninety seconds for the engine. Don't you dare leave anyone behind!" },
    ],
  },
];

export const ENDING = "The engine roars. Mara slams the door. Harlow Creek shrinks in the back window, and for the first time in three days, nobody is alone.";

/** Notes left around town: where (building index, floor) and what they say. */
export const NOTES = [
  { building: 0, floor: 0, text: "Pete: Sealed the back door with the wardrobe. If you're reading this, it didn't hold. Fuel's upstairs." },
  { building: 1, floor: 0, text: 'SHOP NOTICE: Closed until further notice. Do NOT let Mr. Hale back in. He bit Linda.' },
  { building: 2, floor: 1, text: "Mara's diary, day 2: The phones died at noon. The radio didn't. Somebody has to keep talking." },
  { building: 2, floor: 2, text: 'Apt 3B: Kids, if you come back, the key is under the plant. We went to the bus depot. Love, Mum.' },
  { building: 3, floor: 1, text: 'The noise draws them. The quiet ones live. The loud ones… you know.' },
  { building: 4, floor: 0, text: 'Garage log: Bus 12 refuelled, ready. Driver never showed. Keys in the ignition.' },
];
