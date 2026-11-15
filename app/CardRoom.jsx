"use client";
import { useEffect, useRef, useState } from "react";
import { timeCardValue, CARD_BY_ID } from "../lib/cards.mjs";
import { compressProofVideo, MAX_PROOF_BYTES } from "./video-compression";
const duration = (ms) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};
const playerName = (g, id) =>
  g.players.find((p) => p.id === id)?.name || "Selected hider";

const summaries = {
  gamblers: "Seekers roll one die for their next steps, for 15 minutes.",
  lemon: "Seekers attach a lemon before asking another question.",
  sweet: "Photograph a car from a more expensive brand before asking again.",
  door: "Seekers roll before entering doorways for 20 minutes.",
  reward: "Hiders draw one extra card for each of the next 3 questions.",
  egg: "Seekers need an egg. Breaking it adds 20 minutes for hiders.",
  bound: "All hunters stay connected as one group for 20 minutes. A solo hunter holds a strap.",
  bird: "Seekers match your bird video length before asking again.",
  wordle: "Seekers solve a Wordle and find the item before boarding transit.",
  right: "Turn right or go straight for 15 minutes.",
  urban: "No hunter questions on transit. Hider radii shrink by 50 m.",
  home: "Expand hider radii by 25%, up to 1 km.",
  express: "Exit at the end of the line or one stop after leaving the playing field.",
  tourist: "Lock the seekers’ map and navigation for 20 minutes.",
  veto: "Cancel the current unanswered question.",
  discard1: "Trade 2 other cards for 3 draws.",
  discard2: "Trade 2 other cards for 3 draws.",
  move: "Relocate your zones while seekers freeze for 15 minutes.",
  recycle: "Recover one card from the discard pile.",
  swap: "Discard your hand and draw that many cards plus one.",
  expand: "Draw 1 card and add 1 shared hand slot for this round.",
};

export function castingCost(card) {
  const cost = card.cost || {};
  const parts = [];
  if (cost.hand) parts.push("Discard your hand");
  if (cost.dice) parts.push(cost.doubles?"Roll 2d6. Doubles cancel the curse.":"Roll 2d6. Double sixes give 15 minutes each; other doubles cancel.");
  if(cost.fives)parts.push("Discard two +5-minute or +5% bonuses");
  if(cost.powerups)parts.push("Discard one other Power-up");
  if(cost.critic)parts.push("Verify a 4.3+ rated place within 100 m of a hunter. All hunters must be at least 1 km from the hiders.");
  if(cost.radiusDistance)parts.push("Hunters must be at least twice each hider radius from its center");
  if (cost.curses)
    parts.push(`Discard ${cost.curses} other curse${cost.curses === 1 ? "" : "s"}`);
  if (cost.other || cost.discard)
    parts.push(
      `Discard ${cost.other || cost.discard} other card${(cost.other || cost.discard) === 1 ? "" : "s"}`,
    );
  if (cost.timeCards) parts.push("Discard a time bonus");
  if (cost.minutes) parts.push(`Discard ${cost.minutes} min in bonuses`);
  if (cost.photo) parts.push("Car photo");
  if (cost.video) parts.push("Bird video");
  if (cost.wordle) parts.push("Wordle and item proof");
  if (cost.freeQuestion) parts.push("Grant seekers one free question");
  if (cost.shrink) parts.push("Reduce hider radii by 50 m");
  return parts.join(" · ") || "No casting cost";
}

function effectTarget(type) {
  if (["reward", "home"].includes(type)) return "Hiders";
  if (type === "urban") return "Both teams";
  return "Seekers";
}
export function ProofViewer({ media, session }) {
  const [url, setUrl] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (!media) return null;
  if (media.sample)
    return (
      <p className="proof-view">
        Sample{" "}
        {media.mime.startsWith("video/")
          ? `video · ${media.duration.toFixed(2)} seconds`
          : "photo"}{" "}
        for this solo test.
      </p>
    );
  async function load() {
    setLoading(true);
    try {
      if (session.localProof) {
        const blob = session.getProof(media.id);
        if (!blob) throw new Error("This local proof is unavailable.");
        setUrl(URL.createObjectURL(blob));
        return;
      }
      const parts = [];
      for (let i = 0; i < Math.ceil(media.size / (3 * 1024 * 1024)); i++) {
        const r = await fetch(
          `/api/media?code=${session.code}&id=${media.id}&part=${i}`,
          { headers: { Authorization: `Bearer ${session.token}` } },
        );
        if (!r.ok) throw new Error("Proof is unavailable.");
        parts.push(await r.blob());
      }
      setUrl(URL.createObjectURL(new Blob(parts, { type: media.mime })));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="proof-view">
      {url ? (
        media.mime.startsWith("video/") ? (
          <video src={url} controls playsInline preload="metadata" />
        ) : (
          <img src={url} alt="Submitted task proof" />
        )
      ) : (
        <button className="secondary" onClick={load} disabled={loading}>
          {loading
            ? "Loading proof…"
            : "View submitted " +
              (media.mime.startsWith("video/") ? "video" : "photo")}
        </button>
      )}
      {media.duration > 0 && (
        <small>
          {session.localProof ? "Local video" : "Server-measured video"}:{" "}
          {media.duration.toFixed(2)} seconds
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
export function ProofUpload({
  session,
  kind = "photo",
  onUploaded,
  onUploading,
  questionId,
  collage = false,
}) {
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function upload(event) {
    const files = [...event.target.files];
    if (!files.length) return;
    setBusy(true);
    onUploading?.(true);
    setStatus("Preparing proof…");
    try {
      let file = files[0];
      if (kind === "photo") {
        const images = await Promise.all(
          (collage ? files.slice(0, 2) : files.slice(0, 1)).map((f) =>
            createImageBitmap(f),
          ),
        );
        if (collage && images.length !== 2)
          throw new Error(
            "Select two images: the completed puzzle and the found item.",
          );
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = images.reduce(
          (n, img) => n + Math.round((img.height * 1200) / img.width),
          0,
        );
        if (canvas.height > 5000) canvas.height = 5000;
        const ctx = canvas.getContext("2d");
        let y = 0;
        for (const img of images) {
          const height = Math.min(
            Math.round((img.height * 1200) / img.width),
            canvas.height - y,
          );
          ctx.drawImage(img, 0, y, 1200, height);
          y += height;
          img.close();
        }
        file = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.82),
        );
        if (!file) throw new Error("Could not prepare the photo.");
      } else {
        setStatus("Compressing video…");
        file = await compressProofVideo(file, progress => setStatus(`Compressing video… ${progress}%`));
      }
      if (file.size > MAX_PROOF_BYTES) throw new Error("Prepared proof exceeds the 24 MB upload limit.");
      if (session.localProof) {
        const result = await session.saveProof(file);
        onUploaded(result);
        setStatus("Proof ready on this device");
        return;
      }
      const request = async (url, options = {}) => {
        const r = await fetch(url, {
          ...options,
          headers: {
            Authorization: `Bearer ${session.token}`,
            ...options.headers,
          },
          signal: AbortSignal.timeout(60000),
        });
        const result = await r.json();
        if (!r.ok) throw new Error(result.error || "Upload failed.");
        return result;
      };
      const mime = (file.type || "video/mp4").split(";")[0];
      const start = await request(
        `/api/media?code=${session.code}&action=start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ size: file.size, mime, questionId }),
        },
      );
      const parts = Math.ceil(file.size / start.chunkSize);
      for (let i = 0; i < parts; i++) {
        setStatus(`Uploading proof ${i + 1}/${parts}…`);
        await request(
          `/api/media?code=${session.code}&id=${start.id}&part=${i}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: file.slice(i * start.chunkSize, (i + 1) * start.chunkSize),
          },
        );
      }
      setStatus("Checking file and video duration…");
      const result = await request(
        `/api/media?code=${session.code}&id=${start.id}&action=finish`,
        { method: "POST" },
      );
      onUploaded(result);
      setStatus(
        "Proof ready" +
          (result.duration ? ` · ${result.duration.toFixed(2)} seconds` : ""),
      );
    } catch (e) {
      setStatus(e.message);
    } finally {
      setBusy(false);
      onUploading?.(false);
      event.target.value = "";
    }
  }
  return (
    <div className="proof-upload">
      {session.localProof && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            onUploaded(session.sampleProof(kind));
            setStatus("Sample proof ready");
          }}
        >
          Use sample {kind}
        </button>
      )}
      {kind==="photo"&&!collage&&<label className="secondary">Take photo<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={upload}/></label>}
      <label className="secondary">
        {busy
          ? "Working…"
          : kind === "video"
            ? "Upload your single video attempt"
            : collage
              ? "Upload puzzle + found-item images"
              : "Upload photo"}
        <input
          type="file"
          accept={
            kind === "video"
              ? "video/mp4,video/webm,video/quicktime"
              : "image/*"
          }
          multiple={collage}
          disabled={busy}
          onChange={upload}
        />
      </label>
      <small>
        {status ||
          (kind === "video"
            ? "MP4, MOV or WebM · up to 24 MB · duration checked by the server"
            : collage
              ? "Select exactly two images; the app combines them for review."
              : "Photos are resized before uploading.")}
      </small>
    </div>
  );
}
function PaymentList({ cards, ids, setIds, disabled = false }) {
  return (
    <div className="payment-list">
      {cards.map((c) => (
        <label key={c.instanceId}>
          <input
            type="checkbox"
            checked={ids.includes(c.instanceId)}
            disabled={disabled}
            onChange={(e) =>
              setIds(
                e.target.checked
                  ? [...ids, c.instanceId]
                  : ids.filter((id) => id !== c.instanceId),
              )
            }
          />
          <span>
            {c.name}
            <small>{c.kind}</small>
          </span>
        </label>
      ))}
    </div>
  );
}
export default function CardRoom({ game, call, session, busy, now, timeZone }) {
  const me = game.players.find((p) => p.id === game.meId),
    hider = me.team === "hider",
    spectator = me.team === "spectator",
    hunter = me.team === "hunter";
  const [externalProof,setExternalProof]=useState(""),[carBrand,setCarBrand]=useState(""),[critic,setCritic]=useState({placeName:"",rating:"",lat:"",lng:""});
  const [ids, setIds] = useState([]),
    [obligationIds, setObligationIds] = useState([]),
    [media, setMedia] = useState(null),
    [word, setWord] = useState(""),
    [won, setWon] = useState(true),
    [already, setAlready] = useState(false),
    [recycleId, setRecycleId] = useState(""),
    [count, setCount] = useState(1),
    [door, setDoor] = useState(""),
    [proofs, setProofs] = useState({}),
    [confirmMoveUntil, setConfirmMoveUntil] = useState(null),
    [discardIds, setDiscardIds] = useState([]);
  const cast = game.cast,
    casting = cast && CARD_BY_ID[cast.typeId],
    chosen = cast?.playerId === me.id;
  const obligation = game.obligations?.find(
    (o) => !o.done && o.playerId === me.id,
  );
  const nextAction = useRef(null);
  useEffect(() => {
    setIds([]);
    setMedia(null);
    setExternalProof("");
    setCarBrand("");
    setCritic({placeName:"",rating:"",lat:"",lng:""});
    setWord("");
    setRecycleId("");
    setWon(true);
    nextAction.current?.scrollIntoView({ block: "nearest" });
  }, [cast?.id]);
  useEffect(() => {
    setObligationIds([]);
    if (obligation) nextAction.current?.scrollIntoView({ block: "nearest" });
  }, [obligation?.id]);
  const newestRoll=game.dice?.at(-1);
  const seenRoll=useRef(newestRoll?.id),[rolling,setRolling]=useState(null);
  useEffect(()=>{
    if(!newestRoll||seenRoll.current===newestRoll.id)return;
    seenRoll.current=newestRoll.id;
    setRolling(newestRoll);
    const timer=setTimeout(()=>setRolling(null),2000);
    return ()=>clearTimeout(timer);
  },[newestRoll?.id]);
  const hand = game.cards || [],
    cost = casting?.cost || {};
  const inHunt = game.phase === "seeking";
  const live = inHunt && !game.pause;
  const handLimit=game.handLimit??5;
  const canDiscard=hider&&live&&!cast&&!game.obligations?.some(o=>!o.done);
  const rewardCasting=cast?.typeId === "reward";
  const rewardCostReady=ids.length === 1 &&
    hand.some(card => card.instanceId === ids[0] && card.instanceId !== cast?.cardInstanceId);
  const effects = game.effects || [];
  const ended = (effect) =>
    !inHunt || effect.done || (effect.until && effect.until <= now);
  const activeEffects = effects.filter((effect) => !ended(effect));
  const resolvedEffects = effects.filter(ended);
  const movementCurse = activeEffects.find(
    (effect) => effect.typeId === "gamblers",
  );
  const lastMovement =
    movementCurse &&
    game.dice?.findLast(
      (roll) =>
        roll.kind === "movement" &&
        roll.playerId === me.id &&
        roll.at >= movementCurse.at,
    );
  const lastCastRoll = hider
    ? game.dice?.findLast(
      (roll) =>
        roll.team === "hider" && roll.purpose.includes("Gambler’s Feet casting cost"),
    ) : null;
  const castFailed = lastCastRoll?.values[0]===lastCastRoll?.values[1];
  async function paid() {
    const r = await call("payCast", {
      ids,
      mediaId: media?.id,
      word,
      won,
      dailyAlreadySolved: already,
      recycleId,
      externalProof,carBrand,
      ...(cost.critic?{...critic,rating:Number(critic.rating),lat:critic.lat.trim()?Number(critic.lat):null,lng:critic.lng.trim()?Number(critic.lng):null}:{}),
    });
    if (r) {
      setIds([]);
      setMedia(null);
    }
  }
  return (
    <div className="card-room">
      {rolling&&<div className="dice-animation" role="status" aria-label="Rolling dice">
        {rolling.values.map((_,index)=><span className="die" key={index}>⚄</span>)} Rolling…
      </div>}
      <h2>
        {spectator ? "All hands" : "Action cards"}
        <span>.</span>
      </h2>
      <div className="cards-role">
        <span className="role-chip">
          {hider
            ? "Hider"
            : hunter
              ? "Seeker"
              : spectator
                ? "Spectator"
                : "Waiting for role"}
        </span>
        <p>
          {hider
            ? "Choose a card from your hand. The casting cost is what your team must complete before the effect starts. Time bonuses add to your hiding score."
            : spectator
              ? "Follow both teams’ cards and effects in read-only view."
              : hunter
                ? "Check active effects for your next action. Hiders pay the casting costs."
                : "The host assigns your role."}
        </p>
      </div>
      {spectator && (
        <div className="spectator-note">
          Spectator · all locations and cards visible · read-only
        </div>
      )}
      {(hider || spectator) && <div className="bonus-strip">
        <strong>+{Math.round((game.flatBonus || 0) / 60000)} min</strong>
        <span>
          Hiders’ hiding score bonuses ·{" "}
          {(game.percentBonuses || []).map((p) => "+" + p + "%").join(", ") ||
            "No percentage bonuses"}
        </span>
      </div>}
      {lastCastRoll && rolling?.id!==lastCastRoll.id && (
        <div className="task-box cast-result" role="status">
          <strong>
            Gambler’s Feet casting roll · {lastCastRoll.values.join(" and ")}
          </strong>
          <p>
            {castFailed
              ? "Doubles were rolled. The card was spent and no curse started."
              : "The curse activated. Only seekers roll for their steps."}
          </p>
        </div>
      )}
      {movementCurse && hunter && (
        <section
          className="task-box movement-task"
          aria-label="Gambler’s Feet movement"
        >
          <strong>Your action · Roll for steps</strong>
          <p>
            Roll one die before moving. Take up to the number of steps shown,
            then roll again whenever you need to move.
          </p>
          <div className="movement-controls">
            <button
              className="primary"
              disabled={busy}
              onClick={() => call("rollSteps")}
            >
              Roll 1d6 for steps
            </button>
            {lastMovement && rolling?.id!==lastMovement.id && (
              <strong className="step-result" role="status">
                {lastMovement.values[0]}{" "}
                {lastMovement.values[0] === 1 ? "step" : "steps"}
              </strong>
            )}
          </div>
        </section>
      )}
      {game.move?.endedEarly && <div className="task-box">MOVE ended early. The hunt has resumed.</div>}
      {game.move && !game.move.done && (
        <div className="task-box">
          <strong>MOVE · {duration(game.move.until - now)}</strong>
          <p>
            Seekers must stay still until the timer ends or a hider ends MOVE.
          </p>
          {game.move.oldAnchors.map((a, i) => (
            <small key={i}>
              Old {a.name} zone: {a.lat.toFixed(5)}, {a.lng.toFixed(5)}
            </small>
          ))}
          {hider && !me.caught && (confirmMoveUntil === game.move.until ? (
            <>
              <p>End MOVE for the hider team? New zones will use your last synced locations and seekers can move immediately.</p>
              <div className="answer-buttons">
                <button className="secondary" disabled={busy} onClick={() => setConfirmMoveUntil(null)}>Keep moving</button>
                <button className="primary" disabled={busy} onClick={async () => {
                  if (await call("endMove", { until: confirmMoveUntil, confirmed: true })) setConfirmMoveUntil(null);
                }}>Confirm end MOVE</button>
              </div>
            </>
          ) : (
            <button className="secondary" disabled={busy} onClick={() => setConfirmMoveUntil(game.move.until)}>End MOVE early</button>
          ))}
        </div>
      )}
      {game.costReview && hunter && (
        <div className="task-box">
          <strong>Verify hiders’ casting proof</strong>
          <p>
            {game.costReview.puzzle}: “{game.costReview.word}”. Confirm the
            puzzle was solved and the item was found in their zone. The curse is
            not active yet.
          </p>
          {game.costReview.externalProof&&<p>{game.costReview.externalProof}</p>}
          <ProofViewer media={game.costReview.media} session={session} />
          <div className="answer-buttons">
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                call("reviewProof", {
                  castId: game.costReview.id,
                  accept: false,
                })
              }
            >
              Reject
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                call("reviewProof", {
                  castId: game.costReview.id,
                  accept: true,
                })
              }
            >
              Approve cost
            </button>
          </div>
        </div>
      )}
      {obligation && (
        <div className="task-box" ref={nextAction}>
          <strong>Required discard · {obligation.source}</strong>
          <p>
            You were randomly selected. Discard {obligation.count} card(s) to
            finish this effect.
          </p>
          <PaymentList
            cards={hand.filter((c) => c.instanceId !== cast?.cardInstanceId)}
            ids={obligationIds}
            setIds={setObligationIds}
          />
          <button
            className="primary"
            disabled={busy || obligationIds.length !== obligation.count}
            onClick={() => call("payObligation", { id: obligation.id, ids: obligationIds })}
          >
            Discard selected cards
          </button>
        </div>
      )}
      {cast && (
        <div
          className="task-box casting"
          ref={!obligation ? nextAction : undefined}
        >
          <span className="overline">{casting?.category === "time" ? "HIDER TIME BONUS" : "BEFORE ACTIVATION · HIDER CASTING COST"}</span>
          <h3>{casting?.name}</h3>
          <p>
            {casting?.category === "time"
              ? `${playerName(game, cast.playerId)} confirms the bonus to add it to the hiders’ hiding score.`
              : `${playerName(game, cast.playerId)} must complete the casting cost before this card takes effect.`}
          </p>
          {cast.phase === "review" ? (
            <p>
              Waiting for seekers to verify the Wordle proof. This curse has not
              been broadcast.
            </p>
          ) : chosen && live ? (
            <>
              {cost.hand ? (
                <p>
                  Your entire hand, including this card, will be discarded
                  automatically.
                </p>
              ) : (
                <>
                  {(cost.discard ||
                    cost.other ||
                    cost.curses ||
                    cost.timeCards || cost.fives || cost.powerups ||
                    cost.minutes) && (
                    <>
                      <p>
                        {cost.curses
                          ? `Discard ${cost.curses} other curse card(s). `
                          : ""}
                        {cost.timeCards ? "Discard a time bonus card. " : ""}
                        {cost.minutes
                          ? `Discard at least ${cost.minutes} minutes in time bonuses. Percentage cards use the current score including bonuses. `
                          : ""}
                        {rewardCasting
                          ? "Select one other card below, then activate Plentiful Reward."
                          : cost.discard || cost.other
                            ? `Select ${cost.discard || cost.other} other card(s).`
                            : ""}
                      </p>
                      <p className="micro left">The card you are playing is spent separately and cannot count toward this prerequisite.</p>
                      <PaymentList
                        cards={hand.filter(
                          (c) => c.instanceId !== cast.cardInstanceId && (!cost.fives || ["time5","percent5"].includes(c.id)) && (!cost.powerups || c.category==="wild") && (!cost.minutes || c.category==="time"),
                        )}
                        ids={ids}
                        setIds={rewardCasting ? selected => setIds(selected.slice(-1)) : setIds}
                      />
                    </>
                  )}
                </>
              )}
              {cost.dice && (
                <p>
                  {cost.doubles?"Roll two dice. Doubles spend the card without starting the curse. Only hunters roll for steps.":"Roll two dice. The sum is minutes per partner. On a 7, only one partner goes. Double sixes give 15 minutes each; other doubles cancel."}
                </p>
              )}
              {cost.freeQuestion && (
                <p>
                  The hunters’ next question will automatically be free: no
                  standard card draw.
                </p>
              )}
              {cost.shrink && <p>Your team’s wander radii will shrink by 50 m.</p>}
              {cost.radiusDistance && (
                <p>
                  The server checks every hunter is at least twice each hiding radius from its centre using fresh GPS.
                </p>
              )}
              {cost.fives&&<p>Choose two +5-minute or +5% bonuses.</p>}
              {cost.powerups&&<p>Choose one other Power-up.</p>}
              {cost.minutes&&<p>Selected value: {(hand.filter(card=>ids.includes(card.instanceId)).reduce((sum,card)=>sum+timeCardValue(card,game.adjustedTime),0)/60000).toFixed(1)} min</p>}
              {cost.critic&&<div className="task-box"><p>Verify a Google rating and enter the location’s public coordinates. The app checks the distances privately.</p>
                {Object.entries({placeName:"Place name",rating:"Google rating",lat:"Latitude",lng:"Longitude"}).map(([key,label])=><label key={key}>{label}
                  <input value={critic[key]} inputMode={key==="placeName"?"text":"decimal"} onChange={event=>setCritic(previous=>({...previous,[key]:event.target.value}))}/>
                </label>)}</div>}
              {cost.photo&&<label>Car brand<input maxLength={50} value={carBrand} onChange={event=>setCarBrand(event.target.value)}/></label>}
              {(cost.photo||cost.wordle&&won)&&game.settings?.photoUploads===false&&<label>External photo proof note<input maxLength={240} value={externalProof} onChange={event=>setExternalProof(event.target.value)}/></label>}
              {(cost.video || cost.photo&&game.settings?.photoUploads!==false) && (
                <ProofUpload
                  session={session}
                  kind={cost.video ? "video" : "photo"}
                  onUploaded={setMedia}
                />
              )}
              {cost.wordle && (
                <>
                  <p>
                    Solve the daily Wordle honestly. If already solved, use the
                    FIRST puzzle on{" "}
                    <a
                      href="https://wordleunlimited.com/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Wordle Unlimited
                    </a>
                    . Find the solved word/item in your hiding zone.
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={already}
                      onChange={(e) => setAlready(e.target.checked)}
                    />{" "}
                    We already solved today’s Wordle
                  </label>
                  <label>
                    Wordle result
                    <select
                      value={String(won)}
                      onChange={(e) => setWon(e.target.value === "true")}
                    >
                      <option value="true">Solved and found item</option>
                      <option value="false">
                        Failed — consume card with no effect
                      </option>
                    </select>
                  </label>
                  {won && (
                    <>
                      <input
                        placeholder="Solved word/item"
                        value={word}
                        onChange={(e) => setWord(e.target.value)}
                        maxLength={40}
                      />
                      {game.settings?.photoUploads!==false&&<ProofUpload session={session} collage onUploaded={setMedia}/>}
                    </>
                  )}
                </>
              )}
              {casting?.id === "recycle" && (
                <label>
                  Card to recycle
                  <select
                    value={recycleId}
                    onChange={(e) => setRecycleId(e.target.value)}
                  >
                    <option value="">Choose a discarded card</option>
                    {game.discard.map((c) => (
                      <option value={c.instanceId} key={c.instanceId}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button className="primary" disabled={busy || (rewardCasting && !rewardCostReady) || (cost.photo&&!carBrand.trim())} onClick={paid}>
                {cost.wordle && won
                  ? "Submit casting proof"
                  : casting?.category === "time" ? "Add to hiders’ hiding score" : "Complete cost & activate"}
              </button>
              <button
                className="text-button"
                onClick={() => call("cancelCast")}
                disabled={busy}
              >
                Cancel before paying
              </button>
            </>
          ) : (
            <p>
              {spectator
                ? "You can observe this casting cost."
                : "Your teammate must complete this casting cost on their device."}
            </p>
          )}
        </div>
      )}
      {(hider || spectator) && (
        <>
          <div className="section-label">
            SHARED HAND{" "}
            <span>
              {hand.length}/{handLimit} cards · {game.pileCount} in deck
            </span>
          </div>
          {hand.length>handLimit&&<div className="task-box" role="alert"><strong>Hand limit exceeded by {hand.length-handLimit}</strong><p>Use cards or select cards below to discard. Resolve this before keeping another question reward.</p></div>}
          {canDiscard&&hand.length>0&&<button className="secondary" disabled={busy||!discardIds.length} onClick={async()=>{
            if(await call("discardCards",{ids:discardIds}))setDiscardIds([]);
          }}>Discard selected ({discardIds.length})</button>}
          {!hand.length && (
            <p className="body-copy">
              Answer a paid question to earn a card reward.
            </p>
          )}
          <div className="hand-grid">
            {hand.map((c) => (
              <article className={"hand-card " + c.color} key={c.instanceId}>
                {canDiscard&&<label className="hand-discard"><input type="checkbox" checked={discardIds.includes(c.instanceId)} onChange={e=>setDiscardIds(e.target.checked?[...discardIds,c.instanceId]:discardIds.filter(id=>id!==c.instanceId))}/>Select to discard</label>}
                <div className="card-kicker">
                  <span aria-hidden="true">{c.symbol}</span>
                <span className="overline">{c.category === "time" ? "Hider time bonus" : c.kind}</span>
                </div>
                <h3>{c.name}</h3>
                <p>{summaries[c.id] || c.text}</p>
              <small className="cost-summary">{c.category === "time" ? "Adds to the hiders’ hiding score when used" : `Hider prerequisite · ${castingCost(c)}`}</small>
                {summaries[c.id] && (
                  <details>
                    <summary>Full rules</summary>
                    <p>{CARD_BY_ID[c.id]?.text??c.text}</p>
                  </details>
                )}
                {hider && live && c.id === "reward" && hand.length === 1 &&
                  <p className="micro left">Draw another card before playing Plentiful Reward.</p>}
                {hider && live && (
                  <button
                    className="secondary"
                    disabled={
                      busy || !!cast || (c.id === "reward" && hand.length === 1) || game.obligations?.some((o) => !o.done)
                    }
                    onClick={() => call("beginCast", { cardId: c.instanceId })}
                    aria-label={`Play ${c.name}`}
                  >
                    Play card
                  </button>
                )}
              </article>
            ))}
          </div>
          <details>
            <summary>Discard pile · {game.discard?.length || 0} cards</summary>
            {game.discard?.map((c) => (
              <p className="discard-row" key={c.instanceId}>
                {c.name}
              </p>
            ))}
          </details>
        </>
      )}
      {spectator && (
        <details>
          <summary>Draws and pending costs</summary>
          {game.draws?.map((draw) => (
            <p key={draw.id}>
              {playerName(game, draw.playerId)}:{" "}
              {draw.options
                .map((c, i) => c.name + (draw.chosen === i ? " (kept)" : ""))
                .join(", ")}
            </p>
          ))}
          {game.obligations
            ?.filter((o) => !o.done)
            .map((o) => (
              <p key={o.id}>
                {playerName(game, o.playerId)} must discard {o.count} card(s)
                for {o.source}.
              </p>
            ))}
        </details>
      )}
      <div className="section-label">
        ACTIVE EFFECTS <span>{activeEffects.length}</span>
      </div>
      {!activeEffects.length && <p className="body-copy">No active effects.</p>}
      {[...activeEffects, ...resolvedEffects].map((e) => {
        const resolved = ended(e);
        const Effect = resolved ? "details" : "article";
        const Heading = resolved ? "summary" : "div";
        const status = resolved
          ? "Ended"
          : e.until
            ? duration(e.until - now) + " left"
            : e.stage === "review"
              ? "Hiders review proof"
              : e.stage === "await-proof"
                ? "Seeker action needed"
                : "Active";
        return (
          <Effect
            className={"effect-card " + (resolved ? "done" : "")}
            key={e.id}
          >
            <Heading className="effect-heading">
              <div>
                <span className="overline">
                  Affects {effectTarget(e.typeId)}
                </span>
                <h3>{e.name}</h3>
              </div>
              <span className="effect-status">{status}</span>
            </Heading>
            <p>{CARD_BY_ID[e.typeId]?.text??e.text}</p>
            {e.typeId === "reward" && (
              <small>{e.remaining} question(s) remaining</small>
            )}
            {e.dice && !rolling && <p>Casting roll: {e.dice.join(" + ")}</p>}
            {e.typeId==="blind"&&<p>{e.minutes} minutes per partner · {e.onePartner?"one partner only":"switch roles after the first turn"}</p>}
            {e.carBrand&&<p>Hiders’ car brand: {e.carBrand}</p>}
            {e.externalProof&&<p>Hider proof note: {e.externalProof}</p>}
            {e.typeId === "bird" && (
              <p>
                Target: {e.targetSeconds.toFixed(2)} seconds (maximum 5 minutes)
              </p>
            )}
            {e.word && <p>Hiders’ solved word: {e.word}</p>}
            <ProofViewer media={e.media} session={session} />
            {e.proof && (
              <>
                <p>
                  Proof from {e.proof.by}
                  {e.proof.word ? `: ${e.proof.word}` : ""}
                </p>
                {e.proof.carBrand&&<p>Hunter car brand: {e.proof.carBrand}</p>}
                {e.proof.external&&<p>External proof: {e.proof.external}</p>}
                <ProofViewer media={e.proof.media} session={session} />
              </>
            )}
            {live &&
              !resolved &&
              hunter &&
              e.stage === "await-proof" &&
              ["lemon", "sweet", "egg", "bird", "wordle"].includes(
                e.typeId,
              ) && (
                <>
                  <p>
                    {e.typeId === "wordle"
                      ? "Win a non-daily Wordle and find that word/item before boarding transit."
                      : "Upload proof to unlock questions."}
                  </p>
                  {e.typeId === "wordle" && (
                    <input
                      placeholder="Solved word/item"
                      value={proofs[e.id]?.word || ""}
                      onChange={(event) =>
                        setProofs({
                          ...proofs,
                          [e.id]: { ...proofs[e.id], word: event.target.value },
                        })
                      }
                    />
                  )}
                  {e.typeId==="sweet"&&<label>Car brand<input maxLength={50} value={proofs[e.id]?.carBrand||""} onChange={event=>setProofs({...proofs,[e.id]:{...proofs[e.id],carBrand:event.target.value}})}/></label>}
                  {game.settings?.photoUploads===false&&e.typeId!=="bird"?
                    <label>External photo proof note<input maxLength={240} value={proofs[e.id]?.external||""} onChange={event=>setProofs({...proofs,[e.id]:{...proofs[e.id],external:event.target.value}})}/></label>:
                    <ProofUpload
                    session={session}
                    kind={e.typeId === "bird" ? "video" : "photo"}
                    collage={e.typeId === "wordle"}
                    onUploaded={(media) => {
                      setProofs((x) => ({
                        ...x,
                        [e.id]: { ...x[e.id], media },
                      }));
                    }}
                  />}
                  <button
                    className="primary"
                    disabled={busy || (e.typeId==="sweet"&&!proofs[e.id]?.carBrand?.trim()) || !(game.settings?.photoUploads===false&&e.typeId!=="bird"?proofs[e.id]?.external?.trim():proofs[e.id]?.media)}
                    onClick={() =>
                      call("submitProof", {
                        effectId: e.id,
                        mediaId: proofs[e.id]?.media?.id,
                        externalProof:proofs[e.id]?.external, carBrand:proofs[e.id]?.carBrand,
                        word: proofs[e.id]?.word,
                      })
                    }
                  >
                    Submit proof for review
                  </button>
                  {e.typeId === "wordle" && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Confirm the Wordle attempt failed? Questions will be blocked for 15 minutes.",
                          )
                        )
                          call("wordleFailed", { effectId: e.id });
                      }}
                    >
                      Report failed Wordle
                    </button>
                  )}
                </>
              )}
            {live && !resolved && hider && e.stage === "review" && (
              <>
                <p>
                  Verify the physical task shown in the proof.{" "}
                  {e.typeId === "bird"
                    ? "The server compares both video lengths after your review."
                    : ""}
                </p>
                <div className="answer-buttons">
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      call("reviewProof", { effectId: e.id, accept: false })
                    }
                  >
                    Reject proof
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      call("reviewProof", { effectId: e.id, accept: true })
                    }
                  >
                    Approve proof
                  </button>
                </div>
              </>
            )}
            {live &&
              !resolved &&
              hunter &&
              e.typeId === "egg" &&
              e.stage === "verified" && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Confirm the egg broke? Hiders receive 20 minutes and you must acquire a replacement.",
                      )
                    )
                      call("eggBroken", { effectId: e.id, confirmed: true });
                  }}
                >
                  Report broken egg
                </button>
              )}
            {e.typeId==="critic"&&!resolved&&<>
              {e.guess&&<p>Hunter’s guess: {e.guess}</p>}
              {e.penaltyUntil>now&&<p>Retry in {duration(e.penaltyUntil-now)}</p>}
              {live&&hunter&&e.stage==="await-guess"&&<><label>Place guessed<input maxLength={120} value={proofs[e.id]?.placeName||""}
                onChange={event=>setProofs({...proofs,[e.id]:{placeName:event.target.value}})}/></label>
                <button className="secondary" disabled={busy||e.penaltyUntil>now||!proofs[e.id]?.placeName?.trim()}
                  onClick={()=>call("criticGuess",{effectId:e.id,placeName:proofs[e.id].placeName})}>Send guess</button></>}
              {live&&hider&&e.stage==="review"&&<><label>Verified Google rating<input type="number" min={0} max={5} step={.1} value={proofs[e.id]?.rating??""}
                onChange={event=>setProofs({...proofs,[e.id]:{rating:event.target.value}})}/></label>
                <button className="secondary" disabled={busy||!proofs[e.id]?.rating}
                  onClick={()=>call("criticReview",{effectId:e.id,rating:Number(proofs[e.id].rating)})}>Verify rating</button></>}
            </>}
            {live && !resolved && hunter && e.typeId === "door" && (
              <>
                <input
                  value={door}
                  maxLength={100}
                  onChange={(event) => setDoor(event.target.value)}
                  placeholder="Unique doorway name / address"
                />
                <button
                  className="primary"
                  disabled={busy || !door.trim()}
                  onClick={() => call("doorRoll", { effectId: e.id, door })}
                >
                  Roll 2d6 for this doorway
                </button>
                {Object.entries(e.doors || {}).map(([name, result]) => (
                  <p key={name}>
                    {name}: {rolling?.purpose===("Door: "+name)?"Rolling…":result.values.join(" + ")} ·{" "}
                    {result.allowed ? "Entry allowed" : "Entry blocked"} · retry{" "}
                    {result.retryAt > now
                      ? "in " + duration(result.retryAt - now)
                      : "now"}
                  </p>
                ))}
              </>
            )}
            {e.result && (
              <p className="result-note">
                {e.result.success ? "Seekers succeeded" : "Seekers failed"} ·
                seeker {e.result.seekerSeconds.toFixed(2)} s / target{" "}
                {e.result.targetSeconds.toFixed(2)} s
              </p>
            )}
          </Effect>
        );
      })}
      <details className="dice-box">
        <summary>Roll history and optional dice</summary>
        {(hunter || hider) && live && (
          <div className="dice-controls">
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              <option value={1}>1 die</option>
              <option value={2}>2 dice</option>
            </select>
            <button
              className="primary"
              disabled={busy}
              onClick={() => call("rollDice", { count })}
            >
              Roll general dice
            </button>
          </div>
        )}
        {[...(game.dice || [])].reverse().map((d) => (
          <div className="dice-row" key={d.id}>
            <div>
              {d.values.map((value, i) => (
                <b className="die" key={i}>
                  {rolling?.id===d.id?"…":value}
                </b>
              ))}
            </div>
            <small>
              {d.by} · {d.team === "hunter" ? "Seeker" : "Hider"} · {d.purpose}
              <br />
              {new Date(d.at).toLocaleTimeString([], { timeZone })}
            </small>
          </div>
        ))}
      </details>
    </div>
  );
}
