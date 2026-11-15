const BOTH = ["hunter", "hider"];

export function notify(g, teams, title, text, now, tab = "cards", recipients = {}) {
  g.noticeSequence = (g.noticeSequence || 0) + 1;
  g.notices ??= [];
  g.notices.push({seq:g.noticeSequence,core:true,teams,title,text,at:now,tab,...recipients});
  g.notices = g.notices.slice(-200);
}

export function actionNotice(g, p, action, data, before, now) {
  const card=before.card;
  const name=card?.name||before.effect?.name||"this task";
  const recipients={excludeId:p.id};
  let teams=BOTH,title,text,tab="cards";
  switch(action){
    case "beginCast":
      teams=["hider"];title="Casting cost selected";
      text=`Complete the prerequisite for ${name} in Cards.`;
      recipients.onlyId=g.cast?.playerId;
      break;
    case "payCast": {
      const effect=g.effects.find(e=>!before.effectIds.includes(e.id));
      if(g.cast?.phase==="review"){
        teams=["hunter"];title="Hider proof ready for review";text="Approve or reject the Wordle proof in Cards.";
      }else if(effect){
        teams=["reward","home","king"].includes(card?.id)?["hider"]:BOTH;
        title=name;text=effect.done?`${name} was resolved. Check Cards for details.`:`${name} is active. Check Cards for its rules and timer.`;
      }else if(card?.id==="move"){
        title="MOVE activated";text="Hunters stay put while the hiders relocate. Check Field for the old zone centers.";tab="field";
      }else if(card?.id==="veto"){
        teams=["hunter"];title="Question vetoed";text="The hiders vetoed the current question. You can send another clue.";tab="questions";
      }else return;
      break;
    }
    case "submitProof":
      teams=["hider"];title="Seeker proof submitted";text=`${p.name} submitted proof for ${name}. Review it in Cards.`;break;
    case "reviewProof": {
      teams=[p.team==="hunter"?"hider":"hunter"];
      if(p.team==="hunter"&&data.castId&&data.accept&&g.effects.some(e=>e.typeId==="wordle"&&!before.effectIds.includes(e.id))){
        notify(g,["hunter"],name,`${name} is active. Check Cards before boarding transit.`,now,"cards",recipients);
      }
      const bird=before.effect?.typeId==="bird"?g.effects.find(e=>e.id===data.effectId)?.result:null;
      title=bird?"Bird Guide result":data.accept?"Proof approved":"Proof rejected";
      text=bird?`The seekers ${bird.success?"met":"did not meet"} the video target. Check Cards for the result.`:`${p.name} ${data.accept?"approved":"rejected"} the proof for ${name}. Check Cards for the next step.`;
      break;
    }
    case "vetoQuestion":
      teams=["hunter"];title="Question vetoed";text="The hiders vetoed the current question. You can send another clue.";tab="questions";break;
    case "answer": {
      const photo = g.questions.find(q=>q.id===data.id)?.answer?.choice==="photo";
      teams=["hunter"];title=photo?"Photo question answered":"Question answered";
      text=`${p.name} answered the clue. Review it in Clues.`;tab="questions";break;
    }
    case "eggBroken":
      teams=["hunter"];title="The egg broke";text="Acquire a replacement egg before sending another question.";break;
    case "wordleFailed":
      teams=["hunter"];title="Wordle attempt failed";text="Questions are locked for 15 minutes.";break;
    case "endMove":
      title="MOVE ended early";text="Hiding zones are anchored. The hunt has resumed.";tab="field";break;
    case "start":
      title="Round started";text=g.phase==="seeking"?"The hunt has begun.":"The hiding head start has begun. Hunters stay put.";tab="field";break;
    case "caught":
      title="Catch confirmed";text=g.phase==="finished"?"All hiders have been caught. The score is saved.":"A hider was caught. The hunt continues.";tab="field";break;
    case "cancelGame":
      title="Game cancelled";text=`${p.name} cancelled the round.`;tab="field";break;
    default: return;
  }
  notify(g,teams,title,text,now,tab,recipients);
}
