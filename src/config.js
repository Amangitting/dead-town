/** All tunable game numbers in one place. Distances are metres, times are seconds. */
export const CFG = {
  TICK_HZ: 60,
  NET_HZ: 20,
  INTERP_DELAY_MS: 120,
  MAX_PLAYERS: 4,

  PLAYER: {
    radius: 0.35, halfHeight: 0.55, eye: 1.62,
    walk: 4.2, sprint: 6.8, jump: 5.6, gravity: 18,
    maxHp: 100, bleedout: 60, downHitCost: 1, lives: 5, respawnDelay: 6, aloneBleed: 10, reviveTime: 10, reviveRange: 2.0, reviveHp: 40, carryRange: 2.2,
    colors: ['#3d8bfd', '#f5a524', '#2fbf71', '#d44fd4'],
    // Speed multiplier by what's in your hands (pose.w): 0 gun on back, 1 rifle, 2 pistol, 3 throwable.
    handSpeed: [1.12, 1.0, 1.06, 1.08],
  },

  ZOMBIE: {
    radius: 0.35, halfHeight: 0.55,
    attackRange: 1.4, attackCooldown: 1.1,
    // The swing is shown first; it only hurts if you're still in reach when it lands. This is what
    // keeps hits fair for players whose screen is a bit behind (slow network / relay).
    windup: 0.45, reachGrace: 0.25,
    // After attacking, a zombie stays where it is for a while, then comes after you again.
    recover: 2.0, animalRecover: 2.0,
    // How hard a zombie hit nudges you (bombs use their own, bigger push).
    hitPush: 1.2,
    // Zombies never stand closer than this to a player (centre to centre, x their size), so they
    // can't shove you around by leaning into you.
    personalSpace: 1.0,
    // A player can only be bitten once in this time, however many zombies are on them.
    hitGrace: 0.6,
    maxAlive: 40, separation: 0.9,
  },
  ZOMBIE_TYPES: {
    walker: { hp: 100, speed: 2.5, dmg: 12, scale: 1.0 },
    runner: { hp: 70, speed: 5.2, dmg: 9, scale: 0.95 },
    brute: { hp: 420, speed: 2.0, dmg: 30, scale: 1.35 },
    // Animals (append only: the index is sent over the network). body: which model draws it.
    // cd: time between bites; lunge: speed boost when close; zig: weaves side to side.
    dog: { hp: 55, speed: 5.4, dmg: 8, scale: 0.55, body: 'dog', cd: 0.8 },
    spider: { hp: 70, speed: 3.2, dmg: 11, scale: 0.5, body: 'spider', lunge: 2.2 },
    cat: { hp: 28, speed: 5.0, dmg: 5, scale: 0.4, body: 'cat', cd: 0.6, zig: true },
  },


  WEAPONS: {
    rifle: { name: 'Rifle', mag: 30, reserve: 180, rpm: 600, dmg: 34, spread: 0.012, reload: 2.0, range: 140, auto: true, scope: true,
      recoil: { up: 0.008, side: 0.004, climb: 0.08, back: 0.75 } },
    pistol: { name: 'Pistol', mag: 12, reserve: Infinity, rpm: 320, dmg: 42, spread: 0.006, reload: 1.3, range: 90, auto: false,
      recoil: { up: 0.03, side: 0.008, climb: 0, back: 0.85 } },
  },
  HEADSHOT: 2.5,

  // Boost bar (energy drinks, painkillers): drains in ~3 min, heals hp/s by level, speeds you up when high.
  BOOST: { drain: 0.55, healLow: 0.4, healMid: 0.8, healHigh: 1.3, fastAt: 60, fast: 1.06 },

  BARREL: { radius: 6.5, damage: 240, impulse: 16, playerDamage: 25 },
  // Grenades / molotovs: throw speed (m/s), extra upward angle, fuse (s), fire zone, bounce feel.
  THROW: { speed: 17, lift: 0.22, gravity: 15, radius: 0.06, bounce: 0.35, friction: 0.7, fuse: 3,
    grenade: { radius: 7, damage: 260, impulse: 16, playerDamage: 45 },
    fireRadius: 3, fireTime: 8, fireDps: 38, firePlayerDps: 12 },

  CORPSE: { max: 14, life: 25 },

  VOICE: { fullDist: 8, fadeDist: 45, minGain: 0.15, speakThreshold: 0.035 },

  ROOM_PREFIX: 'deadtown-v1-',
  // Bump when the town, loot or network format changes: players on an older copy are told to refresh.
  BUILD: 7,
  // Relay for phones on mobile data / strict routers (see net/iceServers.js). Empty = STUN only.
  TURN_CREDENTIALS_URL: '',
  // Metered relay (free trial, 500 MB/month, no card: it stops when the quota is used, never bills).
  // Only used when phones can't connect directly (different networks).
  TURN: {
    urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp',
      'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'],
    username: '807792c50295600a68886d14',
    credential: 'jDQtCLl3YgERwKra',
  },
};
