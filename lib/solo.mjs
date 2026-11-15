import { act, newGame, view } from "./game.mjs";
import { CARD_BY_ID } from "./cards.mjs";

export const SOLO_NAME = "admin_testing123";
const hunterToken = "solo-hunter";
const hiderToken = "solo-hider";

export function createSolo(name, now = Date.now()) {
  if (name !== SOLO_NAME)
    throw new Error("Save the solo test player name first.");
  const game = newGame("SOLO", hunterToken, "Test seeker", now);
  act(game, hiderToken, "join", { name }, now);
  act(
    game,
    hunterToken,
    "team",
    { playerId: game.players[1].id, team: "hider" },
    now,
  );
  game.players[0].pos = {lat:49.26,lng:-123.15,accuracy:5,at:now};
  game.players[1].pos = {lat:49.26,lng:-123.12,accuracy:5,at:now};
  act(game, hunterToken, "settings", {hideMinutes:0}, now);
  act(game, hunterToken, "start", {}, now);
  return {game,now};
}

function refreshLocations(model) {
  for (const player of model.game.players) player.pos = {...player.pos,at:model.now};
}

export function soloView(model, team) {
  return view(
    model.game,
    team === "hunter" ? hunterToken : hiderToken,
    model.now,
  );
}

export function soloAction(model, team, action, data = {}, advanceMs = 1000) {
  // Failed actions leave the previous scenario intact, like the live server.
  const next = structuredClone(model);
  next.now += advanceMs;
  refreshLocations(next);
  act(
    next.game,
    team === "hunter" ? hunterToken : hiderToken,
    action,
    data,
    next.now,
  );
  return next;
}

export function moveSoloPlayer(model, team, point, advanceMs=0) {
  if (team !== "hunter" && team !== "hider") throw new Error("Choose a solo player to move.");
  if (model.game.phase !== "seeking") throw new Error("Reset the solo test to move a player.");
  return soloAction(model, team, "location", {...point,accuracy:5}, advanceMs);
}

export function loadSoloCard(name, cardId, now = Date.now()) {
  const card = Object.hasOwn(CARD_BY_ID, cardId) ? CARD_BY_ID[cardId] : null;
  if (!card) throw new Error("Choose a card to test.");
  let model = createSolo(name, now);
  if (cardId === "veto")
    model = soloAction(model, "hunter", "ask", {
      meters: 5000,
      relation: "inside",
    });
  const hand = [cardId];
  if (cardId === "blind" || cardId === "twins" || cardId === "tether") {
    const extra = {...model.game.players[0],id:crypto.randomUUID(),token:"solo-guide",name:"Test guide"};
    model.game.players.push(extra);
  }
  if (card.cost.curses) {
    const payment = model.game.pile
      .filter((item) => item.category === "curse" && item.id !== cardId)
      .slice(0, card.cost.curses);
    hand.push(...payment.map((item) => item.id));
  }
  if (card.cost.timeCards) hand.push("time5");
  if (card.cost.fives) hand.push("time5","percent5");
  if (card.cost.powerups) hand.push("veto");
  if (card.cost.minutes === 20) hand.push("time15", "time5");
  if (card.cost.minutes === 15) hand.push("time15");
  if (card.cost.discard || card.cost.other)
    hand.push(...Array(card.cost.discard || card.cost.other).fill("time5"));
  if (card.cost.hand || cardId === "bird") hand.push("time10");
  for (const type of hand) {
    const index = model.game.pile.findIndex((item) => item.id === type);
    if (index >= 0) model.game.cards.push(model.game.pile.splice(index, 1)[0]);
  }
  if (cardId === "recycle") {
    const index = model.game.pile.findIndex((item) => item.id === "time10");
    model.game.discard.push(model.game.pile.splice(index, 1)[0]);
  }
  return model;
}
