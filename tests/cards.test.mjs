import test from "node:test";
import assert from "node:assert/strict";
import { act, newGame, view } from "../lib/game.mjs";
import { CARD_BY_ID, physicalDeck, totalTime, weightedCardIndex } from "../lib/cards.mjs";
import { castingDiceRule, initCards } from "../lib/card-engine.mjs";
import { videoDuration } from "../lib/media-duration.mjs";
import { loadSoloCard, moveSoloPlayer, soloAction, soloView, SOLO_NAME } from "../lib/solo.mjs";

const now = 1_800_000_000_000;
const hunter = "hunter-token",
  hider = "hider-token",
  spectator = "spectator-token";
const basePos = { lat: 49.26, lng: -123.12, accuracy: 5 };
function room() {
  const game = newGame("ABC234", hunter, "Hunter", now);
  act(game, hider, "join", { name: "Hider" }, now);
  act(
    game,
    hunter,
    "team",
    { playerId: game.players[1].id, team: "hider" },
    now,
  );
  act(game, hunter, "location", { ...basePos, lng: -123.15 }, now);
  act(game, hider, "location", basePos, now);
  return game;
}
function hunt(extraPlayers = []) {
  const g = room();
  for (const {token, name, team} of extraPlayers) {
    const id = act(g, token, "join", {name}, now);
    act(g, hunter, "team", {playerId:id, team}, now);
    act(g, token, "location", basePos, now);
  }
  g.phase = "seeking";
  g.startAt = now - 60000;
  g.hideEndsAt = now;
  initCards(g, true);
  return g;
}
function hand(g, ...ids) {
  g.cards = ids.map((id, i) => ({
    ...CARD_BY_ID[id],
    instanceId: `card-${i}`,
  }));
}
function begin(g, index = 0) {
  act(g, hider, "beginCast", { cardId: `card-${index}` }, now);
  return g.cast;
}
function cast(g, data = {}, index = 0) {
  begin(g, index);
  act(g, hider, "payCast", data, now);
  return g.effects.at(-1);
}
const ask = (g) =>
  act(g, hunter, "ask", { meters: 5000, relation: "inside" }, now);
const proof = (g, team, mime, duration = 0) => ({
  id: crypto.randomUUID(),
  ownerId: g.players.find((p) => p.team === team).id,
  team,
  mime,
  duration,
  size: 100,
});

test("fixed discard costs cannot consume the casting card as payment", () => {
  for (const [id, others] of [["egg",["lemon","right","door"]],["right",["lemon","time5"]],["lemon",["time5"]],["bird",["time5"]],["door",["time5"]]]) {
    const g=hunt();
    hand(g,id,...others);
    begin(g);
    const input={ids:g.cards.map(c=>c.instanceId),media:proof(g,"hider","video/mp4",20)};
    assert.throws(()=>act(g,hider,"payCast",input,now),/cannot pay its own/);
    assert.equal(g.effects.length,0);
    assert.equal(g.cards.length,others.length+1);
    act(g,hider,"payCast",{...input,ids:g.cards.slice(1).map(c=>c.instanceId)},now);
    assert.equal(g.cards.length,0);
    assert.equal(g.discard.length,others.length+1);
  }
});
test("hand overflow requires resolution before another reward and expansion persists for the round",()=>{
  const g=hunt();
  hand(g,...Array(6).fill("time5"));
  delete g.handLimit;
  act(g,hider,"poll",{},now);
  assert.equal(view(g,hider,now).handLimit,5);
  assert.equal(view(g,hunter,now).handLimit,undefined);
  g.draws.push({id:"reward",playerId:g.players[1].id,options:[{...CARD_BY_ID.time5,instanceId:"reward-card"}],revealed:1,chosen:null});
  assert.throws(()=>act(g,hider,"pick",{id:"reward",index:0},now),/hand limit/);
  act(g,hider,"discardCards",{ids:["card-0"]},now);
  act(g,hider,"pick",{id:"reward",index:0},now);
  assert.equal(g.cards.length,6);
  act(g,hider,"discardCards",{ids:["reward-card"]},now);
  hand(g,"expand","time5");
  cast(g);
  assert.equal(g.handLimit,6);
  assert.equal(g.cards.length,2);
  assert.equal(g.discard.some(c=>c.id==="expand"),true);
  act(g,hunter,"cancelGame",{confirmed:true},now);
  act(g,hunter,"nextRound",{},now);
  assert.equal(g.handLimit,5);
});
test("rare cards use relative draw weights without changing physical copies",()=>{
  const pile=[{id:"egg"},{id:"move"},{id:"time5"}];
  assert.equal(weightedCardIndex(pile,0.099/1.43),0);
  assert.equal(weightedCardIndex(pile,0.101/1.43),1);
  assert.equal(weightedCardIndex(pile,0.429/1.43),1);
  assert.equal(weightedCardIndex(pile,0.431/1.43),2);
});
test("all hiders receive matching game notices, and activation names the curse", () => {
  const secondHunter = "second-hunter";
  const secondHider = "second-hider";
  const g = hunt([
    {token:secondHunter, name:"Second hunter", team:"hunter"},
    {token:secondHider, name:"Second hider", team:"hider"},
  ]);
  g.players.find(player=>player.token===secondHunter).pos={...basePos,lng:-123.15,at:now};
  const titles = token => view(g,token,now).notices.map(notice => notice.title);
  act(g, hider, "rename", {name:"Renamed hider"}, now);
  act(g, hider, "rollDice", {count:1}, now);
  assert.ok(g.players.every(player => titles(player.token).length === 0));

  hand(g, "sweet", "time5");
  const cast = begin(g);
  const caster = g.players.find(player => player.id === cast.playerId);
  assert.deepEqual(titles(hider), ["Casting cost selected"]);
  assert.deepEqual(titles(secondHider), titles(hider));
  assert.deepEqual(titles(hunter), []);
  const media = {...proof(g,"hider","image/jpeg"),ownerId:caster.id};
  const noticeSequence = g.noticeSequence;
  act(g, caster.token, "proofUploaded", {media}, now);
  assert.equal(g.noticeSequence, noticeSequence);
  act(g, caster.token, "payCast", {media,carBrand:"Honda"}, now);
  assert.deepEqual(titles(hunter), ["Curse of the Sweet Ride"]);
  assert.deepEqual(titles(secondHunter), ["Curse of the Sweet Ride"]);
  act(g, hunter, "ackNotices", {through:g.noticeSequence}, now);
  assert.deepEqual(titles(hunter), []);
  assert.deepEqual(titles(secondHunter), ["Curse of the Sweet Ride"]);

  const effectId = g.effects[0].id;
  act(g, hunter, "submitProof", {effectId,media:proof(g,"hunter","image/jpeg"),carBrand:"Lexus"}, now);
  assert.deepEqual(titles(hunter), []);
  assert.deepEqual(titles(secondHunter), ["Curse of the Sweet Ride"]);
  assert.equal(titles(hider).at(-1), "Seeker proof submitted");
  assert.equal(titles(secondHider).at(-1), "Seeker proof submitted");
  act(g, hider, "reviewProof", {effectId,accept:false}, now);
  assert.deepEqual(titles(hunter), ["Proof rejected"]);
  assert.equal(titles(secondHunter).at(-1), "Proof rejected");
  assert.equal(titles(hider).at(-1), "Seeker proof submitted");
  assert.equal(titles(secondHider).at(-1), "Seeker proof submitted");
});

test("only seekers can roll for steps during an active Gambler’s Feet curse", () => {
  const g = hunt();
  assert.throws(() => act(g, hunter, "rollSteps", {}, now), /not active/);
  g.effects.push({
    id: "gambler-effect",
    typeId: "gamblers",
    at: now,
    until: now + 900000,
    done: false,
  });
  assert.throws(() => act(g, hider, "rollSteps", {}, now), /Only seekers/);
  act(
    g,
    hider,
    "rollDice",
    { count: 1, purpose: "Gambler’s Feet movement" },
    now,
  );
  assert.equal(g.dice.at(-1).kind, "general");
  act(g, hunter, "rollSteps", { count: 2 }, now);
  assert.equal(g.dice.at(-1).kind, "movement");
  assert.equal(g.dice.at(-1).playerId, g.players[0].id);
  assert.equal(g.dice.at(-1).values.length, 1);
  act(g, hunter, "rollSteps", {}, now + 1000);
  assert.equal(g.dice.filter((roll) => roll.kind === "movement").length, 2);
  assert.throws(
    () => act(g, hunter, "rollSteps", {}, now + 900000),
    /not active/,
  );
});

test("solo Egg Partner includes three usable curse cards to pay its cost", () => {
  let model = loadSoloCard(SOLO_NAME, "egg", now);
  const [card, ...payment] = model.game.cards;
  assert.equal(payment.length, 3);
  assert.ok(payment.every((item) => item.category === "curse"));
  model = soloAction(model, "hider", "beginCast", { cardId: card.instanceId });
  model = soloAction(model, "hider", "payCast", { ids: payment.map((item) => item.instanceId) });
  assert.equal(model.game.effects[0].typeId, "egg");
});

test("the physical deck contains the requested quantities including Draw 1 Expand 1", () => {
  const expected = {
    gamblers: 2,
    lemon: 1,
    sweet: 1,
    door: 2,
    reward: 2,
    egg: 2,
    bound: 2,
    bird: 1,
    wordle: 1,
    right: 2,
    urban: 1,
    home: 3,
    left: 2, king: 1, critic: 2, twins: 2, blind: 2, tether: 2,
    express: 1,
    tourist: 1,
    time5: 10,
    time10: 6,
    time15: 4,
    percent5: 3,
    percent10: 3,
    percent15: 2,
    percent25: 1,
    veto: 4,
    discard1: 3,
    discard2: 2,
    move: 1,
    expand: 2,
    recycle: 2,
    swap: 3,
  };
  const pile = physicalDeck();
  assert.equal(pile.length, 79);
  assert.equal(new Set(pile.map((c) => c.instanceId)).size, 79);
  for (const [id, count] of Object.entries(expected))
    assert.equal(pile.filter((c) => c.id === id).length, count, id);
  assert.deepEqual(
    physicalDeck(["curse"], ["bird"]).map((c) => c.id),
    ["bird"],
  );
});
test("spectator approval is required to see hiders and does not count toward the GPS start gate", () => {
  const g = room();
  act(g, spectator, "join", { spectator: true }, now);
  const id = g.players[2].id;
  assert.equal(view(g, spectator, now).players[1].pos, undefined);
  assert.equal(view(g, spectator, now).cards, undefined);
  act(g, hider, "location", { ...basePos, accuracy: 80 }, now);
  assert.throws(() => act(g, hunter, "start", {}, now), /50 m/);
  act(g, hunter, "settings", { gpsAccuracy: 100 }, now);
  act(g, hunter, "start", {}, now);
  act(g, hunter, "team", { playerId: id, team: "spectator" }, now);
  assert.equal(view(g, spectator, now).players[1].pos.accuracy, 80);
  assert.ok(Array.isArray(view(g, spectator, now).cards));
  assert.throws(
    () => act(g, spectator, "caught", { confirmed: true }, now),
    /read-only/,
  );
});
test("a random eligible hider must pay before a curse is visible and photo tasks block questions until approved", () => {
  const g = hunt();
  act(g, "hider2", "join", { spectator: true }, now);
  g.players[2].team = "hider";
  g.players[2].spectatorRequested = false;
  hand(g, "lemon", "time5");
  const pending = begin(g);
  const selected = g.players.find((p) => p.id === pending.playerId),
    other = g.players.find((p) => p.team === "hider" && p.id !== selected.id);
  assert.throws(
    () => act(g, other.token, "payCast", { ids: ["card-1"] }, now),
    /randomly selected/,
  );
  assert.throws(
    () => act(g, selected.token, "payCast", { ids: [] }, now),
    /required number/,
  );
  assert.equal(view(g, hunter, now).effects.length, 0);
  assert.equal(view(g, hunter, now).cast, undefined);
  act(g, selected.token, "payCast", { ids: ["card-1"] }, now);
  const e = g.effects[0];
  assert.equal(g.cards.length, 0);
  assert.throws(() => ask(g), /curse task/);
  act(
    g,
    hunter,
    "submitProof",
    { effectId: e.id, media: proof(g, "hunter", "image/jpeg"),carBrand:"Lexus" },
    now,
  );
  act(g, hider, "reviewProof", { effectId: e.id, accept: true }, now);
  assert.equal(e.until, now + 20 * 60000);
  ask(g);
});
test("Sweet Ride requires the hider photo and the seekers’ separate photo", () => {
  const g = hunt();
  hand(g, "sweet");
  begin(g);
  assert.throws(() => act(g, hider, "payCast", {}, now), /car photo/);
  const original = proof(g, "hider", "image/jpeg");
  act(g, hider, "payCast", { media: original,carBrand:"Honda" }, now);
  const e = g.effects[0];
  assert.equal(e.media.id, original.id);
  assert.throws(() => ask(g), /curse task/);
  assert.throws(
    () =>
      act(g, hunter, "submitProof", { effectId: e.id, media: original }, now),
    /own proof/,
  );
  act(
    g,
    hunter,
    "submitProof",
    { effectId: e.id, media: proof(g, "hunter", "image/jpeg"),carBrand:"Lexus" },
    now,
  );
  act(g, hider, "reviewProof", { effectId: e.id, accept: true }, now);
  ask(g);
});
test("Bird Guide compares verified durations with the five-minute cap and settles both outcomes", () => {
  for (const success of [true, false]) {
    const g = hunt();
    hand(g, "bird", "time5", "veto");
    const e = cast(g, {
      ids: ["card-1"],
      media: proof(g, "hider", "video/mp4", 320),
    });
    assert.equal(e.targetSeconds, 300);
    act(
      g,
      hunter,
      "submitProof",
      {
        effectId: e.id,
        media: proof(g, "hunter", "video/mp4", success ? 300 : 299),
      },
      now,
    );
    assert.equal(e.result, undefined);
    act(g, hider, "reviewProof", { effectId: e.id, accept: true }, now);
    assert.equal(e.result.success, success);
    assert.equal(g.obligations.length, success ? 1 : 0);
    assert.equal(g.cards.length, success ? 1 : 2);
  }
});
test("Prosperous Home checks proximity again at payment; Urban Explorer changes the real radius and transit gate", () => {
  const g = hunt();
  hand(g, "home", "time5", "time15", "urban");
  begin(g);
  act(g, hunter, "location", { ...basePos, lng: -123.121 }, now);
  assert.throws(
    () => act(g, hider, "payCast", { ids: ["card-1", "card-2"] }, now),
    /twice/,
  );
  assert.equal(g.cards.length, 4);
  act(g, hunter, "location", { ...basePos, lng: -123.15 }, now);
  act(g, hider, "payCast", { ids: ["card-1", "card-2"] }, now);
  assert.equal(g.players[1].wanderMeters, 250);
  cast(g, {}, 3);
  assert.equal(g.players[1].wanderMeters, 200);
  act(g, hunter, "transit", { onTransit: true, line:"99" }, now);
  assert.throws(() => ask(g), /Urban Explorer/);
  act(g, hunter, "transit", { onTransit: false }, now);
  ask(g);
});
test("Tourist Trap hides map coordinates and applies a free question; Plentiful Reward adds three cards after one discard", () => {
  const g = hunt();
  hand(g, "tourist", "reward", "time5");
  cast(g);
  assert.throws(() => cast(g, {}, 1), /required number of other cards/);
  act(g,g.players.find(p=>p.id===g.cast.playerId).token,"payCast",{ids:[g.cards.find(c=>c.id==="time5").instanceId]},now);
  const hunterView = view(g, hunter, now);
  assert.equal(hunterView.mapLockedUntil, now + 20 * 60000);
  assert.equal(hunterView.players[0].pos, undefined);
  for (let i = 0; i < 3; i++) {
    ask(g);
    const q = g.questions.at(-1);
    assert.equal(q.free, i === 0);
    assert.equal(g.obligations.length,0);
    assert.equal(g.cards.length,i+1);
    act(g, hider, "answer", { id: q.id, answer: true, confirmed: true }, now);
  }
  assert.equal(g.effects.find((e) => e.typeId === "reward").remaining, 0);
  assert.equal(g.draws.length, 2);
});
test("dice are server generated and Jammed Door enforces its per-door retry", () => {
  const g = hunt();
  hand(g, "gamblers", "door", "percent5");
  cast(g);
  const roll = g.dice[0];
  assert.equal(roll.values.length, 2);
  assert.equal(
    g.effects.some((e) => e.typeId === "gamblers"),
    roll.values[0]!==roll.values[1],
  );
  const e = cast(g, { ids: ["card-2"] }, 1);
  act(g, hunter, "doorRoll", { effectId: e.id, door: "Main Door" }, now);
  const attempt = e.doors["main door"];
  assert.equal(attempt.allowed, attempt.values.reduce((a, b) => a + b) >= 7);
  const retry=()=>act(g,hunter,"doorRoll",{effectId:e.id,door:"main door"},now+500);
  if(attempt.allowed)assert.doesNotThrow(retry);
  else assert.throws(retry,/cannot be retried/);
  act(g, hunter, "rollDice", { count: 1 }, now + 500);
  assert.ok(g.dice.every((d) => d.values.every((v) => v >= 1 && v <= 6)));
});
test("MOVE discards the hand, reveals old anchors and retires old questions until relocation finishes", () => {
  const g = hunt();
  hand(g, "move", "time5");
  ask(g);
  const old = { ...g.players[1].anchor };
  cast(g);
  assert.equal(g.cards.length, 0);
  assert.equal(g.discard.length, 2);
  assert.equal(g.move.oldAnchors[0].lat, old.lat);
  assert.equal(g.questions[0].retired, true);
  assert.throws(() => ask(g), /frozen during MOVE/);
  assert.throws(
    () => act(g, hunter, "caught", { confirmed: true }, now),
    /frozen during MOVE/,
  );
  act(g, hider, "location", { ...basePos, lat: 49.27 }, now + 14 * 60000);
  act(g, hunter, "poll", {}, now + 15 * 60000);
  assert.equal(g.move.done, true);
  assert.equal(g.players[1].anchor.lat, 49.27);
});
test("an uncaught hider can end MOVE early for both hiders and resume the hunt", () => {
  const g = room(), partner = "partner-token";
  const partnerId = act(g, partner, "join", { name: "Partner" }, now);
  act(g, hunter, "team", { playerId: partnerId, team: "hider" }, now);
  act(g, partner, "location", basePos, now);
  act(g, hunter, "start", {}, now);
  g.hideEndsAt = now;
  act(g, hunter, "poll", {}, now);
  hand(g, "move", "time5");
  const selected = begin(g);
  act(g, g.players.find(p => p.id === selected.playerId).token, "payCast", {}, now);
  const endAt = now + 2000;
  act(g, hider, "location", { ...basePos, lat: 49.27 }, endAt);
  act(g, partner, "location", { ...basePos, lat: 49.28 }, endAt);
  const end = { until: g.move.until, confirmed: true };
  assert.throws(() => act(g, hunter, "endMove", end, endAt), /Only an uncaught hider/);
  assert.throws(() => act(g, partner, "endMove", { ...end, confirmed: false }, endAt), /Confirm ending/);
  assert.throws(() => act(g, partner, "endMove", { ...end, until: 0 }, endAt), /no longer active/);
  act(g, partner, "endMove", end, endAt);
  assert.equal(g.players[1].anchor.lat, 49.27);
  assert.equal(g.players[2].anchor.lat, 49.28);
  assert.equal(g.discard.length, 2);
  const hunterView = view(g, hunter, endAt);
  assert.equal(hunterView.move.done, true);
  assert.equal(hunterView.move.endedEarly, true);
  assert.equal(hunterView.questionBlock, null);
  assert.equal(hunterView.players[1].anchor, undefined);
  assert.throws(() => act(g, hider, "endMove", end, endAt), /no longer active/);
  assert.equal(g.hostLog.filter(e => e.text.startsWith("MOVE ended early")).length, 1);
});
test("Wordle casting requires verification and failed seeker attempts lock questions for 15 minutes", () => {
  const g = hunt();
  hand(g, "wordle");
  begin(g);
  act(
    g,
    hider,
    "payCast",
    { won: true, word: "lemon", media: proof(g, "hider", "image/jpeg") },
    now,
  );
  assert.equal(g.effects.length, 0);
  assert.ok(view(g, hunter, now).costReview);
  act(g, hunter, "reviewProof", { castId: g.cast.id, accept: true }, now);
  const e = g.effects[0];
  assert.throws(
    () => act(g, hunter, "transit", { onTransit: true, line:"99" }, now),
    /Wordle/,
  );
  act(g, hunter, "wordleFailed", { effectId: e.id }, now);
  assert.throws(() => ask(g), /Wordle penalty/);
  assert.equal(e.until, now + 15 * 60000);
});
test("time bonuses, veto, recycling and hand swap affect the real round state", () => {
  const g = hunt();
  hand(g, "time5", "percent10", "veto", "recycle", "swap");
  cast(g);
  cast(g, {}, 1);
  assert.equal(totalTime(g, 60000), 396000);
  ask(g);
  cast(g, {}, 2);
  assert.equal(g.questions[0].vetoed, true);
  assert.equal(g.draws.length, 0);
  cast(g, { recycleId: "card-0" }, 3);
  assert.ok(g.cards.some((c) => c.instanceId === "card-0"));
  cast(g, {}, 4);
  assert.equal(g.cards.length, 3);
});
test("MP4 duration comes from the media container, not the declared upload duration", () => {
  const bytes = new Uint8Array(36),
    v = new DataView(bytes.buffer);
  v.setUint32(0, 36);
  bytes.set([109, 111, 111, 118], 4);
  v.setUint32(8, 28);
  bytes.set([109, 118, 104, 100], 12);
  v.setUint32(28, 1000);
  v.setUint32(32, 7250);
  assert.equal(videoDuration(bytes, "video/mp4"), 7.25);
  assert.equal(videoDuration(new Uint8Array([1, 2, 3]), "video/webm"), 0);
});

test("the question prompt veto spends one card and does not reward a vetoed question",()=>{
  const g=hunt();
  hand(g,"veto","veto");
  ask(g);
  const id=g.questions[0].id;
  assert.throws(()=>act(g,hunter,"vetoQuestion",{id},now),/hiders/);
  act(g,hider,"vetoQuestion",{id},now);
  assert.equal(g.questions[0].vetoed,true);
  assert.equal(g.cards.length,1);
  assert.equal(g.draws.length,0);
  assert.throws(()=>act(g,hider,"vetoQuestion",{id},now),/no longer open/);
  assert.equal(g.cards.length,1);
});

test("both discard power-up instances now pay two other cards and draw three",()=>{
  const g=hunt();
  hand(g,"discard2","time5","time10");
  g.cards[0].name="Discard 2 Draw 1";
  g.cards[0].cost={discard:2};
  cast(g,{ids:["card-1","card-2"]});
  assert.equal(g.cards.length,3);
  assert.equal(g.discard.length,3);
});

test('Plentiful Reward cannot start without another card and activates after exactly one discard',()=>{
  const g=hunt();
  hand(g,'reward');
  assert.throws(()=>begin(g),/one other card/);
  assert.equal(g.cast,null);
  hand(g,'reward','time5');
  begin(g);
  assert.throws(()=>act(g,hider,'payCast',{ids:['card-0']},now),/own casting cost/);
  assert.equal(g.effects.length,0);
  act(g,hider,'payCast',{ids:['card-1']},now);
  assert.equal(g.effects[0].remaining,3);
  assert.equal(g.cards.length,0);
  assert.equal(g.discard.length,2);
});

test('the solo tester uses the new exact profile name',()=>{
  assert.equal(SOLO_NAME,'admin_testing123');
  assert.throws(()=>loadSoloCard('ADOOOOMS_ADMIN','reward',now),/solo test player name/);
  const model=loadSoloCard(SOLO_NAME,'reward',now);
  assert.equal(model.game.cards[0].id,'reward');
});

test('both solo player positions persist across ticks and role switches',()=>{
  const seed=loadSoloCard(SOLO_NAME,'reward',now);
  const hider={lat:49.26,lng:-123.3};
  const hunter={lat:49.26,lng:-123.2998};
  const moved=moveSoloPlayer(moveSoloPlayer(seed,'hider',hider,1000),'hunter',hunter,1000);
  assert.notEqual(seed.game.players[1].pos.lng,hider.lng);
  assert.ok(moved.game.players[1].frozenAt);
  const next=soloAction(moved,'hunter','poll',{},60000);
  for(const [team,expected] of [['hider',hider],['hunter',hunter]]){
    const state=soloView(next,team);
    const {lat,lng,at}=state.players.find(player=>player.id===state.meId).pos;
    assert.deepEqual({lat,lng},expected);
    assert.equal(at,next.now);
  }
  const state=soloView(next,'hunter');
  assert.equal(state.players.find(player=>player.team==='hider').pos,undefined);
  assert.throws(()=>moveSoloPlayer(next,'spectator',hunter),/Choose a solo player/);
});

test('Blind Trust dice resolve seven, ordinary doubles, and double sixes',()=>{
  assert.deepEqual(castingDiceRule('blind',[2,5]),{minutes:7,onePartner:true});
  assert.equal(castingDiceRule('blind',[4,4]),null);
  assert.deepEqual(castingDiceRule('blind',[6,6]),{minutes:15,onePartner:false});
  assert.equal(castingDiceRule('gamblers',[6,6]),null);
});

test('5-Minute King consumes two eligible bonuses and keeps them out of subsequent draws',()=>{
  const g=hunt();
  hand(g,'king','time5','percent5','time10');
  begin(g);
  assert.throws(()=>act(g,hider,'payCast',{ids:['card-1','card-3']},now),/exactly two/);
  act(g,hider,'payCast',{ids:['card-1','card-2']},now);
  assert.ok(g.fivesRemoved);
  assert.ok([...g.pile,...g.discard].every(card=>!['time5','percent5'].includes(card.id)));
  assert.deepEqual(g.cards.map(card=>card.id),['time10']);
});

test('percentage costs use the current adjusted score and Prosperous Home caps the radius',()=>{
  const g=hunt();
  g.flatBonus=100*60000;
  g.percentBonuses=[10];
  g.players[1].wanderMeters=900;
  hand(g,'home','percent25');
  cast(g,{ids:['card-1']});
  assert.equal(g.players[1].wanderMeters,1000);
});

test('hunter entry alerts all hiders and blocks MOVE even if payment is already open',()=>{
  const g=hunt();
  const p=g.players[1];
  p.anchor={...p.pos};
  hand(g,'move');
  begin(g);
  act(g,hunter,'location',basePos,now+50);
  assert.ok(p.radiusEntered);
  assert.ok(view(g,hider,now+50).notices.some(n=>n.title==='Hunter in a hiding radius'));
  assert.throws(()=>act(g,hider,'payCast',{},now+50),/MOVE is unavailable/);
  assert.equal(g.cards.length,1);
});

test('players can restore the map for safety during Tourist Trap',()=>{
  const g=hunt();
  hand(g,'tourist');cast(g);
  assert.ok(view(g,hunter,now).mapLockedUntil);
  act(g,hunter,'safetyMap',{},now);
  assert.equal(view(g,hunter,now).mapLockedUntil,0);
  assert.ok(view(g,hunter,now).players[1].pos);
});

test('external photo proof supports both sides when photo uploads are off',()=>{
  const g=hunt();
  g.settings.photoUploads=false;
  hand(g,'sweet');begin(g);
  act(g,hider,'payCast',{externalProof:'Sent to the game chat',carBrand:'Honda'},now);
  const e=g.effects[0];
  assert.equal(e.carBrand,'Honda');
  act(g,hunter,'submitProof',{effectId:e.id,carBrand:'Lexus',externalProof:'Posted in game chat'},now);
  assert.equal(e.proof.carBrand,'Lexus');
  act(g,hider,'reviewProof',{effectId:e.id,accept:true},now);
  assert.ok(e.done);
});

test('Shrewd Critic verifies casting range, wrong guesses, and the five-minute retry',()=>{
  const g=hunt();
  hand(g,'critic');
  const place={placeName:'QA place',rating:4.3,lat:49.26,lng:-123.15};
  const effect=cast(g,place);
  act(g,hunter,'criticGuess',{effectId:effect.id,placeName:'First guess'},now);
  act(g,hider,'criticReview',{effectId:effect.id,rating:4.2},now);
  assert.throws(()=>act(g,hunter,'transit',{onTransit:true,line:'99'},now),/five minutes/);
  assert.throws(()=>act(g,hunter,'criticGuess',{effectId:effect.id,placeName:'Second guess'},now),/Wait/);
  assert.throws(()=>ask(g),/Shrewd Critic/);
  act(g,hunter,'criticGuess',{effectId:effect.id,placeName:'Second guess'},now+300000);
  act(g,hider,'criticReview',{effectId:effect.id,rating:4.3},now+300000);
  assert.ok(effect.done);
});

test('bus matching uses the current transit line and keeps nearest-stop routes private',()=>{
  const g=hunt();
  const q={type:'matching',optionId:'bus-line',hunterValue:'Spoofed'};
  assert.throws(()=>act(g,hunter,'ask',q,now),/Board transit/);
  act(g,hunter,'transit',{onTransit:true,line:'99'},now);
  act(g,hider,'hiderBusLines',{lines:['99','R4']},now);
  act(g,hunter,'ask',q,now);
  assert.equal(g.questions.at(-1).hunterValue,'99');
  assert.deepEqual(view(g,hider,now).players[1].busLines,['99','R4']);
  assert.equal(view(g,hunter,now).players[1].busLines,undefined);
});

test('Express Route allows disembarking after crossing the field and riding another stop',()=>{
  const g=hunt();
  hand(g,'express','time15');
  cast(g,{ids:['card-1']});
  act(g,hunter,'transit',{onTransit:true,line:'99'},now);
  assert.throws(()=>act(g,hunter,'transit',{onTransit:false,oneStopOutside:true},now),/one stop/);
  act(g,hunter,'location',{lat:49.28,lng:-123.26,accuracy:5},now+1000);
  assert.equal(g.players[0].transitLeftField,true);
  assert.throws(()=>act(g,hunter,'transit',{onTransit:false},now+1000),/one stop/);
  act(g,hunter,'transit',{onTransit:false,oneStopOutside:true},now+1000);
  assert.equal(g.players[0].onTransit,false);
});
