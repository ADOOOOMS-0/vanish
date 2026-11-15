import {insidePath, neighbourhoodAt} from './neighbourhoods.mjs';

const option = (id, label, category = id) => ({id, label, category});
export const QUESTION_LABELS = {
  radius: "Radius",
  thermometer: "Thermometer",
  matching: "Matching",
  measuring: "Measuring",
  tentacles: "Tentacles",
  photo: "Photo",
};

export const DEFAULT_QUESTION_RULES = {
  radius: {enabled:true, draw:3, pick:1, options:[]},
  thermometer: {enabled:true, draw:2, pick:1, options:[]},
  matching: {enabled:true, draw:2, pick:2, options:[
    option("quadrant", "Map quadrant", ""),
    option("neighbourhood", "Neighbourhood", ""),
    option("bus-line", "Bus line", ""),
    option("street-type", "Street type", ""),
  ]},
  measuring: {enabled:true, draw:3, pick:2, options:[
    option("coast", "Coast"),
    option("park", "Public park"),
    option("school", "School (excluding universities)"),
    option("grocery", "Grocery store"),
    option("tennis", "Tennis court"),
    option("starting-location", "Starting location", ""),
    option("library", "Library"),
  ]},
  tentacles: {enabled:true, draw:4, pick:2, options:[
    option("bus-stop", "Bus stop"),
    option("cafe", "Café"),
    option("fast-food", "Fast food restaurant"),
  ]},
  photo: {enabled:true, draw:1, pick:1, options:[
    option("sky", "The sky", ""),
    option("ground", "The ground", ""),
    option("surroundings", "Your surroundings", ""),
  ]},
};

const categories = new Set(Object.values(DEFAULT_QUESTION_RULES).flatMap(rule => rule.options.map(item => item.category)));
const need = (condition, message) => { if (!condition) throw new Error(message); };
const clean = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
const position = ({lat, lng}) => ({lat, lng});
const validPosition = value => !!value && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90
  && Number.isFinite(value.lng) && Math.abs(value.lng) <= 180;

function normalizeOption(item) {
  const id = clean(item?.id, 50);
  const label = clean(item?.label, 100);
  const category = ["pin","gas","municipality"].includes(item?.category) ? "" : item?.category ?? "";
  need(/^[a-zA-Z0-9_-]+$/.test(id) && label, "Give each question option a unique ID and label.");
  need(categories.has(category), "Choose a supported landmark category.");
  return {id, label, category};
}

export function normalizeQuestionRules(input = {}, radiusEnabled = true) {
  const rules = {};
  for (const [type, defaults] of Object.entries(DEFAULT_QUESTION_RULES)) {
    const rule = input?.[type];
    const draw = Number(rule?.draw ?? defaults.draw);
    const pick = Number(rule?.pick ?? defaults.pick);
    need(Number.isInteger(draw) && Number.isInteger(pick) && draw >= 0 && draw <= 10 && pick >= 0 && pick <= draw,
      "Question rewards must use whole numbers and keep no more cards than they draw, with up to 10 drawn.");
    let options = rule?.options ?? defaults.options;
    if (type === "measuring" && input.matching?.options?.some(item => item?.id === "park") &&
        Array.isArray(options) && options.length < 20 && !options.some(item => item?.id === "park")) {
      options = [...options, option("park", "Public park")];
    }
    need(Array.isArray(options) && options.length <= 20, "Use up to 20 options per question type.");
    const normalized = migrateOptions(type, options).map(normalizeOption);
    need(new Set(normalized.map(item => item.id)).size === normalized.length, "Question option IDs must be unique.");
    const enabled = typeof rule?.enabled === "boolean" ? rule.enabled : type !== "radius" || radiusEnabled !== false;
    rules[type] = {enabled, draw, pick, options:normalized};
  }
  return rules;
}

function migrateOptions(type, options) {
  if (type === "matching") {
    return options.filter(item => item?.category !== "park" && item?.id !== "park" && (item?.id !== "municipality" || !options.some(other => other?.id === "neighbourhood")))
      .map(item => item?.id === "municipality" ? option("neighbourhood", "Neighbourhood", "") : item);
  }
  options=options.filter(item=>item?.id!=="gathering"&&item?.category!=="gathering");
  if (type !== "tentacles") return options;
  const migrated = options.filter(item => item?.id !== "gas" && item?.category !== "gas");
  if (options.some(item => item?.id === "gas") && !migrated.some(item => item?.id === "cafe")) {
    migrated.push(option("cafe", "Café"));
  }
  return migrated;
}

export function getQuestionRules(game) {
  const rules = game.settings.questionRules;
  if (!rules) return normalizeQuestionRules({}, game.settings.radiusEnabled);
  return normalizeQuestionRules(rules, game.settings.radiusEnabled);
}

export function geoDistance(a, b) {
  const radians = Math.PI / 180;
  const dLat = (b.lat - a.lat) * radians;
  const dLng = (b.lng - a.lng) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - Math.min(h, 1)));
}

export function distanceToFeature(point, feature) {
  if (!feature.path?.length) return geoDistance(point, feature);
  if (feature.area && insidePath(point,feature.path)) return 0;
  const radians = Math.PI / 180;
  const northScale = 6371000 * radians;
  const eastScale = northScale * Math.cos(point.lat * radians);
  let nearest = Infinity;
  for (let i = 1; i < feature.path.length; i++) {
    const [latA, lngA] = feature.path[i - 1];
    const [latB, lngB] = feature.path[i];
    const x = (lngA - point.lng) * eastScale;
    const y = (latA - point.lat) * northScale;
    const dx = (lngB - lngA) * eastScale;
    const dy = (latB - latA) * northScale;
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(x + dx * t, y + dy * t));
  }
  return nearest;
}

export function nearestFeature(point, features = []) {
  let nearest = null;
  for (const feature of features) {
    const distance = distanceToFeature(point, feature);
    if (Number.isFinite(distance) && (!nearest || distance < nearest.distance)) nearest = {feature, distance};
  }
  return nearest;
}

export function quadrantFor(point, center) {
  return `${point.lat >= center.lat ? "N" : "S"}${point.lng >= center.lng ? "E" : "W"}`;
}

function fieldCenter(polygon) {
  const lat = polygon.map(point => point[0]);
  const lng = polygon.map(point => point[1]);
  return {lat:(Math.min(...lat) + Math.max(...lat)) / 2, lng:(Math.min(...lng) + Math.max(...lng)) / 2};
}

export function resolveQuestionOption(game, type, optionId, custom) {
  if (!Object.hasOwn(QUESTION_LABELS,type)) return null;
  const rule = getQuestionRules(game)[type];
  if (!rule) return null;
  const saved = rule.options.find(item => item.id === optionId);
  if (saved) return saved;
  const label = clean(typeof custom === "string" ? custom : custom?.label, 100);
  if (!label) return null;
  return normalizeOption({id:"custom", label});
}

function normalizeGeography(geo, maxFeatures = 160) {
  if (!Array.isArray(geo?.features)) return {features:[], complete:false};
  const features = [];
  const ids = new Set();
  const reportedUncertainty = geo.uncertaintyMeters ?? 0;
  const boundedUncertainty = Number.isFinite(reportedUncertainty) && reportedUncertainty >= 0 && reportedUncertainty <= 100;
  let complete = geo.complete === true && geo.features.length <= maxFeatures && boundedUncertainty;
  let pathPoints = 0;
  for (const item of geo.features.slice(0,maxFeatures)) {
    const id = clean(item?.id,100);
    const name = clean(item?.name,120);
    if (!id || !name || ids.has(id) || !validPosition(item)) {
      complete = false;
      continue;
    }
    let path;
    if (item.path) {
      if (!Array.isArray(item.path) || item.path.length < 2 || pathPoints + item.path.length > 1400
        || !item.path.every(point => Array.isArray(point) && validPosition({lat:point[0],lng:point[1]}))) {
        complete = false;
        continue;
      }
      path = item.path.map(point => [point[0],point[1]]);
      pathPoints += path.length;
    }
    features.push({id, name, ...position(item), ...(path ? {path, ...(item.area === true ? {area:true} : {})} : {})});
    ids.add(id);
  }
  return {
    features, complete,
    uncertaintyMeters:boundedUncertainty ? reportedUncertainty : 100,
    source:clean(geo.source,120), sourceUrl:clean(geo.sourceUrl,250),
  };
}

function geographyFor(game, question, selected, data) {
  const geo = selected.id === "starting-location" && game.roundStart
    ? {features:[{id:"starting-location",name:"Round starting location",...game.roundStart}],
       complete:true,fixedReference:true,source:"Round starting location"}
    : normalizeGeography(data.geo, question.type === "tentacles" ? 256 : 160);
  if (question.type === "tentacles") {
    geo.features = geo.features.filter(feature => distanceToFeature(question.center, feature) <= 1000);
  }
  return geo;
}

function createQuestion(game, player, type, data, now) {
  const rule = getQuestionRules(game)[type];
  const question = {
    id:crypto.randomUUID(), type, askedBy:player.id, askedName:player.name, at:now,
    center:position(player.pos), centerAccuracy:player.pos.accuracy, reward:{draw:rule.draw,pick:rule.pick},
    answer:null, history:[],
  };
  if (type === "radius") {
    const meters = Number(data.meters);
    need(Number.isFinite(meters) && meters >= 50 && meters <= 100000, "Choose a radius between 50 m and 100 km.");
    need(["inside","outside"].includes(data.relation), "Choose inside or outside.");
    return {...question, meters, relation:data.relation, prompt:`Are the hiders ${data.relation} this ${meters} m radius?`};
  }
  if (type === "thermometer") {
    const draft = game.thermometers?.[player.id];
    need(draft, "Record the thermometer starting point first.");
    const meters = geoDistance(draft.from, question.center);
    need(meters >= draft.meters, `Move at least ${draft.meters} m in a straight line from the thermometer start.`);
    return {...question, from:draft.from, fromAccuracy:draft.accuracy, meters, prompt:"Was the hunter hotter or colder at point B than point A?"};
  }
  const selected = resolveQuestionOption(game,type,data.optionId,data.custom);
  need(selected, "Choose a question option or enter your own.");
  const common = {...question, optionId:selected.id, label:selected.label, category:selected.category};
  if (type === "photo") {
    const {center, centerAccuracy, ...photo} = common;
    return {...photo, prompt:`Take a photo of: ${selected.label}`};
  }
  if (type === "matching") {
    if(selected.id==="bus-line")need(player.onTransit&&player.transitLine,"Board transit and enter your line before asking Bus line Matching.");
    const quadrantCenter = selected.id === "quadrant" ? fieldCenter(game.settings.polygon) : null;
    const geo = geographyFor(game,question,selected,data);
    const reference = nearestFeature(question.center,geo.features);
    const neighbourhood = selected.id === "neighbourhood" ? neighbourhoodAt(question.center) : null;
    if (selected.id === "neighbourhood") need(neighbourhood, "You must be inside one of the five mapped neighbourhoods.");
    const hunterValue = quadrantCenter ? quadrantFor(question.center,quadrantCenter) :
      neighbourhood?.name ?? (selected.id === "bus-line" ? player.transitLine : reference?.feature.name ?? clean(data.hunterValue,120));
    need(hunterValue, "Enter your own value for the matching question.");
    return {...common, hunterValue, geo, ...(quadrantCenter ? {quadrantCenter} : {}), ...(neighbourhood ? {neighbourhoodId:neighbourhood.id} : {}),
      prompt:`Is your ${selected.label.toLowerCase()} the same as mine? My answer is ${hunterValue}.`};
  }
  const geo = geographyFor(game,question,selected,data);
  if (type === "measuring") {
    const reference = nearestFeature(question.center,geo.features);
    const target = geo.fixedReference ? reference?.feature.name : `the nearest ${selected.label.toLowerCase()}`;
    return {...common, geo, hunterDistance:reference?.distance ?? null,
      prompt:`Compared with the hunter, are you closer to or farther from ${target}?`};
  }
  const manual = !selected.category;
  need(manual || geo.features.length > 0, "No mapped landmarks of that type are within 1 km of your location.");
  return {...common, geo, meters:1000, manual,
    prompt:`If you are within 1 km of the hunter, which ${manual ? "" : "listed "}${selected.label.toLowerCase()} is closest to you?`};
}

const activeQuestion = question => question.answer === null && !question.vetoed && !question.retired;
export function canUploadQuestionPhoto(game, player, questionId) {
  return player.team === "hider" && !player.caught && game.phase === "seeking" &&
    !game.pause && game.settings.photoUploads !== false &&
    game.questions.some(q => q.id === questionId && q.type === "photo" && activeQuestion(q));
}

export function photoReward(game, reward) {
  const radiusEntered = game.players.some(p => p.team === "hider" && p.radiusEntered);
  return {draw:Math.min(10, reward.draw + (radiusEntered && reward.draw > 0 ? 1 : 0)), pick:reward.pick};
}

function validateAsk(game, player, type, now, ctx) {
  need(player.team === "hunter" && game.phase === "seeking", "Hunters can ask questions during the hunt.");
  need(Object.hasOwn(QUESTION_LABELS,type), "Choose a supported question type.");
  need(getQuestionRules(game)[type].enabled, `${QUESTION_LABELS[type]} questions are disabled.`);
  const block = ctx.askBlocked(game,now);
  need(!block, block);
  need(!game.questions.some(activeQuestion), "Wait for the current question to be answered.");
  need(game.questions.length < 200, "This round has reached 200 questions.");
  need(ctx.fresh(player,now,ctx.gpsAccuracy), `${QUESTION_LABELS[type]} questions need a GPS fix from the last 30 seconds with accuracy of ${ctx.gpsAccuracy} m or better.`);
}

function normalizeAnswer(question, answer, confirmed) {
  const type = question.type ?? "radius";
  if (type === "radius") {
    need(typeof answer === "boolean" && confirmed === true, "Confirm your yes/no answer.");
    return answer;
  }
  need(confirmed === true, "Confirm your answer.");
  if (type === "matching") {
    const choice = typeof answer === "string" ? answer : answer?.choice;
    const message = clean(answer?.message,300);
    need(["same","different","custom","unknown"].includes(choice) && (choice !== "custom" || message), "Choose same, different, unsure, or enter a custom response.");
    return {choice,...(message ? {message} : {})};
  }
  if (type === "tentacles") {
    if (answer?.choice === "custom" && (question.manual || question.manual === undefined)) {
      const message = clean(answer.message,300);
      need(message, "Enter a place name.");
      return {choice:"custom",message};
    }
    need(answer === "outside" || answer === "unknown" || question.geo?.features?.some(feature => feature.id === answer), "Choose a listed place, N/A, or an unknown response.");
    return answer;
  }
  const choices = type === "thermometer" ? ["hotter","colder","equal","unknown"] : ["closer","farther","equal","unknown"];
  need(choices.includes(answer), "Choose a valid comparison.");
  return answer;
}

export function questionAction(game, player, action, data, now, ctx) {
  if (action === "cancelThermometer") {
    need(player.team === "hunter" && game.thermometers?.[player.id], "You have no thermometer reading to cancel.");
    delete game.thermometers[player.id];
    return true;
  }
  if (action === "beginThermometer") {
    validateAsk(game,player,"thermometer",now,ctx);
    game.thermometers ??= {};
    need(!game.thermometers[player.id], "Finish or cancel your current thermometer reading first.");
    const meters = Number(data.meters ?? 100);
    need(Number.isFinite(meters) && meters >= 10 && meters <= 50000, "Choose a minimum thermometer distance between 10 m and 50 km.");
    game.thermometers[player.id] = {from:position(player.pos),accuracy:player.pos.accuracy,meters};
    return true;
  }
  if (action === "ask" || action === "finishThermometer") {
    const type = action === "finishThermometer" ? "thermometer" : data.type ?? "radius";
    need(type !== "thermometer" || action === "finishThermometer", "Record two points with the thermometer controls.");
    validateAsk(game,player,type,now,ctx);
    const question = createQuestion(game,player,type,data,now);
    game.questions.push(question);
    if (type === "thermometer") delete game.thermometers[player.id];
    ctx.questionAsked(game,question,now);
    return true;
  }
  if (action === "answer") {
    need(player.team === "hider" && game.phase === "seeking", "Only hiders can answer during the hunt.");
    const question = game.questions.find(q => q.id === data.id);
    need(question, "Question not found.");
    need(question.answer === null, question.answeredById === player.id
      ? "Your response has already been recorded." : "This question has already been answered by another hider.");
    need(!question.vetoed && !question.retired, "This question is no longer active.");
    if (question.type === "photo") {
      need(!player.caught, "Only uncaught hiders can answer a photo question.");
      need(data.confirmed === true, "Confirm your answer.");
      if (data.answer === "unknown") {
        question.answer = {choice:"unknown"};
      } else {
        need(data.answer === "photo", "Choose a photo response or reply unable to take photo.");
        if (game.settings.photoUploads === false) {
          need(clean(data.note,300), "Send the photo outside the app and add a note before confirming.");
          question.answer = {choice:"photo", external:true};
        } else {
          const media = data.media;
          need(media?.ownerId === player.id && media?.questionId === question.id && media.mime?.startsWith("image/"),
            "Upload your own photo for this question before confirming.");
          question.answer = {choice:"photo",media};
        }
      }
    } else {
      question.answer = normalizeAnswer(question,data.answer,data.confirmed);
    }
    const note = clean(data.note, 300);
    if (note) question.answerNote = note;
    question.answeredAt = now;
    question.answeredBy = player.name;
    question.answeredById = player.id;
    ctx.questionAnswered(game,question,now);
    ctx.log(game,"question",`${player.name} answered a ${(question.type ?? "radius")} question.`,now);
    return true;
  }
  if (action === "editAnswer") {
    need(player.team === "hunter" && game.phase === "seeking", "Hunters can correct answers during the hunt.");
    const question = game.questions.find(q => q.id === data.id);
    need(question && question.answer !== null, "Answer not found.");
    need(question.type !== "photo", "Photo replies cannot be edited by hunters.");
    const answer = normalizeAnswer(question,data.answer,data.confirmed);
    question.history.push({answer:question.answer,at:now,by:player.name});
    question.answer = answer;
    ctx.log(game,"correction",`${player.name} corrected a ${question.type ?? "radius"} answer.`,now);
    return true;
  }
  return false;
}

export function hideQuestionLocations(question) {
  const {center,from,quadrantCenter,geo,...visible} = question;
  return visible;
}
