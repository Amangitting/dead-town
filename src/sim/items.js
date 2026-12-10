/**
 * Everything that goes in the backpack. Data only.
 *  kind: med | food | tool | melee | bag | ammo | material | throw
 *  boost: adds to the boost bar (heals slowly over time, fast when high, and you run a bit faster)
 *  walk: you can keep walking while using it
 *  heal/cap: hp healed and the most it can heal you to; time: seconds to use
 *  stack: how many fit in one backpack slot
 *  melee: damage when swung (best melee item in your bag is your melee weapon)
 */
export const ITEMS = {
  bandage: { name: 'Bandage', icon: '🩹', kind: 'med', heal: 15, cap: 75, time: 3, stack: 10, walk: true, color: '#f0e6d8' },
  painkillers: { name: 'Painkillers', icon: '💊', kind: 'med', boost: 60, time: 6, stack: 5, walk: true, color: '#e8e8f0' },
  medkit: { name: 'Med kit', icon: '⛑️', kind: 'med', heal: 100, cap: 100, time: 7, stack: 2, color: '#d22b1f' },
  energy: { name: 'Energy drink', icon: '🥤', kind: 'food', boost: 40, time: 4, stack: 5, walk: true, color: '#3ad16b' },
  beans: { name: 'Canned beans', icon: '🥫', kind: 'food', heal: 20, cap: 100, time: 3, stack: 4, color: '#c9a03a' },
  water: { name: 'Water bottle', icon: '💧', kind: 'food', heal: 8, cap: 100, time: 1.5, stack: 4, color: '#6ab8ff' },
  ammo: { name: 'Rifle ammo', icon: '📦', kind: 'ammo', rounds: 30, stack: 1, color: '#c9a03a' },
  grenade: { name: 'Frag grenade', icon: '💣', kind: 'throw', stack: 3, color: '#4a5a32', hint: 'Select, aim the arc, fire to throw. Explodes after 3 s' },
  molotov: { name: 'Molotov', icon: '🍾', kind: 'throw', stack: 3, color: '#c9701a', hint: 'Select, aim the arc, fire to throw. Burns the ground' },

  hammer: { name: 'Hammer', icon: '🔨', kind: 'tool', melee: 50, stack: 1, color: '#7a5232', hint: 'Board up doors (with planks + nails)' },
  crowbar: { name: 'Crowbar', icon: '⛏️', kind: 'tool', melee: 60, stack: 1, color: '#b8452a', hint: 'Pry open locked doors' },
  wrench: { name: 'Wrench', icon: '🔧', kind: 'tool', melee: 40, stack: 1, color: '#8a9096', hint: 'Switches, valves and consoles go faster' },
  screwdriver: { name: 'Screwdriver', icon: '🪛', kind: 'tool', stack: 1, color: '#e0b83a', hint: 'Re-hang broken doors (with duct tape)' },
  saw: { name: 'Hand saw', icon: '🪚', kind: 'tool', stack: 1, color: '#9aa0a6', hint: 'Cut furniture into planks' },
  flashlight: { name: 'Big flashlight', icon: '🔦', kind: 'tool', stack: 1, color: '#2a2a2a', hint: 'Much brighter torch' },
  bat: { name: 'Baseball bat', icon: '🏏', kind: 'melee', melee: 75, stack: 1, color: '#c9a070' },
  toolbox: { name: 'Toolbox', icon: '🧰', kind: 'box', stack: 1, color: '#c22b1f', hint: 'Open it to get tools' },

  planks: { name: 'Wood planks', icon: '🪵', kind: 'material', stack: 6, color: '#a0703a' },
  nails: { name: 'Box of nails', icon: '🔩', kind: 'material', stack: 10, color: '#8a9096' },
  tape: { name: 'Duct tape', icon: '🧻', kind: 'material', stack: 4, color: '#9aa0a6' },
  batteries: { name: 'Batteries', icon: '🔋', kind: 'material', stack: 6, color: '#3a8a3a' },

  // Rifle scopes: carried in the backpack, fitted to the rifle automatically (the best one wins).
  scope2: { name: '2× scope', icon: '🔭', kind: 'attach', zoom: 2, stack: 1, color: '#2a2a2a', hint: 'Fits your rifle. Hold right mouse (or tap 🔭) to look through it' },
  scope4: { name: '4× scope', icon: '🔭', kind: 'attach', zoom: 4, stack: 1, color: '#1a1a1a', hint: 'Long range sight for your rifle. Hold right mouse (or tap 🔭) to aim' },

  bag1: { name: 'Backpack', icon: '🎒', kind: 'bag', slots: 12, stack: 1, color: '#4a6a3a' },
  bag2: { name: 'Big backpack', icon: '🎒', kind: 'bag', slots: 16, stack: 1, color: '#3a4a6a' },
};

export const BASE_SLOTS = 8;
export const FIST_DAMAGE = 25;

/** What a toolbox contains when opened. */
export const TOOLBOX = [['hammer', 1], ['nails', 4], ['screwdriver', 1], ['tape', 1]];

/** How many of an item one pile holds. */
export const PILE = { planks: 2, nails: 3, bandage: 3, beans: 1, water: 1, batteries: 2, tape: 1, grenade: 1, molotov: 1, energy: 1 };

/**
 * Loot tables per place, like PUBG: medicine in the pharmacy, guns stuff at the police station,
 * drinks and backpacks in the general store, bottles and fuel (molotovs) in the garage.
 * Each room draws a couple of items, re-rolled every match.
 */
export const LOOT_TABLES = {
  house: ['bandage', 'bandage', 'painkillers', 'beans', 'water', 'hammer', 'nails', 'planks', 'planks', 'screwdriver', 'flashlight', 'bag1', 'energy'],
  shop: ['energy', 'energy', 'energy', 'beans', 'water', 'water', 'bandage', 'bandage', 'bag1', 'bag1', 'bag2', 'tape', 'batteries', 'flashlight'],
  pharmacy: ['bandage', 'bandage', 'bandage', 'medkit', 'medkit', 'painkillers', 'painkillers', 'energy'],
  police: ['ammo', 'ammo', 'ammo', 'grenade', 'grenade', 'grenade', 'molotov', 'bag2', 'bandage', 'medkit', 'flashlight', 'scope2'],
  gunstore: ['ammo', 'ammo', 'ammo', 'ammo', 'scope2', 'scope2', 'scope4', 'grenade', 'grenade', 'molotov', 'bag2', 'bandage'],
  apartment: ['bandage', 'medkit', 'beans', 'water', 'energy', 'bat', 'planks', 'nails', 'painkillers', 'bag2', 'tape'],
  garage: ['hammer', 'crowbar', 'wrench', 'saw', 'nails', 'planks', 'tape', 'toolbox', 'screwdriver', 'bat', 'ammo', 'molotov', 'molotov'],
  locked: ['medkit', 'medkit', 'bag2', 'painkillers', 'ammo', 'ammo', 'energy'],
  outside: ['ammo', 'ammo', 'ammo', 'planks', 'bandage', 'water', 'crowbar', 'nails', 'saw', 'wrench'],
};
