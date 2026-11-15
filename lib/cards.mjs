const curse = (id, name, count, text, cost = {}, minutes = null) => ({
  id,
  name: "Curse of " + name,
  kind: "Hunter curse",
  category: "curse",
  count,
  text,
  cost,
  minutes,
  symbol: "↝",
  color: "purple",
});
const power = (id, name, count, text, cost = {}) => ({
  id,
  name,
  kind: "Powerup",
  category: "wild",
  count,
  text,
  cost,
  symbol: "✦",
  color: "blue",
});
export const CARD_TYPES = [
  curse(
    "gamblers",
    "Gambler’s Feet",
    2,
    "For 15 minutes, each hunter rolls a d6 for their own steps. Roll again whenever you need more steps.",
    { dice: 2, doubles: true },
    15,
  ),
  curse(
    "lemon",
    "the Lemon",
    1,
    "Before another question, one hunter attaches a visible lemon and keeps it attached for 20 minutes.",
    { discard: 1 },
  ),
  curse(
    "sweet",
    "the Sweet Ride",
    1,
    "Find and photograph a car from a more expensive brand than the hiders’ car before another question. Compare brands.",
    { photo: true },
  ),
  curse(
    "door",
    "the Jammed Door",
    2,
    "For 20 minutes, one hunter rolls 2d6 before the team enters a doorway. A sum of 7 or higher lets hunters in. A sum of 6 or lower blocks the doorway for 4 minutes. After leaving an unlocked doorway, you can roll to re-enter immediately.",
    { timeCards: 1 },
    20,
  ),
  curse(
    "reward",
    "the Plentiful Reward",
    2,
    "For each of the next 3 questions, hiders draw one extra card. Pay the casting discard just once.",
    { discard: 1 },
  ),
  curse(
    "egg",
    "the Egg Partner",
    2,
    "Acquire an egg before another question. It stays a team member for the round. Each confirmed break gives hiders 20 minutes.",
    { curses: 3 },
  ),
  curse(
    "bound",
    "the Tightly Bound",
    2,
    "For 20 minutes, every hunter stays connected in one group by holding hands or a shared strap. A solo hunter keeps one hand on a strap. Your next question is free.",
    { freeQuestion: true },
    20,
  ),
  curse(
    "bird",
    "the Bird Guide",
    1,
    "Film a bird for at least the hiders’ video duration, capped at 5 minutes. Failure draws a hider card; success makes hiders discard another card.",
    { video: true, timeCards: 1 },
  ),
  curse(
    "wordle",
    "the Wacky Wordle",
    1,
    "Before boarding transit, win a non-daily Wordle and find that word/item. A failed seeker attempt blocks questions for 15 minutes.",
    { wordle: true },
  ),
  curse(
    "right",
    "the Right Turn",
    2,
    "For 15 minutes, every hunter can only turn right or go straight at intersections.",
    { curses: 1, other: 1 },
    15,
  ),
  curse(
    "urban",
    "the Urban Explorer",
    1,
    "Questions are blocked while any hunter is on transit for the rest of the round. Hiders’ wander radii shrink by 50 m, down to a minimum of 0 m.",
    { shrink: 50 },
  ),
  curse(
    "home",
    "the Prosperous Home",
    3,
    "Multiply each wander radius by 1.25, up to 1 km. Every seeker must be at least twice each hider’s current radius away from that hider.",
    { minutes: 20, radiusDistance: true },
  ),
  curse(
    "express",
    "the Express Route",
    1,
    "For 15 minutes, disembark at the end of the line or one stop after leaving the playing field.",
    { minutes: 15 },
    15,
  ),
  curse(
    "tourist",
    "the Tourist Trap",
    1,
    "For 20 minutes, use no navigation software, including the game map. Your next question is free. Players can restore the map for safety.",
    { freeQuestion: true },
    20,
  ),
  curse("left", "the Left Turn", 2, "For 15 minutes, every hunter can only turn left or go straight at intersections.", {curses:1,other:1}, 15),
  curse("king", "the 5-Minute King", 1, "Remove all +5-minute and +5% bonuses from the draw and discard piles for this round.", {fives:2}),
  curse("critic", "the Shrewd Critic", 2, "Find a place rated at least 4.3 on Google without using the internet. After an incorrect guess, wait 5 minutes before guessing, boarding transit, or asking a question.", {critic:true}),
  curse("twins", "the Siamese Twins", 2, "For 15 minutes, pair up and each put one arm through a strap of the same backpack. If there is an odd hunter, they go solo. Unlink whenever needed for safety.", {powerups:1}, 15),
  curse("blind", "Blind Trust", 2, "One hunter wears a blindfold while their partner guides them in a safe, traffic-free area. Switch roles after the rolled duration. On a 7, only one partner goes. On double sixes, each goes for 15 minutes. Any other doubles cancel the curse. An unpaired hunter skips the task.", {dice:2}, 15),
  curse("tether", "the Tether", 2, "For 10 minutes, pairs of hunters loosely link wrists with a cloth they can release immediately. Unlink for streets, transit, or whenever needed for safety.", {discard:1}, 10),
  ...[
    [5, 10],
    [10, 6],
    [15, 4],
  ].map(([minutes, count]) => ({
    id: "time" + minutes,
    name: "+" + minutes + " minutes",
    kind: "Time bonus",
    category: "time",
    count,
    minutes,
    text: "Add " + minutes + " minutes to the hiders’ hiding score when used.",
    cost: {},
    symbol: "◷",
    color: "lime",
  })),
  ...[
    [5, 3],
    [10, 3],
    [15, 2],
    [25, 1],
  ].map(([percent, count]) => ({
    id: "percent" + percent,
    name: "+" + percent + "%",
    kind: "Time bonus",
    category: "time",
    count,
    percent,
    text:
      "Multiply the hiders’ hiding time including flat bonuses by " +
      (1 + percent / 100) +
      ". Percentage cards stack multiplicatively.",
    cost: {},
    symbol: "◷",
    color: "lime",
  })),
  power(
    "veto",
    "Veto a Question",
    4,
    "Cancel the unanswered question. No normal question reward is drawn.",
  ),
  power(
    "discard1",
    "Discard 2 Draw 3",
    3,
    "Discard two other cards, then draw three into the shared hand.",
    { discard: 2 },
  ),
  power(
    "discard2",
    "Discard 2 Draw 3",
    2,
    "Discard two other cards, then draw three into the shared hand.",
    { discard: 2 },
  ),
  power(
    "expand",
    "Draw 1 Expand 1",
    2,
    "Draw one card and permanently increase the shared hider hand limit by one for this round.",
  ),
  power(
    "move",
    "MOVE",
    1,
    "Discard the whole hand. Relocate your hiding zones for 15 minutes while seekers are frozen. Seekers see the old zone centers.",
    { hand: true },
  ),
  power(
    "recycle",
    "Recycle",
    2,
    "Return a chosen card from your discard pile to the shared hand.",
  ),
  power(
    "swap",
    "Hand Swap",
    3,
    "Discard your whole hand, including this card. Draw that many cards plus one.",
    { hand: true },
  ),
];
const NEW_CARD_IDS = new Set(["left","king","critic","twins","blind","tether"]);
export function enabledCardTypes(types){
  const all=CARD_TYPES.map(card=>card.id);
  if(!Array.isArray(types))return all;
  return types.length===all.length-NEW_CARD_IDS.size &&
    all.every(id=>NEW_CARD_IDS.has(id)||types.includes(id)) ? all : types;
}

export const CARD_BY_ID = Object.fromEntries(CARD_TYPES.map((c) => [c.id, c]));
export const DECK = [
  {
    id: "time",
    name: "Time bonuses",
    kind: "Time bonuses",
    text: "Minutes and percentage bonuses",
    symbol: "◷",
    color: "lime",
  },
  {
    id: "curse",
    name: "Hunter curses",
    kind: "Hunter curses",
    text: "Tasks, restrictions and timed curses",
    symbol: "↝",
    color: "purple",
  },
  {
    id: "wild",
    name: "Powerups",
    kind: "Powerups",
    text: "Veto, draws, movement, recycling and hand swaps",
    symbol: "✦",
    color: "blue",
  },
];
export const randomIndex = (n) =>
  crypto.getRandomValues(new Uint32Array(1))[0] % n;
export function weightedCardIndex(cards, roll = crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) {
  const weights = cards.map(c => c.id === "egg" ? 0.1 : c.id === "move" ? 0.33 : 1);
  let target = roll * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < weights.length; i++) {
    target -= weights[i];
    if (target < 0) return i;
  }
  return cards.length - 1;
}
export function physicalDeck(
  categories = ["time", "curse", "wild"],
  types = CARD_TYPES.map((c) => c.id),
  quantities = {},
) {
  const enabled=enabledCardTypes(types);
  const cards = CARD_TYPES.filter(
    (c) => categories.includes(c.category) && enabled.includes(c.id),
  ).flatMap((c) =>
    Array.from({ length: quantities[c.id] ?? c.count }, () => ({
      ...c,
      instanceId: crypto.randomUUID(),
    })),
  );
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function totalTime(g, elapsed) {
  return Math.round(
    (elapsed + (g.flatBonus || 0)) *
      (g.percentBonuses || []).reduce((v, p) => v * (1 + p / 100), 1),
  );
}


export const isFiveBonus = card => card.id === "time5" || card.id === "percent5";

export function timeCardValue(card, adjustedTime) {
  return card.category !== "time" ? 0 :
    card.percent ? adjustedTime * card.percent / 100 : (card.minutes || 0) * 60000;
}
