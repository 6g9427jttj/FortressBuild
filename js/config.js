// All balancing numbers live here.
export const COLS = 34;            // field length (x)
export const ROWS = 13;            // field width (z)
export const ZONE = 12;            // build depth of each side
export const START_GOLD = 600;
export const BASE_INCOME = 2;      // gold per second in battle
export const MINE_INCOME = 4;
export const MAX_LEVEL = 3;        // blocks that can be stacked
export const MAX_UNITS = 40;       // per team

export const BUILD = {
  wood:  { name: 'Wood block',  cost: 8,   hp: 110 },
  stone: { name: 'Stone block', cost: 20,  hp: 300 },
  mine:  { name: 'Gold mine',   cost: 120, hp: 220 },
};

export const UNITS = {
  sword:   { name: 'Swordsman', cost: 30, hp: 100, speed: 1.7, damage: 18, siege: 9,  range: 0.9, cooldown: 0.8 },
  archer:  { name: 'Archer',    cost: 40, hp: 55,  speed: 1.5, damage: 13, siege: 2,  range: 4.5, cooldown: 1.3 },
  breaker: { name: 'Breaker',   cost: 55, hp: 150, speed: 1.1, damage: 8,  siege: 60, range: 0.9, cooldown: 1.2 },
};

export const BALL = { cost: 90, damage: 340, unitDamage: 140, radius: 1.6, speed: 17, gravity: 9, reload: 2.5 };

// Home building (3x3) per team. Team 0 is on the left, team 1 on the right.
export const KEEP = [ { x: 1, z: 5 }, { x: COLS - 4, z: 5 } ];
export const TIME_LIMIT = 480;      // seconds, then the match is a draw
export const SUDDEN_DEATH = 300;    // then income triples and walls fall twice as fast
