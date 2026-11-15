import { CARD_BY_ID, physicalDeck, isFiveBonus, timeCardValue, randomIndex, totalTime, weightedCardIndex } from "./cards.mjs";
import {notify} from "./notifications.mjs";
import {photoReward} from "./questions.mjs";
export { totalTime };
const need = (x, m) => {
  if (!x) throw new Error(m);
};
const uid = () => crypto.randomUUID(),
  minute = 60000;
export const hiders = (g) => g.players.filter((p) => p.team === "hider");
const picker = (g) => {
  const available = hiders(g).filter((p) => !p.caught);
  const list = available.length ? available : hiders(g);
  need(list.length, "There is no hider to perform this action.");
  return list[randomIndex(list.length)].id;
};
export function initCards(g, reset = false) {
  if (reset || !g.pile) {
    g.pile = physicalDeck(g.settings.deck, g.settings.cardTypes, g.settings.cardQuantities);
    g.discard = [];
    g.effects = [];
    g.obligations = [];
    g.dice = [];
    g.cast = null;
    g.flatBonus = 0;
    g.percentBonuses = [];
    g.freeQuestions = 0;
    g.move = null;
    g.handLimit = 5;
    g.uploadNotices = [];
    g.fivesRemoved = false;
  }
  g.handLimit ??= 5;
  for(const task of g.obligations)if(task.source==="Plentiful Reward")task.done=true;
  if(g.fivesRemoved)g.discard=g.discard.filter(card=>!isFiveBonus(card));
  for (const cards of [g.cards, g.pile, g.discard, ...g.draws.map(draw => draw.options)]) {
    for (const card of cards) {
      const current = CARD_BY_ID[card.id];
      if (current && (card.text!==current.text || card.name!==current.name)) {
        Object.assign(card, {name:current.name,text:current.text,cost:current.cost,minutes:current.minutes});
      }
    }
  }
}
export function drawOne(g) {
  if(g.fivesRemoved)g.discard=g.discard.filter(card=>!isFiveBonus(card));
  if (!g.pile.length && g.discard.length) {
    g.pile = g.discard.splice(0);
    for (let i = g.pile.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1);
      [g.pile[i], g.pile[j]] = [g.pile[j], g.pile[i]];
    }
  }
  return g.pile.length ? g.pile.splice(weightedCardIndex(g.pile), 1)[0] : null;
}
export function award(g, count, now, source) {
  for (let i = 0; i < count; i++) {
    const c = drawOne(g);
    if (c) g.cards.push({ ...c, at: now, pickedBy: source });
  }
}
export function offer(g, questionId, now, reward = {draw:3,pick:1}) {
  if (!g.settings.deck.length || !reward.pick) return;
  const options = Array.from({ length: reward.draw }, () => drawOne(g)).filter(Boolean);
  if (options.length)
    g.draws.push({
      id: uid(),
      questionId,
      playerId: picker(g),
      options,
      pickCount: Math.min(reward.pick, options.length),
      revealed: 0,
      chosen: null,
      at: now,
    });
}
function obligation(g, count, now, source) {
  const available = g.cards.filter(
    (c) => c.instanceId !== g.cast?.cardInstanceId,
  ).length;
  if (available)
    g.obligations.push({
      id: uid(),
      playerId: picker(g),
      count: Math.min(count, available),
      source,
      at: now,
      done: false,
    });
}
function record(g, text, now) {
  g.hostLog.push({ id: uid(), type: "card", text, at: now });
}
function finishMove(g, now, early = false) {
  for (const p of hiders(g)) {
    if (p.pos) p.anchor = { ...p.pos };
    delete p.frozenAt;
    delete p.freezePoint;
    p.outside = false;
  }
  g.move.done = true;
  if (early) g.move.endedEarly = true;
  record(g, `MOVE ended${early ? " early" : ""}: new zones anchored using the latest reported positions.`, now);
  if (!early) notify(g, ["hunter","hider"], "MOVE complete", "New hiding zones are anchored. Seekers can resume the hunt.", now, "field");
}
export function active(g, id, now) {
  return (
    g.effects?.filter(
      (e) => e.typeId === id && !e.done && (!e.until || e.until > now),
    ) || []
  );
}
export function tickCards(g, now) {
  initCards(g);
  for (const e of g.effects) if (e.until && e.until <= now && !e.done) {
    e.done = true;
    notify(g, ["hunter"], "Curse timer ended", e.name + " has expired.", now);
  }
  if (g.move && g.move.until <= now && !g.move.done) {
    finishMove(g, now);
  }
}
export function askBlocked(g, now) {
  if (g.move && !g.move.done) return "Seekers are frozen during MOVE.";
  if (active(g,"critic",now).some(e=>e.penaltyUntil>now)) return "Shrewd Critic: wait five minutes before asking a question.";
  if (
    g.effects.some(
      (e) =>
        !e.done &&
        ["lemon", "sweet", "egg", "bird"].includes(e.typeId) &&
        e.stage !== "verified",
    )
  )
    return "Complete the active curse task before asking another question.";
  if (
    active(g, "urban", now).length &&
    g.players.some((p) => p.team === "hunter" && p.onTransit)
  )
    return "Urban Explorer: leave transit before asking a question.";
  if (
    g.effects.some(
      (e) => e.typeId === "wordle" && !e.done && e.penaltyUntil > now,
    )
  )
    return "Wordle penalty: questions are locked for 15 minutes.";
  return null;
}
export function questionAsked(g, q, now) {
  q.free = (g.freeQuestions || 0) > 0;
  if (q.free) g.freeQuestions--;
  for (const e of active(g, "reward", now)) {
    if (e.remaining > 0) {
      award(g, 1, now, "Plentiful Reward");
      e.remaining--;
      if (!e.remaining) e.done = true;
    }
  }
}
export function questionAnswered(g, q, now) {
  if (!q.free && q.answer !== "unknown" && q.answer?.choice !== "unknown") {
    offer(g, q.id, now, q.type === "photo" ? photoReward(g,q.reward) : q.reward);
  }
}
function selectedPayment(g, c, ids, now) {
  need(
    Array.isArray(ids) && new Set(ids).size === ids.length,
    "Select distinct cards for the casting cost.",
  );
  need(!ids.includes(c.instanceId), "The card being cast cannot pay its own casting cost. Select other cards.");
  const cards = ids.map((id) =>
    g.cards.find((x) => x.instanceId === id && id !== c.instanceId),
  );
  need(
    cards.every(Boolean),
    "A payment card is missing or is the card being cast.",
  );
  const cost = c.cost || {};
  if (cost.hand) return g.cards.filter((x) => x.instanceId !== c.instanceId);
  let remaining = [...cards];
  if (cost.curses) {
    const curses = remaining.filter((x) => x.category === "curse");
    need(
      curses.length >= cost.curses,
      "Discard " + cost.curses + " curse card(s).",
    );
    for (const x of curses.slice(0, cost.curses))
      remaining.splice(remaining.indexOf(x), 1);
  }
  if (cost.timeCards) {
    const time = remaining.filter((x) => x.category === "time");
    need(time.length >= cost.timeCards, "Discard a time bonus card.");
    for (const x of time.slice(0, cost.timeCards))
      remaining.splice(remaining.indexOf(x), 1);
  }
  if (cost.fives || cost.powerups) {
    const eligible=remaining.filter(card=>cost.fives?isFiveBonus(card):card.category==="wild");
    const count=cost.fives||cost.powerups;
    need(eligible.length===count, cost.fives?"Discard exactly two +5-minute or +5% cards.":"Discard one other Power-up.");
    remaining=remaining.filter(card=>!eligible.includes(card));
  }
  if (cost.minutes) {
    const score=totalTime(g,Math.max(0,now-g.hideEndsAt));
    const value=remaining.reduce((sum,card)=>sum+timeCardValue(card,score),0);
    need(value>=cost.minutes*minute,`Discard at least ${cost.minutes} minutes in time bonuses. Percentage cards use the current score including bonuses.`);
    remaining=remaining.filter(card=>card.category!=="time");
  }
  need(
    remaining.length === (cost.discard || cost.other || 0),
    "Select exactly the required number of other cards.",
  );
  return cards;
}
function spend(g, card, payment) {
  const ids = new Set([card.instanceId, ...payment.map((x) => x.instanceId)]);
  g.discard.push(...g.cards.filter((x) => ids.has(x.instanceId) && !(g.fivesRemoved && isFiveBonus(x))));
  g.cards = g.cards.filter((x) => !ids.has(x.instanceId));
}
function farEnough(g, ctx, now) {
  const hs = hiders(g),
    seekers = g.players.filter((p) => p.team === "hunter");
  return (
    [...hs, ...seekers].every((p) => ctx.fresh(p, now)) &&
    hs.every((h) => seekers.every((s) => ctx.distance(h.anchor || h.pos, s.pos) >= 2*(h.wanderMeters ?? g.settings.wanderMeters)))
  );
}
function checkMove(g,ctx,now) {
  need(!g.move||g.move.done,"MOVE is already in progress.");
  const hunters=g.players.filter(p=>p.team==="hunter");
  need(!hiders(g).some(h=>h.frozenAt!=null || h.radiusEntered ||
    (h.anchor && hunters.some(p=>ctx.fresh(p,now,250) && ctx.distance(p.pos,h.anchor)<=(h.wanderMeters??g.settings.wanderMeters)))),
    "MOVE is unavailable after a hunter enters a hiding radius or freezes a hider.");
}

export function castingDiceRule(id, [a,b]) {
  if(id==="blind"&&a+b===12)return {minutes:15,onePartner:false};
  if(a===b)return null;
  return {minutes:a+b,onePartner:a+b===7};
}

function criticPlace(data) {
  const name=typeof data.placeName==="string"?data.placeName.trim().slice(0,120):"";
  const {rating,lat,lng}=data;
  need(name&&Number.isFinite(rating)&&rating>=0&&rating<=5,"Enter the location name and Google rating.");
  need(Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180,"Enter valid coordinates for the location.");
  return {name,rating,lat,lng};
}

function activate(g, c, cast, payment, data, now, ctx) {
  if (c.id === "home")
    need(
      farEnough(g, ctx, now),
      "This card requires fresh GPS and every seeker at least twice each hider’s current radius from its center.",
    );
  if(c.id==="move")checkMove(g,ctx,now);
  let critic;
  if(c.id==="critic"){
    critic=criticPlace(data);
    const hunters=g.players.filter(p=>p.team==="hunter");
    need(critic.rating>=4.3&&hunters.some(p=>ctx.fresh(p,now,100)&&ctx.distance(critic,p.pos)<=100),
      "A hunter must be within 100 m of the reported 4.3+ place.");
    need(hiders(g).every(p=>ctx.fresh(p,now,100)&&hunters.every(h=>ctx.fresh(h,now,100)&&ctx.distance(h.pos,p.pos)>=1000)),
      "All hunters must be at least 1 km from the hiders with fresh GPS.");
  }
  if(c.id==="blind")need(g.players.filter(p=>p.team==="hunter").length>=2,"Blind Trust needs at least two hunters.");
  const handCount = g.cards.length;
  let recycled = null;
  if (c.id === "recycle") {
    recycled = g.discard.find((x) => x.instanceId === data.recycleId);
    need(recycled, "Choose a card from the discard pile.");
  }
  spend(g, c, payment);
  g.cast = null;
  const effect = {
    id: uid(),
    typeId: c.id,
    name: c.name,
    text: c.text,
    at: now,
    castBy: g.players.find((p) => p.id === cast.playerId)?.name,
    stage: "active",
    done: false,
    ...(c.minutes && c.category === "curse"
      ? { until: now + c.minutes * minute }
      : {}),
    ...(data.media ? { media: data.media } : {}),
    doors: {},
  };
  if (c.category === "time") {
    if (c.percent) g.percentBonuses.push(c.percent);
    else g.flatBonus += c.minutes * minute;
    record(g, c.name + " added to survival time.", now);
    return;
  }
  if (c.id === "gamblers" || c.id === "blind") {
    effect.dice = [1 + randomIndex(6), 1 + randomIndex(6)];
    g.dice.push({
      id: uid(),
      at: now,
      by: effect.castBy,
      values: effect.dice,
      purpose: c.name + " casting cost",
      kind:"casting",
      team: "hider",
    });
    const outcome=castingDiceRule(c.id,effect.dice);
    if (!outcome) {
      record(g, c.name + " fizzled: doubles were rolled.", now);
      notify(g,["hider"],c.name+" cancelled","Doubles were rolled. The card was spent.",now);
      return;
    }
    if(c.id==="blind"){
      Object.assign(effect,outcome);
      effect.until=now+(outcome.onePartner?1:2)*outcome.minutes*minute;
    }
  }
  if (c.id === "veto") {
    const q = g.questions.find(
      (q) => q.answer === null && !q.vetoed && !q.retired,
    );
    need(q, "There is no unanswered question to veto.");
    q.vetoed = true;
    q.vetoedAt = now;
    record(g, "The hiders vetoed a question.", now);
    return;
  }
  if (c.id === "discard1" || c.id === "discard2") {
    award(g, 3, now, c.name);
    return;
  }
  if (c.id === "expand") {
    g.handLimit++;
    award(g, 1, now, c.name);
    return;
  }
  if (c.id === "swap") {
    award(g, handCount + 1, now, c.name);
    return;
  }
  if (c.id === "recycle") {
    g.discard = g.discard.filter((x) => x.instanceId !== recycled.instanceId);
    g.cards.push(recycled);
    return;
  }
  if (c.id === "move") {
    need(!g.move || g.move.done, "MOVE is already in progress.");
    g.move = {
      until: now + 15 * minute,
      oldAnchors: hiders(g)
        .filter((p) => p.anchor)
        .map((p) => ({ name: p.name, lat: p.anchor.lat, lng: p.anchor.lng })),
      done: false,
    };
    for (const p of hiders(g)) {
      delete p.frozenAt;
      delete p.freezePoint;
    }
    for (const q of g.questions) q.retired = true;
    g.mapEdits = [];
    g.thermometers = {};
    record(
      g,
      "MOVE began. Seekers are frozen for 15 minutes; old zone centers were revealed.",
      now,
    );
    return;
  }
  if (c.id === "urban") for (const p of hiders(g)) p.wanderMeters = Math.max(0, (p.wanderMeters ?? g.settings.wanderMeters) - 50);
  if (c.id === "home") {
    for (const p of hiders(g))
      p.wanderMeters = Math.min(1000, (p.wanderMeters ?? g.settings.wanderMeters) * 1.25);
  }
  if(c.id==="king"){
    const removed=[...g.pile,...g.discard].filter(isFiveBonus).length;
    g.pile=g.pile.filter(card=>!isFiveBonus(card));
    g.discard=g.discard.filter(card=>!isFiveBonus(card));
    g.fivesRemoved=true;
    effect.done=true;
    record(g,`5-Minute King removed ${removed} bonuses from the draw and discard piles.`,now);
  }
  if(critic){
    effect.stage="await-guess";
    effect.eligiblePlaceConfirmed=true;
  }
  if(c.id==="tourist"&&g.shareLocations)effect.done=true;
  if(data.externalProof)effect.externalProof=data.externalProof;
  if(c.id==="sweet")effect.carBrand=data.carBrand.trim().slice(0,50);
  if (c.cost?.freeQuestion) g.freeQuestions++;
  if (["lemon", "sweet", "egg", "bird", "wordle"].includes(c.id))
    effect.stage = "await-proof";
  if (c.id === "bird")
    effect.targetSeconds = Math.min(300, data.media.duration);
  if (c.id === "reward") effect.remaining = 3;
  if (c.id === "wordle") {
    effect.word = data.word;
    effect.puzzle = data.dailyAlreadySolved
      ? "First puzzle on wordleunlimited.com"
      : "Daily Wordle";
  }
  g.effects.push(effect);
  record(g, c.name + " activated after its cost was paid.", now);
}
export function cardAct(g, p, action, data, now, ctx) {
  if (
    ![
      "beginCast",
      "payCast",
      "cancelCast",
      "payObligation",
      "rollDice",
      "rollSteps",
      "doorRoll",
      "transit",
      "criticGuess",
      "criticReview",
      "submitProof",
      "reviewProof",
      "eggBroken",
      "wordleFailed",
      "endMove",
      "vetoQuestion",
      "discardCards",
      "proofUploaded",
    ].includes(action)
  )
    return false;
  initCards(g);
  need(
    g.phase === "seeking",
    "Cards and curse controls are available during the hunt.",
  );
  need(
    ["hunter", "hider"].includes(p.team),
    "Spectators cannot change the game.",
  );
  if (action === "proofUploaded") {
    need(data.media?.ownerId === p.id, "Finish uploading your own proof first.");
    const pending = p.team === "hider"
      ? g.cast?.playerId === p.id && g.cast.phase === "cost" && ["bird", "sweet", "wordle"].includes(g.cast.typeId)
      : g.effects.some(e => !e.done && e.stage === "await-proof");
    need(pending, "There is no pending proof task.");
    g.uploadNotices ??= [];
    if (g.uploadNotices.includes(data.media.id)) return true;
    g.uploadNotices.push(data.media.id);
    g.uploadNotices = g.uploadNotices.slice(-120);
    return true;
  }
  if (action === "endMove") {
    need(p.team === "hider" && !p.caught, "Only an uncaught hider can end MOVE early.");
    need(g.move && !g.move.done && data.until === g.move.until, "This MOVE is no longer active.");
    need(data.confirmed === true, "Confirm ending MOVE early.");
    finishMove(g, now, true);
    return true;
  }
  if (action === "rollDice" || action === "rollSteps") {
    const movement = action === "rollSteps";
    if (movement) {
      need(p.team === "hunter", "Only seekers roll for movement.");
      need(active(g, "gamblers", now).length, "Gambler’s Feet is not active.");
    }
    const count = movement ? 1 : Number(data.count);
    need([1, 2].includes(count), "Roll one or two d6.");
    need(
      !p.lastDiceAt || now - p.lastDiceAt >= 500,
      "Wait a moment before rolling again.",
    );
    p.lastDiceAt = now;
    g.dice.push({
      id: uid(),
      at: now,
      by: p.name,
      playerId: p.id,
      values: Array.from({ length: count }, () => 1 + randomIndex(6)),
      purpose: movement ? "Gambler’s Feet movement" : "General roll",
      kind: movement ? "movement" : "general",
      team: p.team,
    });
    g.dice = g.dice.slice(-80);
    return true;
  }
  if (action === "criticGuess" || action === "criticReview") {
    const effect=active(g,"critic",now).find(e=>e.id===data.effectId);
    need(effect,"Shrewd Critic is no longer active.");
    if(action==="criticGuess"){
      need(p.team==="hunter"&&effect.stage==="await-guess"&&!(effect.penaltyUntil>now),"Wait before guessing again.");
      const guess=typeof data.placeName==="string"?data.placeName.trim().slice(0,120):"";
      need(guess,"Enter the name of your guess.");
      effect.guess=guess;effect.stage="review";
      notify(g,["hider"],effect.name,"A hunter guessed "+guess+". Check its Google rating in Cards.",now);
    }else{
      need(p.team==="hider"&&effect.stage==="review","Only hiders can verify the pending guess.");
      need(Number.isFinite(data.rating)&&data.rating>=0&&data.rating<=5,"Enter the verified Google rating.");
      if(data.rating>=4.3)effect.done=true;
      else{effect.stage="await-guess";effect.penaltyUntil=now+5*minute;}
      notify(g,["hunter","hider"],effect.name,effect.done?"Guess accepted.":"Incorrect guess. Wait five minutes before guessing again.",now);
    }
    return true;
  }
  if (action === "transit") {
    need(p.team === "hunter", "This control belongs to the seekers.");
    need(typeof data.onTransit === "boolean","Choose boarding or disembarking.");
    if(data.onTransit){
      need(!active(g,"wordle",now).some(e=>e.stage!=="verified"),"Complete Wordle before boarding transit.");
      need(!active(g,"critic",now).some(e=>e.penaltyUntil>now),"Shrewd Critic: wait five minutes before boarding transit.");
      const line=typeof data.line==="string"?data.line.trim().toUpperCase():"";
      need(/^[A-Z0-9][A-Z0-9 -]{0,23}$/.test(line),"Enter your transit route or line.");
      if(!p.onTransit){p.transitWasInside=!!p.pos&&ctx.inField?.(p.pos);delete p.transitLeftField;}
      p.transitLine=line;
    }else{
      if(p.onTransit&&active(g,"express",now).length)
        need(data.endOfLine===true||(p.transitLeftField&&ctx.fresh(p,now,100)&&!ctx.inField(p.pos)&&data.oneStopOutside===true),
          "Express Route: disembark at the end of the line or after one stop outside the playing field.");
      delete p.transitLine;
      delete p.transitLeftField;
      delete p.transitWasInside;
    }
    p.onTransit=data.onTransit;
    return true;
  }
  if (action === "doorRoll") {
    need(p.team === "hunter", "Only seekers roll for doorways.");
    const e = active(g, "door", now).find((e) => e.id === data.effectId);
    need(e, "Jammed Door is not active.");
    const key = String(data.door || "")
      .trim()
      .toLowerCase()
      .slice(0, 100);
    need(key, "Name the doorway so its retry timer can be tracked.");
    need(
      !Object.hasOwn(e.doors, key) || e.doors[key].retryAt <= now,
      "This doorway cannot be retried yet.",
    );
    const values = [1 + randomIndex(6), 1 + randomIndex(6)];
    e.doors = {
      ...e.doors,
      [key]: {
        values,
        allowed: values[0] + values[1] >= 7,
        retryAt: values[0] + values[1] >= 7 ? now : now + 4 * minute,
        at: now,
      },
    };
    g.dice.push({
      id: uid(),
      at: now,
      by: p.name,
      values,
      purpose: "Door: " + key,
      team: "hunter",
    });
    return true;
  }
  if (action === "eggBroken") {
    need(p.team === "hunter", "Seekers report their egg breaking.");
    const e = active(g, "egg", now).find((e) => e.id === data.effectId);
    need(e && e.stage === "verified", "Acquire and verify an egg first.");
    need(data.confirmed === true, "Confirm that the egg broke.");
    g.flatBonus += 20 * minute;
    e.breaks = (e.breaks || 0) + 1;
    e.stage = "await-proof";
    delete e.proof;
    record(
      g,
      "The egg broke. Hiders received 20 minutes; seekers need a replacement egg.",
      now,
    );
    return true;
  }
  if (action === "wordleFailed") {
    need(p.team === "hunter", "Only seekers report a seeker Wordle attempt.");
    const e = active(g, "wordle", now).find((e) => e.id === data.effectId);
    need(
      e && e.stage === "await-proof" && !e.attempted,
      "That Wordle attempt has already been submitted.",
    );
    e.attempted = true;
    e.stage = "failed";
    e.penaltyUntil = now + 15 * minute;
    e.until = e.penaltyUntil;
    return true;
  }
  if (action === "submitProof") {
    need(p.team === "hunter", "Seekers submit task proof.");
    const e = g.effects.find((e) => e.id === data.effectId && !e.done);
    need(e && e.stage === "await-proof", "This task is not waiting for proof.");
    need(["lemon","sweet","egg","bird","wordle"].includes(e.typeId),"This task uses a different review control.");
    const external=g.settings.photoUploads===false&&e.typeId!=="bird"&&typeof data.externalProof==="string"?data.externalProof.trim().slice(0,240):"";
    need(external||data.media?.ownerId === p.id, "Upload your own proof or add a note for externally shared photos.");
    if (e.typeId === "bird")
      need(
        data.media.mime.startsWith("video/") && data.media.duration > 0,
        "Submit a readable video.",
      );
    else need(external||data.media.mime.startsWith("image/"), "Submit a photo as proof.");
    if(e.typeId==="sweet")need(typeof data.carBrand==="string"&&data.carBrand.trim(),"Enter your car brand for review.");
    if (e.typeId === "wordle")
      need(
        String(data.word || "").trim().length >= 2,
        "Enter the word/item you solved and found.",
      );
    e.proof = {
      external,
      media: data.media,
      carBrand:e.typeId==="sweet"&&typeof data.carBrand==="string"?data.carBrand.trim().slice(0,50):undefined,
      by: p.name,
      word: String(data.word || "").slice(0, 40),
      at: now,
    };
    e.stage = "review";
    return true;
  }
  if (action === "reviewProof") {
    need(typeof data.accept === "boolean", "Choose approve or reject.");
    if (data.castId && g.cast?.id === data.castId) {
      need(
        p.team === "hunter" && g.cast.phase === "review",
        "Seekers must review the hiders’ Wordle evidence.",
      );
      const cast = g.cast,
        c = g.cards.find((c) => c.instanceId === cast.cardInstanceId);
      need(c, "Casting card no longer exists.");
      if (!data.accept) {
        spend(g, c, []);
        g.cast = null;
        record(
          g,
          "The hiders’ Wordle proof was rejected; the card had no effect.",
          now,
        );
        return true;
      }
      activate(
        g,
        c,
        cast,
        selectedPayment(g, c, cast.paymentIds, now),
        cast.input,
        now,
        ctx,
      );
      return true;
    }
    need(p.team === "hider", "Hiders must review seeker proof.");
    const e = g.effects.find((e) => e.id === data.effectId && !e.done);
    need(e && e.stage === "review", "This proof has already been reviewed.");
    if (e.typeId === "bird") {
      const duration = e.proof.media.duration;
      const success = data.accept && duration >= e.targetSeconds;
      e.result = {
        success,
        hiderSeconds: e.media.duration,
        targetSeconds: e.targetSeconds,
        seekerSeconds: duration,
        at: now,
      };
      e.done = true;
      e.stage = "verified";
      if (success) obligation(g, 1, now, "Bird Guide success");
      else award(g, 1, now, "Bird Guide failure");
      record(
        g,
        "Bird Guide: " +
          (success
            ? "seekers succeeded; hiders must discard a card."
            : "seekers failed; hiders drew a card."),
        now,
      );
      return true;
    }
    if (data.accept) {
      e.stage = "verified";
      if (e.typeId === "lemon") e.until = now + 20 * minute;
      if (["sweet", "wordle"].includes(e.typeId)) e.done = true;
    } else {
      e.stage = "await-proof";
      delete e.proof;
    }
    return true;
  }
  need(p.team === "hider", "Only hiders manage the shared hand.");
  if (action === "discardCards") {
    need(!g.cast && !g.obligations.some(o => !o.done), "Finish the casting cost or required discard first.");
    need(Array.isArray(data.ids) && data.ids.length > 0 && new Set(data.ids).size === data.ids.length, "Select distinct cards to discard.");
    const cards = data.ids.map(id => g.cards.find(c => c.instanceId === id));
    need(cards.every(Boolean), "A selected card is no longer in the hand.");
    g.discard.push(...cards);
    g.cards = g.cards.filter(c => !data.ids.includes(c.instanceId));
    return true;
  }
  if (action === "payObligation") {
    const o = g.obligations.find((o) => o.id === data.id && !o.done);
    need(
      o && o.playerId === p.id,
      "The randomly selected hider must pay this cost.",
    );
    need(
      Array.isArray(data.ids) &&
        new Set(data.ids).size === o.count &&
        data.ids.length === o.count,
      "Select the required number of cards.",
    );
    const chosen = data.ids.map((id) =>
      g.cards.find((c) => c.instanceId === id && id !== g.cast?.cardInstanceId),
    );
    need(chosen.every(Boolean), "A selected card is unavailable.");
    g.discard.push(...chosen);
    g.cards = g.cards.filter((c) => !data.ids.includes(c.instanceId));
    o.done = true;
    return true;
  }
  if (action === "vetoQuestion") {
    const question = g.questions.find(q => q.id === data.id && q.answer === null && !q.vetoed && !q.retired);
    need(question, "This question is no longer open.");
    need(!g.cast || g.cast.typeId !== "veto", "A veto is already being cast in Cards.");
    const card = g.cards.find(c => c.id === "veto");
    need(card, "Your hand has no Veto a Question card.");
    g.cards = g.cards.filter(c => c.instanceId !== card.instanceId);
    g.discard.push(card);
    question.vetoed = true;
    question.vetoedAt = now;
    record(g, "The hiders vetoed a question.", now);
    return true;
  }
  if (action === "beginCast") {
    need(!g.cast, "Finish the current casting cost first.");
    need(
      !g.obligations.some((o) => !o.done),
      "Complete the required card discard first.",
    );
    const c = g.cards.find((c) => c.instanceId === data.cardId);
    need(c && CARD_BY_ID[c.id], "This card cannot be played.");
    if (c.id === "reward")
      need(g.cards.some(card => card.instanceId !== c.instanceId),
        "Plentiful Reward costs one other card. Draw another card before playing it.");
    if (c.id === "veto")
      need(
        g.questions.some((q) => q.answer === null && !q.vetoed && !q.retired),
        "There is no unanswered question to veto.",
      );
    if (c.id === "recycle")
      need(g.discard.length, "The discard pile is empty.");
    if (c.id === "home")
      need(
        farEnough(g, ctx, now),
        "This card requires fresh GPS and every seeker at least twice each hider’s current radius from its center.",
      );
    if (c.id === "move")checkMove(g,ctx,now);
    g.cast = {
      id: uid(),
      cardInstanceId: c.instanceId,
      typeId: c.id,
      playerId: picker(g),
      phase: "cost",
      at: now,
    };
    return true;
  }
  need(
    g.cast && g.cast.playerId === p.id,
    "The randomly selected hider must complete this casting cost.",
  );
  if (action === "cancelCast") {
    need(
      g.cast.phase === "cost",
      "Proof has already been submitted for review.",
    );
    g.cast = null;
    return true;
  }
  const cast = g.cast,
    c = g.cards.find((c) => c.instanceId === cast.cardInstanceId);
  need(
    c && cast.phase === "cost",
    "This card has already been paid or is under review.",
  );
  const payment = selectedPayment(g, c, data.ids || [], now);
  const externalProof=g.settings.photoUploads===false&&typeof data.externalProof==="string"?data.externalProof.trim().slice(0,240):"";
  if(c.cost.photo)need(typeof data.carBrand==="string"&&data.carBrand.trim(),"Enter the brand from your car photo.");
  if (c.cost.photo)
    need(externalProof || (
      data.media?.ownerId === p.id && data.media.mime.startsWith("image/")),
      "Provide your car brand and photo proof before casting.",
    );
  if (c.cost.video)
    need(
      data.media?.ownerId === p.id &&
        data.media.mime.startsWith("video/") &&
        data.media.duration > 0,
      "Upload your single bird video before casting.",
    );
  if (c.cost.wordle) {
    need(typeof data.won === "boolean", "Report your Wordle result.");
    if (!data.won) {
      spend(g, c, []);
      g.cast = null;
      record(g, "The hiders failed Wordle; the card had no effect.", now);
      return true;
    }
    need(
      (externalProof || (data.media?.ownerId === p.id && data.media.mime.startsWith("image/"))) &&
        String(data.word || "").trim().length >= 2,
      "Upload Wordle and found-item proof, and enter the word.",
    );
    cast.phase = "review";
    cast.paymentIds = data.ids || [];
    cast.input = {
      externalProof,
      media: data.media,
      word: String(data.word).slice(0, 40),
      dailyAlreadySolved: !!data.dailyAlreadySolved,
    };
    return true;
  }
  activate(g, c, cast, payment, {...data,externalProof}, now, ctx);
  return true;
}
