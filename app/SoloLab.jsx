"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, FlaskConical, Layers3, MapPin } from "lucide-react";
import { CARD_TYPES } from "../lib/cards.mjs";
import {
  createSolo,
  loadSoloCard,
  moveSoloPlayer,
  soloAction,
  soloView,
} from "../lib/solo.mjs";
import { videoDuration } from "../lib/media-duration.mjs";
import CardRoom, {castingCost} from "./CardRoom";
import ActionAlerts from "./ActionAlerts";
import FieldMap from "./Map";
import QuestionRadius from "./QuestionRadius";

export default function SoloLab({ name, onClose, timeZone }) {
  const model = useRef(null);
  if (!model.current) model.current = createSolo(name);
  const lastTick = useRef(performance.now());
  const proofs = useRef(new Map());
  const [team, setTeam] = useState("hider");
  const [tab, setTab] = useState("cards");
  const [game, setGame] = useState(() => soloView(model.current, "hider"));
  const [selectedCard, setSelectedCard] = useState(CARD_TYPES[0].id);
  const [seconds, setSeconds] = useState(30);
  const [minutes, setMinutes] = useState(5);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState(0);
  const [placement, setPlacement] = useState(null);
  const placementMap = useRef(null);
  useEffect(()=>{
    if(placement && window.innerWidth<=800)placementMap.current?.scrollIntoView({block:"start"});
  },[placement]);

  function openTab(next) {
    setPlacement(null);
    setTab(next);
  }

  function placePlayer([lat,lng]) {
    try {
      const elapsed=Math.floor(performance.now()-lastTick.current);
      const next=moveSoloPlayer(model.current,placement,{lat,lng},elapsed);
      lastTick.current+=elapsed;
      update(next);
      setPlacement(null);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  function update(next, role = team) {
    model.current = next;
    setGame(soloView(next, role));
  }

  function runAction(
    action,
    data = {},
    extraTime = 0,
    start = model.current,
    role = team,
  ) {
    const elapsed = Math.floor(performance.now() - lastTick.current);
    const next = soloAction(start, role, action, data, elapsed + extraTime);
    lastTick.current += elapsed;
    update(next, role);
  }

  useEffect(() => {
    const timer = setInterval(() => {
      if (model.current.game.phase === "seeking") runAction("poll");
    }, 500);
    return () => clearInterval(timer);
  }, [team]);

  async function call(action, data = {}) {
    try {
      const input = { ...data, media: proofs.current.get(data.mediaId)?.meta };
      runAction(action, input);
      setError("");
      return true;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }

  function reset(withCard, cardId = selectedCard) {
    proofs.current.clear();
    const next = withCard ? loadSoloCard(name, cardId) : createSolo(name);
    setTeam("hider");
    openTab("cards");
    setScenario((value) => value + 1);
    lastTick.current = performance.now();
    setError("");
    update(next, "hider");
  }

  const player = game.players.find((p) => p.id === game.meId);
  const pendingQuestion = game.questions.find(
    (q) => q.answer === null && !q.vetoed && !q.retired,
  );
  const locked = game.mapLockedUntil > game.serverNow;
  const session = {
    localProof: true,
    getProof: (id) => proofs.current.get(id)?.blob,
    sampleProof: (kind) =>
      storeProof(
        null,
        kind === "video" ? "video/mp4" : "image/jpeg",
        kind === "video" ? seconds : 0,
      ),
    async saveProof(file) {
      const mime = file.type.split(";")[0];
      const duration = mime.startsWith("video/")
        ? videoDuration(await file.arrayBuffer(), mime)
        : 0;
      if (mime.startsWith("video/") && !(duration > 0))
        throw new Error(
          "Could not read the video duration. Try an MP4, MOV or WebM file.",
        );
      return storeProof(file, mime, duration);
    },
  };

  function storeProof(blob, mime, duration) {
    const meta = {
      id: crypto.randomUUID(),
      ownerId: player.id,
      team,
      mime,
      duration,
      size: blob?.size || 0,
      sample: !blob,
    };
    proofs.current.set(meta.id, { meta, blob });
    return meta;
  }

  function advance() {
    try {
      runAction("poll", {}, minutes * 60000);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="app solo-app">
      <ActionAlerts key={scenario+"-"+team} game={game} call={call} onNavigate={openTab} timeZone={timeZone}/>
      <header className="topbar">
        <span className="brand">
          <FlaskConical size={22} /> Solo test
        </span>
        <div className="top-actions">
          <button className="text-button" onClick={onClose}>
            <ArrowLeft size={16} /> Exit test
          </button>
        </div>
      </header>
      <div className={"workspace " + (tab !== "field" ? "no-map" : "")}>
        <nav className="rail" aria-label="Solo test navigation">
          <div className="rail-main">
            <button
              className={"rail-item " + (tab === "field" ? "active" : "")}
              onClick={() => openTab("field")}
            >
              <MapPin size={20} />
              Field
            </button>
            <button
              className={"rail-item " + (tab === "cards" ? "active" : "")}
              onClick={() => openTab("cards")}
            >
              <Layers3 size={20} />
              Cards
            </button>
            <button className={"rail-item " + (tab === "deck" ? "active" : "")} onClick={() => openTab("deck")}>
              <BookOpen size={20} />
              Deck
            </button>
          </div>
        </nav>
        <section className="control-panel">
          <div className="panel-content">
            <div className="eyebrow">SOLO TEST · PRIVATE TO THIS DEVICE</div>
            <div className="task-box solo-controls">
              <div className="solo-start-row">
                <label>
                  Card to test
                  <select
                    value={selectedCard}
                    onChange={(event) => setSelectedCard(event.target.value)}
                  >
                    {CARD_TYPES.map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="primary" onClick={() => reset(true)}>
                  Load card
                </button>
              </div>
              <p>
                Load a card and its payment cards, then play it as the hider.
                Switch to seeker to try the effect. The test clock runs
                automatically.
              </p>
              <label>
                Play as
                <select
                  value={team}
                  onChange={(event) => {
                    const role = event.target.value;
                    setTeam(role);
                    runAction("poll", {}, 0, model.current, role);
                    setError("");
                  }}
                >
                  <option value="hider">Hider</option>
                  <option value="hunter">Hunter</option>
                </select>
              </label>
              <details className="solo-options">
                <summary>Clock and scenario controls</summary>
                <div className="form-grid">
                  <label>
                    Advance minutes
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={minutes}
                      onChange={(event) =>
                        setMinutes(Number(event.target.value))
                      }
                    />
                  </label>
                  <label>
                    Sample video seconds
                    <input
                      type="number"
                      min="1"
                      max="600"
                      value={seconds}
                      onChange={(event) =>
                        setSeconds(
                          Math.min(
                            600,
                            Math.max(1, Number(event.target.value)),
                          ),
                        )
                      }
                    />
                  </label>
                </div>
                <button
                  className="secondary"
                  disabled={!(minutes >= 1 && minutes <= 60)}
                  onClick={advance}
                >
                  Advance test clock
                </button>
                <button className="secondary" onClick={() => reset(false)}>
                  Reset test
                </button>
              </details>
            </div>
            {game.phase === "seeking" && tab !== "deck" && <section className="task-box">
              <strong>Place solo players</strong>
              <p role="status">{placement
                ? `Tap the map to place the ${placement}. Pan or zoom to reach another location.`
                : "Choose a player, then tap anywhere on the map to set their simulated GPS location."}</p>
              <div className="answer-buttons">
                {["hider","hunter"].map(role=><button key={role} className="secondary" aria-pressed={placement===role} onClick={()=>{
                  setTab("field");
                  setPlacement(role);
                }}>Move {role}</button>)}
              </div>
              {placement&&<button className="text-button" onClick={()=>setPlacement(null)}>Cancel placement</button>}
            </section>}
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            {game.phase === "finished" && (
              <div className="task-box">
                <strong>Test round complete</strong>
                <p>
                  Score: {(game.adjustedTime / 60000).toFixed(2)} minutes. Load
                  a card to run another test.
                </p>
              </div>
            )}
            {game.phase === "seeking" && team === "hunter" && (
              <div className="answer-buttons">
                <button
                  className="secondary"
                  disabled={!!pendingQuestion || !!game.questionBlock}
                  onClick={() =>
                    call("ask", { meters: 5000, relation: "inside" })
                  }
                >
                  Ask test question
                </button>
                <button
                  className="secondary"
                  onClick={() => call("caught", { confirmed: true })}
                >
                  Test catch
                </button>
              </div>
            )}
            {team === "hunter" && game.questionBlock && (
              <p className="body-copy">{game.questionBlock}</p>
            )}
            {game.phase === "seeking" &&
              team === "hider" &&
              pendingQuestion && (
                <div className="task-box">
                  <strong>Test radius question</strong>
                  <QuestionRadius question={pendingQuestion} players={game.players} meId={game.meId} now={game.serverNow}/>
                  <div className="answer-buttons">
                    <button
                      className="secondary"
                      onClick={() =>
                        call("answer", {
                          id: pendingQuestion.id,
                          answer: false,
                          confirmed: true,
                        })
                      }
                    >
                      No
                    </button>
                    <button
                      className="primary"
                      onClick={() =>
                        call("answer", {
                          id: pendingQuestion.id,
                          answer: true,
                          confirmed: true,
                        })
                      }
                    >
                      Yes
                    </button>
                  </div>
                </div>
              )}
            {tab === "deck" ? (
              <section aria-label="Complete card catalog">
                <h2>Card catalog<span>.</span></h2>
                <p className="body-copy">{CARD_TYPES.reduce((count, card) => count + card.count, 0)} cards across {CARD_TYPES.length} types.</p>
                <div className="card-room">
                  <div className="hand-grid">
                    {CARD_TYPES.map(card => <article key={card.id} className={"hand-card " + card.color}>
                      <span className="overline">{card.kind} · {card.count} {card.count === 1 ? "copy" : "copies"}</span>
                      <h3>{card.name}</h3>
                      <p>{card.text}</p>
                      <p><strong>Casting cost</strong> · {castingCost(card)}</p>
                      <button className="secondary" onClick={() => {
                        setSelectedCard(card.id);
                        reset(true, card.id);
                      }}>Test this card</button>
                    </article>)}
                  </div>
                </div>
              </section>
            ) : tab === "cards" ? (
              <CardRoom
                key={`${scenario}-${team}`}
                game={game}
                call={call}
                session={session}
                busy={false}
                now={game.serverNow}
                timeZone={timeZone}
              />
            ) : (
              <p className="body-copy">
                Locations are simulated. Change sides to see how a curse affects
                the seeker’s field.
              </p>
            )}
          </div>
        </section>
        {tab === "field" && (
          <section ref={placementMap} className="map-panel" aria-label="Solo test playing field">
            {locked && !placement ? (
              <div className="map-locked">
                <h2>Tourist Trap</h2>
                <p>
                  Navigation is locked while Tourist Trap is active. The test
                  clock runs automatically.
                </p>
              </div>
            ) : (
              <FieldMap
                polygon={game.settings.polygon}
                players={placement ? soloView(model.current,"hider").players : game.players}
                onPoint={placement ? placePlayer : undefined}
                questions={game.questions}
                oldAnchors={game.move?.oldAnchors || []}
                meId={game.meId}
                now={game.serverNow}
                timeZone={timeZone}
              />
            )}
          </section>
        )}
      </div>
    </main>
  );
}
